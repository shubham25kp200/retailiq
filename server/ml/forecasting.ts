import type { DailySeriesPoint, MLModelName, ModelMetric } from '../../src/types/retailiq.ts';

export interface TimeSeriesInputPoint {
  date: string; // YYYY-MM-DD
  value: number; // units or revenue
  promoRate?: number; // 0..1
  stockout?: boolean;
}

export interface ForecastOutput {
  selectedModel: MLModelName;
  confidenceLevel: 'High' | 'Medium' | 'Low' | 'Insufficient Data';
  confidenceNote: string;
  modelComparison: ModelMetric[];
  forecastPoints: DailySeriesPoint[];
  totalPredicted: number;
  totalLow: number;
  totalHigh: number;
  dailyStdDev: number;
}

// Indian retail seasonal index by calendar month (0=Jan .. 11=Dec)
const MONTH_SEASONALITY: Record<number, number> = {
  0: 1.06, // Jan - Makar Sankranti / Pongal / Winter staples
  1: 0.98,
  2: 1.02, // Mar - Holi & financial year-end
  3: 1.01,
  4: 1.04, // May - Summer beverages
  5: 0.99,
  6: 0.96, // Jul - Monsoon
  7: 1.03, // Aug - Rakhi / Independence Day
  8: 1.05, // Sep - Navratri onset
  9: 1.15, // Oct - Dussehra / Diwali
  10: 1.14, // Nov - Diwali / Wedding season
  11: 1.07, // Dec - Winter & Year-end
};

function getDow(dateStr: string): number {
  return new Date(`${dateStr}T12:00:00Z`).getUTCDay();
}

function getMonth(dateStr: string): number {
  return new Date(`${dateStr}T12:00:00Z`).getUTCMonth();
}

function addDays(dateStr: string, days: number): string {
  const ms = Date.parse(`${dateStr}T00:00:00Z`) + days * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// 1. Facebook Prophet-style Additive Trend + Seasonality Model
// ---------------------------------------------------------------------------
function runProphetModel(train: TimeSeriesInputPoint[], horizonDates: string[]): { preds: number[]; residualStd: number } {
  const n = train.length;
  const ys = train.map((p) => p.value);
  const meanY = ys.reduce((a, b) => a + b, 0) / Math.max(1, n);

  // Dampened linear trend via ordinary least squares
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (let i = 0; i < n; i++) {
    sumX += i;
    sumY += ys[i];
    sumXY += i * ys[i];
    sumXX += i * i;
  }
  const denom = n * sumXX - sumX * sumX;
  const rawSlope = denom !== 0 ? (n * sumXY - sumX * sumY) / denom : 0;
  // Cap slope proportionally to meanY so low-volume SKUs do not explode
  const maxSlope = meanY * 0.015;
  const slope = Math.max(-maxSlope, Math.min(maxSlope, rawSlope * 0.72));
  const intercept = meanY - slope * ((n - 1) / 2);

  // Weekly seasonality factors
  const dowTotals = new Array(7).fill(0);
  const dowCounts = new Array(7).fill(0);
  for (let i = 0; i < n; i++) {
    const trendVal = Math.max(meanY * 0.25, Math.max(0.05, intercept + slope * i));
    const dow = getDow(train[i].date);
    dowTotals[dow] += ys[i] / trendVal;
    dowCounts[dow] += 1;
  }
  const dowMult = dowTotals.map((t, idx) => (dowCounts[idx] > 0 ? Math.max(0.65, Math.min(1.55, t / dowCounts[idx])) : 1));

  // Residual std on train
  let sqErr = 0;
  for (let i = 0; i < n; i++) {
    const dow = getDow(train[i].date);
    const fitted = Math.max(0, (intercept + slope * i) * dowMult[dow]);
    sqErr += (ys[i] - fitted) ** 2;
  }
  const residualStd = Math.sqrt(sqErr / Math.max(1, n - 2));

  const lastTrainMonth = getMonth(train[n - 1].date);
  const baseMonthFactor = MONTH_SEASONALITY[lastTrainMonth] ?? 1;

  const preds = horizonDates.map((d, hIdx) => {
    const t = n + hIdx;
    const trend = Math.max(0, intercept + slope * Math.min(t, n + 45));
    const dow = getDow(d);
    const targetMonth = getMonth(d);
    const monthRatio = (MONTH_SEASONALITY[targetMonth] ?? 1) / baseMonthFactor;
    const dampMonthRatio = 1 + (monthRatio - 1) * 0.45;
    const rawOut = trend * dowMult[dow] * dampMonthRatio;
    const upperCap = Math.max(meanY * 2.5, 1);
    return Math.max(0, Math.min(upperCap, rawOut));
  });

  return { preds, residualStd };
}

// ---------------------------------------------------------------------------
// Feature Engineering for Tree Models (Random Forest & XGBoost)
// ---------------------------------------------------------------------------
function extractFeatures(series: number[], dates: string[], idx: number, promos?: number[]): number[] {
  const lag1 = idx >= 1 ? series[idx - 1] : series[0] ?? 0;
  const lag7 = idx >= 7 ? series[idx - 7] : lag1;
  const start7 = Math.max(0, idx - 7);
  const slice7 = series.slice(start7, idx);
  const mean7 = slice7.length ? slice7.reduce((a, b) => a + b, 0) / slice7.length : lag1;
  const start30 = Math.max(0, idx - 30);
  const slice30 = series.slice(start30, idx);
  const mean30 = slice30.length ? slice30.reduce((a, b) => a + b, 0) / slice30.length : mean7;
  const dow = getDow(dates[idx]);
  const isWeekend = dow === 0 || dow === 6 ? 1 : 0;
  const monthFactor = MONTH_SEASONALITY[getMonth(dates[idx])] ?? 1;
  const promo = promos?.[idx] ?? 0;
  return [lag1, lag7, mean7, mean30, dow, isWeekend, monthFactor, promo];
}

interface TreeNode {
  featureIdx?: number;
  threshold?: number;
  left?: TreeNode;
  right?: TreeNode;
  value?: number;
}

function fitRegressionTree(
  X: number[][],
  y: number[],
  depth: number,
  maxDepth: number,
  minLeaf: number,
  featureSubset?: number[]
): TreeNode {
  const n = y.length;
  const mean = y.reduce((a, b) => a + b, 0) / Math.max(1, n);
  if (depth >= maxDepth || n <= minLeaf) {
    return { value: mean };
  }

  let bestGain = 1e-9;
  let bestFeat = -1;
  let bestThresh = 0;
  let bestLeftIdx: number[] = [];
  let bestRightIdx: number[] = [];

  const totalVar = y.reduce((acc, v) => acc + (v - mean) ** 2, 0);
  const numFeatures = X[0]?.length ?? 0;
  const candidateFeatures = featureSubset ?? Array.from({ length: numFeatures }, (_, i) => i);

  for (const f of candidateFeatures) {
    const vals = X.map((row) => row[f]);
    const sorted = [...new Set(vals)].sort((a, b) => a - b);
    if (sorted.length < 2) continue;

    // Evaluate up to 8 quantile thresholds for fast exact tree fitting
    const step = Math.max(1, Math.floor(sorted.length / 8));
    for (let s = 0; s < sorted.length - 1; s += step) {
      const thresh = (sorted[s] + sorted[s + 1]) / 2;
      const leftIdx: number[] = [];
      const rightIdx: number[] = [];
      let sumL = 0;
      let sumR = 0;

      for (let i = 0; i < n; i++) {
        if (X[i][f] <= thresh) {
          leftIdx.push(i);
          sumL += y[i];
        } else {
          rightIdx.push(i);
          sumR += y[i];
        }
      }
      if (leftIdx.length < 2 || rightIdx.length < 2) continue;

      const meanL = sumL / leftIdx.length;
      const meanR = sumR / rightIdx.length;
      let errL = 0;
      let errR = 0;
      for (const i of leftIdx) errL += (y[i] - meanL) ** 2;
      for (const i of rightIdx) errR += (y[i] - meanR) ** 2;

      const gain = totalVar - (errL + errR);
      if (gain > bestGain) {
        bestGain = gain;
        bestFeat = f;
        bestThresh = thresh;
        bestLeftIdx = leftIdx;
        bestRightIdx = rightIdx;
      }
    }
  }

  if (bestFeat === -1) {
    return { value: mean };
  }

  return {
    featureIdx: bestFeat,
    threshold: bestThresh,
    left: fitRegressionTree(
      bestLeftIdx.map((i) => X[i]),
      bestLeftIdx.map((i) => y[i]),
      depth + 1,
      maxDepth,
      minLeaf,
      featureSubset
    ),
    right: fitRegressionTree(
      bestRightIdx.map((i) => X[i]),
      bestRightIdx.map((i) => y[i]),
      depth + 1,
      maxDepth,
      minLeaf,
      featureSubset
    ),
  };
}

function predictTree(node: TreeNode, x: number[]): number {
  if (node.value !== undefined) return node.value;
  if (node.featureIdx === undefined || node.threshold === undefined) return 0;
  if (x[node.featureIdx] <= node.threshold) {
    return node.left ? predictTree(node.left, x) : 0;
  }
  return node.right ? predictTree(node.right, x) : 0;
}

// ---------------------------------------------------------------------------
// 2. Random Forest Regressor (Bagged CART Trees)
// ---------------------------------------------------------------------------
function runRandomForestModel(train: TimeSeriesInputPoint[], horizonDates: string[]): { preds: number[]; residualStd: number } {
  const startIdx = train.length >= 12 ? Math.min(7, Math.floor(train.length / 4)) : Math.min(2, Math.floor(train.length / 3));
  const series = train.map((p) => p.value);
  const dates = train.map((p) => p.date);
  const promos = train.map((p) => p.promoRate ?? 0);

  const X: number[][] = [];
  const y: number[] = [];
  for (let i = startIdx; i < train.length; i++) {
    X.push(extractFeatures(series, dates, i, promos));
    y.push(series[i]);
  }

  if (X.length < 2) {
    const avg = series.reduce((a, b) => a + b, 0) / Math.max(1, series.length);
    return { preds: horizonDates.map(() => avg), residualStd: avg * 0.25 };
  }

  const numTrees = 20;
  const trees: TreeNode[] = [];
  const minLeaf = X.length >= 10 ? 3 : 1;
  // Deterministic pseudo-random bootstrap
  let seed = 918273;
  const nextRand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let t = 0; t < numTrees; t++) {
    const sampleX: number[][] = [];
    const sampleY: number[] = [];
    for (let i = 0; i < X.length; i++) {
      const pick = Math.floor(nextRand() * X.length);
      sampleX.push(X[pick]);
      sampleY.push(y[pick]);
    }
    // Feature bagging (pick 5 out of 8 features)
    const feats = [0, 1, 2, 3, 4, 5, 6, 7].sort(() => nextRand() - 0.5).slice(0, 5);
    trees.push(fitRegressionTree(sampleX, sampleY, 0, 4, minLeaf, feats));
  }

  // Train residual std
  let sqErr = 0;
  for (let i = 0; i < X.length; i++) {
    const p = trees.reduce((acc, tr) => acc + predictTree(tr, X[i]), 0) / numTrees;
    sqErr += (y[i] - p) ** 2;
  }
  const residualStd = Math.sqrt(sqErr / Math.max(1, X.length - 1));

  // Recursive multi-step forecast
  const extendedSeries = [...series];
  const extendedDates = [...dates];
  const preds: number[] = [];
  for (const hDate of horizonDates) {
    const idx = extendedSeries.length;
    extendedDates.push(hDate);
    const feat = extractFeatures(extendedSeries, extendedDates, idx);
    const rawPred = trees.reduce((acc, tr) => acc + predictTree(tr, feat), 0) / numTrees;
    const clamped = Math.max(0, rawPred);
    preds.push(clamped);
    extendedSeries.push(clamped);
  }

  return { preds, residualStd };
}

// ---------------------------------------------------------------------------
// 3. XGBoost-style Gradient Boosted Trees (Sequential Residual Boosting)
// ---------------------------------------------------------------------------
function runXGBoostModel(train: TimeSeriesInputPoint[], horizonDates: string[]): { preds: number[]; residualStd: number } {
  const startIdx = train.length >= 12 ? Math.min(7, Math.floor(train.length / 4)) : Math.min(2, Math.floor(train.length / 3));
  const series = train.map((p) => p.value);
  const dates = train.map((p) => p.date);
  const promos = train.map((p) => p.promoRate ?? 0);

  const X: number[][] = [];
  const y: number[] = [];
  for (let i = startIdx; i < train.length; i++) {
    X.push(extractFeatures(series, dates, i, promos));
    y.push(series[i]);
  }

  if (X.length < 2) {
    const avg = series.reduce((a, b) => a + b, 0) / Math.max(1, series.length);
    return { preds: horizonDates.map(() => avg), residualStd: avg * 0.25 };
  }

  const basePred = y.reduce((a, b) => a + b, 0) / y.length;
  const lr = 0.16;
  const rounds = 18;
  const minLeaf = X.length >= 10 ? 3 : 1;
  const currentPreds = new Array(y.length).fill(basePred);
  const boostedTrees: TreeNode[] = [];

  for (let r = 0; r < rounds; r++) {
    const residuals = y.map((val, i) => val - currentPreds[i]);
    const tree = fitRegressionTree(X, residuals, 0, 3, minLeaf);
    boostedTrees.push(tree);
    for (let i = 0; i < X.length; i++) {
      currentPreds[i] += lr * predictTree(tree, X[i]);
    }
  }

  let sqErr = 0;
  for (let i = 0; i < y.length; i++) {
    sqErr += (y[i] - currentPreds[i]) ** 2;
  }
  const residualStd = Math.sqrt(sqErr / Math.max(1, y.length - 1));

  // Recursive multi-step forecast
  const extendedSeries = [...series];
  const extendedDates = [...dates];
  const preds: number[] = [];
  for (const hDate of horizonDates) {
    const idx = extendedSeries.length;
    extendedDates.push(hDate);
    const feat = extractFeatures(extendedSeries, extendedDates, idx);
    let val = basePred;
    for (const tr of boostedTrees) {
      val += lr * predictTree(tr, feat);
    }
    const clamped = Math.max(0, val);
    preds.push(clamped);
    extendedSeries.push(clamped);
  }

  return { preds, residualStd };
}

function computeErrors(actuals: number[], preds: number[]): { mae: number; rmse: number; mape: number } {
  const n = Math.min(actuals.length, preds.length);
  if (n === 0) return { mae: 0, rmse: 0, mape: 0 };

  let absSum = 0;
  let sqSum = 0;
  let pctSum = 0;
  let pctCount = 0;

  for (let i = 0; i < n; i++) {
    const err = Math.abs(actuals[i] - preds[i]);
    absSum += err;
    sqSum += err * err;
    if (actuals[i] > 0) {
      pctSum += (err / actuals[i]) * 100;
      pctCount++;
    }
  }

  return {
    mae: Number((absSum / n).toFixed(2)),
    rmse: Number(Math.sqrt(sqSum / n).toFixed(2)),
    mape: pctCount > 0 ? Number((pctSum / pctCount).toFixed(1)) : 0,
  };
}

export function forecastSeries(
  rawSeries: TimeSeriesInputPoint[],
  horizonDays: number,
  targetStartDate?: string
): ForecastOutput {
  const sorted = [...rawSeries].sort((a, b) => a.date.localeCompare(b.date));
  const nonZeroDays = sorted.filter((p) => p.value > 0).length;

  // Compute daily std dev for safety stock
  const vals = sorted.map((p) => p.value);
  const mean = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
  const variance = vals.reduce((a, v) => a + (v - mean) ** 2, 0) / Math.max(1, vals.length - 1);
  const dailyStdDev = Math.sqrt(variance);

  const lastDate = sorted[sorted.length - 1]?.date ?? new Date().toISOString().slice(0, 10);
  const startDate = targetStartDate ?? addDays(lastDate, 1);
  const horizonDates = Array.from({ length: horizonDays }, (_, i) => addDays(startDate, i));

  // Very short historical data guard (< 4 days or < 2 active days)
  if (sorted.length < 4 || nonZeroDays < 2) {
    const safeDaily = nonZeroDays > 0 ? mean : 0;
    const totalPredicted = Math.round(safeDaily * horizonDays);
    const forecastPoints: DailySeriesPoint[] = horizonDates.map((d) => ({
      date: d,
      predicted: Number(safeDaily.toFixed(1)),
      lower: Number(Math.max(0, safeDaily * 0.5).toFixed(1)),
      upper: Number((safeDaily * 1.6).toFixed(1)),
    }));
    return {
      selectedModel: 'Prophet',
      confidenceLevel: 'Insufficient Data',
      confidenceNote: `Only ${sorted.length} day(s) (${nonZeroDays} active sales day(s)) recorded. Minimum 4 active days required for ML model benchmarking, and 21+ days recommended for high confidence.`,
      modelComparison: [
        { model: 'Prophet', mae: 0, rmse: 0, mape: 0, predictedNextMonth: totalPredicted },
        { model: 'XGBoost', mae: 0, rmse: 0, mape: 0, predictedNextMonth: totalPredicted },
        { model: 'Random Forest', mae: 0, rmse: 0, mape: 0, predictedNextMonth: totalPredicted },
      ],
      forecastPoints,
      totalPredicted,
      totalLow: Math.round(totalPredicted * 0.55),
      totalHigh: Math.round(totalPredicted * 1.55),
      dailyStdDev,
    };
  }

  // Chronological train / validation split (20% holdout; min 1–2 days for short series, up to 18 days)
  const testLen = sorted.length >= 14 ? Math.min(18, Math.max(3, Math.floor(sorted.length * 0.2))) : Math.max(1, Math.floor(sorted.length * 0.25));
  const trainSet = sorted.slice(0, sorted.length - testLen);
  const testSet = sorted.slice(sorted.length - testLen);
  const testDates = testSet.map((p) => p.date);
  const testActuals = testSet.map((p) => p.value);

  const valProphet = runProphetModel(trainSet, testDates);
  const valRF = runRandomForestModel(trainSet, testDates);
  const valXGB = runXGBoostModel(trainSet, testDates);

  const errProphet = computeErrors(testActuals, valProphet.preds);
  const errRF = computeErrors(testActuals, valRF.preds);
  const errXGB = computeErrors(testActuals, valXGB.preds);

  // Full refit on 100% of available historical data for future horizon
  const fullProphet = runProphetModel(sorted, horizonDates);
  const fullRF = runRandomForestModel(sorted, horizonDates);
  const fullXGB = runXGBoostModel(sorted, horizonDates);

  const modelComparison: ModelMetric[] = [
    {
      model: 'Prophet',
      ...errProphet,
      predictedNextMonth: Math.round(fullProphet.preds.reduce((a, b) => a + b, 0)),
    },
    {
      model: 'XGBoost',
      ...errXGB,
      predictedNextMonth: Math.round(fullXGB.preds.reduce((a, b) => a + b, 0)),
    },
    {
      model: 'Random Forest',
      ...errRF,
      predictedNextMonth: Math.round(fullRF.preds.reduce((a, b) => a + b, 0)),
    },
  ];

  // Pick model with lowest validation RMSE
  const sortedModels = [...modelComparison].sort((a, b) => a.rmse - b.rmse);
  const bestModel = sortedModels[0].model;

  const chosenFull =
    bestModel === 'Prophet' ? fullProphet : bestModel === 'XGBoost' ? fullXGB : fullRF;

  const bestMape = sortedModels[0].mape;
  let confidenceLevel: ForecastOutput['confidenceLevel'] = 'High';
  let confidenceNote = `Validated on ${sorted.length} historical days (${nonZeroDays} active) using ${bestModel} (MAPE ${bestMape.toFixed(1)}%).`;
  if (sorted.length < 30 || nonZeroDays < 21 || bestMape > 35) {
    confidenceLevel = 'Medium';
    confidenceNote = `Moderate demand variance (${sorted.length} days, ${nonZeroDays} active, MAPE ${bestMape.toFixed(1)}%). Review safety stock buffer.`;
  }
  if (sorted.length < 21 || nonZeroDays < 14 || bestMape > 55) {
    confidenceLevel = 'Low';
    confidenceNote = `Limited stability (${sorted.length} days, ${nonZeroDays} active, MAPE ${bestMape.toFixed(1)}%). Treat forecast as directional guidance.`;
  }
  if (sorted.length < 7 || nonZeroDays < 5) {
    confidenceLevel = 'Insufficient Data';
    confidenceNote = `Early directional forecast from ${sorted.length} days (${nonZeroDays} active, MAPE ${bestMape.toFixed(1)}%). Minimum 21 days recommended for reliable ML forecasting.`;
  }

  // Build daily points with widening confidence interval
  const forecastPoints: DailySeriesPoint[] = horizonDates.map((d, i) => {
    const pred = chosenFull.preds[i];
    const margin = 1.28 * chosenFull.residualStd * (1 + i / (horizonDays * 2.5));
    return {
      date: d,
      predicted: Number(pred.toFixed(1)),
      lower: Number(Math.max(0, pred - margin).toFixed(1)),
      upper: Number((pred + margin).toFixed(1)),
    };
  });

  const totalPredicted = Math.round(forecastPoints.reduce((a, p) => a + (p.predicted ?? 0), 0));
  const totalLow = Math.round(forecastPoints.reduce((a, p) => a + (p.lower ?? 0), 0));
  const totalHigh = Math.round(forecastPoints.reduce((a, p) => a + (p.upper ?? 0), 0));

  return {
    selectedModel: bestModel,
    confidenceLevel,
    confidenceNote,
    modelComparison,
    forecastPoints,
    totalPredicted,
    totalLow,
    totalHigh,
    dailyStdDev,
  };
}
