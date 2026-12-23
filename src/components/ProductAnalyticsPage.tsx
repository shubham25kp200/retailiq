import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DatasetMode, DateRangePreset } from '../types/retailiq';
import { apiFetch } from '../services/api';
import { formatINR, formatINRCompact, formatIndianNumber } from '../utils/format';

interface ProductAnalyticsPageProps {
  datasetMode: DatasetMode;
  refreshTrigger: number;
}

interface ProductStat {
  productId: string;
  sku: string;
  name: string;
  category: string;
  sellingPrice: number;
  costPrice: number;
  remainingStock: number;
  unitsSold: number;
  revenue: number;
  grossProfit: number;
  marginPct: number;
  dailyHistory: Array<{ date: string; units: number; revenue: number; profit: number }>;
}

export const ProductAnalyticsPage: React.FC<ProductAnalyticsPageProps> = ({ datasetMode, refreshTrigger }) => {
  const [preset, setPreset] = useState<DateRangePreset>('last90');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [products, setProducts] = useState<ProductStat[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [compareId, setCompareId] = useState<string>('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiFetch<{ products: ProductStat[] }>(`/api/analytics/products?datasetMode=${datasetMode}&preset=${preset}`)
      .then((res) => {
        if (!active) return;
        setProducts(res.products);
        if (res.products.length > 0) {
          setSelectedId((prev) => (prev && res.products.some((p) => p.productId === prev) ? prev : res.products[0].productId));
          setCompareId((prev) =>
            prev && res.products.some((p) => p.productId === prev)
              ? prev
              : res.products[1]?.productId || ''
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [datasetMode, preset, refreshTrigger]);

  const categories = useMemo(() => ['ALL', ...Array.from(new Set(products.map((p) => p.category)))], [products]);

  const filtered = useMemo(
    () => products.filter((p) => categoryFilter === 'ALL' || p.category === categoryFilter),
    [products, categoryFilter]
  );

  const bestSelling = useMemo(() => [...filtered].sort((a, b) => b.unitsSold - a.unitsSold)[0], [filtered]);
  const lowestSelling = useMemo(() => [...filtered].sort((a, b) => a.unitsSold - b.unitsSold)[0], [filtered]);
  const highestRevenue = useMemo(() => [...filtered].sort((a, b) => b.revenue - a.revenue)[0], [filtered]);
  const mostProfitable = useMemo(() => [...filtered].sort((a, b) => b.grossProfit - a.grossProfit)[0], [filtered]);

  const selectedProd = products.find((p) => p.productId === selectedId);
  const compareProd = products.find((p) => p.productId === compareId);

  const comparisonSeries = useMemo(() => {
    if (!selectedProd) return [];
    const map = new Map<string, { date: string; p1Units: number; p2Units: number }>();
    for (const d of selectedProd.dailyHistory) {
      map.set(d.date, { date: d.date.slice(5), p1Units: d.units, p2Units: 0 });
    }
    if (compareProd) {
      for (const d of compareProd.dailyHistory) {
        const ex = map.get(d.date) ?? { date: d.date.slice(5), p1Units: 0, p2Units: 0 };
        ex.p2Units = d.units;
        map.set(d.date, ex);
      }
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, v]) => v);
  }, [selectedProd, compareProd]);

  const categoryChart = useMemo(() => {
    const map = new Map<string, { category: string; revenue: number; profit: number }>();
    for (const p of filtered) {
      const ex = map.get(p.category) ?? { category: p.category, revenue: 0, profit: 0 };
      ex.revenue += p.revenue;
      ex.profit += p.grossProfit;
      map.set(p.category, ex);
    }
    return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
  }, [filtered]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950">Product Analytics</h1>
          <p className="mt-1 text-sm text-slate-600">
            SKU-level velocity, profit contribution, category performance, and side-by-side product history.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
          >
            {categories.map((c) => (
              <option key={c} value={c}>{c === 'ALL' ? 'All Categories' : c}</option>
            ))}
          </select>
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {([
              { id: 'today', label: 'Today' },
              { id: 'last7', label: '7D' },
              { id: 'last30', label: '30D' },
              { id: 'last90', label: '90D' },
              { id: 'allTime', label: 'All Time' },
            ] as const).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setPreset(r.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium ${preset === r.id ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-600'}`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading ? (
        <div className="h-64 animate-pulse rounded-xl border border-slate-200 bg-white" />
      ) : products.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
          <p className="font-display text-lg font-semibold text-slate-900">
            No Products Recorded in {datasetMode === 'real' ? 'Real Business Data' : 'Demo Data'}
          </p>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">
            Add products in Inventory Management or import sales reports in Sales Management to see SKU velocity and profit analytics.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <span className="text-xs text-slate-500">Total Products</span>
              <p className="mt-1.5 font-mono text-2xl font-bold text-slate-950">{filtered.length}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <span className="text-xs text-slate-500">Best-Selling (Units)</span>
              <p className="mt-1.5 text-sm font-bold text-slate-950 truncate">{bestSelling?.name || '—'}</p>
              <p className="mt-0.5 font-mono text-xs text-blue-700">{bestSelling ? `${formatIndianNumber(bestSelling.unitsSold)} units` : ''}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <span className="text-xs text-slate-500">Highest Revenue</span>
              <p className="mt-1.5 text-sm font-bold text-slate-950 truncate">{highestRevenue?.name || '—'}</p>
              <p className="mt-0.5 font-mono text-xs text-slate-700">{highestRevenue ? formatINR(highestRevenue.revenue, 0) : ''}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <span className="text-xs text-slate-500">Most Profitable</span>
              <p className="mt-1.5 text-sm font-bold text-slate-950 truncate">{mostProfitable?.name || '—'}</p>
              <p className="mt-0.5 font-mono text-xs text-emerald-700">{mostProfitable ? formatINR(mostProfitable.grossProfit, 0) : ''}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <span className="text-xs text-slate-500">Lowest-Selling</span>
              <p className="mt-1.5 text-sm font-bold text-slate-950 truncate">{lowestSelling?.name || '—'}</p>
              <p className="mt-0.5 font-mono text-xs text-slate-500">{lowestSelling ? `${formatIndianNumber(lowestSelling.unitsSold)} units` : ''}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-base font-semibold text-slate-950">Product Comparison (Daily Units)</h2>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <select
                    value={selectedId}
                    onChange={(e) => setSelectedId(e.target.value)}
                    className="max-w-[170px] rounded border border-slate-300 bg-white px-2 py-1"
                  >
                    {products.map((p) => (
                      <option key={p.productId} value={p.productId}>{p.name}</option>
                    ))}
                  </select>
                  <span className="text-slate-400">vs</span>
                  <select
                    value={compareId}
                    onChange={(e) => setCompareId(e.target.value)}
                    className="max-w-[170px] rounded border border-slate-300 bg-white px-2 py-1"
                  >
                    <option value="">None</option>
                    {products.map((p) => (
                      <option key={p.productId} value={p.productId}>{p.name}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="mt-4 h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={comparisonSeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Line type="monotone" dataKey="p1Units" name={selectedProd?.name || 'Product 1'} stroke="#1d4ed8" strokeWidth={2} dot={false} />
                    {compareProd && (
                      <Line type="monotone" dataKey="p2Units" name={compareProd.name} stroke="#16a34a" strokeWidth={2} dot={false} />
                    )}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5">
              <h2 className="font-display text-base font-semibold text-slate-950">Category Revenue vs Profit</h2>
              <div className="mt-4 h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={categoryChart}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="category" tick={{ fontSize: 10 }} />
                    <YAxis tickFormatter={(v) => formatINRCompact(v)} tick={{ fontSize: 10 }} width={62} />
                    <Tooltip formatter={(v) => formatINR(Number(v ?? 0), 0)} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="revenue" name="Revenue (₹)" fill="#1d4ed8" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="profit" name="Gross Profit (₹)" fill="#16a34a" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-display text-base font-semibold text-slate-950">Individual Product Ledger</h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 font-medium">Product</th>
                    <th className="py-2 font-medium">Category</th>
                    <th className="py-2 text-right font-medium">Sell Price</th>
                    <th className="py-2 text-right font-medium">Cost Price</th>
                    <th className="py-2 text-right font-medium">Units Sold</th>
                    <th className="py-2 text-right font-medium">Revenue</th>
                    <th className="py-2 text-right font-medium">Gross Profit</th>
                    <th className="py-2 text-right font-medium">Margin</th>
                    <th className="py-2 text-right font-medium">Stock Left</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((p) => (
                    <tr key={p.productId} onClick={() => setSelectedId(p.productId)} className="cursor-pointer hover:bg-slate-50">
                      <td className="py-2.5 font-medium text-slate-900">{p.name}</td>
                      <td className="py-2.5 text-slate-600">{p.category}</td>
                      <td className="py-2.5 text-right font-mono">{formatINR(p.sellingPrice, 0)}</td>
                      <td className="py-2.5 text-right font-mono text-slate-600">{formatINR(p.costPrice, 0)}</td>
                      <td className="py-2.5 text-right font-mono font-semibold">{formatIndianNumber(p.unitsSold)}</td>
                      <td className="py-2.5 text-right font-mono">{formatINR(p.revenue, 0)}</td>
                      <td className="py-2.5 text-right font-mono text-emerald-700">{formatINR(p.grossProfit, 0)}</td>
                      <td className="py-2.5 text-right font-mono">{p.marginPct.toFixed(1)}%</td>
                      <td className="py-2.5 text-right font-mono">{p.remainingStock}</td>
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
