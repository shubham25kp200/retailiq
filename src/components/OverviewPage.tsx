import React, { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowDownRight,
  ArrowUpRight,
  Award,
  BarChart2,
  CreditCard,
  IndianRupee,
  MapPin,
  Package,
  Percent,
  ShoppingBag,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { DashboardAnalyticsResponse, DatasetMode, DateRangePreset } from '../types/retailiq';
import { apiFetch } from '../services/api';
import { formatINR, formatINRCompact, formatIndianNumber, formatPct } from '../utils/format';

interface OverviewPageProps {
  datasetMode: DatasetMode;
  refreshTrigger: number;
  onNavigate: (page: string) => void;
}

const DATE_PRESETS: Array<{ id: DateRangePreset; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'last7', label: 'Last 7 Days' },
  { id: 'last30', label: 'Last 30 Days' },
  { id: 'last90', label: 'Last 90 Days' },
  { id: 'thisMonth', label: 'This Month' },
  { id: 'previousMonth', label: 'Previous Month' },
  { id: 'thisYear', label: 'This Year' },
  { id: 'allTime', label: 'All Time' },
  { id: 'custom', label: 'Custom Range' },
];

const CHART_COLORS = ['#1d4ed8', '#0f766e', '#d97706', '#475569', '#0369a1', '#6d28d9'];

export const OverviewPage: React.FC<OverviewPageProps> = ({ datasetMode, refreshTrigger, onNavigate }) => {
  const [preset, setPreset] = useState<DateRangePreset>('last30');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [seriesView, setSeriesView] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [data, setData] = useState<DashboardAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ datasetMode, preset });
    if (preset === 'custom' && customStart && customEnd) {
      params.set('startDate', customStart);
      params.set('endDate', customEnd);
    }
    apiFetch<DashboardAnalyticsResponse>(`/api/analytics/dashboard?${params.toString()}`)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load dashboard analytics');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [datasetMode, preset, customStart, customEnd, refreshTrigger]);

  const kpis = data?.kpis;
  const chartData: Array<{ label: string; revenue: number; expenses: number; netProfit: number }> =
    seriesView === 'daily'
      ? (data?.dailySeries || []).map((d) => ({ label: d.date.slice(5), revenue: d.revenue, expenses: d.expenses, netProfit: d.netProfit }))
      : seriesView === 'weekly'
        ? (data?.weeklySeries || []).map((w) => ({ label: w.week, revenue: w.revenue, expenses: w.expenses, netProfit: w.netProfit }))
        : (data?.monthlySeries || []).map((m) => ({ label: m.month, revenue: m.revenue, expenses: m.expenses, netProfit: m.netProfit }));

  return (
    <div className="space-y-6">
      {/* Header & Date Filter Bar */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950">Business Overview</h1>
          <p className="mt-1 text-sm text-slate-600">
            {data ? `${data.range.label} (${data.range.startDate} to ${data.range.endDate})` : 'Loading business metrics...'}
            {' · '}
            {datasetMode === 'demo' ? 'Demo Retail Dataset' : 'Live Business Dataset'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100/80 p-1">
          {DATE_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPreset(p.id)}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                preset === p.id ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {preset === 'custom' && (
        <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4">
          <div>
            <label className="block text-xs font-medium text-slate-600">Start Date</label>
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="mt-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">End Date</label>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="mt-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
      )}

      {loading && !data ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white p-4" />
          ))}
        </div>
      ) : data && data.kpis.totalOrders === 0 && datasetMode === 'real' ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
          <ShoppingBag className="mx-auto h-10 w-10 text-slate-400" />
          {data.datasetSummary && data.datasetSummary.totalAllTimeOrders > 0 ? (
            <>
              <h2 className="mt-4 font-display text-lg font-semibold text-slate-900">
                No Real Sales in {data.range.label}
              </h2>
              <p className="mx-auto mt-2 max-w-lg text-sm text-slate-600">
                Your Real Business dataset contains{' '}
                <strong>{formatIndianNumber(data.datasetSummary.totalAllTimeOrders)}</strong> recorded order(s) between{' '}
                <span className="font-mono">{data.datasetSummary.minDate}</span> and{' '}
                <span className="font-mono">{data.datasetSummary.maxDate}</span>. Switch to All Time to inspect them.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setPreset('allTime')}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
                >
                  View All Time ({data.datasetSummary.minDate} to {data.datasetSummary.maxDate})
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('sales')}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                >
                  Manage / Import Sales
                </button>
              </div>
            </>
          ) : (
            <>
              <h2 className="mt-4 font-display text-lg font-semibold text-slate-900">No Real Business Sales Recorded Yet</h2>
              <p className="mx-auto mt-2 max-w-lg text-sm text-slate-600">
                Real Business Mode keeps your genuine store records strictly separate from Demo Data. Add your first sale manually, import a CSV/Excel/PDF report, or connect your billing computer.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('sales')}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
                >
                  Add First Sale / Import Report
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('pos')}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                >
                  Connect Billing Computer
                </button>
              </div>
            </>
          )}
        </div>
      ) : kpis ? (
        <>
          {/* 10 KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <KPICard
              title="Total Revenue"
              value={formatINR(kpis.totalRevenue, 0)}
              delta={kpis.comparisons.revenuePct}
              icon={IndianRupee}
              tone="neutral"
            />
            <KPICard
              title="Total Profit (Gross)"
              value={formatINR(kpis.totalProfit, 0)}
              delta={kpis.comparisons.profitPct}
              icon={TrendingUp}
              tone={kpis.totalProfit >= 0 ? 'positive' : 'negative'}
            />
            <KPICard
              title="Total Loss"
              value={formatINR(kpis.totalLoss, 0)}
              subtitle={kpis.totalLoss > 0 ? 'Costs exceed revenue' : 'No net period loss'}
              icon={TrendingDown}
              tone={kpis.totalLoss > 0 ? 'negative' : 'neutral'}
            />
            <KPICard
              title="Net Profit"
              value={formatINR(kpis.netProfit, 0)}
              delta={kpis.comparisons.netProfitPct}
              icon={Wallet}
              tone={kpis.netProfit >= 0 ? 'positive' : 'negative'}
            />
            <KPICard
              title="Total Expenses"
              value={formatINR(kpis.totalExpenses, 0)}
              subtitle="COGS + Operating overhead"
              icon={CreditCard}
              tone="neutral"
            />
            <KPICard
              title="Total Sales / Orders"
              value={formatIndianNumber(kpis.totalOrders)}
              delta={kpis.comparisons.ordersPct}
              icon={ShoppingBag}
              tone="neutral"
            />
            <KPICard
              title="Products Sold"
              value={formatIndianNumber(kpis.productsSold)}
              delta={kpis.comparisons.unitsPct}
              icon={Package}
              tone="neutral"
            />
            <KPICard
              title="Average Order Value"
              value={formatINR(kpis.averageOrderValue, 0)}
              delta={kpis.comparisons.aovPct}
              icon={BarChart2}
              tone="neutral"
            />
            <KPICard
              title="Net Profit Margin"
              value={`${kpis.profitMargin.toFixed(1)}%`}
              subtitle={kpis.profitMargin >= 0 ? 'Healthy positive margin' : 'Negative margin'}
              icon={Percent}
              tone={kpis.profitMargin >= 0 ? 'positive' : 'negative'}
            />
            <KPICard
              title="Best-Selling Product"
              value={kpis.bestSellingProduct ? kpis.bestSellingProduct.name : '—'}
              subtitle={
                kpis.bestSellingProduct
                  ? `${formatIndianNumber(kpis.bestSellingProduct.units)} units · ${formatINRCompact(kpis.bestSellingProduct.revenue)}`
                  : 'No completed sales'
              }
              icon={Award}
              tone="neutral"
              compactValue
            />
          </div>

          {/* Primary Charts Row */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-950">Revenue, Expenses &amp; Net Profit</h2>
                  <p className="text-xs text-slate-500">Calculated directly from completed transactions and operating expenses</p>
                </div>
                <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                  {(['daily', 'weekly', 'monthly'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setSeriesView(mode)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize ${
                        seriesView === mode ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-4 h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ top: 10, right: 12, left: 4, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                    <YAxis tickFormatter={(v) => formatINRCompact(v)} tick={{ fontSize: 11, fill: '#64748b' }} width={72} />
                    <Tooltip
                      formatter={(val, name) => [formatINR(Number(val ?? 0), 0), String(name ?? '')]}
                      contentStyle={{ borderRadius: 8, borderColor: '#e2e8f0', fontSize: 12 }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Area type="monotone" dataKey="revenue" name="Revenue (₹)" stroke="#1d4ed8" fill="#dbeafe" strokeWidth={2} />
                    <Area type="monotone" dataKey="expenses" name="Total Expenses (₹)" stroke="#64748b" fill="#f1f5f9" strokeWidth={1.8} />
                    <Area type="monotone" dataKey="netProfit" name="Net Profit (₹)" stroke="#16a34a" fill="#dcfce7" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-4">
              <h2 className="font-display text-base font-semibold text-slate-950">Sales by Category</h2>
              <p className="text-xs text-slate-500">Revenue contribution across store departments</p>
              <div className="mt-4 h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.categoryBreakdown.slice(0, 6)} layout="vertical" margin={{ top: 4, right: 12, left: 4, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis type="number" tickFormatter={(v) => formatINRCompact(v)} tick={{ fontSize: 10, fill: '#64748b' }} />
                    <YAxis type="category" dataKey="category" width={108} tick={{ fontSize: 11, fill: '#334155' }} />
                    <Tooltip formatter={(val) => formatINR(Number(val ?? 0), 0)} />
                    <Bar dataKey="revenue" name="Revenue" radius={[0, 4, 4, 0]}>
                      {data.categoryBreakdown.slice(0, 6).map((_, idx) => (
                        <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-3 text-xs">
                {data.categoryBreakdown.slice(0, 4).map((c) => (
                  <div key={c.category} className="flex items-center justify-between tabular-nums">
                    <span className="text-slate-700 truncate">{c.category}</span>
                    <span className="font-mono text-slate-900">{formatINR(c.revenue, 0)} ({c.sharePct.toFixed(1)}%)</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Secondary Row: Top Products, Payment Methods, Locations */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-950">Top-Selling Products</h2>
                  <p className="text-xs text-slate-500">Ranked by period revenue and gross profit</p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('planner')}
                  className="text-xs font-semibold text-blue-700 hover:underline whitespace-nowrap shrink-0"
                >
                  Plan Next Month Bulk Order →
                </button>
              </div>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 font-medium">Product</th>
                      <th className="py-2 text-right font-medium">Units</th>
                      <th className="py-2 text-right font-medium">Revenue</th>
                      <th className="py-2 text-right font-medium">Gross Profit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {data.topProducts.slice(0, 7).map((p) => (
                      <tr key={p.productId} className="hover:bg-slate-50">
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-slate-900">{p.name}</div>
                          <div className="text-[11px] text-slate-500">{p.category}</div>
                        </td>
                        <td className="py-2.5 text-right font-mono text-slate-700">{formatIndianNumber(p.units)}</td>
                        <td className="py-2.5 text-right font-mono text-slate-900">{formatINR(p.revenue, 0)}</td>
                        <td className="py-2.5 text-right font-mono font-medium text-emerald-700">{formatINR(p.grossProfit, 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-3">
              <h2 className="font-display text-base font-semibold text-slate-950">Payment Methods</h2>
              <p className="text-xs text-slate-500">Share of completed orders</p>
              <div className="mt-4 space-y-3">
                {data.paymentBreakdown.map((pm) => (
                  <div key={pm.method} className="space-y-1">
                    <div className="flex items-center justify-between text-xs tabular-nums">
                      <span className="font-medium text-slate-800">{pm.method}</span>
                      <span className="font-mono text-slate-700">{formatINR(pm.revenue, 0)} · {pm.sharePct.toFixed(1)}%</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full bg-blue-700" style={{ width: `${Math.min(100, pm.sharePct)}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-3">
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-slate-500" />
                <h2 className="font-display text-base font-semibold text-slate-950">Counter / Location Sales</h2>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">Performance by billing location</p>
              <div className="mt-4 space-y-3">
                {data.locationBreakdown.map((loc) => (
                  <div key={loc.location} className="flex items-center justify-between border-b border-slate-100 pb-2 text-xs tabular-nums">
                    <div>
                      <p className="font-medium text-slate-800">{loc.location}</p>
                      <p className="text-[11px] text-slate-500">{formatIndianNumber(loc.orders)} line items</p>
                    </div>
                    <span className="font-mono font-semibold text-slate-900">{formatINR(loc.revenue, 0)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
};

interface KPICardProps {
  title: string;
  value: string;
  delta?: number;
  subtitle?: string;
  icon: React.FC<{ className?: string }>;
  tone: 'positive' | 'negative' | 'neutral';
  compactValue?: boolean;
}

const KPICard: React.FC<KPICardProps> = ({ title, value, delta, subtitle, icon: Icon, tone, compactValue }) => {
  const valueColor =
    tone === 'positive' ? 'text-emerald-700' : tone === 'negative' ? 'text-red-600' : 'text-slate-950';

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-slate-500">{title}</span>
        <Icon className="h-4 w-4 text-slate-400" />
      </div>
      <div className={`mt-2 font-display font-bold tracking-tight tabular-nums ${compactValue ? 'text-sm leading-snug line-clamp-2' : 'text-xl'} ${valueColor}`}>
        {value}
      </div>
      <div className="mt-1.5 flex items-center gap-1 text-xs">
        {delta !== undefined ? (
          <>
            {delta >= 0 ? (
              <ArrowUpRight className="h-3.5 w-3.5 text-emerald-700" />
            ) : (
              <ArrowDownRight className="h-3.5 w-3.5 text-red-600" />
            )}
            <span className={`font-medium tabular-nums ${delta >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
              {formatPct(delta)}
            </span>
            <span className="text-slate-400">vs prior period</span>
          </>
        ) : (
          <span className="text-slate-500 truncate">{subtitle}</span>
        )}
      </div>
    </div>
  );
};
