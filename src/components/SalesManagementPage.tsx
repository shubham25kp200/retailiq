import React, { useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  CheckCircle2,
  Edit3,
  FileUp,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DatasetMode,
  PaymentMethod,
  Product,
  SaleStatus,
  SaleTransaction,
} from '../types/retailiq';
import { apiFetch } from '../services/api';
import {
  formatINR,
  formatIndianNumber,
  getLocalBusinessDate,
  parseFlexibleDate,
  parseFlexibleNumber,
} from '../utils/format';

interface SalesManagementPageProps {
  datasetMode: DatasetMode;
  refreshTrigger: number;
  onDataChanged: () => void;
}

interface ParsedImportRow {
  transactionId?: string;
  date: string;
  productName: string;
  category: string;
  quantity: number;
  sellingPrice: number;
  costPrice: number;
  discount: number;
  revenue?: number;
  paymentMethod: string;
}

export const SalesManagementPage: React.FC<SalesManagementPageProps> = ({
  datasetMode,
  refreshTrigger,
  onDataChanged,
}) => {
  const [sales, setSales] = useState<SaleTransaction[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Add Sale Modal
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({
    productId: '',
    productName: '',
    category: 'Grains & Staples',
    quantity: 1,
    sellingPrice: 100,
    costPrice: 70,
    discount: 0,
    date: getLocalBusinessDate('Asia/Kolkata', 0),
    paymentMethod: 'UPI' as PaymentMethod,
    status: 'completed' as SaleStatus,
    location: 'Main Counter',
  });

  // Edit Modal
  const [editingSale, setEditingSale] = useState<SaleTransaction | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SaleTransaction | null>(null);
  const [detailSale, setDetailSale] = useState<SaleTransaction | null>(null);

  // Import Preview
  const [importPreview, setImportPreview] = useState<ParsedImportRow[] | null>(null);
  const [importMeta, setImportMeta] = useState<{
    fileName: string;
    method: string;
    warnings: string[];
  } | null>(null);
  const [parsingImport, setParsingImport] = useState(false);
  const [importing, setImporting] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ datasetMode });
      if (search.trim()) params.set('search', search.trim());
      if (paymentFilter !== 'ALL') params.set('paymentMethod', paymentFilter);
      if (startDate) params.set('startDate', startDate);
      if (endDate) params.set('endDate', endDate);

      const [salesRes, prodRes] = await Promise.all([
        apiFetch<{ sales: SaleTransaction[]; totalCount: number }>(`/api/sales?${params.toString()}`),
        apiFetch<{ products: Product[] }>(`/api/products?datasetMode=${datasetMode}`),
      ]);
      setSales(salesRes.sales);
      setProducts(prodRes.products);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load sales transactions');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datasetMode, search, paymentFilter, startDate, endDate, refreshTrigger]);

  const handleSelectExistingProduct = (prodId: string) => {
    const p = products.find((x) => x.id === prodId);
    if (!p) {
      setForm({ ...form, productId: '' });
      return;
    }
    setForm({
      ...form,
      productId: p.id,
      productName: p.name,
      category: p.category,
      sellingPrice: p.sellingPrice,
      costPrice: p.costPrice,
      location: p.location,
    });
  };

  const handleCreateSale = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/sales', {
        method: 'POST',
        body: JSON.stringify({ ...form, datasetMode }),
      });
      setShowAdd(false);
      setNotice('Transaction recorded. Dashboard KPIs, inventory, and AI Purchase Planner updated.');
      onDataChanged();
      loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create sale');
    }
  };

  const handleUpdateSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSale) return;
    try {
      await apiFetch(`/api/sales/${editingSale.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          quantity: editingSale.quantity,
          sellingPrice: editingSale.sellingPrice,
          costPrice: editingSale.costPrice,
          discount: editingSale.discount,
          date: editingSale.date,
          paymentMethod: editingSale.paymentMethod,
          status: editingSale.status,
        }),
      });
      setEditingSale(null);
      setNotice('Transaction updated and metrics recalculated.');
      onDataChanged();
      loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update transaction');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiFetch(`/api/sales/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      setNotice('Transaction deleted and stock restored.');
      onDataChanged();
      loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete transaction');
    }
  };

  const fileToBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsDataURL(file);
    });

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setNotice(null);
    setParsingImport(true);
    try {
      if (file.name.toLowerCase().endsWith('.pdf')) {
        const base64Data = await fileToBase64(file);
        const parsed = await apiFetch<{
          rows: ParsedImportRow[];
          pageCount: number;
          extractionMethod: 'selectable_table' | 'gemini_ocr';
          warnings: string[];
        }>('/api/sales/parse-pdf', {
          method: 'POST',
          body: JSON.stringify({ base64Data }),
        });
        if (!parsed.rows || parsed.rows.length === 0) {
          setError('No sales rows could be extracted from this PDF.');
          return;
        }
        setImportPreview(parsed.rows);
        setImportMeta({
          fileName: file.name,
          method:
            parsed.extractionMethod === 'gemini_ocr'
              ? `OCR Fallback (${parsed.pageCount} page${parsed.pageCount === 1 ? '' : 's'})`
              : `PDF Table Extraction (${parsed.pageCount} page${parsed.pageCount === 1 ? '' : 's'})`,
          warnings: parsed.warnings || [],
        });
        return;
      }

      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array', cellDates: true });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
      if (rawRows.length === 0) {
        setError('Uploaded file contains no rows.');
        return;
      }

      const pick = (row: Record<string, unknown>, aliases: string[]) => {
        for (const k of Object.keys(row)) {
          const norm = k.trim().toLowerCase().replace(/[:_]/g, ' ').replace(/\s+/g, ' ');
          if (aliases.includes(norm)) return row[k];
        }
        for (const k of Object.keys(row)) {
          const norm = k.trim().toLowerCase().replace(/[:_]/g, ' ').replace(/\s+/g, ' ');
          if (aliases.some((a) => norm.includes(a) && norm.length <= a.length + 10)) return row[k];
        }
        return undefined;
      };

      const todayFallback = getLocalBusinessDate('Asia/Kolkata', 0);
      const mapped: ParsedImportRow[] = rawRows
        .map((r) => {
          const productName = String(
            pick(r, ['product', 'product name', 'productname', 'item', 'item name', 'particulars', 'description']) ?? ''
          ).trim();
          const qtyRaw = parseFlexibleNumber(pick(r, ['quantity', 'qty', 'units', 'units sold', 'nos', 'pcs']));
          const qty = Number.isFinite(qtyRaw) && qtyRaw > 0 ? qtyRaw : 1;
          const sellRaw = parseFlexibleNumber(
            pick(r, ['selling price', 'sellingprice', 'price', 'unit price', 'rate', 'mrp'])
          );
          const revRaw = parseFlexibleNumber(
            pick(r, ['revenue', 'total', 'sales amount', 'amount', 'total amount', 'net amount', 'line total', 'gross'])
          );
          const discRaw = parseFlexibleNumber(pick(r, ['discount', 'disc', 'rebate']));
          const discount = Number.isFinite(discRaw) && discRaw >= 0 ? discRaw : 0;

          const derivedSell =
            Number.isFinite(sellRaw) && sellRaw > 0
              ? sellRaw
              : qty > 0 && Number.isFinite(revRaw) && revRaw > 0
                ? (revRaw + discount) / qty
                : 0;

          const costRaw = parseFlexibleNumber(
            pick(r, ['cost', 'cost price', 'costprice', 'purchase price', 'buy price', 'unit cost', 'cogs'])
          );
          const costPrice =
            Number.isFinite(costRaw) && costRaw >= 0
              ? costRaw
              : Math.round(derivedSell * 0.75 * 100) / 100;

          const dateVal = pick(r, ['date', 'transaction date', 'order date', 'sale date', 'bill date', 'sale_date']);
          const date = parseFlexibleDate(dateVal, todayFallback);
          const revenue =
            Number.isFinite(revRaw) && revRaw > 0
              ? revRaw
              : Math.max(0, Math.round((qty * derivedSell - discount) * 100) / 100);

          return {
            transactionId: String(pick(r, ['transaction id', 'transactionid', 'txn id', 'bill no', 'invoice no', 'invoice']) ?? '').trim(),
            date,
            productName,
            category: String(pick(r, ['category', 'department', 'dept', 'group']) ?? 'Imported Retail').trim() || 'Imported Retail',
            quantity: qty,
            sellingPrice: Math.round(derivedSell * 100) / 100,
            costPrice: Math.round(costPrice * 100) / 100,
            discount: Math.round(discount * 100) / 100,
            revenue: Math.round(revenue * 100) / 100,
            paymentMethod: String(pick(r, ['payment method', 'paymentmethod', 'payment', 'mode', 'pay mode']) ?? 'UPI').trim() || 'UPI',
          };
        })
        .filter((r) => r.productName && r.sellingPrice > 0);

      if (mapped.length === 0) {
        setError('Could not identify Product and Selling Price/Revenue columns. Ensure headers like Product, Quantity, Selling Price, Date.');
        return;
      }
      setImportPreview(mapped);
      setImportMeta({ fileName: file.name, method: 'Spreadsheet Import', warnings: [] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to parse uploaded CSV, Excel, or PDF file.');
    } finally {
      setParsingImport(false);
      e.target.value = '';
    }
  };

  const handleConfirmImport = async () => {
    if (!importPreview) return;
    setImporting(true);
    try {
      const res = await apiFetch<{ inserted: number; skipped: number }>('/api/sales/import', {
        method: 'POST',
        body: JSON.stringify({ datasetMode, rows: importPreview }),
      });
      setImportPreview(null);
      setNotice(`Imported ${res.inserted} transaction(s). ${res.skipped} duplicate/invalid row(s) skipped.`);
      onDataChanged();
      loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setImporting(false);
    }
  };

  const previewRev = Math.max(0, form.quantity * form.sellingPrice - form.discount);
  const previewCogs = form.quantity * form.costPrice;
  const previewProfit = previewRev - previewCogs;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950">Sales Management</h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage transactions, handle returns/cancellations, and import CSV, Excel, or PDF billing reports ({datasetMode === 'demo' ? 'Demo Mode' : 'Real Business Mode'}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50">
            <FileUp className="h-4 w-4 text-blue-700" />
            {parsingImport ? 'Extracting File...' : 'Import CSV / Excel / PDF'}
            <input type="file" accept=".csv,.xlsx,.xls,.pdf" onChange={handleFileUpload} className="hidden" disabled={parsingImport} />
          </label>
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
          >
            <Plus className="h-4 w-4" />
            Add New Sale
          </button>
        </div>
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs font-medium text-red-700">{error}</div>}
      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Import Preview Banner */}
      {importPreview && (
        <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-950">
                Import Preview ({importPreview.length} valid records ready)
              </h2>
              <p className="text-xs text-slate-600">
                {importMeta ? `${importMeta.fileName} · ${importMeta.method} · ` : ''}
                Review mapped columns before committing to {datasetMode === 'demo' ? 'Demo' : 'Real Business'} database.
              </p>
              {importMeta?.warnings.map((w) => (
                <p key={w} className="mt-1 text-[11px] font-medium text-amber-800">• {w}</p>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setImportPreview(null);
                  setImportMeta(null);
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={importing}
                onClick={handleConfirmImport}
                className="rounded-lg bg-blue-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
              >
                {importing ? 'Importing...' : `Confirm Import (${importPreview.length})`}
              </button>
            </div>
          </div>
          <div className="mt-3 max-h-56 overflow-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="p-2 font-medium">Date</th>
                  <th className="p-2 font-medium">Product</th>
                  <th className="p-2 font-medium">Category</th>
                  <th className="p-2 text-right font-medium">Qty</th>
                  <th className="p-2 text-right font-medium">Sell Price</th>
                  <th className="p-2 text-right font-medium">Cost Price</th>
                  <th className="p-2 text-right font-medium">Revenue</th>
                  <th className="p-2 font-medium">Payment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {importPreview.slice(0, 15).map((r, idx) => (
                  <tr key={idx}>
                    <td className="p-2 font-mono">{r.date}</td>
                    <td className="p-2 font-medium text-slate-900">{r.productName}</td>
                    <td className="p-2 text-slate-600">{r.category}</td>
                    <td className="p-2 text-right font-mono">{r.quantity}</td>
                    <td className="p-2 text-right font-mono">{formatINR(r.sellingPrice)}</td>
                    <td className="p-2 text-right font-mono text-slate-600">{formatINR(r.costPrice)}</td>
                    <td className="p-2 text-right font-mono font-semibold">{formatINR(r.revenue ?? Math.max(0, r.quantity * r.sellingPrice - r.discount))}</td>
                    <td className="p-2">{r.paymentMethod}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Search & Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by product name or transaction ID..."
            className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-xs focus:border-blue-600 focus:outline-none"
          />
        </div>
        <select
          value={paymentFilter}
          onChange={(e) => setPaymentFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
        >
          <option value="ALL">All Payment Methods</option>
          <option value="UPI">UPI</option>
          <option value="Cash">Cash</option>
          <option value="Card">Card</option>
          <option value="NetBanking">NetBanking</option>
        </select>
        <input
          type="date"
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
          className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
          aria-label="Filter from date"
        />
        <input
          type="date"
          value={endDate}
          onChange={(e) => setEndDate(e.target.value)}
          className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
          aria-label="Filter to date"
        />
      </div>

      {/* Transactions Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        {loading ? (
          <div className="h-64 animate-pulse rounded-lg bg-slate-50" />
        ) : sales.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500">
            No matching sales transactions found. Click <strong>Add New Sale</strong> or import a CSV/Excel file to get started.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-2 font-medium">Transaction ID</th>
                  <th className="py-2 px-2 font-medium">Date</th>
                  <th className="py-2 px-2 font-medium">Product</th>
                  <th className="py-2 px-2 text-right font-medium">Qty</th>
                  <th className="py-2 px-2 text-right font-medium">Price</th>
                  <th className="py-2 px-2 text-right font-medium">Discount</th>
                  <th className="py-2 px-2 text-right font-medium">Revenue</th>
                  <th className="py-2 px-2 text-right font-medium">Gross Profit</th>
                  <th className="py-2 px-2 font-medium">Payment</th>
                  <th className="py-2 px-2 font-medium">Status</th>
                  <th className="py-2 pl-2 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {sales.slice(0, 100).map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-2 font-mono text-[11px] text-slate-700">
                      <button type="button" onClick={() => setDetailSale(s)} className="hover:text-blue-700 hover:underline">
                        {s.transactionId}
                      </button>
                    </td>
                    <td className="py-2.5 px-2 font-mono text-slate-600">{s.date}</td>
                    <td className="py-2.5 px-2">
                      <div className="font-medium text-slate-900">{s.productName}</div>
                      <div className="text-[11px] text-slate-500">{s.category} · {s.source.toUpperCase()}</div>
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono">{formatIndianNumber(s.quantity)}</td>
                    <td className="py-2.5 px-2 text-right font-mono">{formatINR(s.sellingPrice, 0)}</td>
                    <td className="py-2.5 px-2 text-right font-mono text-slate-500">{formatINR(s.discount, 0)}</td>
                    <td className="py-2.5 px-2 text-right font-mono font-semibold text-slate-900">
                      {s.status === 'completed' ? formatINR(s.revenue, 0) : '₹0 (Excl.)'}
                    </td>
                    <td className={`py-2.5 px-2 text-right font-mono font-medium ${s.grossProfit >= 0 && s.status === 'completed' ? 'text-emerald-700' : 'text-slate-500'}`}>
                      {s.status === 'completed' ? formatINR(s.grossProfit, 0) : '—'}
                    </td>
                    <td className="py-2.5 px-2 text-slate-700">{s.paymentMethod}</td>
                    <td className="py-2.5 px-2">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[11px] font-medium capitalize ${
                          s.status === 'completed'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-red-50 text-red-700'
                        }`}
                      >
                        {s.status}
                      </span>
                    </td>
                    <td className="py-2.5 pl-2 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingSale({ ...s })}
                          className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          aria-label="Edit sale"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(s)}
                          className="rounded p-1 text-slate-500 hover:bg-red-50 hover:text-red-600"
                          aria-label="Delete sale"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Sale Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="font-display text-base font-bold text-slate-950">Record New Sale</h2>
              <button type="button" onClick={() => setShowAdd(false)} className="text-slate-400 hover:text-slate-700">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreateSale} className="mt-4 space-y-3 text-xs">
              {products.length > 0 && (
                <div>
                  <label className="block font-medium text-slate-700">Quick-Fill Existing Catalog Product</label>
                  <select
                    value={form.productId}
                    onChange={(e) => handleSelectExistingProduct(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    <option value="">-- Or enter a new product below --</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} (Stock: {p.stock} · Sell {formatINR(p.sellingPrice, 0)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700">Product Name</label>
                  <input
                    type="text"
                    required
                    value={form.productName}
                    onChange={(e) => setForm({ ...form, productName: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                    placeholder="India Gate Basmati Rice"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700">Category</label>
                  <input
                    type="text"
                    required
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-4 gap-3">
                <div>
                  <label className="block font-medium text-slate-700">Quantity</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={form.quantity}
                    onChange={(e) => setForm({ ...form, quantity: Math.max(1, Number(e.target.value)) })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700">Sell Price (₹)</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={form.sellingPrice}
                    onChange={(e) => setForm({ ...form, sellingPrice: Math.max(0, Number(e.target.value)) })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700">Cost Price (₹)</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={form.costPrice}
                    onChange={(e) => setForm({ ...form, costPrice: Math.max(0, Number(e.target.value)) })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700">Discount (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={form.discount}
                    onChange={(e) => setForm({ ...form, discount: Math.max(0, Number(e.target.value)) })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700">Sale Date</label>
                  <input
                    type="date"
                    required
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700">Payment Method</label>
                  <select
                    value={form.paymentMethod}
                    onChange={(e) => setForm({ ...form, paymentMethod: e.target.value as PaymentMethod })}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                  >
                    <option value="UPI">UPI</option>
                    <option value="Cash">Cash</option>
                    <option value="Card">Card</option>
                    <option value="NetBanking">NetBanking</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700">Status</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as SaleStatus })}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                  >
                    <option value="completed">Completed</option>
                    <option value="cancelled">Cancelled</option>
                    <option value="returned">Returned</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono tabular-nums">
                <span>Revenue: <strong>{formatINR(previewRev)}</strong></span>
                <span>COGS: <strong>{formatINR(previewCogs)}</strong></span>
                <span className={previewProfit >= 0 ? 'text-emerald-700' : 'text-red-600'}>
                  Gross Profit: <strong>{formatINR(previewProfit)}</strong>
                </span>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowAdd(false)} className="rounded-lg border border-slate-300 px-4 py-2 font-medium text-slate-700">
                  Cancel
                </button>
                <button type="submit" className="rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800">
                  Save Transaction
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Sale Modal */}
      {editingSale && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="font-display text-base font-bold text-slate-950">Edit {editingSale.transactionId}</h2>
              <button type="button" onClick={() => setEditingSale(null)} className="text-slate-400 hover:text-slate-700">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleUpdateSale} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700">Quantity</label>
                  <input
                    type="number"
                    min={1}
                    value={editingSale.quantity}
                    onChange={(e) => setEditingSale({ ...editingSale, quantity: Math.max(1, Number(e.target.value)) })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700">Selling Price (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={editingSale.sellingPrice}
                    onChange={(e) => setEditingSale({ ...editingSale, sellingPrice: Math.max(0, Number(e.target.value)) })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700">Cost Price (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={editingSale.costPrice}
                    onChange={(e) => setEditingSale({ ...editingSale, costPrice: Math.max(0, Number(e.target.value)) })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700">Discount (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={editingSale.discount}
                    onChange={(e) => setEditingSale({ ...editingSale, discount: Math.max(0, Number(e.target.value)) })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700">Date</label>
                  <input
                    type="date"
                    value={editingSale.date}
                    onChange={(e) => setEditingSale({ ...editingSale, date: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700">Status</label>
                  <select
                    value={editingSale.status}
                    onChange={(e) => setEditingSale({ ...editingSale, status: e.target.value as SaleStatus })}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                  >
                    <option value="completed">Completed</option>
                    <option value="cancelled">Cancelled</option>
                    <option value="returned">Returned</option>
                    <option value="refunded">Refunded</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditingSale(null)} className="rounded-lg border border-slate-300 px-4 py-2">Cancel</button>
                <button type="submit" className="rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white">Save Changes</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h2 className="font-display text-base font-bold text-slate-950">Delete Transaction?</h2>
            <p className="mt-2 text-xs text-slate-600">
              Delete <strong>{deleteTarget.transactionId}</strong> ({deleteTarget.productName} · {formatINR(deleteTarget.revenue)})? Associated inventory stock will be restored automatically.
            </p>
            <div className="mt-5 flex justify-end gap-2 text-xs">
              <button type="button" onClick={() => setDeleteTarget(null)} className="rounded-lg border border-slate-300 px-4 py-2">Cancel</button>
              <button type="button" onClick={handleConfirmDelete} className="rounded-lg bg-red-600 px-4 py-2 font-semibold text-white hover:bg-red-700">Delete</button>
            </div>
          </div>
        </div>
      )}

      {/* Transaction Detail Modal */}
      {detailSale && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="font-display text-base font-bold text-slate-950">{detailSale.transactionId}</h2>
              <button type="button" onClick={() => setDetailSale(null)} className="text-slate-400 hover:text-slate-700">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 space-y-2 text-xs tabular-nums">
              <div className="flex justify-between"><span className="text-slate-500">Product</span><span className="font-medium">{detailSale.productName}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Category</span><span>{detailSale.category}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Date &amp; Source</span><span>{detailSale.date} · {detailSale.source.toUpperCase()}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Quantity</span><span className="font-mono">{detailSale.quantity}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Selling Price</span><span className="font-mono">{formatINR(detailSale.sellingPrice)}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Cost Price</span><span className="font-mono">{formatINR(detailSale.costPrice)}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Discount</span><span className="font-mono">{formatINR(detailSale.discount)}</span></div>
              <div className="flex justify-between border-t border-slate-200 pt-2 font-semibold"><span>Total Revenue</span><span className="font-mono">{formatINR(detailSale.revenue)}</span></div>
              <div className="flex justify-between font-semibold text-emerald-700"><span>Gross Profit</span><span className="font-mono">{formatINR(detailSale.grossProfit)}</span></div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
