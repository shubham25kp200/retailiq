import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  KeyRound,
  MonitorSmartphone,
  Plus,
  RefreshCw,
  Send,
  ShieldOff,
  Webhook,
} from 'lucide-react';
import type { POSConnection, POSSyncLog } from '../types/retailiq';
import { apiFetch } from '../services/api';
import { getLocalBusinessDate } from '../utils/format';

interface POSIntegrationPageProps {
  onPosSynced: () => void;
  onNavigate: (page: string) => void;
}

export const POSIntegrationPage: React.FC<POSIntegrationPageProps> = ({ onPosSynced, onNavigate }) => {
  const [subTab, setSubTab] = useState<'connector' | 'api' | 'connections' | 'history' | 'manual'>('connector');
  const [connections, setConnections] = useState<POSConnection[]>([]);
  const [logs, setLogs] = useState<POSSyncLog[]>([]);
  const [issuedKey, setIssuedKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [newConn, setNewConn] = useState({
    name: 'Billing Counter #2',
    type: 'local_connector' as POSConnection['type'],
    adapterType: 'mysql' as POSConnection['adapterType'],
    apiUrl: '',
  });

  const [webhookSample, setWebhookSample] = useState({
    transaction_id: `POS-${Date.now().toString().slice(-6)}`,
    product_name: 'India Gate Basmati Rice (5 kg)',
    category: 'Grains & Staples',
    quantity: 2,
    selling_price: 445,
    cost_price: 325,
    discount: 0,
    payment_method: 'UPI',
  });

  const load = async () => {
    try {
      const res = await apiFetch<{ connections: POSConnection[]; logs: POSSyncLog[] }>('/api/pos/connections');
      setConnections(res.connections);
      setLogs(res.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load POS connections');
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleCreateConnection = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIssuedKey(null);
    try {
      const res = await apiFetch<{ connection: POSConnection; apiKeyOnce: string }>('/api/pos/connections', {
        method: 'POST',
        body: JSON.stringify(newConn),
      });
      setIssuedKey(res.apiKeyOnce);
      setNotice(`Created "${res.connection.name}". Copy your POS API key now — it is hashed at rest and shown only once.`);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create connection');
    }
  };

  const handleRotateKey = async (id: string) => {
    const res = await apiFetch<{ apiKeyOnce: string }>(`/api/pos/connections/${id}/rotate-key`, { method: 'POST' });
    setIssuedKey(res.apiKeyOnce);
    setNotice('POS API key rotated. Update config.json on your Windows billing computer.');
    load();
  };

  const handleRevoke = async (id: string) => {
    await apiFetch(`/api/pos/connections/${id}/revoke`, { method: 'POST' });
    setNotice('Connector credentials revoked and connection marked Disconnected.');
    load();
  };

  const handleTestApi = async (id: string) => {
    setError(null);
    try {
      const res = await apiFetch<{ ok: boolean; httpStatus: number }>(`/api/pos/connections/${id}/test`, { method: 'POST' });
      setNotice(`POS API endpoint responded with HTTP ${res.httpStatus}.`);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connection test failed');
      load();
    }
  };

  const handleSendRealWebhookTxn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiFetch<{ inserted: number; duplicatesSkipped: number }>('/api/pos/webhook', {
        method: 'POST',
        body: JSON.stringify({
          connectionId: connections[0]?.id,
          transactions: [
            {
              ...webhookSample,
              sale_date: getLocalBusinessDate('Asia/Kolkata', 0),
            },
          ],
        }),
      });
      setNotice(
        `POS Webhook processed: ${res.inserted} real transaction(s) added, ${res.duplicatesSkipped} duplicate(s) skipped. Switch to Real Business Data to view in Live Sales.`
      );
      setWebhookSample({
        ...webhookSample,
        transaction_id: `POS-${Date.now().toString().slice(-6)}`,
      });
      onPosSynced();
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Webhook submission failed');
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950">POS Integration &amp; Billing Computer</h1>
        <p className="mt-1 text-sm text-slate-600">
          Connect your shop&apos;s billing computer via our read-only Python connector, REST API/webhooks, or manual CSV/Excel column mapping.
        </p>

        <div className="mt-4 flex flex-wrap gap-1.5 rounded-lg border border-slate-200 bg-slate-100 p-1 w-fit">
          {[
            { id: 'connector', label: 'Connect Billing Computer' },
            { id: 'api', label: 'API & Webhook Integration' },
            { id: 'connections', label: 'POS Connections' },
            { id: 'history', label: 'Sync History' },
            { id: 'manual', label: 'Manual Import' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as typeof subTab)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                subTab === t.id ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs font-medium text-red-700">{error}</div>}
      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {issuedKey && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-xs">
          <p className="font-semibold text-blue-950">New POS Connector API Key (Copy now):</p>
          <code className="mt-1 block rounded bg-white px-3 py-2 font-mono text-xs text-slate-900 select-all">{issuedKey}</code>
        </div>
      )}

      {subTab === 'connector' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
            <div className="flex items-center gap-2">
              <MonitorSmartphone className="h-5 w-5 text-blue-700" />
              <h2 className="font-display text-lg font-bold text-slate-950">RetailIQ POS Connector (Windows Billing Agent)</h2>
            </div>
            <p className="mt-2 text-sm text-slate-600">
              Runs locally on your shop&apos;s Windows billing computer in strict <strong>read-only</strong> mode toward your MySQL or PostgreSQL billing database. Never modifies or deletes original billing records.
            </p>

            <div className="mt-4 space-y-2 text-xs text-slate-700">
              <p><strong>Step 1:</strong> Download <code className="rounded bg-slate-100 px-1.5 py-0.5">retailiq_pos_connector.py</code> and install Python 3.10+ on your billing PC.</p>
              <p><strong>Step 2:</strong> Create a new connector key in the <em>POS Connections</em> tab and save it in <code className="rounded bg-slate-100 px-1.5 py-0.5">config.json</code>.</p>
              <p><strong>Step 3:</strong> Run <code className="rounded bg-slate-100 px-1.5 py-0.5">python retailiq_pos_connector.py</code>. Offline bills queue locally in SQLite and retry automatically with duplicate transaction ID protection.</p>
            </div>

            <div className="mt-5 flex flex-wrap gap-3">
              <a
                href="/api/pos/connector-script"
                className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-800"
              >
                <Download className="h-4 w-4" />
                Download retailiq_pos_connector.py
              </a>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-950 p-5 text-slate-100 lg:col-span-5">
            <p className="text-xs font-semibold text-blue-300">Sample Billing PC config.json (Read-Only MySQL / PostgreSQL)</p>
            <pre className="mt-3 overflow-x-auto font-mono text-[11px] leading-relaxed text-slate-300">
{`{
  "retailiq_url": "${typeof window !== 'undefined' ? window.location.origin : 'https://your-retailiq-url'}",
  "connection_id": "${connections[0]?.id || 'pos-conn-default'}",
  "api_key": "PASTE_YOUR_POS_KEY_HERE",
  "adapter": "mysql",
  "db_host": "127.0.0.1",
  "db_port": 3306,
  "db_user": "retailiq_readonly",
  "db_password": "YOUR_DB_PASSWORD",
  "db_name": "shop_billing_db",
  "poll_interval_seconds": 15
}`}
            </pre>
            <p className="mt-3 text-[11px] text-slate-400">
              Compatibility: Supports POS software exposing a documented REST API, webhook, MySQL/PostgreSQL database, or CSV/Excel export.
            </p>
          </div>
        </div>
      )}

      {subTab === 'api' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-6">
            <div className="flex items-center gap-2">
              <Webhook className="h-5 w-5 text-blue-700" />
              <h2 className="font-display text-base font-bold text-slate-950">Incoming POS Webhook Endpoint</h2>
            </div>
            <p className="mt-2 text-xs text-slate-600">
              Configure your POS software to POST new completed bills to this endpoint with header <code className="rounded bg-slate-100 px-1 py-0.5">X-RetailIQ-POS-Key</code>. Duplicate <code className="rounded bg-slate-100 px-1 py-0.5">transaction_id</code> values are automatically skipped.
            </p>
            <code className="mt-3 block rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-900">
              POST {typeof window !== 'undefined' ? window.location.origin : ''}/api/pos/webhook
            </code>
          </div>

          <form onSubmit={handleSendRealWebhookTxn} className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-6">
            <h2 className="font-display text-base font-bold text-slate-950">Send Live POS Webhook Payload (Real Business Data)</h2>
            <p className="mt-1 text-xs text-slate-500">
              Posts an authentic POS transaction to <code className="font-mono">/api/pos/webhook</code> and broadcasts an SSE live update.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700">Unique Transaction ID</label>
                <input
                  type="text"
                  required
                  value={webhookSample.transaction_id}
                  onChange={(e) => setWebhookSample({ ...webhookSample, transaction_id: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700">Product Name</label>
                <input
                  type="text"
                  required
                  value={webhookSample.product_name}
                  onChange={(e) => setWebhookSample({ ...webhookSample, product_name: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700">Quantity</label>
                <input
                  type="number"
                  min={1}
                  value={webhookSample.quantity}
                  onChange={(e) => setWebhookSample({ ...webhookSample, quantity: Number(e.target.value) })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700">Selling Price (₹)</label>
                <input
                  type="number"
                  min={1}
                  value={webhookSample.selling_price}
                  onChange={(e) => setWebhookSample({ ...webhookSample, selling_price: Number(e.target.value) })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </div>
            </div>
            <button
              type="submit"
              className="mt-4 inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
            >
              <Send className="h-3.5 w-3.5" />
              Post POS Transaction
            </button>
          </form>
        </div>
      )}

      {subTab === 'connections' && (
        <div className="space-y-6">
          <form onSubmit={handleCreateConnection} className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-5 items-end text-xs">
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700">Connection Name</label>
              <input
                type="text"
                required
                value={newConn.name}
                onChange={(e) => setNewConn({ ...newConn, name: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700">Adapter</label>
              <select
                value={newConn.adapterType}
                onChange={(e) => setNewConn({ ...newConn, adapterType: e.target.value as POSConnection['adapterType'] })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
              >
                <option value="mysql">MySQL (Read-Only)</option>
                <option value="postgresql">PostgreSQL (Read-Only)</option>
                <option value="sqlite">SQLite Local DB</option>
                <option value="rest_api">External REST API</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700">POS API URL (Optional)</label>
              <input
                type="url"
                value={newConn.apiUrl}
                onChange={(e) => setNewConn({ ...newConn, apiUrl: e.target.value })}
                placeholder="https://pos.local/api/sales"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800"
            >
              <Plus className="h-3.5 w-3.5" />
              Create Key
            </button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <table className="w-full text-left text-xs tabular-nums">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 font-medium">Name</th>
                  <th className="py-2 font-medium">Adapter</th>
                  <th className="py-2 font-medium">Key Preview</th>
                  <th className="py-2 font-medium">Status</th>
                  <th className="py-2 text-right font-medium">Synced</th>
                  <th className="py-2 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {connections.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2.5 font-medium text-slate-900">{c.name}</td>
                    <td className="py-2.5 uppercase text-slate-600">{c.adapterType}</td>
                    <td className="py-2.5 font-mono text-slate-600">{c.apiKeyPreview}</td>
                    <td className="py-2.5">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[11px] font-medium capitalize ${
                          c.status === 'connected'
                            ? 'bg-emerald-50 text-emerald-700'
                            : c.status === 'error'
                              ? 'bg-red-50 text-red-700'
                              : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {c.status}
                      </span>
                    </td>
                    <td className="py-2.5 text-right font-mono">{c.totalSynced}</td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleTestApi(c.id)}
                          className="rounded border border-slate-200 px-2 py-1 text-[11px] hover:bg-slate-50"
                          title="Test API"
                        >
                          <RefreshCw className="inline h-3 w-3 mr-1" />Test
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRotateKey(c.id)}
                          className="rounded border border-slate-200 px-2 py-1 text-[11px] hover:bg-slate-50"
                        >
                          <KeyRound className="inline h-3 w-3 mr-1" />Rotate
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRevoke(c.id)}
                          className="rounded border border-red-200 px-2 py-1 text-[11px] text-red-700 hover:bg-red-50"
                        >
                          <ShieldOff className="inline h-3 w-3 mr-1" />Revoke
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'history' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="font-display text-base font-semibold text-slate-950">POS Synchronization Logs</h2>
          {logs.length === 0 ? (
            <p className="mt-4 text-xs text-slate-500">No synchronization events logged yet.</p>
          ) : (
            <table className="mt-3 w-full text-left text-xs tabular-nums">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 font-medium">Timestamp</th>
                  <th className="py-2 font-medium">Connection</th>
                  <th className="py-2 font-medium">Status</th>
                  <th className="py-2 text-right font-medium">Inserted</th>
                  <th className="py-2 text-right font-medium">Duplicates</th>
                  <th className="py-2 pl-3 font-medium">Message</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2 font-mono text-[11px] text-slate-500">{l.timestamp.slice(0, 19).replace('T', ' ')}</td>
                    <td className="py-2 font-medium">{l.connectionName}</td>
                    <td className="py-2 capitalize">{l.status}</td>
                    <td className="py-2 text-right font-mono text-emerald-700">{l.recordsInserted}</td>
                    <td className="py-2 text-right font-mono text-slate-500">{l.duplicatesSkipped}</td>
                    <td className="py-2 pl-3 text-slate-600">{l.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {subTab === 'manual' && (
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="font-display text-base font-bold text-slate-950">Manual CSV, Excel &amp; PDF Import for Legacy POS Software</h2>
          <p className="mt-2 text-sm text-slate-600">
            For billing software without API or database access, export your daily bills to CSV, Excel, or PDF and upload them in Sales Management with automatic column alias mapping and preview.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('sales')}
            className="mt-4 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
          >
            Open Sales Management Importer →
          </button>
        </div>
      )}
    </div>
  );
};
