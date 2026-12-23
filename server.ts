import express, { type Request, type Response, type NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';

import {
  getDb,
  saveDb,
  resetDemoDataForBusiness,
  ensureDemoDataForBusiness,
  type StoredPOSConnection,
} from './server/db.ts';
import { computeDashboardAnalytics, resolveDateRange } from './server/analytics.ts';
import { forecastSeries, type TimeSeriesInputPoint } from './server/ml/forecasting.ts';
import { generatePurchasePlannerPredictions } from './server/ml/purchasePlanner.ts';
import { parseSalesPdf } from './server/pdfParser.ts';
import type {
  DatasetMode,
  DateRangePreset,
  PlannerConfig,
  Product,
  SaleTransaction,
  PurchasePlan,
  PaymentMethod,
} from './src/types/retailiq.ts';
import { getDefaultTargetMonth, getLocalBusinessDate, parseFlexibleDate, parseFlexibleNumber } from './src/utils/format.ts';

dotenv.config();

const PORT = 3000;
const JWT_SECRET = process.env.JWT_SECRET || crypto.createHash('sha256').update('retailiq-local-dev-secret-2026').digest('hex');

interface AuthPayload {
  userId: string;
  businessId: string;
  role: string;
  email: string;
}

interface AuthedRequest extends Request {
  auth?: AuthPayload;
}

// SSE client registry per businessId for real-time live sales updates
const sseClients = new Map<string, Set<Response>>();

function broadcastEvent(businessId: string, event: string, data: unknown): void {
  const clients = sseClients.get(businessId);
  if (!clients) return;
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) {
    try {
      res.write(payload);
    } catch {
      clients.delete(res);
    }
  }
}

function authMiddleware(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ')
    ? header.slice(7)
    : typeof req.query.token === 'string'
      ? req.query.token
      : '';
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as AuthPayload;
    req.auth = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired session token' });
  }
}

function parseDatasetMode(val: unknown): DatasetMode {
  return val === 'real' ? 'real' : 'demo';
}

function signToken(payload: AuthPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '7d' });
}

function getBusinessContext(businessId: string) {
  const db = getDb();
  const business = db.businesses.find((b) => b.id === businessId);
  const timeZone = business?.timezone || 'Asia/Kolkata';
  return { db, business, timeZone };
}

function applySaleInventoryDelta(
  db: ReturnType<typeof getDb>,
  sale: SaleTransaction,
  direction: 1 | -1, // -1 reduces stock (new completed sale), +1 restores stock (deleted/cancelled)
  note: string
): void {
  if (sale.status !== 'completed') return;
  const prod = db.products.find(
    (p) => p.id === sale.productId && p.businessId === sale.businessId && p.isDemo === sale.isDemo
  );
  if (!prod) return;
  const delta = direction * sale.quantity;
  prod.stock = Math.max(0, prod.stock + delta);
  prod.updatedAt = new Date().toISOString();
  db.movements.unshift({
    id: crypto.randomUUID(),
    businessId: sale.businessId,
    isDemo: sale.isDemo,
    productId: prod.id,
    productName: prod.name,
    type: direction < 0 ? 'sale' : 'return',
    quantityDelta: delta,
    stockAfter: prod.stock,
    referenceId: sale.transactionId,
    note,
    timestamp: new Date().toISOString(),
  });
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  // Ensure DB is initialized on boot
  getDb();

  // -------------------------------------------------------------------------
  // Public Config & Health
  // -------------------------------------------------------------------------
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'RetailIQ API', timestamp: new Date().toISOString() });
  });

  app.get('/api/pricing', (_req, res) => {
    try {
      const raw = fs.readFileSync(path.resolve(process.cwd(), 'config/pricing.json'), 'utf-8');
      res.json(JSON.parse(raw));
    } catch {
      res.status(500).json({ error: 'Unable to load pricing configuration' });
    }
  });

  // -------------------------------------------------------------------------
  // Authentication Endpoints
  // -------------------------------------------------------------------------
  app.post('/api/auth/register', (req, res) => {
    const { name, email, password, businessName, gstin, timezone } = req.body ?? {};
    if (!name || !email || !password || !businessName) {
      res.status(400).json({ error: 'Name, email, password, and business name are required.' });
      return;
    }
    const db = getDb();
    const normalizedEmail = String(email).trim().toLowerCase();
    if (db.users.some((u) => u.email === normalizedEmail)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const businessId = `biz-${crypto.randomUUID().slice(0, 8)}`;
    const userId = `usr-${crypto.randomUUID().slice(0, 8)}`;
    const tz = timezone || 'Asia/Kolkata';
    const now = new Date().toISOString();

    db.businesses.push({
      id: businessId,
      name: String(businessName).trim(),
      gstin: String(gstin || '').trim(),
      timezone: tz,
      currency: 'INR',
      plan: 'free',
      createdAt: now,
    });

    const user = {
      id: userId,
      name: String(name).trim(),
      email: normalizedEmail,
      passwordHash: bcrypt.hashSync(String(password), 10),
      role: 'owner' as const,
      businessId,
      createdAt: now,
    };
    db.users.push(user);
    saveDb(db);
    ensureDemoDataForBusiness(businessId, tz);

    const token = signToken({ userId, businessId, role: user.role, email: user.email });
    res.status(201).json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        businessId,
        businessName: String(businessName).trim(),
        timezone: tz,
      },
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body ?? {};
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const db = getDb();
    const normalizedEmail = String(email).trim().toLowerCase();
    const user = db.users.find((u) => u.email === normalizedEmail);
    if (!user || !bcrypt.compareSync(String(password), user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    const business = db.businesses.find((b) => b.id === user.businessId);
    ensureDemoDataForBusiness(user.businessId, business?.timezone || 'Asia/Kolkata');

    const token = signToken({
      userId: user.id,
      businessId: user.businessId,
      role: user.role,
      email: user.email,
    });

    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        businessId: user.businessId,
        businessName: business?.name || 'Retail Store',
        timezone: business?.timezone || 'Asia/Kolkata',
      },
    });
  });

  app.post('/api/auth/demo-login', (_req, res) => {
    const db = getDb();
    const user = db.users.find((u) => u.email === 'demo@retailiq.in') || db.users[0];
    const business = db.businesses.find((b) => b.id === user.businessId);
    ensureDemoDataForBusiness(user.businessId, business?.timezone || 'Asia/Kolkata');
    const token = signToken({
      userId: user.id,
      businessId: user.businessId,
      role: user.role,
      email: user.email,
    });
    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        businessId: user.businessId,
        businessName: business?.name || 'Sharma Kirana & Supermart',
        timezone: business?.timezone || 'Asia/Kolkata',
      },
    });
  });

  app.post('/api/auth/forgot-password', (req, res) => {
    const { email } = req.body ?? {};
    if (!email) {
      res.status(400).json({ error: 'Please provide your registered email address.' });
      return;
    }
    res.json({
      message: `If an account exists for ${String(email).trim()}, password reset instructions have been queued for delivery.`,
    });
  });

  app.get('/api/auth/me', authMiddleware, (req: AuthedRequest, res) => {
    const db = getDb();
    const user = db.users.find((u) => u.id === req.auth!.userId);
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const business = db.businesses.find((b) => b.id === user.businessId);
    res.json({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      businessId: user.businessId,
      businessName: business?.name || 'Retail Store',
      timezone: business?.timezone || 'Asia/Kolkata',
      gstin: business?.gstin || '',
      plan: business?.plan || 'free',
    });
  });

  // -------------------------------------------------------------------------
  // SSE Live Events Stream
  // -------------------------------------------------------------------------
  app.get('/api/events', authMiddleware, (req: AuthedRequest, res) => {
    const businessId = req.auth!.businessId;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let set = sseClients.get(businessId);
    if (!set) {
      set = new Set();
      sseClients.set(businessId, set);
    }
    set.add(res);
    res.write(`event: connected\ndata: ${JSON.stringify({ businessId, time: new Date().toISOString() })}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(keepAlive);
      set?.delete(res);
    });
  });

  // -------------------------------------------------------------------------
  // Demo Dataset Reset & Business Settings
  // -------------------------------------------------------------------------
  app.post('/api/demo/reset', authMiddleware, (req: AuthedRequest, res) => {
    const { timeZone } = getBusinessContext(req.auth!.businessId);
    resetDemoDataForBusiness(req.auth!.businessId, timeZone);
    broadcastEvent(req.auth!.businessId, 'data_updated', { scope: 'demo_reset' });
    res.json({ message: 'Demo dataset reset cleanly to fresh 90-day synthetic Indian retail data. Real business data was not modified.' });
  });

  app.put('/api/business/settings', authMiddleware, (req: AuthedRequest, res) => {
    const { db, business } = getBusinessContext(req.auth!.businessId);
    if (!business) {
      res.status(404).json({ error: 'Business not found' });
      return;
    }
    const { name, gstin, timezone } = req.body ?? {};
    if (name) business.name = String(name).trim();
    if (gstin !== undefined) business.gstin = String(gstin).trim();
    if (timezone) business.timezone = String(timezone).trim();
    saveDb(db);
    res.json(business);
  });

  // -------------------------------------------------------------------------
  // Dashboard Analytics
  // -------------------------------------------------------------------------
  app.get('/api/analytics/dashboard', authMiddleware, (req: AuthedRequest, res) => {
    const mode = parseDatasetMode(req.query.datasetMode);
    const preset = (req.query.preset as DateRangePreset) || 'last30';
    const customStart = typeof req.query.startDate === 'string' ? req.query.startDate : undefined;
    const customEnd = typeof req.query.endDate === 'string' ? req.query.endDate : undefined;

    const { db, timeZone } = getBusinessContext(req.auth!.businessId);
    const isDemo = mode === 'demo';
    const sales = db.sales.filter((s) => s.businessId === req.auth!.businessId && s.isDemo === isDemo);
    const expenses = db.expenses.filter((e) => e.businessId === req.auth!.businessId && e.isDemo === isDemo);

    const payload = computeDashboardAnalytics(sales, expenses, mode, preset, timeZone, customStart, customEnd);
    res.json(payload);
  });

  // -------------------------------------------------------------------------
  // Products & Inventory Management
  // -------------------------------------------------------------------------
  app.get('/api/products', authMiddleware, (req: AuthedRequest, res) => {
    const mode = parseDatasetMode(req.query.datasetMode);
    const isDemo = mode === 'demo';
    const { db } = getBusinessContext(req.auth!.businessId);
    const products = db.products.filter((p) => p.businessId === req.auth!.businessId && p.isDemo === isDemo);
    const movements = db.movements
      .filter((m) => m.businessId === req.auth!.businessId && m.isDemo === isDemo)
      .slice(0, 60);
    res.json({ products, movements });
  });

  app.post('/api/products', authMiddleware, (req: AuthedRequest, res) => {
    const mode = parseDatasetMode(req.body?.datasetMode);
    const isDemo = mode === 'demo';
    const { name, sku, category, unit, sellingPrice, costPrice, stock, minStockLevel, confirmedIncomingStock, leadTimeDays, location } =
      req.body ?? {};
    if (!name || !category || Number(sellingPrice) <= 0 || Number(costPrice) < 0) {
      res.status(400).json({ error: 'Valid product name, category, selling price, and cost price are required.' });
      return;
    }

    const db = getDb();
    const now = new Date().toISOString();
    const product: Product = {
      id: `${isDemo ? 'demo' : 'real'}-prod-${crypto.randomUUID().slice(0, 8)}`,
      businessId: req.auth!.businessId,
      isDemo,
      sku: String(sku || `SKU-${Date.now().toString().slice(-5)}`).trim(),
      name: String(name).trim(),
      category: String(category).trim(),
      unit: String(unit || 'pcs').trim(),
      sellingPrice: Number(sellingPrice),
      costPrice: Number(costPrice),
      stock: Math.max(0, Number(stock || 0)),
      minStockLevel: Math.max(0, Number(minStockLevel || 15)),
      confirmedIncomingStock: Math.max(0, Number(confirmedIncomingStock || 0)),
      leadTimeDays: Math.max(1, Number(leadTimeDays || 4)),
      location: String(location || 'Main Counter').trim(),
      createdAt: now,
      updatedAt: now,
    };

    db.products.unshift(product);
    if (product.stock > 0) {
      db.movements.unshift({
        id: crypto.randomUUID(),
        businessId: req.auth!.businessId,
        isDemo,
        productId: product.id,
        productName: product.name,
        type: 'restock',
        quantityDelta: product.stock,
        stockAfter: product.stock,
        referenceId: 'INIT-STOCK',
        note: 'Initial product creation stock',
        timestamp: now,
      });
    }
    saveDb(db);
    broadcastEvent(req.auth!.businessId, 'data_updated', { scope: 'products', datasetMode: mode });
    res.status(201).json(product);
  });

  app.put('/api/products/:id', authMiddleware, (req: AuthedRequest, res) => {
    const db = getDb();
    const prod = db.products.find((p) => p.id === req.params.id && p.businessId === req.auth!.businessId);
    if (!prod) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }

    const oldStock = prod.stock;
    const { name, sku, category, unit, sellingPrice, costPrice, stock, minStockLevel, confirmedIncomingStock, leadTimeDays, location } =
      req.body ?? {};
    if (name !== undefined) prod.name = String(name).trim();
    if (sku !== undefined) prod.sku = String(sku).trim();
    if (category !== undefined) prod.category = String(category).trim();
    if (unit !== undefined) prod.unit = String(unit).trim();
    if (sellingPrice !== undefined) prod.sellingPrice = Math.max(0, Number(sellingPrice));
    if (costPrice !== undefined) prod.costPrice = Math.max(0, Number(costPrice));
    if (stock !== undefined) prod.stock = Math.max(0, Number(stock));
    if (minStockLevel !== undefined) prod.minStockLevel = Math.max(0, Number(minStockLevel));
    if (confirmedIncomingStock !== undefined) prod.confirmedIncomingStock = Math.max(0, Number(confirmedIncomingStock));
    if (leadTimeDays !== undefined) prod.leadTimeDays = Math.max(1, Number(leadTimeDays));
    if (location !== undefined) prod.location = String(location).trim();
    prod.updatedAt = new Date().toISOString();

    if (prod.stock !== oldStock) {
      db.movements.unshift({
        id: crypto.randomUUID(),
        businessId: prod.businessId,
        isDemo: prod.isDemo,
        productId: prod.id,
        productName: prod.name,
        type: prod.stock > oldStock ? 'restock' : 'adjustment',
        quantityDelta: prod.stock - oldStock,
        stockAfter: prod.stock,
        referenceId: 'MANUAL-ADJ',
        note: 'Inventory adjustment via Inventory Management',
        timestamp: prod.updatedAt,
      });
    }
    saveDb(db);
    broadcastEvent(req.auth!.businessId, 'data_updated', { scope: 'products', datasetMode: prod.isDemo ? 'demo' : 'real' });
    res.json(prod);
  });

  // -------------------------------------------------------------------------
  // Sales Management (CRUD + Bulk CSV/Excel Import)
  // -------------------------------------------------------------------------
  app.get('/api/sales', authMiddleware, (req: AuthedRequest, res) => {
    const mode = parseDatasetMode(req.query.datasetMode);
    const isDemo = mode === 'demo';
    const { db } = getBusinessContext(req.auth!.businessId);
    let list = db.sales.filter((s) => s.businessId === req.auth!.businessId && s.isDemo === isDemo);

    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const paymentMethod = typeof req.query.paymentMethod === 'string' ? req.query.paymentMethod : '';
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : '';
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : '';

    if (search) {
      list = list.filter(
        (s) => s.productName.toLowerCase().includes(search) || s.transactionId.toLowerCase().includes(search)
      );
    }
    if (paymentMethod && paymentMethod !== 'ALL') {
      list = list.filter((s) => s.paymentMethod === paymentMethod);
    }
    if (startDate) list = list.filter((s) => s.date >= startDate);
    if (endDate) list = list.filter((s) => s.date <= endDate);
    list = [...list].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

    res.json({ sales: list.slice(0, 500), totalCount: list.length });
  });

  app.post('/api/sales', authMiddleware, (req: AuthedRequest, res) => {
    const mode = parseDatasetMode(req.body?.datasetMode);
    const isDemo = mode === 'demo';
    const { db, timeZone } = getBusinessContext(req.auth!.businessId);

    const { productId, productName, category, quantity, sellingPrice, costPrice, discount, date, paymentMethod, status, location, promotionApplied } =
      req.body ?? {};
    const qty = Number(quantity);
    const sell = Number(sellingPrice);
    const cost = Number(costPrice);
    const disc = Math.max(0, Number(discount || 0));

    if (!productName || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(sell) || sell <= 0) {
      res.status(400).json({ error: 'Valid product name, positive quantity, and selling price are required.' });
      return;
    }

    const saleDate = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : getLocalBusinessDate(timeZone, 0);
    const revenue = Math.max(0, qty * sell - disc);
    const cogs = qty * (Number.isFinite(cost) && cost >= 0 ? cost : sell * 0.75);
    const grossProfit = revenue - cogs;
    const nowIso = new Date().toISOString();
    const timestamp = `${saleDate}T${nowIso.slice(11)}`;

    // Link existing product or auto-create in the corresponding mode
    let matchedProd = db.products.find(
      (p) =>
        p.businessId === req.auth!.businessId &&
        p.isDemo === isDemo &&
        (p.id === productId || p.name.toLowerCase() === String(productName).trim().toLowerCase())
    );
    if (!matchedProd) {
      matchedProd = {
        id: `${isDemo ? 'demo' : 'real'}-prod-${crypto.randomUUID().slice(0, 8)}`,
        businessId: req.auth!.businessId,
        isDemo,
        sku: `SKU-${Date.now().toString().slice(-5)}`,
        name: String(productName).trim(),
        category: String(category || 'General Retail').trim(),
        unit: 'pcs',
        sellingPrice: sell,
        costPrice: Number.isFinite(cost) && cost >= 0 ? cost : Math.round(sell * 0.75),
        stock: Math.max(qty + 25, 50),
        minStockLevel: 15,
        confirmedIncomingStock: 0,
        leadTimeDays: 4,
        location: String(location || 'Main Counter'),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.products.unshift(matchedProd);
    }

    const sale: SaleTransaction = {
      id: crypto.randomUUID(),
      transactionId: `RIQ-${isDemo ? 'D' : 'R'}-${saleDate.replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`,
      businessId: req.auth!.businessId,
      isDemo,
      date: saleDate,
      timestamp,
      productId: matchedProd.id,
      productName: matchedProd.name,
      category: matchedProd.category,
      quantity: qty,
      sellingPrice: sell,
      costPrice: Number.isFinite(cost) && cost >= 0 ? cost : matchedProd.costPrice,
      discount: disc,
      revenue,
      cogs,
      grossProfit,
      paymentMethod: (paymentMethod as PaymentMethod) || 'UPI',
      status: status || 'completed',
      source: isDemo ? 'demo' : 'manual',
      location: String(location || matchedProd.location || 'Main Counter'),
      promotionApplied: Boolean(promotionApplied || disc > 0),
      createdAt: nowIso,
    };

    db.sales.unshift(sale);
    applySaleInventoryDelta(db, sale, -1, 'Manual sale entry');
    saveDb(db);
    broadcastEvent(req.auth!.businessId, 'sale_created', { sale, datasetMode: mode });
    res.status(201).json(sale);
  });

  app.put('/api/sales/:id', authMiddleware, (req: AuthedRequest, res) => {
    const db = getDb();
    const sale = db.sales.find((s) => s.id === req.params.id && s.businessId === req.auth!.businessId);
    if (!sale) {
      res.status(404).json({ error: 'Sale transaction not found' });
      return;
    }

    // Restore old stock if it was completed
    applySaleInventoryDelta(db, sale, 1, 'Reversed prior sale quantity on edit');

    const { quantity, sellingPrice, costPrice, discount, date, paymentMethod, status } = req.body ?? {};
    if (quantity !== undefined) sale.quantity = Math.max(1, Number(quantity));
    if (sellingPrice !== undefined) sale.sellingPrice = Math.max(0, Number(sellingPrice));
    if (costPrice !== undefined) sale.costPrice = Math.max(0, Number(costPrice));
    if (discount !== undefined) sale.discount = Math.max(0, Number(discount));
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      sale.date = date;
      sale.timestamp = `${date}T${sale.timestamp.slice(11)}`;
    }
    if (paymentMethod) sale.paymentMethod = paymentMethod;
    if (status) sale.status = status;

    sale.revenue = Math.max(0, sale.quantity * sale.sellingPrice - sale.discount);
    sale.cogs = sale.quantity * sale.costPrice;
    sale.grossProfit = sale.revenue - sale.cogs;

    // Re-apply stock reduction if still completed
    applySaleInventoryDelta(db, sale, -1, 'Applied updated sale quantity on edit');
    saveDb(db);
    broadcastEvent(req.auth!.businessId, 'data_updated', { scope: 'sales', datasetMode: sale.isDemo ? 'demo' : 'real' });
    res.json(sale);
  });

  app.delete('/api/sales/:id', authMiddleware, (req: AuthedRequest, res) => {
    const db = getDb();
    const idx = db.sales.findIndex((s) => s.id === req.params.id && s.businessId === req.auth!.businessId);
    if (idx === -1) {
      res.status(404).json({ error: 'Sale transaction not found' });
      return;
    }
    const [removed] = db.sales.splice(idx, 1);
    applySaleInventoryDelta(db, removed, 1, 'Stock restored on transaction deletion');
    saveDb(db);
    broadcastEvent(req.auth!.businessId, 'data_updated', { scope: 'sales', datasetMode: removed.isDemo ? 'demo' : 'real' });
    res.json({ deletedId: removed.id });
  });

  app.post('/api/sales/import', authMiddleware, (req: AuthedRequest, res) => {
    const mode = parseDatasetMode(req.body?.datasetMode);
    const isDemo = mode === 'demo';
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (rows.length === 0) {
      res.status(400).json({ error: 'No valid rows provided for import.' });
      return;
    }

    const { db, timeZone } = getBusinessContext(req.auth!.businessId);
    const nowIso = new Date().toISOString();
    const fallbackDate = getLocalBusinessDate(timeZone, 0);
    const newlyCreatedProdIds = new Set<string>();
    let inserted = 0;
    let skipped = 0;

    for (const r of rows) {
      const pName = String(r.productName || '').trim();
      const qty = parseFlexibleNumber(r.quantity);
      const sell = parseFlexibleNumber(r.sellingPrice);
      const costRaw = parseFlexibleNumber(r.costPrice);
      const discRaw = parseFlexibleNumber(r.discount ?? 0);
      const disc = Number.isFinite(discRaw) && discRaw >= 0 ? discRaw : 0;
      const date = parseFlexibleDate(r.date, fallbackDate);

      if (!pName || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(sell) || sell <= 0) {
        skipped++;
        continue;
      }

      const rawTxnId = String(r.transactionId || '').trim();
      const txnId = rawTxnId || `IMP-${date.replace(/-/g, '')}-${crypto.randomUUID().slice(0, 6)}`;
      // Only skip true duplicate line items (allowing multi-item invoices sharing an invoice number)
      const dup =
        rawTxnId.length > 0 &&
        db.sales.some(
          (s) =>
            s.businessId === req.auth!.businessId &&
            s.isDemo === isDemo &&
            s.transactionId === txnId &&
            s.productName.toLowerCase() === pName.toLowerCase() &&
            s.date === date &&
            s.quantity === qty
        );
      if (dup) {
        skipped++;
        continue;
      }

      let prod = db.products.find(
        (p) => p.businessId === req.auth!.businessId && p.isDemo === isDemo && p.name.toLowerCase() === pName.toLowerCase()
      );
      const resolvedCost =
        Number.isFinite(costRaw) && costRaw >= 0
          ? Math.round(costRaw * 100) / 100
          : prod
            ? prod.costPrice
            : Math.round(sell * 0.75 * 100) / 100;

      if (!prod) {
        prod = {
          id: `${isDemo ? 'demo' : 'real'}-prod-${crypto.randomUUID().slice(0, 8)}`,
          businessId: req.auth!.businessId,
          isDemo,
          sku: `IMP-${Date.now().toString().slice(-4)}`,
          name: pName,
          category: String(r.category || 'Imported Goods').trim() || 'Imported Goods',
          unit: 'pcs',
          sellingPrice: sell,
          costPrice: resolvedCost,
          stock: Math.max(qty + 30, 50),
          minStockLevel: 15,
          confirmedIncomingStock: 0,
          leadTimeDays: 4,
          location: 'Imported Store',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        db.products.unshift(prod);
        newlyCreatedProdIds.add(prod.id);
      } else {
        prod.sellingPrice = sell;
        if (Number.isFinite(costRaw) && costRaw >= 0) {
          prod.costPrice = resolvedCost;
        }
        prod.updatedAt = nowIso;
      }

      const revenue = Math.max(0, qty * sell - disc);
      const cogs = qty * resolvedCost;
      const pmNorm = ['UPI', 'Cash', 'Card', 'NetBanking'].find(
        (m) => m.toLowerCase() === String(r.paymentMethod || '').trim().toLowerCase()
      );
      const sale: SaleTransaction = {
        id: crypto.randomUUID(),
        transactionId: txnId,
        businessId: req.auth!.businessId,
        isDemo,
        date,
        timestamp: `${date}T12:00:00.000Z`,
        productId: prod.id,
        productName: prod.name,
        category: prod.category,
        quantity: qty,
        sellingPrice: sell,
        costPrice: resolvedCost,
        discount: disc,
        revenue,
        cogs,
        grossProfit: revenue - cogs,
        paymentMethod: (pmNorm || 'UPI') as PaymentMethod,
        status: 'completed',
        source: isDemo ? 'demo' : 'imported',
        location: prod.location,
        promotionApplied: disc > 0,
        createdAt: nowIso,
      };
      db.sales.unshift(sale);
      // Avoid draining initial inferred stock to 0 for products newly auto-created during historical import
      if (!newlyCreatedProdIds.has(prod.id)) {
        applySaleInventoryDelta(db, sale, -1, 'Imported sales report');
      }
      inserted++;
    }

    saveDb(db);
    broadcastEvent(req.auth!.businessId, 'data_updated', { scope: 'import', datasetMode: mode, inserted });
    res.json({ inserted, skipped });
  });

  app.post('/api/sales/parse-pdf', authMiddleware, async (req: AuthedRequest, res) => {
    const { base64Data } = req.body ?? {};
    if (!base64Data || typeof base64Data !== 'string') {
      res.status(400).json({ error: 'PDF file payload (base64Data) is required.' });
      return;
    }
    try {
      const { timeZone } = getBusinessContext(req.auth!.businessId);
      const parsed = await parseSalesPdf(base64Data, timeZone);
      res.json(parsed);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to parse PDF sales report.',
      });
    }
  });

  // -------------------------------------------------------------------------
  // Operating Expenses (for accurate Net Profit)
  // -------------------------------------------------------------------------
  app.get('/api/expenses', authMiddleware, (req: AuthedRequest, res) => {
    const mode = parseDatasetMode(req.query.datasetMode);
    const isDemo = mode === 'demo';
    const db = getDb();
    const expenses = db.expenses
      .filter((e) => e.businessId === req.auth!.businessId && e.isDemo === isDemo)
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 120);
    res.json({ expenses });
  });

  app.post('/api/expenses', authMiddleware, (req: AuthedRequest, res) => {
    const mode = parseDatasetMode(req.body?.datasetMode);
    const isDemo = mode === 'demo';
    const { date, category, description, amount } = req.body ?? {};
    if (!category || Number(amount) <= 0) {
      res.status(400).json({ error: 'Category and positive expense amount are required.' });
      return;
    }
    const { db, timeZone } = getBusinessContext(req.auth!.businessId);
    const exp = {
      id: crypto.randomUUID(),
      businessId: req.auth!.businessId,
      isDemo,
      date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : getLocalBusinessDate(timeZone, 0),
      category: String(category).trim(),
      description: String(description || 'Operating expense').trim(),
      amount: Number(amount),
    };
    db.expenses.unshift(exp);
    saveDb(db);
    broadcastEvent(req.auth!.businessId, 'data_updated', { scope: 'expenses', datasetMode: mode });
    res.status(201).json(exp);
  });

  // -------------------------------------------------------------------------
  // AI Purchase Planner (Section 26)
  // -------------------------------------------------------------------------
  app.get('/api/purchase-planner/predictions', authMiddleware, (req: AuthedRequest, res) => {
    const mode = parseDatasetMode(req.query.datasetMode);
    const isDemo = mode === 'demo';
    const { db, timeZone } = getBusinessContext(req.auth!.businessId);

    const targetMonth =
      typeof req.query.targetMonth === 'string' && /^\d{4}-\d{2}$/.test(req.query.targetMonth)
        ? req.query.targetMonth
        : getDefaultTargetMonth(timeZone);

    const config: PlannerConfig = {
      leadTimeDays: Math.max(1, Number(req.query.leadTimeDays || 4)),
      safetyStockPreference:
        req.query.safetyStockPreference === 'high' || req.query.safetyStockPreference === 'critical'
          ? req.query.safetyStockPreference
          : 'standard',
      minStockLevel: Math.max(0, Number(req.query.minStockLevel || 15)),
      desiredCoverageDays: Math.max(7, Number(req.query.desiredCoverageDays || 30)),
      purchaseBudget: Math.max(1000, Number(req.query.purchaseBudget || 250000)),
    };

    const products = db.products.filter((p) => p.businessId === req.auth!.businessId && p.isDemo === isDemo);
    const sales = db.sales.filter((s) => s.businessId === req.auth!.businessId && s.isDemo === isDemo);

    const predictions = generatePurchasePlannerPredictions(products, sales, targetMonth, config, timeZone);
    const top10 = predictions.slice(0, 10);

    const savedPlans = db.purchasePlans
      .filter((pl) => pl.businessId === req.auth!.businessId && pl.isDemo === isDemo)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    res.json({
      datasetMode: mode,
      targetMonth,
      config,
      predictions,
      top10,
      savedPlans,
    });
  });

  app.post('/api/purchase-planner/plans', authMiddleware, (req: AuthedRequest, res) => {
    const mode = parseDatasetMode(req.body?.datasetMode);
    const isDemo = mode === 'demo';
    const { name, targetMonth, budget, config, items } = req.body ?? {};
    if (!name || !targetMonth || !Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'Plan name, target month, and at least one selected item are required.' });
      return;
    }

    const db = getDb();
    const selectedItems = items.filter((i: { selected?: boolean; plannedQty?: number }) => i.selected && Number(i.plannedQty) > 0);
    if (selectedItems.length === 0) {
      res.status(400).json({ error: 'Select at least one product with a purchase quantity greater than zero.' });
      return;
    }

    const totalCost = selectedItems.reduce((a: number, b: { lineCost: number }) => a + Number(b.lineCost || 0), 0);
    const expectedRevenue = selectedItems.reduce((a: number, b: { expectedRevenue: number }) => a + Number(b.expectedRevenue || 0), 0);
    const expectedProfit = selectedItems.reduce((a: number, b: { expectedProfit: number }) => a + Number(b.expectedProfit || 0), 0);

    const plan: PurchasePlan = {
      id: `plan-${crypto.randomUUID().slice(0, 8)}`,
      businessId: req.auth!.businessId,
      isDemo,
      name: String(name).trim(),
      targetMonth: String(targetMonth),
      budget: Number(budget || 0),
      totalCost: Math.round(totalCost),
      expectedRevenue: Math.round(expectedRevenue),
      expectedProfit: Math.round(expectedProfit),
      config,
      items: selectedItems,
      status: 'approved',
      createdAt: new Date().toISOString(),
    };

    db.purchasePlans.unshift(plan);
    saveDb(db);
    res.status(201).json(plan);
  });

  // -------------------------------------------------------------------------
  // Store-wide AI Sales Forecasting (Prophet, XGBoost, Random Forest)
  // -------------------------------------------------------------------------
  app.get('/api/forecasting/store', authMiddleware, (req: AuthedRequest, res) => {
    const mode = parseDatasetMode(req.query.datasetMode);
    const isDemo = mode === 'demo';
    const horizon = Math.min(90, Math.max(7, Number(req.query.horizon || 30)));
    const { db, timeZone } = getBusinessContext(req.auth!.businessId);

    const sales = db.sales.filter(
      (s) => s.businessId === req.auth!.businessId && s.isDemo === isDemo && s.status === 'completed'
    );

    const today = getLocalBusinessDate(timeZone, 0);
    const allDates = sales.map((s) => s.date).filter(Boolean).sort();
    const maxDataDate = allDates[allDates.length - 1] || today;
    const daysSinceLastSale = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${maxDataDate}T00:00:00Z`)) / 86_400_000);
    const anchorEnd = daysSinceLastSale >= 0 && daysSinceLastSale <= 7 ? today : maxDataDate;
    const startFloor = new Date(Date.parse(`${anchorEnd}T00:00:00Z`) - 179 * 86_400_000).toISOString().slice(0, 10);

    const dailyRevMap = new Map<string, { rev: number; orders: Set<string>; profit: number; units: number }>();

    for (const s of sales) {
      if (s.date < startFloor || s.date > anchorEnd) continue;
      const ex = dailyRevMap.get(s.date) ?? { rev: 0, orders: new Set(), profit: 0, units: 0 };
      ex.rev += s.revenue;
      ex.orders.add(s.transactionId || s.id);
      ex.profit += s.grossProfit;
      ex.units += s.quantity;
      dailyRevMap.set(s.date, ex);
    }

    const revSeries: TimeSeriesInputPoint[] = [];
    const orderSeries: TimeSeriesInputPoint[] = [];
    let isSparseNormalized = false;
    if (dailyRevMap.size > 0) {
      const sortedDates = Array.from(dailyRevMap.keys()).sort();
      const firstMs = Date.parse(`${sortedDates[0]}T00:00:00Z`);
      const endMs = Date.parse(`${anchorEnd}T00:00:00Z`);
      const spanDays = Math.max(1, Math.round((endMs - firstMs) / 86_400_000) + 1);
      const density = sortedDates.length / spanDays;

      if (sortedDates.length >= 2 && density < 0.25 && spanDays >= 10) {
        // Sparse or periodic (weekly/monthly) entries: spread each entry evenly across its reporting interval
        isSparseNormalized = true;
        const gaps: number[] = [];
        for (let i = 1; i < sortedDates.length; i++) {
          const g = Math.round(
            (Date.parse(`${sortedDates[i]}T00:00:00Z`) - Date.parse(`${sortedDates[i - 1]}T00:00:00Z`)) / 86_400_000
          );
          if (g > 0) gaps.push(g);
        }
        gaps.sort((a, b) => a - b);
        const medianGap = gaps[Math.floor(gaps.length / 2)] || 7;
        const tailGap = Math.min(31, Math.max(1, medianGap));

        for (let i = 0; i < sortedDates.length; i++) {
          const startBucketMs = Date.parse(`${sortedDates[i]}T00:00:00Z`);
          const nextBucketMs =
            i + 1 < sortedDates.length
              ? Date.parse(`${sortedDates[i + 1]}T00:00:00Z`)
              : Math.min(endMs + 86_400_000, startBucketMs + tailGap * 86_400_000);
          const emitDays = Math.max(1, Math.min(31, Math.round((nextBucketMs - startBucketMs) / 86_400_000)));
          const divisorDays = i + 1 < sortedDates.length ? emitDays : tailGap;
          const info = dailyRevMap.get(sortedDates[i])!;
          const dailyRev = info.rev / divisorDays;
          const dailyOrders = info.orders.size / divisorDays;
          for (let d = 0; d < emitDays; d++) {
            const dStr = new Date(startBucketMs + d * 86_400_000).toISOString().slice(0, 10);
            revSeries.push({ date: dStr, value: dailyRev });
            orderSeries.push({ date: dStr, value: dailyOrders });
          }
        }
      } else {
        let curr = firstMs;
        while (curr <= endMs) {
          const dStr = new Date(curr).toISOString().slice(0, 10);
          const info = dailyRevMap.get(dStr);
          revSeries.push({ date: dStr, value: info?.rev ?? 0 });
          orderSeries.push({ date: dStr, value: info?.orders.size ?? 0 });
          curr += 86_400_000;
        }
      }
    }

    const revForecast = forecastSeries(revSeries, horizon);
    const orderForecast = forecastSeries(orderSeries, horizon);

    // Average gross margin from historical completed sales
    const totalHistRev = sales.reduce((a, b) => a + b.revenue, 0);
    const totalHistProfit = sales.reduce((a, b) => a + b.grossProfit, 0);
    const marginRatio = totalHistRev > 0 ? totalHistProfit / totalHistRev : 0.24;

    const historicalChart = revSeries.slice(-45).map((p) => ({
      date: p.date,
      actual: Math.round(p.value),
    }));

    const forecastChart = revForecast.forecastPoints.map((p) => ({
      date: p.date,
      predicted: Math.round(p.predicted ?? 0),
      lower: Math.round(p.lower ?? 0),
      upper: Math.round(p.upper ?? 0),
    }));

    const confidenceNote = isSparseNormalized
      ? `${revForecast.confidenceNote} (Normalized ${dailyRevMap.size} periodic/intermittent sales dates into daily run-rate.)`
      : revForecast.confidenceNote;

    res.json({
      datasetMode: mode,
      horizonDays: horizon,
      historicalDays: revSeries.length,
      selectedModel: revForecast.selectedModel,
      confidenceLevel: revForecast.confidenceLevel,
      confidenceNote,
      modelComparison: revForecast.modelComparison,
      summary: {
        predictedRevenue: Math.round(revForecast.totalPredicted),
        predictedRevenueLow: Math.round(revForecast.totalLow),
        predictedRevenueHigh: Math.round(revForecast.totalHigh),
        predictedOrders: Math.round(orderForecast.totalPredicted),
        expectedGrossProfit: Math.round(revForecast.totalPredicted * marginRatio),
        marginPct: Number((marginRatio * 100).toFixed(1)),
      },
      chartData: [...historicalChart, ...forecastChart],
    });
  });

  // -------------------------------------------------------------------------
  // Product Analytics
  // -------------------------------------------------------------------------
  app.get('/api/analytics/products', authMiddleware, (req: AuthedRequest, res) => {
    const mode = parseDatasetMode(req.query.datasetMode);
    const preset = (req.query.preset as DateRangePreset) || 'last90';
    const isDemo = mode === 'demo';
    const { db, timeZone } = getBusinessContext(req.auth!.businessId);

    const products = db.products.filter((p) => p.businessId === req.auth!.businessId && p.isDemo === isDemo);
    const allModeSales = db.sales.filter(
      (s) => s.businessId === req.auth!.businessId && s.isDemo === isDemo && s.status === 'completed'
    );
    const range = resolveDateRange(preset, timeZone, undefined, undefined, allModeSales);
    const sales = allModeSales.filter((s) => s.date >= range.startDate && s.date <= range.endDate);

    const prodStats = products.map((p) => {
      const pSales = sales.filter((s) => s.productId === p.id);
      const unitsSold = pSales.reduce((a, b) => a + b.quantity, 0);
      const revenue = pSales.reduce((a, b) => a + b.revenue, 0);
      const cogs = pSales.reduce((a, b) => a + b.cogs, 0);
      const grossProfit = revenue - cogs;
      const marginPct = revenue > 0 ? (grossProfit / revenue) * 100 : 0;

      // Daily history map
      const dailyMap = new Map<string, { date: string; units: number; revenue: number; profit: number }>();
      for (const s of pSales) {
        const ex = dailyMap.get(s.date) ?? { date: s.date, units: 0, revenue: 0, profit: 0 };
        ex.units += s.quantity;
        ex.revenue += s.revenue;
        ex.profit += s.grossProfit;
        dailyMap.set(s.date, ex);
      }

      return {
        productId: p.id,
        sku: p.sku,
        name: p.name,
        category: p.category,
        sellingPrice: p.sellingPrice,
        costPrice: p.costPrice,
        remainingStock: p.stock,
        unitsSold,
        revenue: Math.round(revenue),
        grossProfit: Math.round(grossProfit),
        marginPct: Number(marginPct.toFixed(1)),
        dailyHistory: Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
      };
    });

    res.json({
      datasetMode: mode,
      range,
      products: prodStats.sort((a, b) => b.revenue - a.revenue),
    });
  });

  // -------------------------------------------------------------------------
  // AI Business Insights (Optional Gemini Narrative Enhancement)
  // -------------------------------------------------------------------------
  app.post('/api/ai/insights', authMiddleware, async (req: AuthedRequest, res) => {
    const { summary } = req.body ?? {};
    if (!summary) {
      res.status(400).json({ error: 'Report summary metrics are required.' });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(400).json({ error: 'GEMINI_API_KEY is not configured in environment secrets.' });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const prompt = `You are a senior retail business advisor for an Indian retail store. Analyze these exact computed metrics from an uploaded sales report and return 4 concise, actionable bullet recommendations in Indian Rupees (₹). Do not invent numbers outside the provided JSON:\n${JSON.stringify(summary)}`;

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: prompt,
        system_instruction: 'Provide clear, plain-English retail profitability and inventory advice grounded strictly in the provided figures.',
        store: false,
      });

      res.json({ narrative: interaction.output_text || '' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate AI narrative insights';
      res.status(502).json({ error: msg });
    }
  });

  // -------------------------------------------------------------------------
  // POS Integration & Live Billing Computer Connector
  // -------------------------------------------------------------------------
  app.get('/api/pos/connections', authMiddleware, (req: AuthedRequest, res) => {
    const db = getDb();
    const connections = db.posConnections
      .filter((c) => c.businessId === req.auth!.businessId)
      .map(({ apiKeyHash: _h, rawTokenHint: _t, ...safe }) => safe);
    const logs = db.posSyncLogs
      .filter((l) => l.businessId === req.auth!.businessId)
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
      .slice(0, 50);

    // Real-only live sales summary (never mixes demo data!)
    const { timeZone } = getBusinessContext(req.auth!.businessId);
    const today = getLocalBusinessDate(timeZone, 0);
    const realTodaySales = db.sales.filter(
      (s) => s.businessId === req.auth!.businessId && !s.isDemo && s.date === today && s.status === 'completed'
    );

    res.json({ connections, logs, realTodaySalesCount: realTodaySales.length });
  });

  app.post('/api/pos/connections', authMiddleware, (req: AuthedRequest, res) => {
    const { name, type, adapterType, apiUrl } = req.body ?? {};
    if (!name || !type) {
      res.status(400).json({ error: 'Connection name and type are required.' });
      return;
    }

    const db = getDb();
    const rawKey = `riq_pos_${crypto.randomBytes(18).toString('hex')}`;
    const conn: StoredPOSConnection = {
      id: `pos-${crypto.randomUUID().slice(0, 8)}`,
      businessId: req.auth!.businessId,
      name: String(name).trim(),
      type,
      adapterType: adapterType || 'rest_api',
      apiUrl: String(apiUrl || '').trim(),
      webhookEndpoint: '/api/pos/webhook',
      apiKeyPreview: `${rawKey.slice(0, 12)}••••${rawKey.slice(-4)}`,
      apiKeyHash: crypto.createHash('sha256').update(rawKey).digest('hex'),
      status: apiUrl ? 'connected' : 'disconnected',
      lastSyncAt: null,
      totalSynced: 0,
      failedCount: 0,
      createdAt: new Date().toISOString(),
    };

    db.posConnections.unshift(conn);
    saveDb(db);
    const { apiKeyHash: _h, ...safe } = conn;
    res.status(201).json({ connection: safe, apiKeyOnce: rawKey });
  });

  app.post('/api/pos/connections/:id/rotate-key', authMiddleware, (req: AuthedRequest, res) => {
    const db = getDb();
    const conn = db.posConnections.find((c) => c.id === req.params.id && c.businessId === req.auth!.businessId);
    if (!conn) {
      res.status(404).json({ error: 'POS connection not found' });
      return;
    }
    const rawKey = `riq_pos_${crypto.randomBytes(18).toString('hex')}`;
    conn.apiKeyHash = crypto.createHash('sha256').update(rawKey).digest('hex');
    conn.apiKeyPreview = `${rawKey.slice(0, 12)}••••${rawKey.slice(-4)}`;
    saveDb(db);
    res.json({ apiKeyPreview: conn.apiKeyPreview, apiKeyOnce: rawKey });
  });

  app.post('/api/pos/connections/:id/revoke', authMiddleware, (req: AuthedRequest, res) => {
    const db = getDb();
    const conn = db.posConnections.find((c) => c.id === req.params.id && c.businessId === req.auth!.businessId);
    if (!conn) {
      res.status(404).json({ error: 'POS connection not found' });
      return;
    }
    conn.status = 'disconnected';
    conn.apiKeyHash = crypto.createHash('sha256').update(crypto.randomBytes(32)).digest('hex');
    conn.apiKeyPreview = 'REVOKED';
    saveDb(db);
    res.json({ status: 'disconnected' });
  });

  app.post('/api/pos/connections/:id/test', authMiddleware, async (req: AuthedRequest, res) => {
    const db = getDb();
    const conn = db.posConnections.find((c) => c.id === req.params.id && c.businessId === req.auth!.businessId);
    if (!conn) {
      res.status(404).json({ error: 'POS connection not found' });
      return;
    }
    if (!conn.apiUrl) {
      res.status(400).json({ error: 'Configure an API URL first, or use the local Windows POS Connector to push transactions to the webhook endpoint.' });
      return;
    }
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 5000);
      const r = await fetch(conn.apiUrl, { method: 'GET', signal: controller.signal });
      clearTimeout(t);
      conn.status = r.ok ? 'connected' : 'error';
      saveDb(db);
      res.json({ ok: r.ok, httpStatus: r.status, status: conn.status });
    } catch (err) {
      conn.status = 'error';
      conn.failedCount += 1;
      saveDb(db);
      res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to reach POS API endpoint' });
    }
  });

  // Real POS Webhook Ingestion Endpoint (secured by API Key OR authenticated user for testing genuine payload)
  app.post('/api/pos/webhook', (req, res) => {
    const db = getDb();
    const apiKeyHeader = req.headers['x-retailiq-pos-key'];
    const authHeader = req.headers.authorization;

    let conn: StoredPOSConnection | undefined;
    let businessId = '';

    if (typeof apiKeyHeader === 'string' && apiKeyHeader.trim()) {
      const keyHash = crypto.createHash('sha256').update(apiKeyHeader.trim()).digest('hex');
      conn = db.posConnections.find((c) => c.apiKeyHash === keyHash);
      if (!conn) {
        res.status(401).json({ error: 'Invalid POS Connector API key' });
        return;
      }
      businessId = conn.businessId;
    } else if (authHeader?.startsWith('Bearer ')) {
      try {
        const decoded = jwt.verify(authHeader.slice(7), JWT_SECRET) as AuthPayload;
        businessId = decoded.businessId;
        conn = db.posConnections.find(
          (c) => c.id === req.body?.connectionId && c.businessId === businessId
        ) || db.posConnections.find((c) => c.businessId === businessId);
      } catch {
        res.status(401).json({ error: 'Invalid session token' });
        return;
      }
    } else {
      res.status(401).json({ error: 'Missing X-RetailIQ-POS-Key header' });
      return;
    }

    const txns = Array.isArray(req.body?.transactions) ? req.body.transactions : [];
    if (txns.length === 0) {
      res.status(400).json({ error: 'transactions array is required' });
      return;
    }

    const business = db.businesses.find((b) => b.id === businessId);
    const timeZone = business?.timezone || 'Asia/Kolkata';
    const nowIso = new Date().toISOString();

    let inserted = 0;
    let duplicatesSkipped = 0;
    const insertedSales: SaleTransaction[] = [];

    for (const item of txns) {
      const txnId = String(item.transaction_id || item.transactionId || '').trim();
      const productName = String(item.product_name || item.productName || '').trim();
      const qty = Number(item.quantity);
      const sell = Number(item.selling_price ?? item.sellingPrice);
      const cost = Number(item.cost_price ?? item.costPrice ?? sell * 0.75);
      const disc = Math.max(0, Number(item.discount || 0));

      if (!txnId || !productName || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(sell) || sell <= 0) {
        continue;
      }

      // Duplicate transaction protection on REAL business dataset
      const exists = db.sales.some((s) => s.businessId === businessId && !s.isDemo && s.transactionId === txnId);
      if (exists) {
        duplicatesSkipped++;
        continue;
      }

      const saleDate = /^\d{4}-\d{2}-\d{2}$/.test(String(item.sale_date || item.date || ''))
        ? String(item.sale_date || item.date)
        : getLocalBusinessDate(timeZone, 0);

      let prod = db.products.find(
        (p) => p.businessId === businessId && !p.isDemo && p.name.toLowerCase() === productName.toLowerCase()
      );
      if (!prod) {
        prod = {
          id: `real-prod-${crypto.randomUUID().slice(0, 8)}`,
          businessId,
          isDemo: false,
          sku: `POS-${Date.now().toString().slice(-4)}`,
          name: productName,
          category: String(item.category || 'POS Retail'),
          unit: 'pcs',
          sellingPrice: sell,
          costPrice: Number.isFinite(cost) && cost >= 0 ? cost : Math.round(sell * 0.75),
          stock: Math.max(qty + 25, 50),
          minStockLevel: 15,
          confirmedIncomingStock: 0,
          leadTimeDays: 4,
          location: String(item.location || 'POS Terminal 1'),
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        db.products.unshift(prod);
      }

      const revenue = Math.max(0, qty * sell - disc);
      const cogs = qty * prod.costPrice;
      const sale: SaleTransaction = {
        id: crypto.randomUUID(),
        transactionId: txnId,
        businessId,
        isDemo: false, // Strictly REAL business transaction!
        date: saleDate,
        timestamp: `${saleDate}T${nowIso.slice(11)}`,
        productId: prod.id,
        productName: prod.name,
        category: prod.category,
        quantity: qty,
        sellingPrice: sell,
        costPrice: prod.costPrice,
        discount: disc,
        revenue,
        cogs,
        grossProfit: revenue - cogs,
        paymentMethod: (['UPI', 'Cash', 'Card', 'NetBanking'].includes(item.payment_method || item.paymentMethod)
          ? item.payment_method || item.paymentMethod
          : 'UPI') as PaymentMethod,
        status: 'completed',
        source: 'pos',
        location: prod.location,
        promotionApplied: disc > 0,
        createdAt: nowIso,
      };
      db.sales.unshift(sale);
      applySaleInventoryDelta(db, sale, -1, `POS sync (${conn?.name || 'Webhook'})`);
      inserted++;
      insertedSales.push(sale);
    }

    if (conn) {
      conn.status = 'connected';
      conn.lastSyncAt = nowIso;
      conn.totalSynced += inserted;
    }

    db.posSyncLogs.unshift({
      id: crypto.randomUUID(),
      businessId,
      connectionId: conn?.id || 'webhook',
      connectionName: conn?.name || 'POS Webhook',
      status: inserted > 0 ? 'success' : 'duplicate_skipped',
      recordsProcessed: txns.length,
      recordsInserted: inserted,
      duplicatesSkipped,
      message: `Processed ${txns.length} POS record(s): ${inserted} inserted, ${duplicatesSkipped} duplicate(s) skipped.`,
      timestamp: nowIso,
    });

    saveDb(db);
    broadcastEvent(businessId, 'pos_sync', { inserted, duplicatesSkipped, sales: insertedSales });
    res.json({ inserted, duplicatesSkipped, status: 'ok' });
  });

  app.get('/api/pos/connector-script', (_req, res) => {
    const filePath = path.resolve(process.cwd(), 'pos-connector/retailiq_pos_connector.py');
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Connector file not found' });
      return;
    }
    res.download(filePath, 'retailiq_pos_connector.py');
  });

  // -------------------------------------------------------------------------
  // Vite / Static Frontend Serving
  // -------------------------------------------------------------------------
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RetailIQ Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start RetailIQ server:', err);
  process.exit(1);
});
