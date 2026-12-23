import React, { useEffect, useMemo, useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  PackageCheck,
  Save,
  Search,
  SlidersHorizontal,
  TrendingUp,
} from 'lucide-react';
import type {
  DatasetMode,
  DemandLevel,
  PlannerConfig,
  ProductDemandPrediction,
  PurchasePlan,
  PurchasePlanItem,
} from '../types/retailiq';
import { apiFetch } from '../services/api';
import { formatINR, formatINRCompact, formatIndianNumber, formatMonthLabel, formatPct, getDefaultTargetMonth } from '../utils/format';
import { exportToExcel, exportToPDF, formatPdfINR } from '../utils/exportHelpers';

interface AIPurchasePlannerPageProps {
  datasetMode: DatasetMode;
  onDatasetModeChange: (mode: DatasetMode) => void;
  refreshTrigger: number;
}

interface PlannerResponse {
  datasetMode: DatasetMode;
  targetMonth: string;
  config: PlannerConfig;
  predictions: ProductDemandPrediction[];
  top10: ProductDemandPrediction[];
  savedPlans: PurchasePlan[];
}

function getMonthOptions(): Array<{ value: string; label: string }> {
  const defaultM = getDefaultTargetMonth('Asia/Kolkata');
  const [y, m] = defaultM.split('-').map(Number);
  const options: Array<{ value: string; label: string }> = [];
  for (let i = -1; i <= 5; i++) {
    const dt = new Date(Date.UTC(y, m - 1 + i, 1));
    const val = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
    options.push({ value: val, label: formatMonthLabel(val) });
  }
  return options;
}

export const AIPurchasePlannerPage: React.FC<AIPurchasePlannerPageProps> = ({
  datasetMode,
  onDatasetModeChange,
  refreshTrigger,
}) => {
  const [targetMonth, setTargetMonth] = useState<string>(() => getDefaultTargetMonth('Asia/Kolkata'));
  const [config, setConfig] = useState<PlannerConfig>({
    leadTimeDays: 4,
    safetyStockPreference: 'standard',
    minStockLevel: 15,
    desiredCoverageDays: 30,
    purchaseBudget: 250000,
  });

  const [data, setData] = useState<PlannerResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [demandFilter, setDemandFilter] = useState<'ALL' | DemandLevel>('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);

  // Editable Purchase Plan items
  const [planItems, setPlanItems] = useState<PurchasePlanItem[]>([]);
  const [planName, setPlanName] = useState('');
  const [savingPlan, setSavingPlan] = useState(false);
  const [planMessage, setPlanMessage] = useState<string | null>(null);

  const monthOptions = useMemo(() => getMonthOptions(), []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({
      datasetMode,
      targetMonth,
      leadTimeDays: String(config.leadTimeDays),
      safetyStockPreference: config.safetyStockPreference,
      minStockLevel: String(config.minStockLevel),
      desiredCoverageDays: String(config.desiredCoverageDays),
      purchaseBudget: String(config.purchaseBudget),
    });

    apiFetch<PlannerResponse>(`/api/purchase-planner/predictions?${params.toString()}`)
      .then((res) => {
        if (!active) return;
        setData(res);
        setPlanName(`${formatMonthLabel(res.targetMonth)} Bulk Restock Plan`);
        if (res.predictions.length > 0) {
          setSelectedProductId((prev) =>
            prev && res.predictions.some((p) => p.productId === prev) ? prev : res.predictions[0].productId
          );
        } else {
          setSelectedProductId(null);
        }
        // Build editable purchase plan state from recommended items
        const hasConfidentItems = res.predictions.some((p) => p.confidenceLevel !== 'Insufficient Data');
        setPlanItems(
          res.predictions.map((p) => {
            const qty = p.recommendedPurchaseQty;
            const unitMargin = Math.max(0, p.sellingPrice - p.costPrice);
            return {
              productId: p.productId,
              productName: p.productName,
              category: p.category,
              unit: p.unit,
              currentStock: p.currentStock,
              predictedDemand: p.predictedUnitsNextMonth,
              safetyStock: p.safetyStock,
              recommendedQty: qty,
              plannedQty: qty,
              supplierPrice: p.costPrice,
              lineCost: Math.round(qty * p.costPrice),
              expectedRevenue: Math.round(p.predictedUnitsNextMonth * p.sellingPrice),
              expectedProfit: Math.round(p.predictedUnitsNextMonth * unitMargin),
              selected: qty > 0 && (!hasConfidentItems || p.confidenceLevel !== 'Insufficient Data'),
            };
          })
        );
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to compute demand predictions');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    datasetMode,
    targetMonth,
    config.leadTimeDays,
    config.safetyStockPreference,
    config.minStockLevel,
    config.desiredCoverageDays,
    config.purchaseBudget,
    refreshTrigger,
  ]);

  const categories = useMemo(() => {
    if (!data) return ['ALL'];
    return ['ALL', ...Array.from(new Set(data.predictions.map((p) => p.category)))];
  }, [data]);

  const filteredPredictions = useMemo(() => {
    if (!data) return [];
    return data.predictions.filter((p) => {
      if (demandFilter !== 'ALL' && p.demandLevel !== demandFilter) return false;
      if (categoryFilter !== 'ALL' && p.category !== categoryFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        if (!p.productName.toLowerCase().includes(q) && !p.category.toLowerCase().includes(q) && !p.sku.toLowerCase().includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [data, demandFilter, categoryFilter, search]);

  const selectedProduct = useMemo(() => {
    if (!data || !selectedProductId) return null;
    return data.predictions.find((p) => p.productId === selectedProductId) || null;
  }, [data, selectedProductId]);

  const inspectorChartData = useMemo(() => {
    if (!selectedProduct) return [];
    const hist = selectedProduct.historicalDaily.map((d) => ({
      date: d.date.slice(5),
      actual: d.actual,
    }));
    const fut = selectedProduct.forecastDaily.map((d) => ({
      date: d.date.slice(5),
      predicted: d.predicted,
      band: [d.lower ?? 0, d.upper ?? 0] as [number, number],
    }));
    return [...hist, ...fut];
  }, [selectedProduct]);

  // Budget Totals
  const selectedPlanItems = useMemo(() => planItems.filter((i) => i.selected && i.plannedQty > 0), [planItems]);
  const totalPlanCost = useMemo(() => selectedPlanItems.reduce((a, b) => a + b.lineCost, 0), [selectedPlanItems]);
  const totalPlanExpectedRev = useMemo(() => selectedPlanItems.reduce((a, b) => a + b.expectedRevenue, 0), [selectedPlanItems]);
  const totalPlanExpectedProfit = useMemo(() => selectedPlanItems.reduce((a, b) => a + b.expectedProfit, 0), [selectedPlanItems]);
  const isOverBudget = totalPlanCost > config.purchaseBudget;
  const budgetPct = config.purchaseBudget > 0 ? Math.min(100, (totalPlanCost / config.purchaseBudget) * 100) : 0;

  const updatePlanItem = (productId: string, patch: Partial<PurchasePlanItem>) => {
    setPlanItems((prev) =>
      prev.map((item) => {
        if (item.productId !== productId) return item;
        const next = { ...item, ...patch };
        next.plannedQty = Math.max(0, Math.round(Number(next.plannedQty) || 0));
        next.supplierPrice = Math.max(0, Number(next.supplierPrice) || 0);
        next.lineCost = Math.round(next.plannedQty * next.supplierPrice);
        return next;
      })
    );
  };

  const handleSavePlan = async () => {
    if (selectedPlanItems.length === 0) {
      setPlanMessage('Select at least one product with quantity > 0 before saving.');
      return;
    }
    setSavingPlan(true);
    setPlanMessage(null);
    try {
      const saved = await apiFetch<PurchasePlan>('/api/purchase-planner/plans', {
        method: 'POST',
        body: JSON.stringify({
          datasetMode,
          name: planName || `${formatMonthLabel(targetMonth)} Bulk Plan`,
          targetMonth,
          budget: config.purchaseBudget,
          config,
          items: planItems,
        }),
      });
      setData((prev) => (prev ? { ...prev, savedPlans: [saved, ...prev.savedPlans] } : prev));
      setPlanMessage(`Saved "${saved.name}" (${selectedPlanItems.length} products · ${formatINR(saved.totalCost)}).`);
    } catch (err) {
      setPlanMessage(err instanceof Error ? err.message : 'Unable to save purchase plan');
    } finally {
      setSavingPlan(false);
    }
  };

  const handleExportPlanPDF = () => {
    const rows = selectedPlanItems.map((i) => [
      i.productName,
      i.category,
      `${i.currentStock} ${i.unit}`,
      `${i.predictedDemand}`,
      `${i.safetyStock}`,
      `${i.plannedQty}`,
      formatPdfINR(i.supplierPrice),
      formatPdfINR(i.lineCost),
    ]);
    exportToPDF(
      `RetailIQ_Purchase_Plan_${targetMonth}.pdf`,
      `AI Bulk Purchase Plan — ${formatMonthLabel(targetMonth)}`,
      `Dataset: ${datasetMode === 'demo' ? 'Demo Business Data' : 'Real Business Data'} | Lead Time: ${config.leadTimeDays} days | Safety: ${config.safetyStockPreference.toUpperCase()}`,
      [
        { label: 'Total Purchase Cost', value: formatINR(totalPlanCost) },
        { label: 'Configured Budget', value: formatINR(config.purchaseBudget) },
        { label: 'Expected Sales Revenue', value: formatINR(totalPlanExpectedRev) },
        { label: 'Expected Gross Profit', value: formatINR(totalPlanExpectedProfit) },
      ],
      ['Product Name', 'Category', 'Curr Stock', 'Pred Demand', 'Safety Stock', 'Order Qty', 'Supplier Price', 'Total Cost'],
      rows,
      [
        isOverBudget
          ? `WARNING: Planned cost exceeds budget by ${formatINR(totalPlanCost - config.purchaseBudget)}.`
          : `Within monthly budget. Remaining budget: ${formatINR(config.purchaseBudget - totalPlanCost)}.`,
        'Formula used: Recommended Purchase Qty = max(0, Predicted Demand + Safety Stock - Current Stock - Confirmed Incoming Stock).',
      ]
    );
  };

  const handleExportPlanExcel = () => {
    const rows = selectedPlanItems.map((i) => [
      i.productName,
      i.category,
      i.currentStock,
      i.predictedDemand,
      i.safetyStock,
      i.recommendedQty,
      i.plannedQty,
      i.supplierPrice,
      i.lineCost,
      i.expectedRevenue,
      i.expectedProfit,
    ]);
    exportToExcel(
      `RetailIQ_Purchase_Plan_${targetMonth}.xlsx`,
      'Purchase Plan',
      [
        'Product Name',
        'Category',
        'Current Stock',
        'Predicted Demand',
        'Safety Stock',
        'Recommended Qty',
        'Planned Order Qty',
        'Supplier Price (INR)',
        'Estimated Cost (INR)',
        'Expected Revenue (INR)',
        'Expected Profit (INR)',
      ],
      rows,
      [
        ['RetailIQ AI Purchase Plan', planName],
        ['Target Month', formatMonthLabel(targetMonth)],
        ['Dataset Mode', datasetMode === 'demo' ? 'Demo Data' : 'Real Business Data'],
        ['Monthly Purchase Budget (INR)', config.purchaseBudget],
        ['Total Planned Purchase Cost (INR)', totalPlanCost],
        ['Expected Sales Revenue (INR)', totalPlanExpectedRev],
        ['Expected Gross Profit (INR)', totalPlanExpectedProfit],
      ]
    );
  };

  return (
    <div className="space-y-6">
      {/* Header + Dataset & Target Month Controls */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950">AI Purchase Planner</h1>
          <p className="mt-1 text-sm text-slate-600">
            Identify which products to purchase in bulk for {formatMonthLabel(targetMonth)} and calculate exact restock quantities in INR.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => onDatasetModeChange('demo')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                datasetMode === 'demo' ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              Demo Data
            </button>
            <button
              type="button"
              onClick={() => onDatasetModeChange('real')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                datasetMode === 'real' ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              Real Business Data
            </button>
          </div>

          <select
            aria-label="Target Month"
            value={targetMonth}
            onChange={(e) => setTargetMonth(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
          >
            {monthOptions.map((m) => (
              <option key={m.value} value={m.value}>
                Target: {m.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Procurement & Safety Stock Parameters */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <SlidersHorizontal className="h-4 w-4 text-blue-700" />
          <span>Procurement, Lead Time &amp; Safety Stock Settings</span>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className="block text-xs font-medium text-slate-600">Supplier Delivery Time (Days)</label>
            <input
              type="number"
              min={1}
              max={30}
              value={config.leadTimeDays}
              onChange={(e) => setConfig({ ...config, leadTimeDays: Math.max(1, Number(e.target.value) || 1) })}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">Safety Stock Preference</label>
            <select
              value={config.safetyStockPreference}
              onChange={(e) =>
                setConfig({
                  ...config,
                  safetyStockPreference: e.target.value as PlannerConfig['safetyStockPreference'],
                })
              }
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            >
              <option value="standard">Standard (90% Service)</option>
              <option value="high">High Buffer (95% Service)</option>
              <option value="critical">Critical Staples (99%)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">Minimum Stock Buffer (Units)</label>
            <input
              type="number"
              min={0}
              max={500}
              value={config.minStockLevel}
              onChange={(e) => setConfig({ ...config, minStockLevel: Math.max(0, Number(e.target.value) || 0) })}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">Desired Stock Coverage (Days)</label>
            <input
              type="number"
              min={7}
              max={90}
              value={config.desiredCoverageDays}
              onChange={(e) => setConfig({ ...config, desiredCoverageDays: Math.max(7, Number(e.target.value) || 30) })}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">Monthly Purchase Budget (₹)</label>
            <input
              type="number"
              min={1000}
              step={5000}
              value={config.purchaseBudget}
              onChange={(e) => setConfig({ ...config, purchaseBudget: Math.max(1000, Number(e.target.value) || 1000) })}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-sm tabular-nums"
            />
          </div>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Recommended Purchase Qty = max(0, Predicted Demand + Safety Stock − Current Available Stock − Confirmed Incoming Stock).
        </p>
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>}

      {loading && !data ? (
        <div className="h-80 animate-pulse rounded-xl border border-slate-200 bg-white p-6" />
      ) : data && data.predictions.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
          <PackageCheck className="mx-auto h-10 w-10 text-slate-400" />
          <h2 className="mt-3 font-display text-lg font-semibold text-slate-900">
            No Products Available in {datasetMode === 'real' ? 'Real Business Data' : 'Demo Data'}
          </h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">
            Add products and sales transactions in Real Business Mode, or switch to Demo Data to explore AI demand predictions.
          </p>
        </div>
      ) : data ? (
        <>
          {/* Section C: Top Products to Stock Up Next Month (Top 10 + Visual Chart) */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-col gap-2 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-950">Top Products to Stock Up Next Month</h2>
                <p className="text-xs text-slate-500">
                  Top 10 products predicted to sell in the highest quantities during {formatMonthLabel(targetMonth)}
                </p>
              </div>
              <span className="text-xs font-medium text-blue-700">
                Click any product to inspect historical trend &amp; model metrics
              </span>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="overflow-x-auto lg:col-span-7">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-2 font-medium">Product Name</th>
                      <th className="py-2 px-2 text-right font-medium">Pred. Demand</th>
                      <th className="py-2 px-2 text-right font-medium">Avail. Stock</th>
                      <th className="py-2 px-2 text-right font-medium">Shortage</th>
                      <th className="py-2 px-2 text-right font-medium">Rec. Buy</th>
                      <th className="py-2 px-2 text-right font-medium">Est. Cost</th>
                      <th className="py-2 px-2 text-right font-medium">Exp. Revenue</th>
                      <th className="py-2 pl-2 text-right font-medium">Exp. Profit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {data.top10.map((item) => {
                      const isSelected = item.productId === selectedProductId;
                      return (
                        <tr
                          key={item.productId}
                          onClick={() => setSelectedProductId(item.productId)}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-2.5 pr-2 font-medium text-slate-900">
                            <div className="max-w-[175px] truncate">{item.productName}</div>
                            <div className="text-[11px] text-slate-500">{item.selectedModel} · {item.confidenceLevel}</div>
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono font-semibold text-slate-900">
                            {formatIndianNumber(item.predictedUnitsNextMonth)}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono text-slate-700">
                            {formatIndianNumber(item.currentStock)}
                          </td>
                          <td className={`py-2.5 px-2 text-right font-mono font-medium ${item.expectedShortage > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                            {formatIndianNumber(item.expectedShortage)}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono font-bold text-blue-700">
                            {formatIndianNumber(item.recommendedPurchaseQty)}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono text-slate-800">
                            {formatINR(item.estimatedPurchaseCost, 0)}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono text-slate-800">
                            {formatINR(item.expectedRevenue, 0)}
                          </td>
                          <td className="py-2.5 pl-2 text-right font-mono font-medium text-emerald-700">
                            {formatINR(item.expectedProfit, 0)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-col justify-between lg:col-span-5">
                <p className="text-xs font-medium text-slate-600">Predicted Next-Month Demand vs Current Available Stock</p>
                <div className="mt-2 h-80 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={data.top10.slice(0, 8).map((p) => ({
                        name: p.productName.split('(')[0].trim().slice(0, 16),
                        predicted: p.predictedUnitsNextMonth,
                        stock: p.currentStock,
                        buy: p.recommendedPurchaseQty,
                      }))}
                      margin={{ top: 8, right: 8, left: 0, bottom: 28 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#475569' }} angle={-22} textAnchor="end" interval={0} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="predicted" name="Predicted Demand" fill="#1d4ed8" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="stock" name="Current Stock" fill="#94a3b8" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="buy" name="Recommended Buy" fill="#16a34a" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </div>

          {/* Section G: Interactive Product Recommendation Inspector */}
          {selectedProduct && (
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex flex-col gap-2 border-b border-slate-200 pb-4 md:flex-row md:items-center md:justify-between">
                <div>
                  <p className="text-xs font-medium text-blue-700">
                    Interactive Product Recommendation · {selectedProduct.category} · SKU {selectedProduct.sku}
                  </p>
                  <h2 className="font-display text-lg font-bold text-slate-950">{selectedProduct.productName}</h2>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
                  <span>Model: <strong className="text-slate-900">{selectedProduct.selectedModel}</strong></span>
                  <span>Confidence: <strong className={selectedProduct.confidenceLevel === 'High' ? 'text-emerald-700' : selectedProduct.confidenceLevel === 'Medium' ? 'text-amber-700' : 'text-red-600'}>{selectedProduct.confidenceLevel}</strong></span>
                  <span>Prediction Range: <strong className="font-mono">{selectedProduct.predictionLow}–{selectedProduct.predictionHigh} {selectedProduct.unit}</strong></span>
                </div>
              </div>

              <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50/70 p-4 text-sm font-medium text-slate-900">
                {selectedProduct.recommendationSummary}
              </div>

              <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
                <div className="lg:col-span-7">
                  <p className="text-xs font-medium text-slate-600">
                    Last 30 Days Historical Units vs {formatMonthLabel(targetMonth)} Predicted Daily Demand
                  </p>
                  <div className="mt-2 h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={inspectorChartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#64748b' }} />
                        <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Area type="monotone" dataKey="band" name="Confidence Range" fill="#dbeafe" stroke="none" />
                        <Line type="monotone" dataKey="actual" name="Historical Daily Units" stroke="#0f172a" strokeWidth={2} dot={false} />
                        <Line type="monotone" dataKey="predicted" name="Predicted Daily Units" stroke="#1d4ed8" strokeWidth={2} strokeDasharray="4 4" dot={false} />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="space-y-4 lg:col-span-5">
                  <div className="grid grid-cols-2 gap-3 text-xs tabular-nums">
                    <div className="rounded-lg border border-slate-200 p-3">
                      <span className="text-slate-500">Current Inventory</span>
                      <p className="mt-1 font-mono text-base font-bold text-slate-900">{selectedProduct.currentStock} {selectedProduct.unit}</p>
                      <span className="text-[11px] text-slate-500">Incoming: {selectedProduct.confirmedIncomingStock} {selectedProduct.unit}</span>
                    </div>
                    <div className="rounded-lg border border-slate-200 p-3">
                      <span className="text-slate-500">Recommended Purchase</span>
                      <p className="mt-1 font-mono text-base font-bold text-blue-700">{selectedProduct.recommendedPurchaseQty} {selectedProduct.unit}</p>
                      <span className="text-[11px] text-slate-500">Safety buffer: {selectedProduct.safetyStock} {selectedProduct.unit}</span>
                    </div>
                    <div className="rounded-lg border border-slate-200 p-3">
                      <span className="text-slate-500">Expected Revenue</span>
                      <p className="mt-1 font-mono text-base font-bold text-slate-900">{formatINR(selectedProduct.expectedRevenue, 0)}</p>
                      <span className="text-[11px] text-slate-500">Demand trend: {formatPct(selectedProduct.demandGrowthPct)}</span>
                    </div>
                    <div className="rounded-lg border border-slate-200 p-3">
                      <span className="text-slate-500">Expected Profit</span>
                      <p className="mt-1 font-mono text-base font-bold text-emerald-700">{formatINR(selectedProduct.expectedProfit, 0)}</p>
                      <span className="text-[11px] text-slate-500">Est. Order Cost: {formatINR(selectedProduct.estimatedPurchaseCost, 0)}</span>
                    </div>
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-slate-800">Why this recommendation</p>
                    <ul className="mt-1.5 space-y-1 text-xs text-slate-600">
                      {selectedProduct.trendFactors.map((f) => (
                        <li key={f}>• {f}</li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-slate-800">AI Model Validation Comparison</p>
                    <table className="mt-1.5 w-full text-left text-[11px] tabular-nums">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-1 font-medium">Model</th>
                          <th className="py-1 text-right font-medium">MAE</th>
                          <th className="py-1 text-right font-medium">RMSE</th>
                          <th className="py-1 text-right font-medium">MAPE</th>
                          <th className="py-1 text-right font-medium">Pred.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {selectedProduct.modelComparison.map((m) => (
                          <tr key={m.model} className={m.model === selectedProduct.selectedModel ? 'font-semibold text-blue-700' : 'text-slate-700'}>
                            <td className="py-1">{m.model}{m.model === selectedProduct.selectedModel ? ' (Selected)' : ''}</td>
                            <td className="py-1 text-right font-mono">{m.mae.toFixed(2)}</td>
                            <td className="py-1 text-right font-mono">{m.rmse.toFixed(2)}</td>
                            <td className="py-1 text-right font-mono">{m.mape.toFixed(1)}%</td>
                            <td className="py-1 text-right font-mono">{m.predictedNextMonth}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Section B: Full Next Month Product Demand Prediction Table */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 md:flex-row md:items-center md:justify-between">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-950">Next Month Product Demand Prediction</h2>
                <p className="text-xs text-slate-500">
                  Every SKU evaluated across last 30 days, 90 days, seasonal patterns, and inventory availability
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search SKU or product..."
                    className="rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  {categories.map((c) => (
                    <option key={c} value={c}>{c === 'ALL' ? 'All Categories' : c}</option>
                  ))}
                </select>
                <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                  {(['ALL', 'High Demand', 'Medium Demand', 'Low Demand'] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setDemandFilter(lvl)}
                      className={`rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
                        demandFilter === lvl ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      {lvl === 'ALL' ? 'All' : lvl}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3 font-medium">Product</th>
                    <th className="py-2 px-2 font-medium">Category</th>
                    <th className="py-2 px-2 text-right font-medium">Curr. Stock</th>
                    <th className="py-2 px-2 text-right font-medium">Last Month</th>
                    <th className="py-2 px-2 text-right font-medium">Last 90d</th>
                    <th className="py-2 px-2 text-right font-medium">Pred. Next Mo.</th>
                    <th className="py-2 px-2 text-right font-medium">Growth %</th>
                    <th className="py-2 px-2 text-right font-medium">Exp. Revenue</th>
                    <th className="py-2 px-2 text-right font-medium">Exp. Profit</th>
                    <th className="py-2 px-2 text-right font-medium">Rec. Purchase</th>
                    <th className="py-2 pl-2 font-medium">Demand Level</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {filteredPredictions.map((p) => {
                    const lowData = p.confidenceLevel === 'Insufficient Data' || p.confidenceLevel === 'Low';
                    return (
                      <tr
                        key={p.productId}
                        onClick={() => setSelectedProductId(p.productId)}
                        className={`cursor-pointer ${
                          p.productId === selectedProductId ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-slate-900">{p.productName}</div>
                          <div className="text-[11px] text-slate-500">
                            {p.selectedModel} · Range {p.predictionLow}–{p.predictionHigh}
                            {lowData && <span className="text-amber-700"> · {p.confidenceLevel}</span>}
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-slate-600">{p.category}</td>
                        <td className="py-2.5 px-2 text-right font-mono text-slate-700">{p.currentStock}</td>
                        <td className="py-2.5 px-2 text-right font-mono text-slate-700">{p.unitsSoldLastMonth}</td>
                        <td className="py-2.5 px-2 text-right font-mono text-slate-700">{p.unitsSoldLast90Days}</td>
                        <td className="py-2.5 px-2 text-right font-mono font-semibold text-slate-950">
                          {p.predictedUnitsNextMonth}
                        </td>
                        <td className={`py-2.5 px-2 text-right font-mono font-medium ${p.demandGrowthPct >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                          {formatPct(p.demandGrowthPct)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-slate-800">{formatINR(p.expectedRevenue, 0)}</td>
                        <td className="py-2.5 px-2 text-right font-mono text-emerald-700">{formatINR(p.expectedProfit, 0)}</td>
                        <td className="py-2.5 px-2 text-right font-mono font-bold text-blue-700">{p.recommendedPurchaseQty}</td>
                        <td className="py-2.5 pl-2">
                          <span
                            className={`inline-block rounded px-2 py-0.5 text-[11px] font-semibold ${
                              p.demandLevel === 'High Demand'
                                ? 'bg-emerald-50 text-emerald-800'
                                : p.demandLevel === 'Medium Demand'
                                  ? 'bg-amber-50 text-amber-800'
                                  : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {p.demandLevel}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section F: Purchase Planning & Budget Builder */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-950">Purchase Planning &amp; Budget Approval</h2>
                <p className="text-xs text-slate-500">
                  Select products, adjust bulk order quantities and supplier prices, verify against monthly budget, and export for your suppliers. RetailIQ prepares plans only and never places automatic orders.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={planName}
                  onChange={(e) => setPlanName(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-900"
                  placeholder="Purchase plan name"
                />
                <button
                  type="button"
                  onClick={handleSavePlan}
                  disabled={savingPlan}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingPlan ? 'Saving...' : 'Save Plan'}
                </button>
                <button
                  type="button"
                  onClick={handleExportPlanPDF}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export PDF
                </button>
                <button
                  type="button"
                  onClick={handleExportPlanExcel}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  Export Excel
                </button>
              </div>
            </div>

            {/* Budget Summary & Warning */}
            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="text-xs text-slate-500">Selected Products</p>
                <p className="mt-1 font-mono text-lg font-bold text-slate-900">{selectedPlanItems.length} SKUs</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="text-xs text-slate-500">Total Estimated Cost</p>
                <p className={`mt-1 font-mono text-lg font-bold tabular-nums ${isOverBudget ? 'text-red-600' : 'text-slate-900'}`}>
                  {formatINR(totalPlanCost, 0)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="text-xs text-slate-500">Monthly Budget</p>
                <p className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">{formatINR(config.purchaseBudget, 0)}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="text-xs text-slate-500">Expected Gross Profit</p>
                <p className="mt-1 font-mono text-lg font-bold text-emerald-700 tabular-nums">{formatINR(totalPlanExpectedProfit, 0)}</p>
              </div>
            </div>

            <div className="mt-3">
              <div className="flex items-center justify-between text-xs tabular-nums">
                <span className="font-medium text-slate-600">Budget Utilization</span>
                <span className={`font-mono font-semibold ${isOverBudget ? 'text-red-600' : 'text-slate-700'}`}>
                  {formatINR(totalPlanCost, 0)} / {formatINR(config.purchaseBudget, 0)}
                </span>
              </div>
              <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full transition-all ${isOverBudget ? 'bg-red-600' : 'bg-blue-700'}`}
                  style={{ width: `${budgetPct}%` }}
                />
              </div>
            </div>

            {isOverBudget && (
              <div className="mt-3 flex items-center gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-800">
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
                <span>
                  Over-Budget Warning: Planned bulk purchases exceed your monthly budget of {formatINR(config.purchaseBudget, 0)} by{' '}
                  <strong>{formatINR(totalPlanCost - config.purchaseBudget, 0)}</strong>. Reduce quantities or deselect lower-priority items.
                </span>
              </div>
            )}

            {planMessage && (
              <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                <span>{planMessage}</span>
              </div>
            )}

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-2 font-medium">Include</th>
                    <th className="py-2 px-2 font-medium">Product</th>
                    <th className="py-2 px-2 text-right font-medium">Stock</th>
                    <th className="py-2 px-2 text-right font-medium">AI Rec. Qty</th>
                    <th className="py-2 px-2 text-right font-medium">Order Qty</th>
                    <th className="py-2 px-2 text-right font-medium">Supplier Price (₹)</th>
                    <th className="py-2 pl-2 text-right font-medium">Line Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {planItems.map((item) => (
                    <tr key={item.productId} className={item.selected ? 'bg-white' : 'bg-slate-50/50 opacity-70'}>
                      <td className="py-2 pr-2">
                        <input
                          type="checkbox"
                          checked={item.selected}
                          onChange={(e) => updatePlanItem(item.productId, { selected: e.target.checked })}
                          className="h-4 w-4 rounded border-slate-300 text-blue-700"
                        />
                      </td>
                      <td className="py-2 px-2">
                        <div className="font-medium text-slate-900">{item.productName}</div>
                        <div className="text-[11px] text-slate-500">{item.category} · Pred. {item.predictedDemand} {item.unit}</div>
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-slate-600">{item.currentStock}</td>
                      <td className="py-2 px-2 text-right font-mono text-slate-600">{item.recommendedQty}</td>
                      <td className="py-2 px-2 text-right">
                        <input
                          type="number"
                          min={0}
                          value={item.plannedQty}
                          onChange={(e) => updatePlanItem(item.productId, { plannedQty: Number(e.target.value), selected: true })}
                          className="w-20 rounded border border-slate-300 px-2 py-1 text-right font-mono text-xs"
                        />
                      </td>
                      <td className="py-2 px-2 text-right">
                        <input
                          type="number"
                          min={0}
                          step={1}
                          value={item.supplierPrice}
                          onChange={(e) => updatePlanItem(item.productId, { supplierPrice: Number(e.target.value) })}
                          className="w-24 rounded border border-slate-300 px-2 py-1 text-right font-mono text-xs"
                        />
                      </td>
                      <td className="py-2 pl-2 text-right font-mono font-semibold text-slate-900">
                        {formatINR(item.lineCost, 0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Saved Purchase Plans */}
            {data.savedPlans.length > 0 && (
              <div className="mt-6 border-t border-slate-200 pt-5">
                <h3 className="font-display text-sm font-semibold text-slate-900">Saved Purchase Plans</h3>
                <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
                  {data.savedPlans.map((pl) => (
                    <div key={pl.id} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
                      <div className="flex items-center justify-between font-semibold text-slate-900">
                        <span className="truncate">{pl.name}</span>
                        <TrendingUp className="h-3.5 w-3.5 text-blue-700 shrink-0" />
                      </div>
                      <p className="mt-1 text-slate-500">
                        Target: {formatMonthLabel(pl.targetMonth)} · {pl.items.length} products
                      </p>
                      <div className="mt-2 flex items-center justify-between font-mono tabular-nums">
                        <span className="text-slate-700">Cost: {formatINR(pl.totalCost, 0)}</span>
                        <span className="text-emerald-700">Profit: {formatINR(pl.expectedProfit, 0)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
};
