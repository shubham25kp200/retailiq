import crypto from 'crypto';
import type {
  Product,
  SaleTransaction,
  OperatingExpense,
  InventoryMovement,
  PaymentMethod,
} from '../src/types/retailiq.ts';
import { getLocalBusinessDate } from '../src/utils/format.ts';

function seededRandom(seed: number): () => number {
  let state = seed % 2147483647;
  if (state <= 0) state += 2147483646;
  return () => {
    state = (state * 16807) % 2147483647;
    return (state - 1) / 2147483646;
  };
}

interface CatalogSeed {
  sku: string;
  name: string;
  category: string;
  unit: string;
  sellingPrice: number;
  costPrice: number;
  initialStock: number;
  minStockLevel: number;
  confirmedIncomingStock: number;
  leadTimeDays: number;
  baseDailyUnits: number;
  trendSlope: number; // positive = growing demand, negative = cooling
  weekendBoost: number;
  historyDays: number; // 90 for full history, <10 for low-data test products
  location: string;
}

const CATALOG_SEEDS: CatalogSeed[] = [
  {
    sku: 'RIC-5KG-001',
    name: 'India Gate Basmati Rice (5 kg)',
    category: 'Grains & Staples',
    unit: 'bag',
    sellingPrice: 445,
    costPrice: 325,
    initialStock: 120,
    minStockLevel: 40,
    confirmedIncomingStock: 20,
    leadTimeDays: 4,
    baseDailyUnits: 11.5,
    trendSlope: 0.0045,
    weekendBoost: 1.38,
    historyDays: 90,
    location: 'Main Store - Counter 1',
  },
  {
    sku: 'ATT-10KG-002',
    name: 'Aashirvaad Whole Wheat Atta (10 kg)',
    category: 'Grains & Staples',
    unit: 'bag',
    sellingPrice: 465,
    costPrice: 370,
    initialStock: 88,
    minStockLevel: 35,
    confirmedIncomingStock: 0,
    leadTimeDays: 4,
    baseDailyUnits: 9.8,
    trendSlope: 0.0038,
    weekendBoost: 1.35,
    historyDays: 90,
    location: 'Main Store - Counter 1',
  },
  {
    sku: 'OIL-1L-003',
    name: 'Fortune Sunlite Refined Oil (1 L)',
    category: 'Oils & Condiments',
    unit: 'pouch',
    sellingPrice: 148,
    costPrice: 118,
    initialStock: 145,
    minStockLevel: 50,
    confirmedIncomingStock: 30,
    leadTimeDays: 3,
    baseDailyUnits: 14.2,
    trendSlope: 0.0032,
    weekendBoost: 1.28,
    historyDays: 90,
    location: 'Main Store - Counter 1',
  },
  {
    sku: 'MLK-1L-004',
    name: 'Amul Taaza Toned Milk (1 L)',
    category: 'Dairy & Essentials',
    unit: 'pack',
    sellingPrice: 56,
    costPrice: 46,
    initialStock: 165,
    minStockLevel: 80,
    confirmedIncomingStock: 60,
    leadTimeDays: 1,
    baseDailyUnits: 34.0,
    trendSlope: 0.0028,
    weekendBoost: 1.22,
    historyDays: 90,
    location: 'Main Store - Chiller',
  },
  {
    sku: 'SUG-1KG-005',
    name: 'Madhur Pure Sugar (1 kg)',
    category: 'Grains & Staples',
    unit: 'pack',
    sellingPrice: 54,
    costPrice: 42,
    initialStock: 190,
    minStockLevel: 60,
    confirmedIncomingStock: 0,
    leadTimeDays: 3,
    baseDailyUnits: 16.5,
    trendSlope: 0.002,
    weekendBoost: 1.25,
    historyDays: 90,
    location: 'Main Store - Counter 1',
  },
  {
    sku: 'BSC-10P-006',
    name: 'Parle-G Gold Biscuits (Family Pack)',
    category: 'Snacks & Biscuits',
    unit: 'pack',
    sellingPrice: 100,
    costPrice: 76,
    initialStock: 130,
    minStockLevel: 45,
    confirmedIncomingStock: 25,
    leadTimeDays: 3,
    baseDailyUnits: 13.0,
    trendSlope: 0.0025,
    weekendBoost: 1.3,
    historyDays: 90,
    location: 'Main Store - Counter 2',
  },
  {
    sku: 'TEA-500G-007',
    name: 'Tata Tea Premium (500 g)',
    category: 'Beverages',
    unit: 'pack',
    sellingPrice: 275,
    costPrice: 210,
    initialStock: 62,
    minStockLevel: 25,
    confirmedIncomingStock: 0,
    leadTimeDays: 5,
    baseDailyUnits: 7.8,
    trendSlope: 0.0052,
    weekendBoost: 1.26,
    historyDays: 90,
    location: 'Main Store - Counter 2',
  },
  {
    sku: 'COF-100G-008',
    name: 'Nescafe Classic Coffee (100 g)',
    category: 'Beverages',
    unit: 'jar',
    sellingPrice: 310,
    costPrice: 235,
    initialStock: 34,
    minStockLevel: 18,
    confirmedIncomingStock: 10,
    leadTimeDays: 5,
    baseDailyUnits: 5.4,
    trendSlope: 0.0055,
    weekendBoost: 1.2,
    historyDays: 90,
    location: 'Main Store - Counter 2',
  },
  {
    sku: 'DET-1.5K-009',
    name: 'Surf Excel Easy Wash (1.5 kg)',
    category: 'Household Care',
    unit: 'pack',
    sellingPrice: 215,
    costPrice: 165,
    initialStock: 72,
    minStockLevel: 30,
    confirmedIncomingStock: 0,
    leadTimeDays: 4,
    baseDailyUnits: 6.9,
    trendSlope: 0.0022,
    weekendBoost: 1.42,
    historyDays: 90,
    location: 'Annex Aisle 3',
  },
  {
    sku: 'SOP-4P-010',
    name: 'Dove Cream Beauty Bar (Pack of 4)',
    category: 'Personal Care',
    unit: 'pack',
    sellingPrice: 240,
    costPrice: 182,
    initialStock: 58,
    minStockLevel: 24,
    confirmedIncomingStock: 0,
    leadTimeDays: 4,
    baseDailyUnits: 6.1,
    trendSlope: 0.003,
    weekendBoost: 1.32,
    historyDays: 90,
    location: 'Annex Aisle 2',
  },
  {
    sku: 'SHP-340M-011',
    name: 'Clinic Plus Shampoo (340 ml)',
    category: 'Personal Care',
    unit: 'bottle',
    sellingPrice: 210,
    costPrice: 155,
    initialStock: 52,
    minStockLevel: 20,
    confirmedIncomingStock: 0,
    leadTimeDays: 5,
    baseDailyUnits: 4.8,
    trendSlope: 0.0018,
    weekendBoost: 1.25,
    historyDays: 90,
    location: 'Annex Aisle 2',
  },
  {
    sku: 'SNK-400G-012',
    name: "Haldiram's Aloo Bhujia (400 g)",
    category: 'Snacks & Biscuits',
    unit: 'pack',
    sellingPrice: 98,
    costPrice: 72,
    initialStock: 105,
    minStockLevel: 35,
    confirmedIncomingStock: 0,
    leadTimeDays: 3,
    baseDailyUnits: 10.6,
    trendSlope: 0.0035,
    weekendBoost: 1.48,
    historyDays: 90,
    location: 'Main Store - Counter 2',
  },
  {
    sku: 'DAL-1KG-013',
    name: 'Toor Dal Unpolished (1 kg)',
    category: 'Grains & Staples',
    unit: 'pack',
    sellingPrice: 168,
    costPrice: 132,
    initialStock: 46,
    minStockLevel: 30,
    confirmedIncomingStock: 15,
    leadTimeDays: 4,
    baseDailyUnits: 8.6,
    trendSlope: 0.0029,
    weekendBoost: 1.3,
    historyDays: 90,
    location: 'Main Store - Counter 1',
  },
  {
    sku: 'BTR-500G-014',
    name: 'Amul Butter Pasteurised (500 g)',
    category: 'Dairy & Essentials',
    unit: 'pack',
    sellingPrice: 285,
    costPrice: 242,
    initialStock: 42,
    minStockLevel: 20,
    confirmedIncomingStock: 10,
    leadTimeDays: 2,
    baseDailyUnits: 5.8,
    trendSlope: 0.004,
    weekendBoost: 1.35,
    historyDays: 90,
    location: 'Main Store - Chiller',
  },
  {
    sku: 'VIM-750M-015',
    name: 'Vim Dishwash Liquid Gel (750 ml)',
    category: 'Household Care',
    unit: 'bottle',
    sellingPrice: 165,
    costPrice: 120,
    initialStock: 84,
    minStockLevel: 25,
    confirmedIncomingStock: 0,
    leadTimeDays: 4,
    baseDailyUnits: 5.1,
    trendSlope: 0.0015,
    weekendBoost: 1.35,
    historyDays: 90,
    location: 'Annex Aisle 3',
  },
  {
    sku: 'JUC-1L-016',
    name: 'Real Mixed Fruit Juice (1 L)',
    category: 'Beverages',
    unit: 'carton',
    sellingPrice: 125,
    costPrice: 92,
    initialStock: 95,
    minStockLevel: 25,
    confirmedIncomingStock: 0,
    leadTimeDays: 3,
    baseDailyUnits: 4.2,
    trendSlope: -0.0032,
    weekendBoost: 1.4,
    historyDays: 90,
    location: 'Main Store - Chiller',
  },
  {
    sku: 'CLG-200G-017',
    name: 'Colgate Strong Teeth (200 g)',
    category: 'Personal Care',
    unit: 'tube',
    sellingPrice: 122,
    costPrice: 90,
    initialStock: 76,
    minStockLevel: 25,
    confirmedIncomingStock: 0,
    leadTimeDays: 4,
    baseDailyUnits: 5.6,
    trendSlope: 0.0012,
    weekendBoost: 1.2,
    historyDays: 90,
    location: 'Annex Aisle 2',
  },
  {
    sku: 'JAG-500G-018',
    name: 'Organic Jaggery Powder (500 g)',
    category: 'Grains & Staples',
    unit: 'pack',
    sellingPrice: 85,
    costPrice: 60,
    initialStock: 28,
    minStockLevel: 15,
    confirmedIncomingStock: 0,
    leadTimeDays: 5,
    baseDailyUnits: 3.0,
    trendSlope: 0.001,
    weekendBoost: 1.15,
    historyDays: 5, // Insufficient data for ML forecast
    location: 'Main Store - Counter 1',
  },
];

export function generateDemoDataset(businessId: string, timeZone = 'Asia/Kolkata'): {
  products: Product[];
  sales: SaleTransaction[];
  expenses: OperatingExpense[];
  movements: InventoryMovement[];
} {
  const rand = seededRandom(20261217);
  const nowIso = new Date().toISOString();

  const products: Product[] = CATALOG_SEEDS.map((seed, idx) => ({
    id: `demo-prod-${idx + 1}`,
    businessId,
    isDemo: true,
    sku: seed.sku,
    name: seed.name,
    category: seed.category,
    unit: seed.unit,
    sellingPrice: seed.sellingPrice,
    costPrice: seed.costPrice,
    stock: seed.initialStock,
    minStockLevel: seed.minStockLevel,
    confirmedIncomingStock: seed.confirmedIncomingStock,
    leadTimeDays: seed.leadTimeDays,
    location: seed.location,
    createdAt: nowIso,
    updatedAt: nowIso,
  }));

  const sales: SaleTransaction[] = [];
  const expenses: OperatingExpense[] = [];
  const movements: InventoryMovement[] = [];

  const paymentMethods: PaymentMethod[] = ['UPI', 'UPI', 'UPI', 'Cash', 'Cash', 'Card', 'NetBanking'];
  let txnCounter = 1001;

  // Generate exactly 90 calendar dates covering offset -89 to 0 (today)
  for (let offset = -89; offset <= 0; offset++) {
    const dateStr = getLocalBusinessDate(timeZone, offset);
    const dayIndex = offset + 89; // 0..89
    const dt = new Date(`${dateStr}T12:00:00Z`);
    const dow = dt.getUTCDay(); // 0=Sun, 6=Sat
    const isWeekend = dow === 0 || dow === 6;

    // Monthly payday surge (1st-6th) & festive dip/surge noise
    const dayOfMonth = dt.getUTCDate();
    const paydayFactor = dayOfMonth >= 1 && dayOfMonth <= 6 ? 1.18 : 1.0;
    const dailyShock = 0.85 + rand() * 0.34;

    CATALOG_SEEDS.forEach((seed, pIdx) => {
      const daysAgo = -offset;
      if (daysAgo >= seed.historyDays) return;

      const product = products[pIdx];
      const trendFactor = 1 + seed.trendSlope * dayIndex;
      const weekendFactor = isWeekend ? seed.weekendBoost : 1.0;
      const expectedDayUnits = seed.baseDailyUnits * trendFactor * weekendFactor * paydayFactor * dailyShock;

      // Split daily demand into 1-3 realistic customer bills
      const totalDayQty = Math.max(offset === 0 || offset === -1 ? 2 : 0, Math.round(expectedDayUnits));
      if (totalDayQty <= 0) return;

      const billCount = totalDayQty >= 8 ? 3 : totalDayQty >= 3 ? 2 : 1;
      let remaining = totalDayQty;

      for (let b = 0; b < billCount; b++) {
        const qty = b === billCount - 1 ? remaining : Math.max(1, Math.round(remaining / (billCount - b) * (0.7 + rand() * 0.6)));
        remaining -= qty;
        if (qty <= 0) continue;

        const hasPromo = rand() < 0.14;
        const discountRate = hasPromo ? 0.05 : 0;
        const gross = qty * product.sellingPrice;
        const discount = Math.round(gross * discountRate);
        const revenue = gross - discount;
        const cogs = qty * product.costPrice;
        const grossProfit = revenue - cogs;

        // Occasional realistic cancelled/returned record (~2% on older days, never on today so today feels crisp)
        let status: SaleTransaction['status'] = 'completed';
        if (offset < -2 && rand() < 0.015) {
          status = rand() < 0.5 ? 'cancelled' : 'returned';
        }

        const hour = 9 + Math.floor(rand() * 12);
        const minute = Math.floor(rand() * 60);
        const timestamp = `${dateStr}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00.000Z`;
        const txnId = `RIQ-D-${dateStr.replace(/-/g, '')}-${txnCounter++}`;
        const paymentMethod = paymentMethods[Math.floor(rand() * paymentMethods.length)];

        sales.push({
          id: crypto.randomUUID(),
          transactionId: txnId,
          businessId,
          isDemo: true,
          date: dateStr,
          timestamp,
          productId: product.id,
          productName: product.name,
          category: product.category,
          quantity: qty,
          sellingPrice: product.sellingPrice,
          costPrice: product.costPrice,
          discount,
          revenue,
          cogs,
          grossProfit,
          paymentMethod,
          status,
          source: 'demo',
          location: seed.location,
          promotionApplied: hasPromo,
          createdAt: timestamp,
        });
      }
    });

    // Daily operating expenses (~₹1,450 - ₹2,650/day realistic Kirana & Supermart overhead)
    const dailyRentShare = 850;
    const dailyStaffShare = 720;
    const dailyPowerAndPack = Math.round(280 + rand() * 340);

    expenses.push(
      {
        id: crypto.randomUUID(),
        businessId,
        isDemo: true,
        date: dateStr,
        category: 'Rent & Utilities',
        description: 'Daily apportioned shop lease & cold-storage electricity',
        amount: dailyRentShare + dailyPowerAndPack,
      },
      {
        id: crypto.randomUUID(),
        businessId,
        isDemo: true,
        date: dateStr,
        category: 'Staff & Operations',
        description: 'Counter staff wages & carry-bag packaging',
        amount: dailyStaffShare,
      }
    );
  }

  // Add initial stock movement log entries for inventory visibility
  products.slice(0, 8).forEach((p) => {
    movements.push({
      id: crypto.randomUUID(),
      businessId,
      isDemo: true,
      productId: p.id,
      productName: p.name,
      type: 'restock',
      quantityDelta: p.stock,
      stockAfter: p.stock,
      referenceId: 'DEMO-OPENING',
      note: 'Opening store inventory balance',
      timestamp: getLocalBusinessDate(timeZone, -7) + 'T09:00:00.000Z',
    });
  });

  // Sort sales newest first
  sales.sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  return { products, sales, expenses, movements };
}
