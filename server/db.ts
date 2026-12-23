import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import type {
  Product,
  SaleTransaction,
  OperatingExpense,
  InventoryMovement,
  POSConnection,
  POSSyncLog,
  PurchasePlan,
} from '../src/types/retailiq.ts';
import { generateDemoDataset } from './demoSeed.ts';

export interface StoredUser {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: 'owner' | 'manager' | 'analyst';
  businessId: string;
  createdAt: string;
}

export interface StoredBusiness {
  id: string;
  name: string;
  gstin: string;
  timezone: string;
  currency: 'INR';
  plan: 'free' | 'pro' | 'business';
  createdAt: string;
}

export interface StoredPOSConnection extends POSConnection {
  apiKeyHash: string;
  rawTokenHint?: string;
}

export interface DatabaseSchema {
  version: number;
  users: StoredUser[];
  businesses: StoredBusiness[];
  products: Product[];
  sales: SaleTransaction[];
  expenses: OperatingExpense[];
  movements: InventoryMovement[];
  posConnections: StoredPOSConnection[];
  posSyncLogs: POSSyncLog[];
  purchasePlans: PurchasePlan[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'retailiq.db.json');

let dbCache: DatabaseSchema | null = null;

function createInitialDb(): DatabaseSchema {
  const demoBusinessId = 'biz-demo-sharma-mart';
  const demoUserId = 'usr-demo-owner';
  const passwordHash = bcrypt.hashSync('Demo@1234', 10);
  const now = new Date().toISOString();

  const demoData = generateDemoDataset(demoBusinessId, 'Asia/Kolkata');

  // Create one sample real POS connection record (disconnected until user connects)
  const sampleApiKey = 'riq_pos_sample_key_not_active';
  const sampleConn: StoredPOSConnection = {
    id: 'pos-conn-default',
    businessId: demoBusinessId,
    name: 'Shop Billing Counter #1 (Local POS)',
    type: 'local_connector',
    adapterType: 'mysql',
    apiUrl: '',
    webhookEndpoint: '/api/pos/webhook',
    apiKeyPreview: 'riq_pos_••••_demo',
    apiKeyHash: crypto.createHash('sha256').update(sampleApiKey).digest('hex'),
    status: 'disconnected',
    lastSyncAt: null,
    totalSynced: 0,
    failedCount: 0,
    createdAt: now,
  };

  return {
    version: 1,
    users: [
      {
        id: demoUserId,
        name: 'Rajesh Sharma',
        email: 'demo@retailiq.in',
        passwordHash,
        role: 'owner',
        businessId: demoBusinessId,
        createdAt: now,
      },
    ],
    businesses: [
      {
        id: demoBusinessId,
        name: 'Sharma Kirana & Supermart',
        gstin: '27AABCS1429B1Z5',
        timezone: 'Asia/Kolkata',
        currency: 'INR',
        plan: 'pro',
        createdAt: now,
      },
    ],
    products: demoData.products,
    sales: demoData.sales,
    expenses: demoData.expenses,
    movements: demoData.movements,
    posConnections: [sampleConn],
    posSyncLogs: [],
    purchasePlans: [],
  };
}

export function getDb(): DatabaseSchema {
  if (dbCache) return dbCache;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      dbCache = JSON.parse(raw) as DatabaseSchema;
      return dbCache;
    } catch {
      // Fallback to fresh seed if corrupted
    }
  }
  dbCache = createInitialDb();
  saveDb(dbCache);
  return dbCache;
}

export function saveDb(db: DatabaseSchema): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  dbCache = db;
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db), 'utf-8');
  fs.renameSync(tmp, DB_FILE);
}

export function resetDemoDataForBusiness(businessId: string, timeZone = 'Asia/Kolkata'): void {
  const db = getDb();
  // Remove ONLY demo records for this business; preserve all real business records!
  db.products = db.products.filter((p) => !(p.businessId === businessId && p.isDemo));
  db.sales = db.sales.filter((s) => !(s.businessId === businessId && s.isDemo));
  db.expenses = db.expenses.filter((e) => !(e.businessId === businessId && e.isDemo));
  db.movements = db.movements.filter((m) => !(m.businessId === businessId && m.isDemo));
  db.purchasePlans = db.purchasePlans.filter((pl) => !(pl.businessId === businessId && pl.isDemo));

  const fresh = generateDemoDataset(businessId, timeZone);
  db.products.push(...fresh.products);
  db.sales.push(...fresh.sales);
  db.expenses.push(...fresh.expenses);
  db.movements.push(...fresh.movements);
  saveDb(db);
}

export function ensureDemoDataForBusiness(businessId: string, timeZone = 'Asia/Kolkata'): void {
  const db = getDb();
  const hasDemoProducts = db.products.some((p) => p.businessId === businessId && p.isDemo);
  if (!hasDemoProducts) {
    const fresh = generateDemoDataset(businessId, timeZone);
    db.products.push(...fresh.products);
    db.sales.push(...fresh.sales);
    db.expenses.push(...fresh.expenses);
    db.movements.push(...fresh.movements);
    saveDb(db);
  }
}
