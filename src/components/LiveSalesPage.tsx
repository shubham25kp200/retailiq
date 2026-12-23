import React, { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, IndianRupee, Radio, ShoppingBag, Unplug } from 'lucide-react';
import type { DashboardAnalyticsResponse, DatasetMode, POSConnection } from '../types/retailiq';
import { apiFetch } from '../services/api';
import { formatINR, formatIndianNumber } from '../utils/format';

interface LiveSalesPageProps {
  datasetMode: DatasetMode;
  refreshTrigger: number;
  onNavigate: (page: string) => void;
}

export const LiveSalesPage: React.FC<LiveSalesPageProps> = ({ datasetMode, refreshTrigger, onNavigate }) => {
  const [todayData, setTodayData] = useState<DashboardAnalyticsResponse | null>(null);
  const [connections, setConnections] = useState<POSConnection[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      apiFetch<DashboardAnalyticsResponse>(`/api/analytics/dashboard?datasetMode=${datasetMode}&preset=today`),
      apiFetch<{ connections: POSConnection[] }>('/api/pos/connections'),
    ])
      .then(([dash, pos]) => {
        if (!active) return;
        setTodayData(dash);
        setConnections(pos.connections);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [datasetMode, refreshTrigger]);

  const activeConn = connections.find((c) => c.status === 'connected');
  const errorConn = connections.find((c) => c.status === 'error');
  const statusLabel =
    datasetMode === 'demo'
      ? 'Demo Mode (Synthetic Today Dataset)'
      : activeConn
        ? `Connected (${activeConn.name})`
        : errorConn
          ? `Error (${errorConn.name})`
          : 'Disconnected (No External POS Connected)';

  const lastSync = activeConn?.lastSyncAt || connections.find((c) => c.lastSyncAt)?.lastSyncAt || null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950">Live Sales Monitor</h1>
          <p className="mt-1 text-sm text-slate-600">
            Real-time Server-Sent Events stream for POS bills, manual entries, and imported transactions.
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs">
          {datasetMode === 'demo' ? (
            <Activity className="h-4 w-4 text-amber-600" />
          ) : activeConn ? (
            <Radio className="h-4 w-4 text-emerald-600" />
          ) : (
            <Unplug className="h-4 w-4 text-slate-400" />
          )}
          <div>
            <p className="font-semibold text-slate-900">{statusLabel}</p>
            <p className="text-[11px] text-slate-500">
              Last Sync: {lastSync ? new Date(lastSync).toLocaleTimeString('en-IN') : 'Awaiting first POS event'}
            </p>
          </div>
        </div>
      </div>

      {loading && !todayData ? (
        <div className="h-64 animate-pulse rounded-xl border border-slate-200 bg-white" />
      ) : todayData ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Today&apos;s Revenue</span>
                <IndianRupee className="h-4 w-4 text-slate-400" />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold text-slate-950 tabular-nums">
                {formatINR(todayData.kpis.totalRevenue, 0)}
              </p>
              <p className="mt-1 text-xs text-slate-500">Source: {datasetMode === 'demo' ? 'Demo Data' : 'Genuine Store Data'}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Today&apos;s Transactions</span>
                <ShoppingBag className="h-4 w-4 text-slate-400" />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold text-slate-950 tabular-nums">
                {formatIndianNumber(todayData.kpis.totalOrders)}
              </p>
              <p className="mt-1 text-xs text-slate-500">Completed orders today</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <span className="text-xs text-slate-500">Units Sold Today</span>
              <p className="mt-2 font-mono text-2xl font-bold text-slate-950 tabular-nums">
                {formatIndianNumber(todayData.kpis.productsSold)}
              </p>
              <p className="mt-1 text-xs text-slate-500">Across {todayData.topProducts.length} active SKUs</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <span className="text-xs text-slate-500">Average Order Value</span>
              <p className="mt-2 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
                {formatINR(todayData.kpis.averageOrderValue, 0)}
              </p>
              <p className="mt-1 text-xs text-slate-500">Net Profit Today: {formatINR(todayData.kpis.netProfit, 0)}</p>
            </div>
          </div>

          {todayData.recentTransactions.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
              <Unplug className="mx-auto h-10 w-10 text-slate-400" />
              <h2 className="mt-3 font-display text-lg font-semibold text-slate-900">Waiting for Live Real Business Transactions</h2>
              <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">
                No fake live sales are simulated in Real Business Mode. Connect your shop billing computer in POS Integration or record a sale manually to watch it stream here in real time.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('pos')}
                className="mt-5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
              >
                Go to POS Integration
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7">
                <h2 className="font-display text-base font-semibold text-slate-950">Latest Activity Feed</h2>
                <p className="text-xs text-slate-500">Distinguishing POS, Manual, Imported, and Demo transactions</p>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 font-medium">Txn ID</th>
                        <th className="py-2 font-medium">Product</th>
                        <th className="py-2 text-right font-medium">Qty</th>
                        <th className="py-2 text-right font-medium">Amount</th>
                        <th className="py-2 font-medium">Source</th>
                        <th className="py-2 font-medium">Payment</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {todayData.recentTransactions.slice(0, 12).map((t) => (
                        <tr key={t.id}>
                          <td className="py-2 font-mono text-[11px] text-slate-600">{t.transactionId}</td>
                          <td className="py-2 font-medium text-slate-900">{t.productName}</td>
                          <td className="py-2 text-right font-mono">{t.quantity}</td>
                          <td className="py-2 text-right font-mono font-semibold text-slate-900">{formatINR(t.revenue, 0)}</td>
                          <td className="py-2">
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                                t.source === 'pos'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : t.source === 'manual'
                                    ? 'bg-blue-50 text-blue-700'
                                    : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {t.source}
                            </span>
                          </td>
                          <td className="py-2 text-slate-600">{t.paymentMethod}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="space-y-6 lg:col-span-5">
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <h2 className="font-display text-base font-semibold text-slate-950">Top Products Today</h2>
                  <div className="mt-3 h-52 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={todayData.topProducts.slice(0, 5)} layout="vertical" margin={{ left: 4, right: 12 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis type="number" tick={{ fontSize: 10 }} />
                        <YAxis type="category" dataKey="name" width={115} tick={{ fontSize: 10 }} />
                        <Tooltip formatter={(val) => formatINR(Number(val ?? 0), 0)} />
                        <Bar dataKey="revenue" name="Revenue (₹)" fill="#1d4ed8" radius={[0, 4, 4, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <h2 className="font-display text-base font-semibold text-slate-950">Today&apos;s Payment Split</h2>
                  <div className="mt-3 space-y-2 text-xs tabular-nums">
                    {todayData.paymentBreakdown.map((p) => (
                      <div key={p.method} className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                        <span className="font-medium text-slate-800">{p.method}</span>
                        <span className="font-mono text-slate-700">{formatINR(p.revenue, 0)} ({p.sharePct.toFixed(1)}%)</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
};
