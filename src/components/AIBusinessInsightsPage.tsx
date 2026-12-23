import React, { useState } from 'react';
import * as XLSX from 'xlsx';
import { CheckCircle2, Database, Download, FileSearch, FileUp, Sparkles, TrendingUp } from 'lucide-react';
import type { DatasetMode } from '../types/retailiq';
import { apiFetch } from '../services/api';
import { formatINR, formatIndianNumber, parseFlexibleDate, parseFlexibleNumber } from '../utils/format';
import { exportToPDF, formatPdfINR } from '../utils/exportHelpers';

interface AIBusinessInsightsPageProps {
  onDataChanged?: () => void;
  onDatasetModeChange?: (mode: DatasetMode) => void;
  onNavigate?: (page: string) => void;
}

interface ImportableSaleRow {
  transactionId?: string;
  date: string;
  productName: string;
  category: string;
  quantity: number;
  sellingPrice: number;
  costPrice: number;
  discount: number;
  paymentMethod?: string;
}

interface AnalyzedReport {
  fileName: string;
  rowCount: number;
  detectedColumns: Record<string, string>;
  totalRevenue: number;
  totalCost: number;
  grossProfit: number;
  profitMarginPct: number;
  totalUnits: number;
  topProducts: Array<{ name: string; category: string; units: number; revenue: number; profit: number }>;
  lowProducts: Array<{ name: string; category: string; units: number; revenue: number; profit: number }>;
  categoryStats: Array<{ category: string; revenue: number; profit: number; marginPct: number }>;
  unusualDays: Array<{ date: string; revenue: number; note: string }>;
  recommendations: string[];
  extractionNote?: string;
  previewRows: Array<{ date: string; product: string; category: string; quantity: number; revenue: number; cost: number }>;
  importableRows: ImportableSaleRow[];
}

export const AIBusinessInsightsPage: React.FC<AIBusinessInsightsPageProps> = ({
  onDataChanged,
  onDatasetModeChange,
  onNavigate,
}) => {
  const [analysis, setAnalysis] = useState<AnalyzedReport | null>(null);
  const [aiNarrative, setAiNarrative] = useState<string | null>(null);
  const [loadingAi, setLoadingAi] = useState(false);
  const [parsingFile, setParsingFile] = useState(false);
  const [savingToReal, setSavingToReal] = useState(false);
  const [savedRealNotice, setSavedRealNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fileToBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsDataURL(file);
    });

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setAiNarrative(null);
    setSavedRealNotice(null);
    setParsingFile(true);

    try {
      let rawRows: Array<Record<string, unknown>> = [];
      let extractionNote = '';

      if (file.name.toLowerCase().endsWith('.pdf')) {
        const base64Data = await fileToBase64(file);
        const parsed = await apiFetch<{
          rows: Array<{
            date: string;
            productName: string;
            category: string;
            quantity: number;
            sellingPrice: number;
            costPrice: number;
            revenue: number;
          }>;
          pageCount: number;
          extractionMethod: 'selectable_table' | 'gemini_ocr';
          warnings: string[];
        }>('/api/sales/parse-pdf', {
          method: 'POST',
          body: JSON.stringify({ base64Data }),
        });
        if (!parsed.rows || parsed.rows.length === 0) {
          setError('No structured sales rows could be extracted from this PDF.');
          return;
        }
        extractionNote =
          parsed.extractionMethod === 'gemini_ocr'
            ? `Extracted via OCR fallback across ${parsed.pageCount} page(s).`
            : `Extracted selectable table across ${parsed.pageCount} page(s).`;
        if (parsed.warnings?.length) {
          extractionNote += ` ${parsed.warnings.join(' ')}`;
        }
        rawRows = parsed.rows.map((r) => ({
          Date: r.date,
          Product: r.productName,
          Category: r.category,
          Quantity: r.quantity,
          'Selling Price': r.sellingPrice,
          'Cost Price': r.costPrice,
          Revenue: r.revenue,
        }));
      } else {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array', cellDates: true });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
      }

      if (rawRows.length === 0) {
        setError('The uploaded file has no data rows.');
        return;
      }

      const keys = Object.keys(rawRows[0] || {});
      const findCol = (aliases: string[]) => {
        const exact = keys.find((k) => aliases.includes(k.trim().toLowerCase().replace(/[:_]/g, ' ').replace(/\s+/g, ' ')));
        if (exact) return exact;
        return keys.find((k) => {
          const norm = k.trim().toLowerCase().replace(/[:_]/g, ' ').replace(/\s+/g, ' ');
          return aliases.some((a) => norm.includes(a) && norm.length <= a.length + 10);
        });
      };

      const dateCol = findCol(['date', 'transaction date', 'order date', 'sale date', 'bill date', 'sale_date']);
      const prodCol = findCol(['product', 'product name', 'productname', 'item', 'item name', 'particulars', 'description']);
      const catCol = findCol(['category', 'department', 'dept', 'group']);
      const qtyCol = findCol(['quantity', 'qty', 'units', 'units sold', 'nos', 'pcs']);
      const priceCol = findCol(['price', 'unit price', 'selling price', 'sellingprice', 'rate', 'mrp']);
      const revCol = findCol(['revenue', 'total', 'sales amount', 'amount', 'total amount', 'net amount', 'line total', 'gross']);
      const costCol = findCol(['cost', 'purchase price', 'cost price', 'costprice', 'unit cost', 'cogs', 'total cost']);
      const discCol = findCol(['discount', 'disc', 'rebate']);

      if (!prodCol || (!revCol && !priceCol)) {
        setError('Required columns (Product Name and Revenue or Selling Price) could not be detected. Please verify column headers.');
        return;
      }

      let totalRevenue = 0;
      let totalCost = 0;
      let totalUnits = 0;

      const txnCol = findCol(['transaction id', 'transactionid', 'invoice', 'invoice no', 'bill no', 'order id']);
      const pmCol = findCol(['payment method', 'payment', 'payment mode', 'mode']);

      const prodMap = new Map<string, { name: string; category: string; units: number; revenue: number; profit: number }>();
      const catMap = new Map<string, { category: string; revenue: number; profit: number }>();
      const dayMap = new Map<string, number>();
      const previewRows: AnalyzedReport['previewRows'] = [];
      const importableRows: ImportableSaleRow[] = [];
      const costIsTotal = Boolean(costCol && /cogs|total cost/i.test(costCol));

      for (const r of rawRows) {
        const product = String(r[prodCol] || '').trim();
        if (!product) continue;
        const category = catCol ? String(r[catCol] || 'General').trim() || 'General' : 'General';
        const date = dateCol ? parseFlexibleDate(r[dateCol], 'Undated') : 'Undated';
        const qVal = qtyCol ? parseFlexibleNumber(r[qtyCol]) : NaN;
        const quantity = Number.isFinite(qVal) && qVal > 0 ? qVal : 1;
        const pVal = priceCol ? parseFlexibleNumber(r[priceCol]) : NaN;
        const unitPrice = Number.isFinite(pVal) && pVal > 0 ? pVal : 0;
        const dVal = discCol ? parseFlexibleNumber(r[discCol]) : NaN;
        const discount = Number.isFinite(dVal) && dVal >= 0 ? dVal : 0;
        const rVal = revCol ? parseFlexibleNumber(r[revCol]) : NaN;
        const revenue =
          Number.isFinite(rVal) && rVal > 0
            ? rVal
            : Math.max(0, quantity * unitPrice - discount);
        const rawCost = costCol ? parseFlexibleNumber(r[costCol]) : NaN;
        const cost = Number.isFinite(rawCost) && rawCost >= 0
          ? (costIsTotal ? rawCost : rawCost * quantity)
          : revenue * 0.75;
        const profit = revenue - cost;

        totalRevenue += revenue;
        totalCost += cost;
        totalUnits += quantity;

        const pEx = prodMap.get(product) ?? { name: product, category, units: 0, revenue: 0, profit: 0 };
        pEx.units += quantity;
        pEx.revenue += revenue;
        pEx.profit += profit;
        prodMap.set(product, pEx);

        const cEx = catMap.get(category) ?? { category, revenue: 0, profit: 0 };
        cEx.revenue += revenue;
        cEx.profit += profit;
        catMap.set(category, cEx);

        dayMap.set(date, (dayMap.get(date) ?? 0) + revenue);

        if (previewRows.length < 15) {
          previewRows.push({ date, product, category, quantity, revenue, cost });
        }

        const effectiveSellPrice = unitPrice > 0 ? unitPrice : (revenue + discount) / Math.max(1, quantity);
        if (effectiveSellPrice > 0) {
          importableRows.push({
            transactionId: txnCol ? String(r[txnCol] || '').trim() || undefined : undefined,
            date,
            productName: product,
            category,
            quantity,
            sellingPrice: Number(effectiveSellPrice.toFixed(2)),
            costPrice: Number((cost / Math.max(1, quantity)).toFixed(2)),
            discount,
            paymentMethod: pmCol ? String(r[pmCol] || 'UPI').trim() || 'UPI' : 'UPI',
          });
        }
      }

      const sortedProds = Array.from(prodMap.values()).sort((a, b) => b.revenue - a.revenue);
      const sortedCats = Array.from(catMap.values())
        .map((c) => ({ ...c, marginPct: c.revenue > 0 ? (c.profit / c.revenue) * 100 : 0 }))
        .sort((a, b) => b.revenue - a.revenue);

      const dayVals = Array.from(dayMap.entries()).map(([date, revenue]) => ({ date, revenue }));
      const avgDay = dayVals.reduce((a, b) => a + b.revenue, 0) / Math.max(1, dayVals.length);
      const unusualDays = dayVals
        .filter((d) => d.revenue > avgDay * 1.45 || (avgDay > 0 && d.revenue < avgDay * 0.55))
        .slice(0, 5)
        .map((d) => ({
          date: d.date,
          revenue: d.revenue,
          note: d.revenue > avgDay ? 'Spike above daily average (+45%)' : 'Sharp dip below daily average',
        }));

      const grossProfit = totalRevenue - totalCost;
      const profitMarginPct = totalRevenue > 0 ? (grossProfit / totalRevenue) * 100 : 0;

      const topCat = sortedCats[0];
      const topProd = sortedProds[0];
      const lowProd = sortedProds[sortedProds.length - 1];
      const unprofitableCats = sortedCats.filter((c) => c.profit < 0);

      const recommendations: string[] = [];
      if (topCat) {
        recommendations.push(
          `${topCat.category} is your highest-revenue category generating ${formatINR(topCat.revenue, 0)} (${topCat.marginPct.toFixed(1)}% margin).`
        );
      }
      if (topProd) {
        recommendations.push(
          `${topProd.name} led store revenue at ${formatINR(topProd.revenue, 0)} across ${formatIndianNumber(topProd.units)} units — prioritize bulk stock replenishment.`
        );
      }
      if (lowProd && sortedProds.length > 1) {
        recommendations.push(
          `${lowProd.name} generated the lowest revenue (${formatINR(lowProd.revenue, 0)}). Review pricing, shelf placement, or bundle promotions.`
        );
      }
      if (unprofitableCats.length > 0) {
        recommendations.push(
          `Negative profit detected in ${unprofitableCats.map((c) => c.category).join(', ')}. Audit supplier costs and excessive discounting.`
        );
      }

      setAnalysis({
        fileName: file.name,
        rowCount: rawRows.length,
        detectedColumns: {
          Date: dateCol || 'Defaulted',
          Product: prodCol,
          Category: catCol || 'Defaulted',
          Quantity: qtyCol || 'Defaulted (1)',
          Revenue: revCol || priceCol || '',
          Cost: costCol || 'Estimated from margin',
        },
        totalRevenue,
        totalCost,
        grossProfit,
        profitMarginPct,
        totalUnits,
        topProducts: sortedProds.slice(0, 6),
        lowProducts: [...sortedProds].reverse().slice(0, 5),
        categoryStats: sortedCats,
        unusualDays,
        recommendations,
        extractionNote,
        previewRows,
        importableRows,
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to process file. Please upload a valid CSV, Excel (.xlsx), or PDF sales report.'
      );
    } finally {
      setParsingFile(false);
      e.target.value = '';
    }
  };

  const handleGenerateAINarrative = async () => {
    if (!analysis) return;
    setLoadingAi(true);
    setError(null);
    try {
      const res = await apiFetch<{ narrative: string }>('/api/ai/insights', {
        method: 'POST',
        body: JSON.stringify({
          summary: {
            totalRevenueInr: Math.round(analysis.totalRevenue),
            grossProfitInr: Math.round(analysis.grossProfit),
            marginPct: Number(analysis.profitMarginPct.toFixed(1)),
            topCategories: analysis.categoryStats.slice(0, 4),
            topProducts: analysis.topProducts.slice(0, 4),
            lowestProducts: analysis.lowProducts.slice(0, 3),
          },
        }),
      });
      setAiNarrative(res.narrative);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate AI narrative summary');
    } finally {
      setLoadingAi(false);
    }
  };

  const handleDownloadPDF = () => {
    if (!analysis) return;
    exportToPDF(
      `RetailIQ_Analysis_${analysis.fileName}.pdf`,
      'AI Sales Report Analysis',
      `Source File: ${analysis.fileName} (${analysis.rowCount} rows analyzed)`,
      [
        { label: 'Total Revenue', value: formatINR(analysis.totalRevenue, 0) },
        { label: 'Total Cost', value: formatINR(analysis.totalCost, 0) },
        { label: 'Gross Profit', value: formatINR(analysis.grossProfit, 0) },
        { label: 'Profit Margin', value: `${analysis.profitMarginPct.toFixed(1)}%` },
      ],
      ['Product', 'Category', 'Units', 'Revenue', 'Profit'],
      analysis.topProducts.map((p) => [p.name, p.category, p.units, formatPdfINR(p.revenue), formatPdfINR(p.profit)]),
      analysis.recommendations
    );
  };

  const handleSaveToRealData = async () => {
    if (!analysis || analysis.importableRows.length === 0 || savingToReal) return;
    setSavingToReal(true);
    setError(null);
    setSavedRealNotice(null);
    try {
      const res = await apiFetch<{ inserted: number; skipped: number }>('/api/sales/import', {
        method: 'POST',
        body: JSON.stringify({
          datasetMode: 'real',
          rows: analysis.importableRows,
        }),
      });
      setSavedRealNotice(
        `Saved ${res.inserted} transaction(s) to Real Business Data${res.skipped > 0 ? ` (${res.skipped} duplicate/skipped)` : ''}. AI Sales Forecasting and Purchase Planner are now updated.`
      );
      onDatasetModeChange?.('real');
      onDataChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save report rows into Real Business Data');
    } finally {
      setSavingToReal(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950">AI Business Insights</h1>
          <p className="mt-1 text-sm text-slate-600">
            Upload any CSV, Excel, or text-based PDF sales report to inspect product performance, profit margins, and data-grounded recommendations.
          </p>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-800">
          <FileUp className="h-4 w-4" />
          {parsingFile ? 'Extracting Report...' : 'Upload Sales Report (CSV / Excel / PDF)'}
          <input type="file" accept=".csv,.xlsx,.xls,.pdf" onChange={handleFile} className="hidden" disabled={parsingFile} />
        </label>
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs font-medium text-red-700">{error}</div>}

      {!analysis ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <FileSearch className="mx-auto h-10 w-10 text-slate-400" />
          <h2 className="mt-4 font-display text-lg font-semibold text-slate-900">Upload a Sales File to Analyze</h2>
          <p className="mx-auto mt-2 max-w-lg text-sm text-slate-600">
            Automatically detects common column aliases such as Date / Order Date, Product / Item, Quantity / Units, Selling Price / Revenue, and Cost Price.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <span className="text-xs text-slate-500">Analyzed Revenue</span>
              <p className="mt-1.5 font-mono text-xl font-bold text-slate-950 tabular-nums">{formatINR(analysis.totalRevenue, 0)}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <span className="text-xs text-slate-500">Gross Profit</span>
              <p className={`mt-1.5 font-mono text-xl font-bold tabular-nums ${analysis.grossProfit >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                {formatINR(analysis.grossProfit, 0)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <span className="text-xs text-slate-500">Profit Margin</span>
              <p className="mt-1.5 font-mono text-xl font-bold text-slate-950 tabular-nums">{analysis.profitMarginPct.toFixed(1)}%</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <span className="text-xs text-slate-500">Rows &amp; Units Processed</span>
              <p className="mt-1.5 font-mono text-xl font-bold text-slate-950 tabular-nums">
                {formatIndianNumber(analysis.rowCount)} rows · {formatIndianNumber(analysis.totalUnits)} units
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <h2 className="font-display text-base font-bold text-slate-950">Data-Grounded Business Recommendations</h2>
                <p className="text-xs text-slate-500">Computed from {analysis.fileName}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {analysis.importableRows.length > 0 && (
                  <button
                    type="button"
                    onClick={handleSaveToRealData}
                    disabled={savingToReal}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                  >
                    <Database className="h-3.5 w-3.5" />
                    {savingToReal ? 'Saving...' : `Save to Real Business Data (${analysis.importableRows.length})`}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleGenerateAINarrative}
                  disabled={loadingAi}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {loadingAi ? 'Analyzing...' : 'Generate Executive Summary'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPDF}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download PDF Analysis
                </button>
              </div>
            </div>

            {savedRealNotice && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                <div className="flex items-center gap-2 font-medium">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                  <span>{savedRealNotice}</span>
                </div>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => {
                      onDatasetModeChange?.('real');
                      onNavigate('forecasting');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    <TrendingUp className="h-3.5 w-3.5" />
                    Open AI Sales Forecasting
                  </button>
                )}
              </div>
            )}

            <ul className="mt-4 space-y-2 text-sm text-slate-700">
              {analysis.recommendations.map((r) => (
                <li key={r}>• {r}</li>
              ))}
            </ul>

            {aiNarrative && (
              <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50/50 p-4 text-xs leading-relaxed text-slate-800 whitespace-pre-line">
                {aiNarrative}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="font-display text-sm font-bold text-slate-950">Top-Performing Products</h3>
              <table className="mt-3 w-full text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-1.5 font-medium">Product</th>
                    <th className="py-1.5 text-right font-medium">Units</th>
                    <th className="py-1.5 text-right font-medium">Revenue</th>
                    <th className="py-1.5 text-right font-medium">Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analysis.topProducts.map((p) => (
                    <tr key={p.name}>
                      <td className="py-2 font-medium text-slate-900">{p.name}</td>
                      <td className="py-2 text-right font-mono">{formatIndianNumber(p.units)}</td>
                      <td className="py-2 text-right font-mono">{formatINR(p.revenue, 0)}</td>
                      <td className="py-2 text-right font-mono text-emerald-700">{formatINR(p.profit, 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="font-display text-sm font-bold text-slate-950">Category Profitability &amp; Anomalies</h3>
              <table className="mt-3 w-full text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-1.5 font-medium">Category</th>
                    <th className="py-1.5 text-right font-medium">Revenue</th>
                    <th className="py-1.5 text-right font-medium">Profit</th>
                    <th className="py-1.5 text-right font-medium">Margin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analysis.categoryStats.map((c) => (
                    <tr key={c.category}>
                      <td className="py-2 font-medium text-slate-900">{c.category}</td>
                      <td className="py-2 text-right font-mono">{formatINR(c.revenue, 0)}</td>
                      <td className={`py-2 text-right font-mono ${c.profit >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>{formatINR(c.profit, 0)}</td>
                      <td className="py-2 text-right font-mono">{c.marginPct.toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {analysis.unusualDays.length > 0 && (
                <div className="mt-4 border-t border-slate-100 pt-3">
                  <p className="text-xs font-semibold text-slate-700">Unusual Daily Sales Patterns</p>
                  <ul className="mt-1.5 space-y-1 text-xs text-slate-600">
                    {analysis.unusualDays.map((u) => (
                      <li key={u.date}>
                        <span className="font-mono">{u.date}</span>: {formatINR(u.revenue, 0)} — {u.note}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-slate-950">Extracted Data Preview (First {analysis.previewRows.length} Rows)</h3>
              {analysis.extractionNote && <span className="text-xs text-slate-500">{analysis.extractionNote}</span>}
            </div>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-1.5 font-medium">Date</th>
                    <th className="py-1.5 font-medium">Product</th>
                    <th className="py-1.5 font-medium">Category</th>
                    <th className="py-1.5 text-right font-medium">Qty</th>
                    <th className="py-1.5 text-right font-medium">Revenue</th>
                    <th className="py-1.5 text-right font-medium">Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analysis.previewRows.map((row, i) => (
                    <tr key={i}>
                      <td className="py-1.5 font-mono text-slate-600">{row.date}</td>
                      <td className="py-1.5 font-medium text-slate-900">{row.product}</td>
                      <td className="py-1.5 text-slate-600">{row.category}</td>
                      <td className="py-1.5 text-right font-mono">{row.quantity}</td>
                      <td className="py-1.5 text-right font-mono">{formatINR(row.revenue, 0)}</td>
                      <td className="py-1.5 text-right font-mono text-slate-500">{formatINR(row.cost, 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
