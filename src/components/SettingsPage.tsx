import React, { useEffect, useState } from 'react';
import { CheckCircle2, Plus, RotateCcw } from 'lucide-react';
import type { DatasetMode, OperatingExpense, User } from '../types/retailiq';
import { apiFetch } from '../services/api';
import { formatINR, getLocalBusinessDate } from '../utils/format';

interface SettingsPageProps {
  user: User;
  datasetMode: DatasetMode;
  onUserUpdated: (patch: Partial<User>) => void;
  onDataChanged: () => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  user,
  datasetMode,
  onUserUpdated,
  onDataChanged,
}) => {
  const [businessName, setBusinessName] = useState(user.businessName);
  const [timezone, setTimezone] = useState(user.timezone || 'Asia/Kolkata');
  const [gstin, setGstin] = useState('');
  const [expenses, setExpenses] = useState<OperatingExpense[]>([]);
  const [expForm, setExpForm] = useState({
    date: getLocalBusinessDate('Asia/Kolkata', 0),
    category: 'Rent & Utilities',
    description: '',
    amount: 1500,
  });
  const [notice, setNotice] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);

  const loadExpenses = async () => {
    const res = await apiFetch<{ expenses: OperatingExpense[] }>(`/api/expenses?datasetMode=${datasetMode}`);
    setExpenses(res.expenses);
  };

  useEffect(() => {
    apiFetch<{ gstin?: string }>('/api/auth/me')
      .then((me) => {
        if (me.gstin) setGstin(me.gstin);
      })
      .catch(() => {});
    loadExpenses();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datasetMode]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/business/settings', {
      method: 'PUT',
      body: JSON.stringify({ name: businessName, gstin, timezone }),
    });
    onUserUpdated({ businessName, timezone });
    setNotice('Business profile and timezone saved.');
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/expenses', {
      method: 'POST',
      body: JSON.stringify({ ...expForm, datasetMode }),
    });
    setExpForm({ ...expForm, description: '' });
    setNotice('Operating expense added. Net Profit metrics updated.');
    onDataChanged();
    loadExpenses();
  };

  const handleResetDemo = async () => {
    setResetting(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/demo/reset', { method: 'POST' });
      setNotice(res.message);
      onDataChanged();
      loadExpenses();
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950">Settings &amp; Operating Overhead</h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage store profile, business timezone, operating expenses for Net Profit calculations, and Demo Data controls.
        </p>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form onSubmit={handleSaveSettings} className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-6">
          <h2 className="font-display text-base font-bold text-slate-950">Store Configuration</h2>
          <div className="text-xs space-y-3">
            <div>
              <label className="block font-medium text-slate-700">Business / Shop Name</label>
              <input
                type="text"
                required
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700">GSTIN</label>
              <input
                type="text"
                value={gstin}
                onChange={(e) => setGstin(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700">Shop Timezone</label>
              <select
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                <option value="Asia/Kolkata">Asia/Kolkata (IST, UTC+05:30)</option>
                <option value="Asia/Dubai">Asia/Dubai (GST)</option>
                <option value="UTC">UTC</option>
              </select>
            </div>
          </div>
          <button type="submit" className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800">
            Save Store Profile
          </button>
        </form>

        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 lg:col-span-6">
          <div>
            <h2 className="font-display text-base font-bold text-slate-950">Demo Dataset Isolation &amp; Reset</h2>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              Demo Mode generates 90 days of realistic Indian retail transactions anchored to today&apos;s local business date. Resetting demo data restores the default synthetic catalog and transactions without ever touching your Real Business Mode records.
            </p>
          </div>
          <div className="mt-6">
            <button
              type="button"
              disabled={resetting}
              onClick={handleResetDemo}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-900 hover:bg-slate-100"
            >
              <RotateCcw className="h-4 w-4 text-blue-700" />
              {resetting ? 'Resetting Demo Data...' : 'Reset Demo Data (90-Day Seed)'}
            </button>
          </div>
        </div>
      </div>

      {/* Operating Expenses */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="font-display text-base font-bold text-slate-950">
          Operating Expenses ({datasetMode === 'demo' ? 'Demo Data' : 'Real Business Data'})
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Deducted from Gross Profit to compute true Net Profit and Period Loss.
        </p>

        <form onSubmit={handleAddExpense} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-5 items-end text-xs">
          <div>
            <label className="block font-medium text-slate-700">Date</label>
            <input
              type="date"
              required
              value={expForm.date}
              onChange={(e) => setExpForm({ ...expForm, date: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700">Category</label>
            <select
              value={expForm.category}
              onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
            >
              <option value="Rent & Utilities">Rent &amp; Utilities</option>
              <option value="Staff & Operations">Staff &amp; Operations</option>
              <option value="Logistics">Logistics</option>
              <option value="Marketing">Marketing</option>
              <option value="Packaging">Packaging</option>
            </select>
          </div>
          <div>
            <label className="block font-medium text-slate-700">Description</label>
            <input
              type="text"
              required
              value={expForm.description}
              onChange={(e) => setExpForm({ ...expForm, description: e.target.value })}
              placeholder="Electricity bill"
              className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700">Amount (₹)</label>
            <input
              type="number"
              min={1}
              required
              value={expForm.amount}
              onChange={(e) => setExpForm({ ...expForm, amount: Number(e.target.value) })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono"
            />
          </div>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 font-semibold text-white hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Expense
          </button>
        </form>

        <div className="mt-4 max-h-60 overflow-y-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 font-medium">Date</th>
                <th className="py-2 font-medium">Category</th>
                <th className="py-2 font-medium">Description</th>
                <th className="py-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {expenses.slice(0, 20).map((e) => (
                <tr key={e.id}>
                  <td className="py-2 font-mono text-slate-600">{e.date}</td>
                  <td className="py-2 font-medium text-slate-800">{e.category}</td>
                  <td className="py-2 text-slate-600">{e.description}</td>
                  <td className="py-2 text-right font-mono font-semibold text-slate-900">{formatINR(e.amount, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
