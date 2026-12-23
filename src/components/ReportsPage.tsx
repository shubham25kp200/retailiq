import React, { useState } from 'react';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import type { DashboardAnalyticsResponse, DatasetMode, Product } from '../types/retailiq';
import { apiFetch } from '../services/api';
import { formatINR } from '../utils/format';
import { exportToCSV, exportToExcel, exportToPDF, formatPdfINR } from '../utils/exportHelpers';

interface ReportsPageProps {
  datasetMode: DatasetMode;
}

const REPORT_TYPES = [
  { id: 'daily', label: 'Daily Sales Report', preset: 'today', desc: 'Transactions, revenue, and payment methods for today.' },
  { id: 'weekly', label: 'Weekly Sales Report', preset: 'last7', desc: '7-day daily trend, top SKUs, and net profit summary.' },
  { id: 'monthly', label: 'Monthly Sales Report', preset: 'last30', desc: '30-day store performance, category share, and AOV.' },
  { id: 'yearly', label: 'Yearly Sales Report', preset: 'thisYear', desc: 'Year-to-date revenue, expenses, and monthly comparison.' },
  { id: 'product', label: 'Product Performance Report', preset: 'last90', desc: '90-day SKU-level units sold, revenue, and gross profit.' },
  { id: 'category', label: 'Category Performance Report', preset: 'last90', desc: 'Department-level revenue, profit, and share %.' },
  { id: 'pnl', label: 'Profit & Loss Statement', preset: 'last30', desc: 'Revenue, COGS, gross profit, operating overhead, and net profit.' },
  { id: 'inventory', label: 'Inventory Valuation Report', preset: 'last30', desc: 'Current stock on hand, cost valuation, and low-stock SKUs.' },
  { id: 'forecast', label: 'AI Sales Forecasting Report', preset: 'last90', desc: 'Next 30-day Prophet, XGBoost, and Random Forest outlook.' },
  { id: 'complete', label: 'Complete Business Analysis', preset: 'last90', desc: 'Comprehensive 90-day executive summary with AI insights.' },
] as const;

export const ReportsPage: React.FC<ReportsPageProps> = ({ datasetMode }) => {
  const [selectedType, setSelectedType] = useState<string>('complete');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleExport = async (format: 'pdf' | 'excel' | 'csv') => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const def = REPORT_TYPES.find((r) => r.id === selectedType) || REPORT_TYPES[0];
      const dash = await apiFetch<DashboardAnalyticsResponse>(
        `/api/analytics/dashboard?datasetMode=${datasetMode}&preset=${def.preset}`
      );
      const inv = await apiFetch<{ products: Product[] }>(`/api/products?datasetMode=${datasetMode}`);

      let headers: string[] = [];
      let rows: Array<Array<string | number>> = [];
      let pdfRows: Array<Array<string | number>> = [];

      if (def.id === 'inventory') {
        headers = ['SKU', 'Product Name', 'Category', 'Available Stock', 'Cost Price (INR)', 'Selling Price (INR)', 'Stock Value (INR)'];
        rows = inv.products.map((p) => [p.sku, p.name, p.category, p.stock, p.costPrice, p.sellingPrice, p.stock * p.costPrice]);
        pdfRows = inv.products.map((p) => [
          p.sku,
          p.name,
          p.category,
          p.stock,
          formatPdfINR(p.costPrice),
          formatPdfINR(p.sellingPrice),
          formatPdfINR(p.stock * p.costPrice),
        ]);
      } else if (def.id === 'category') {
        headers = ['Category', 'Units Sold', 'Revenue (INR)', 'Gross Profit (INR)', 'Revenue Share %'];
        rows = dash.categoryBreakdown.map((c) => [c.category, c.units, c.revenue, c.profit, Number(c.sharePct.toFixed(1))]);
        pdfRows = dash.categoryBreakdown.map((c) => [
          c.category,
          c.units,
          formatPdfINR(c.revenue),
          formatPdfINR(c.profit),
          `${c.sharePct.toFixed(1)}%`,
        ]);
      } else if (def.id === 'pnl' || def.id === 'daily' || def.id === 'weekly' || def.id === 'monthly' || def.id === 'yearly') {
        headers = ['Date', 'Orders', 'Units Sold', 'Revenue (INR)', 'Total Expenses (INR)', 'Net Profit (INR)'];
        rows = dash.dailySeries.map((d) => [d.date, d.orders, d.units, d.revenue, d.expenses, d.netProfit]);
        pdfRows = dash.dailySeries.slice(-31).map((d) => [
          d.date,
          d.orders,
          d.units,
          formatPdfINR(d.revenue),
          formatPdfINR(d.expenses),
          formatPdfINR(d.netProfit),
        ]);
      } else {
        headers = ['Product Name', 'Category', 'Units Sold', 'Revenue (INR)', 'Gross Profit (INR)', 'Margin %'];
        rows = dash.topProducts.map((p) => [p.name, p.category, p.units, p.revenue, p.grossProfit, Number(p.marginPct.toFixed(1))]);
        pdfRows = dash.topProducts.map((p) => [
          p.name,
          p.category,
          p.units,
          formatPdfINR(p.revenue),
          formatPdfINR(p.grossProfit),
          `${p.marginPct.toFixed(1)}%`,
        ]);
      }

      const fileSlug = `RetailIQ_${def.id}_${datasetMode}`;
      if (format === 'csv') {
        exportToCSV(`${fileSlug}.csv`, headers, rows);
      } else if (format === 'excel') {
        exportToExcel(`${fileSlug}.xlsx`, def.label, headers, rows, [
          ['Report', def.label],
          ['Dataset', datasetMode === 'demo' ? 'Demo Business Data' : 'Real Business Data'],
          ['Period', `${dash.range.startDate} to ${dash.range.endDate}`],
          ['Total Revenue (INR)', dash.kpis.totalRevenue],
          ['Gross Profit (INR)', dash.kpis.totalProfit],
          ['Net Profit (INR)', dash.kpis.netProfit],
        ]);
      } else {
        exportToPDF(
          `${fileSlug}.pdf`,
          def.label,
          `Dataset: ${datasetMode === 'demo' ? 'Demo Business Data' : 'Real Business Data'} | Period: ${dash.range.startDate} to ${dash.range.endDate}`,
          [
            { label: 'Total Revenue', value: formatINR(dash.kpis.totalRevenue, 0) },
            { label: 'Gross Profit', value: formatINR(dash.kpis.totalProfit, 0) },
            { label: 'Total Expenses', value: formatINR(dash.kpis.totalExpenses, 0) },
            { label: 'Net Profit', value: formatINR(dash.kpis.netProfit, 0) },
          ],
          headers,
          pdfRows,
          [
            `Best-selling product: ${dash.kpis.bestSellingProduct?.name || 'N/A'}`,
            `Overall net profit margin: ${dash.kpis.profitMargin.toFixed(1)}% across ${dash.kpis.totalOrders} orders.`,
          ]
        );
      }
      setStatusMsg(`Exported ${def.label} as ${format.toUpperCase()} with Indian Rupee formatting.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950">Business Reports &amp; Exports</h1>
        <p className="mt-1 text-sm text-slate-600">
          Generate downloadable PDF, Excel (.xlsx), and CSV business reports directly from your {datasetMode === 'demo' ? 'Demo' : 'Real Business'} database in Indian Rupees (₹).
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {REPORT_TYPES.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => setSelectedType(r.id)}
            className={`rounded-xl border p-4 text-left transition-colors ${
              selectedType === r.id ? 'border-blue-700 bg-blue-50/50' : 'border-slate-200 bg-white hover:bg-slate-50'
            }`}
          >
            <h3 className="font-display text-sm font-semibold text-slate-950">{r.label}</h3>
            <p className="mt-1 text-xs text-slate-600">{r.desc}</p>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5">
        <div>
          <p className="text-sm font-semibold text-slate-900">
            Selected: {REPORT_TYPES.find((r) => r.id === selectedType)?.label}
          </p>
          <p className="text-xs text-slate-500">All amounts formatted in INR (₹) · Dataset: {datasetMode === 'demo' ? 'Demo Data' : 'Real Business Data'}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => handleExport('pdf')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            Download PDF
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => handleExport('excel')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
            Download Excel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => handleExport('csv')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <FileText className="h-3.5 w-3.5 text-blue-700" />
            Download CSV
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-medium text-emerald-800">
          {statusMsg}
        </div>
      )}
    </div>
  );
};
