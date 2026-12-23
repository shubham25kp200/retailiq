import type {
  PlannerConfig,
  Product,
  ProductDemandPrediction,
  SaleTransaction,
  DemandLevel,
} from '../../src/types/retailiq.ts';
import { getDaysInMonth, getLocalBusinessDate, formatINR } from '../../src/utils/format.ts';
import { forecastSeries, type TimeSeriesInputPoint } from './forecasting.ts';

function shiftDate(dateStr: string, offsetDays: number): string {
  const ms = Date.parse(`${dateStr}T00:00:00Z`) + offsetDays * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

interface StoreTimelineContext {
  anchorEnd: string;
  storeMinDate: string;
  storeSpanDays: number;
  isHistoricalArchive: boolean;
}

function resolveStoreTimeline(sales: SaleTransaction[], timeZone: string): StoreTimelineContext {
  const today = getLocalBusinessDate(timeZone, 0);
  const dates = sales
    .filter((s) => s.status === 'completed' && s.date)
    .map((s) => s.date)
    .sort();

  if (dates.length === 0) {
    return { anchorEnd: today, storeMinDate: today, storeSpanDays: 0, isHistoricalArchive: false };
  }

  const storeMinDate = dates[0];
  const storeMaxDate = dates[dates.length - 1];
  const daysSinceLast = Math.round(
    (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${storeMaxDate}T00:00:00Z`)) / 86_400_000
  );
  // If latest sale is recent (within 7 days), anchor to today; otherwise anchor to latest uploaded dataset date
  const isHistoricalArchive = daysSinceLast > 7 || daysSinceLast < -1;
  const anchorEnd = isHistoricalArchive ? storeMaxDate : today;
  const storeSpanDays =
    Math.max(1, Math.round((Date.parse(`${anchorEnd}T00:00:00Z`) - Date.parse(`${storeMinDate}T00:00:00Z`)) / 86_400_000) + 1);

  return { anchorEnd, storeMinDate, storeSpanDays, isHistoricalArchive };
}

function buildDenseProductSeries(
  sales: SaleTransaction[],
  productId: string,
  timeline: StoreTimelineContext
): {
  dense: TimeSeriesInputPoint[];
  units7: number;
  units30: number;
  units90: number;
  activeDays: number;
  promoShare: number;
} {
  const anchorEnd = timeline.anchorEnd;
  const d7 = shiftDate(anchorEnd, -6);
  const d30 = shiftDate(anchorEnd, -29);
  const d90 = shiftDate(anchorEnd, -89);

  const completed = sales.filter((s) => s.productId === productId && s.status === 'completed');
  if (completed.length === 0) {
    return { dense: [], units7: 0, units30: 0, units90: 0, activeDays: 0, promoShare: 0 };
  }

  let earliestDate = completed[0].date;
  let units7 = 0;
  let units30 = 0;
  let units90 = 0;
  let promoTxns = 0;

  const dailyTotals = new Map<string, { qty: number; promoCount: number; txnCount: number }>();

  for (const s of completed) {
    if (s.date < earliestDate) earliestDate = s.date;
    if (s.date >= d7 && s.date <= anchorEnd) units7 += s.quantity;
    if (s.date >= d30 && s.date <= anchorEnd) units30 += s.quantity;
    if (s.date >= d90 && s.date <= anchorEnd) units90 += s.quantity;
    if (s.promotionApplied || s.discount > 0) promoTxns++;

    const ex = dailyTotals.get(s.date) ?? { qty: 0, promoCount: 0, txnCount: 0 };
    ex.qty += s.quantity;
    ex.txnCount += 1;
    if (s.promotionApplied || s.discount > 0) ex.promoCount += 1;
    dailyTotals.set(s.date, ex);
  }

  // Ensure a slow-moving SKU in an established multi-week store isn't divided by 1 single day
  let effectiveStart = earliestDate;
  if (timeline.storeSpanDays >= 14) {
    const minWindowStart = shiftDate(anchorEnd, -Math.min(29, timeline.storeSpanDays - 1));
    if (effectiveStart > minWindowStart) {
      effectiveStart = minWindowStart;
    }
  }

  // Cap lookback at 180 days before anchorEnd for fast ML execution
  const startFloor = shiftDate(anchorEnd, -179);
  const startDate = effectiveStart > startFloor ? effectiveStart : startFloor;

  const dense: TimeSeriesInputPoint[] = [];
  let curr = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${anchorEnd}T00:00:00Z`);
  while (curr <= end) {
    const dStr = new Date(curr).toISOString().slice(0, 10);
    const info = dailyTotals.get(dStr);
    dense.push({
      date: dStr,
      value: info?.qty ?? 0,
      promoRate: info && info.txnCount > 0 ? info.promoCount / info.txnCount : 0,
    });
    curr += 86_400_000;
  }

  return {
    dense,
    units7,
    units30,
    units90,
    activeDays: dailyTotals.size,
    promoShare: completed.length > 0 ? promoTxns / completed.length : 0,
  };
}

export function generatePurchasePlannerPredictions(
  products: Product[],
  sales: SaleTransaction[],
  targetMonth: string,
  config: PlannerConfig,
  timeZone = 'Asia/Kolkata'
): ProductDemandPrediction[] {
  const daysInTarget = getDaysInMonth(targetMonth);
  const targetStartDate = `${targetMonth}-01`;
  const timeline = resolveStoreTimeline(sales, timeZone);

  const zScore =
    config.safetyStockPreference === 'critical'
      ? 2.33
      : config.safetyStockPreference === 'high'
        ? 1.65
        : 1.28;

  const rawPredictions = products.map((product) => {
    const { dense, units7, units30, units90, activeDays, promoShare } = buildDenseProductSeries(
      sales,
      product.id,
      timeline
    );

    const effectiveLeadTime = Math.max(1, config.leadTimeDays || product.leadTimeDays);
    const forecast = forecastSeries(dense, daysInTarget, targetStartDate);

    // Keep exact target-month demand at default 30-day setting; scale proportionally only if coverage days customized
    const coverageScale =
      config.desiredCoverageDays > 0 && config.desiredCoverageDays !== 30
        ? config.desiredCoverageDays / daysInTarget
        : 1;
    const predictedForMonth = forecast.totalPredicted;
    const coverageAdjustedDemand = Math.round(predictedForMonth * Math.max(0.5, Math.min(2.0, coverageScale)));

    // Dynamic safety stock from demand variability + lead time + minimum stock preference
    const variabilitySafety = Math.ceil(zScore * forecast.dailyStdDev * Math.sqrt(effectiveLeadTime));
    const safetyStock = Math.max(config.minStockLevel, variabilitySafety);

    const availableAndIncoming = product.stock + (product.confirmedIncomingStock || 0);
    const expectedShortage = Math.max(0, predictedForMonth - product.stock);

    // Exact mandatory formula: Predicted Demand + Safety Stock - Current Available Stock - Confirmed Incoming Stock
    const rawRecommended = coverageAdjustedDemand + safetyStock - availableAndIncoming;
    const recommendedPurchaseQty = Math.max(0, Math.ceil(rawRecommended));
    const estimatedPurchaseCost = Math.round(recommendedPurchaseQty * product.costPrice);

    const expectedRevenue = Math.round(predictedForMonth * product.sellingPrice);
    const unitMargin = Math.max(0, product.sellingPrice - product.costPrice);
    const expectedProfit = Math.round(predictedForMonth * unitMargin);

    const demandGrowthPct =
      units30 > 0
        ? Number((((predictedForMonth - units30) / units30) * 100).toFixed(1))
        : predictedForMonth > 0
          ? 100
          : 0;

    // Trend reasoning factors
    const trendFactors: string[] = [];
    if (timeline.isHistoricalArchive) {
      trendFactors.push(`Historical velocity anchored to latest dataset sale date (${timeline.anchorEnd})`);
    }
    if (demandGrowthPct >= 8) {
      trendFactors.push(`Upward sales momentum (+${demandGrowthPct}% vs trailing 30-day window)`);
    } else if (demandGrowthPct <= -8) {
      trendFactors.push(`Cooling demand trend (${demandGrowthPct}% vs trailing 30-day window)`);
    } else {
      trendFactors.push('Steady baseline velocity across recorded sales history');
    }
    if (product.stock < safetyStock) {
      trendFactors.push(`Current stock (${product.stock}) is below recommended safety buffer (${safetyStock})`);
    }
    if (promoShare > 0.1) {
      trendFactors.push('Promotional sensitivity factored from historical discounts');
    }
    if (forecast.confidenceLevel === 'Insufficient Data' || forecast.confidenceLevel === 'Low') {
      trendFactors.push(forecast.confidenceNote);
    }

    const recommendationSummary =
      forecast.confidenceLevel === 'Insufficient Data'
        ? `${product.name} – Limited sales history (${activeDays} active days). Predicted demand (${predictedForMonth} ${product.unit}) is low confidence; verify manually before bulk ordering.`
        : `${product.name} – Expected demand next month: ${predictedForMonth} ${product.unit}. Current stock: ${product.stock} ${product.unit}. Safety stock: ${safetyStock} ${product.unit}. Recommended purchase: ${recommendedPurchaseQty} ${product.unit}. Estimated purchase cost: ${formatINR(estimatedPurchaseCost)}.`;

    return {
      productId: product.id,
      sku: product.sku,
      productName: product.name,
      category: product.category,
      unit: product.unit,
      sellingPrice: product.sellingPrice,
      costPrice: product.costPrice,
      currentStock: product.stock,
      confirmedIncomingStock: product.confirmedIncomingStock || 0,
      unitsSoldLast7Days: units7,
      unitsSoldLastMonth: units30,
      unitsSoldLast90Days: units90,
      historicalDaysWithData: activeDays,
      predictedUnitsNextMonth: predictedForMonth,
      predictionLow: forecast.totalLow,
      predictionHigh: forecast.totalHigh,
      expectedRevenue,
      expectedProfit,
      demandGrowthPct,
      safetyStock,
      expectedShortage,
      recommendedPurchaseQty,
      estimatedPurchaseCost,
      demandLevel: 'Medium Demand' as DemandLevel,
      selectedModel: forecast.selectedModel,
      confidenceLevel: forecast.confidenceLevel,
      confidenceNote: forecast.confidenceNote,
      modelComparison: forecast.modelComparison,
      recommendationSummary,
      trendFactors,
      historicalDaily: dense.slice(-30).map((d) => ({ date: d.date, actual: d.value })),
      forecastDaily: forecast.forecastPoints,
    };
  });

  // Classify High / Medium / Low Demand dynamically relative to store demand distribution
  const sortedByDemand = [...rawPredictions].sort((a, b) => b.predictedUnitsNextMonth - a.predictedUnitsNextMonth);
  const count = sortedByDemand.length;
  const highCutoff = sortedByDemand[Math.max(0, Math.floor(count * 0.3) - 1)]?.predictedUnitsNextMonth ?? 200;
  const lowCutoff = sortedByDemand[Math.max(0, Math.floor(count * 0.72) - 1)]?.predictedUnitsNextMonth ?? 80;

  return sortedByDemand.map((item) => {
    let demandLevel: DemandLevel = 'Medium Demand';
    if (item.predictedUnitsNextMonth >= highCutoff && item.predictedUnitsNextMonth > 0) {
      demandLevel = 'High Demand';
    } else if (item.predictedUnitsNextMonth <= lowCutoff) {
      demandLevel = 'Low Demand';
    }
    return {
      ...item,
      demandLevel,
    };
  });
}
