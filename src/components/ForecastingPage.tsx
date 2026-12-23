import React, { useEffect, useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertCircle, Cpu } from 'lucide-react';
import type { DatasetMode, MLModelName, ModelMetric } from '../types/retailiq';
import { apiFetch } from '../services/api';
import { formatINR, formatINRCompact, formatIndianNumber } from '../utils/format';

interface ForecastingPageProps {
  datasetMode: DatasetMode;
  refreshTrigger: number;
  onDatasetModeChange?: (mode: DatasetMode) => void;
  onNavigate?: (page: string) => void;
}

interface StoreForecastResponse {
  datasetMode: DatasetMode;
  horizonDays: number;
  historicalDays: number;
  selectedModel: MLModelName;
  confidenceLevel: string;
  confidenceNote: string;
  modelComparison: ModelMetric[];
  summary: {
    predictedRevenue: number;
    predictedRevenueLow: number;
    predictedRevenueHigh: number;
    predictedOrders: number;
    expectedGrossProfit: number;
    marginPct: number;
  };
  chartData: Array<{ date: string; actual?: number; predicted?: number; lower?: number; upper?: number }>;
}

export const ForecastingPage: React.FC<ForecastingPageProps> = ({
  datasetMode,
  refreshTrigger,
  onDatasetModeChange,
  onNavigate,
}) => {
  const [horizon, setHorizon] = useState<7 | 30 | 90>(30);
  const [data, setData] = useState<StoreForecastResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    apiFetch<StoreForecastResponse>(`/api/forecasting/store?datasetMode=${datasetMode}&horizon=${horizon}`)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to generate forecast');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [datasetMode, horizon, refreshTrigger]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950">AI Sales Forecasting</h1>
          <p className="mt-1 text-sm text-slate-600">
            Chronological train/test comparison across Facebook Prophet, XGBoost, and Random Forest ({datasetMode === 'demo' ? 'DEMO DATA' : 'REAL BUSINESS DATA'}).
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
          {([7, 30, 90] as const).map((h) => (
            <button
              key={h}
              type="button"
              onClick={() => setHorizon(h)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                horizon === h ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              Next {h} Days
            </button>
          ))}
        </div>
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">{error}</div>}

      {loading && !data ? (
        <div className="h-80 animate-pulse rounded-xl border border-slate-200 bg-white" />
      ) : data && data.historicalDays === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
          <AlertCircle className="mx-auto h-9 w-9 text-slate-400" />
          <h2 className="mt-3 font-display text-lg font-semibold text-slate-900">
            No Historical Sales in {datasetMode === 'real' ? 'Real Business Data' : 'Demo Data'}
          </h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">
            Add or import sales transactions in Sales Management (CSV, Excel, or PDF) to train and compare Prophet, XGBoost, and Random Forest forecasts on your store data.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('sales')}
                className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
              >
                Import / Add Sales in Sales Management
              </button>
            )}
            {datasetMode === 'real' && onDatasetModeChange && (
              <button
                type="button"
                onClick={() => onDatasetModeChange('demo')}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Switch to Demo Data
              </button>
            )}
          </div>
        </div>
      ) : data ? (
        <>
          {(data.confidenceLevel === 'Insufficient Data' || data.confidenceLevel === 'Low') && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div>
                <p className="font-semibold">Minimum Data Notice ({data.confidenceLevel})</p>
                <p className="mt-0.5">{data.confidenceNote} At least 21 days of historical sales are required for reliable ML forecasts.</p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <span className="text-xs text-slate-500">Predicted Revenue ({horizon}d)</span>
              <p className="mt-1.5 font-mono text-xl font-bold text-slate-950 tabular-nums">
                {formatINR(data.summary.predictedRevenue, 0)}
              </p>
              <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                Range: {formatINRCompact(data.summary.predictedRevenueLow)} – {formatINRCompact(data.summary.predictedRevenueHigh)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <span className="text-xs text-slate-500">Expected Gross Profit</span>
              <p className="mt-1.5 font-mono text-xl font-bold text-emerald-700 tabular-nums">
                {formatINR(data.summary.expectedGrossProfit, 0)}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">At historical {data.summary.marginPct}% margin</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <span className="text-xs text-slate-500">Predicted Orders</span>
              <p className="mt-1.5 font-mono text-xl font-bold text-slate-950 tabular-nums">
                {formatIndianNumber(data.summary.predictedOrders)}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">Across {data.historicalDays} historical days</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Selected Best Model</span>
                <Cpu className="h-4 w-4 text-blue-700" />
              </div>
              <p className="mt-1.5 font-display text-xl font-bold text-blue-700">{data.selectedModel}</p>
              <p className="mt-1 text-[11px] text-slate-500">Confidence: {data.confidenceLevel}</p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-display text-base font-semibold text-slate-950">Actual vs Predicted Revenue (₹)</h2>
            <p className="text-xs text-slate-500">{data.confidenceNote}</p>
            <div className="mt-4 h-80 w-full">
              {(() => {
                const actualPointsCount = data.chartData.filter((d) => d.actual !== undefined).length;
                return (
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      data={data.chartData.map((d) => ({
                        ...d,
                        label: d.date.slice(5),
                      }))}
                      margin={{ top: 10, right: 12, left: 4, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                      <YAxis tickFormatter={(v) => formatINRCompact(v)} tick={{ fontSize: 11, fill: '#64748b' }} width={72} />
                      <Tooltip
                        formatter={(val, name) => [
                          formatINR(Number(val ?? 0), 0),
                          String(name ?? ''),
                        ]}
                      />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Area
                        type="monotone"
                        dataKey="upper"
                        name="Upper Confidence Bound"
                        fill="#dbeafe"
                        fillOpacity={0.45}
                        stroke="#93c5fd"
                        strokeWidth={1}
                      />
                      <Line
                        type="monotone"
                        dataKey="lower"
                        name="Lower Confidence Bound"
                        stroke="#93c5fd"
                        strokeWidth={1}
                        strokeDasharray="3 3"
                        dot={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="actual"
                        name="Actual Revenue (₹)"
                        stroke="#0f172a"
                        strokeWidth={2}
                        dot={actualPointsCount <= 10 ? { r: 3, fill: '#0f172a' } : false}
                      />
                      <Line
                        type="monotone"
                        dataKey="predicted"
                        name="Predicted Revenue (₹)"
                        stroke="#1d4ed8"
                        strokeWidth={2}
                        strokeDasharray="5 4"
                        dot={false}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                );
              })()}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-display text-base font-semibold text-slate-950">Model Validation Benchmark</h2>
            <p className="text-xs text-slate-500">Evaluated via chronological 80/20 holdout split</p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 font-medium">ML Model</th>
                    <th className="py-2 text-right font-medium">MAE (₹)</th>
                    <th className="py-2 text-right font-medium">RMSE (₹)</th>
                    <th className="py-2 text-right font-medium">MAPE (%)</th>
                    <th className="py-2 text-right font-medium">Predicted {horizon}d Revenue</th>
                    <th className="py-2 pl-4 font-medium">Selection</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.modelComparison.map((m) => (
                    <tr key={m.model} className={m.model === data.selectedModel ? 'bg-blue-50/60 font-semibold' : ''}>
                      <td className="py-2.5 text-slate-900">{m.model}</td>
                      <td className="py-2.5 text-right font-mono">{data.historicalDays < 4 ? '—' : formatINR(m.mae, 0)}</td>
                      <td className="py-2.5 text-right font-mono">{data.historicalDays < 4 ? '—' : formatINR(m.rmse, 0)}</td>
                      <td className="py-2.5 text-right font-mono">{data.historicalDays < 4 ? '—' : `${m.mape.toFixed(1)}%`}</td>
                      <td className="py-2.5 text-right font-mono">{formatINR(m.predictedNextMonth, 0)}</td>
                      <td className="py-2.5 pl-4 text-blue-700">{m.model === data.selectedModel ? 'Best RMSE (Active)' : 'Evaluated'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
};
