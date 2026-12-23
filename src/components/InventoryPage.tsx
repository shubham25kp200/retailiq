import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Edit3, Package, Plus, X } from 'lucide-react';
import type { DatasetMode, InventoryMovement, Product } from '../types/retailiq';
import { apiFetch } from '../services/api';
import { formatINR, formatIndianNumber } from '../utils/format';

interface InventoryPageProps {
  datasetMode: DatasetMode;
  refreshTrigger: number;
  onDataChanged: () => void;
}

export const InventoryPage: React.FC<InventoryPageProps> = ({ datasetMode, refreshTrigger, onDataChanged }) => {
  const [products, setProducts] = useState<Product[]>([]);
  const [movements, setMovements] = useState<InventoryMovement[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [newProd, setNewProd] = useState({
    name: '',
    sku: '',
    category: 'Grains & Staples',
    unit: 'pcs',
    sellingPrice: 100,
    costPrice: 70,
    stock: 50,
    minStockLevel: 15,
    confirmedIncomingStock: 0,
    leadTimeDays: 4,
    location: 'Main Counter',
  });

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ products: Product[]; movements: InventoryMovement[] }>(`/api/products?datasetMode=${datasetMode}`);
      setProducts(res.products);
      setMovements(res.movements);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datasetMode, refreshTrigger]);

  const stats = useMemo(() => {
    const valuationCost = products.reduce((a, p) => a + p.stock * p.costPrice, 0);
    const valuationRetail = products.reduce((a, p) => a + p.stock * p.sellingPrice, 0);
    const lowStock = products.filter((p) => p.stock > 0 && p.stock <= p.minStockLevel);
    const outOfStock = products.filter((p) => p.stock <= 0);
    return { valuationCost, valuationRetail, lowStock, outOfStock };
  }, [products]);

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/products', {
        method: 'POST',
        body: JSON.stringify({ ...newProd, datasetMode }),
      });
      setShowAdd(false);
      setNewProd({
        name: '',
        sku: '',
        category: 'Grains & Staples',
        unit: 'pcs',
        sellingPrice: 100,
        costPrice: 70,
        stock: 50,
        minStockLevel: 15,
        confirmedIncomingStock: 0,
        leadTimeDays: 4,
        location: 'Main Counter',
      });
      onDataChanged();
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add product');
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setError(null);
    try {
      await apiFetch(`/api/products/${editing.id}`, {
        method: 'PUT',
        body: JSON.stringify(editing),
      });
      setEditing(null);
      onDataChanged();
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update product');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950">Inventory Management</h1>
          <p className="mt-1 text-sm text-slate-600">
            Track SKU stock levels, purchase costs, incoming supplier shipments, and real-time stock valuation ({datasetMode === 'demo' ? 'Demo Inventory' : 'Real Business Inventory'}).
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAdd(true)}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
        >
          <Plus className="h-4 w-4" />
          Add New Product
        </button>
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</div>}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <span className="text-xs text-slate-500">Stock Valuation (Cost)</span>
          <p className="mt-1.5 font-mono text-xl font-bold text-slate-950 tabular-nums">{formatINR(stats.valuationCost, 0)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <span className="text-xs text-slate-500">Potential Retail Value</span>
          <p className="mt-1.5 font-mono text-xl font-bold text-emerald-700 tabular-nums">{formatINR(stats.valuationRetail, 0)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <span className="text-xs text-slate-500">Low-Stock Alerts</span>
          <p className="mt-1.5 font-mono text-xl font-bold text-amber-700 tabular-nums">{stats.lowStock.length} SKUs</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <span className="text-xs text-slate-500">Out of Stock</span>
          <p className={`mt-1.5 font-mono text-xl font-bold tabular-nums ${stats.outOfStock.length > 0 ? 'text-red-600' : 'text-slate-900'}`}>
            {stats.outOfStock.length} SKUs
          </p>
        </div>
      </div>

      {(stats.lowStock.length > 0 || stats.outOfStock.length > 0) && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <div>
            <strong>Stock Alert:</strong> {stats.outOfStock.length} out-of-stock and {stats.lowStock.length} low-stock product(s) require attention:{' '}
            {[...stats.outOfStock, ...stats.lowStock].map((p) => p.name).join(', ')}.
          </div>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        {loading ? (
          <div className="h-64 animate-pulse rounded-lg bg-slate-50" />
        ) : products.length === 0 ? (
          <div className="py-12 text-center">
            <Package className="mx-auto h-9 w-9 text-slate-400" />
            <p className="mt-3 text-sm text-slate-600">No products in this dataset yet. Add your first product to track inventory.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 font-medium">Product / SKU</th>
                  <th className="py-2 font-medium">Category</th>
                  <th className="py-2 text-right font-medium">Cost Price</th>
                  <th className="py-2 text-right font-medium">Selling Price</th>
                  <th className="py-2 text-right font-medium">Available</th>
                  <th className="py-2 text-right font-medium">Incoming</th>
                  <th className="py-2 text-right font-medium">Min Level</th>
                  <th className="py-2 text-right font-medium">Stock Value</th>
                  <th className="py-2 font-medium pl-3">Status</th>
                  <th className="py-2 text-right font-medium">Edit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {products.map((p) => {
                  const status = p.stock <= 0 ? 'Out of Stock' : p.stock <= p.minStockLevel ? 'Low Stock' : 'Healthy';
                  return (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="py-2.5">
                        <div className="font-medium text-slate-900">{p.name}</div>
                        <div className="text-[11px] font-mono text-slate-500">{p.sku}</div>
                      </td>
                      <td className="py-2.5 text-slate-600">{p.category}</td>
                      <td className="py-2.5 text-right font-mono">{formatINR(p.costPrice, 0)}</td>
                      <td className="py-2.5 text-right font-mono">{formatINR(p.sellingPrice, 0)}</td>
                      <td className="py-2.5 text-right font-mono font-semibold">{formatIndianNumber(p.stock)} {p.unit}</td>
                      <td className="py-2.5 text-right font-mono text-blue-700">{p.confirmedIncomingStock}</td>
                      <td className="py-2.5 text-right font-mono text-slate-500">{p.minStockLevel}</td>
                      <td className="py-2.5 text-right font-mono">{formatINR(p.stock * p.costPrice, 0)}</td>
                      <td className="py-2.5 pl-3">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                            status === 'Out of Stock'
                              ? 'bg-red-50 text-red-700'
                              : status === 'Low Stock'
                                ? 'bg-amber-50 text-amber-800'
                                : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {status}
                        </span>
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => setEditing({ ...p })}
                          className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Inventory Movement Ledger */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="font-display text-base font-semibold text-slate-950">Recent Inventory Movements</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 font-medium">Timestamp</th>
                <th className="py-2 font-medium">Product</th>
                <th className="py-2 font-medium">Type</th>
                <th className="py-2 text-right font-medium">Change</th>
                <th className="py-2 text-right font-medium">Balance</th>
                <th className="py-2 pl-3 font-medium">Reference</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {movements.slice(0, 15).map((m) => (
                <tr key={m.id}>
                  <td className="py-2 font-mono text-[11px] text-slate-500">{m.timestamp.slice(0, 16).replace('T', ' ')}</td>
                  <td className="py-2 font-medium text-slate-900">{m.productName}</td>
                  <td className="py-2 capitalize text-slate-600">{m.type}</td>
                  <td className={`py-2 text-right font-mono font-semibold ${m.quantityDelta >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                    {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                  </td>
                  <td className="py-2 text-right font-mono">{m.stockAfter}</td>
                  <td className="py-2 pl-3 text-slate-500">{m.referenceId} · {m.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Product Modals */}
      {(showAdd || editing) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="font-display text-base font-bold text-slate-950">
                {editing ? `Edit ${editing.name}` : 'Add New Product'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setShowAdd(false);
                  setEditing(null);
                }}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={editing ? handleSaveEdit : handleAddProduct} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700">Product Name</label>
                  <input
                    type="text"
                    required
                    value={editing ? editing.name : newProd.name}
                    onChange={(e) =>
                      editing ? setEditing({ ...editing, name: e.target.value }) : setNewProd({ ...newProd, name: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700">Category</label>
                  <input
                    type="text"
                    required
                    value={editing ? editing.category : newProd.category}
                    onChange={(e) =>
                      editing ? setEditing({ ...editing, category: e.target.value }) : setNewProd({ ...newProd, category: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700">Cost Price (₹)</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={editing ? editing.costPrice : newProd.costPrice}
                    onChange={(e) =>
                      editing
                        ? setEditing({ ...editing, costPrice: Number(e.target.value) })
                        : setNewProd({ ...newProd, costPrice: Number(e.target.value) })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700">Selling Price (₹)</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={editing ? editing.sellingPrice : newProd.sellingPrice}
                    onChange={(e) =>
                      editing
                        ? setEditing({ ...editing, sellingPrice: Number(e.target.value) })
                        : setNewProd({ ...newProd, sellingPrice: Number(e.target.value) })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700">Available Stock</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={editing ? editing.stock : newProd.stock}
                    onChange={(e) =>
                      editing
                        ? setEditing({ ...editing, stock: Number(e.target.value) })
                        : setNewProd({ ...newProd, stock: Number(e.target.value) })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700">Confirmed Incoming</label>
                  <input
                    type="number"
                    min={0}
                    value={editing ? editing.confirmedIncomingStock : newProd.confirmedIncomingStock}
                    onChange={(e) =>
                      editing
                        ? setEditing({ ...editing, confirmedIncomingStock: Number(e.target.value) })
                        : setNewProd({ ...newProd, confirmedIncomingStock: Number(e.target.value) })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700">Min Stock Level</label>
                  <input
                    type="number"
                    min={0}
                    value={editing ? editing.minStockLevel : newProd.minStockLevel}
                    onChange={(e) =>
                      editing
                        ? setEditing({ ...editing, minStockLevel: Number(e.target.value) })
                        : setNewProd({ ...newProd, minStockLevel: Number(e.target.value) })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700">Unit (kg/pack/pcs)</label>
                  <input
                    type="text"
                    value={editing ? editing.unit : newProd.unit}
                    onChange={(e) =>
                      editing ? setEditing({ ...editing, unit: e.target.value }) : setNewProd({ ...newProd, unit: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowAdd(false);
                    setEditing(null);
                  }}
                  className="rounded-lg border border-slate-300 px-4 py-2"
                >
                  Cancel
                </button>
                <button type="submit" className="rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white">
                  {editing ? 'Save Product' : 'Create Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
