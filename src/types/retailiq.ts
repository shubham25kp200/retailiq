export type DatasetMode = 'demo' | 'real';

export type DateRangePreset =
  | 'today'
  | 'yesterday'
  | 'last7'
  | 'last30'
  | 'last90'
  | 'thisMonth'
  | 'previousMonth'
  | 'thisYear'
  | 'allTime'
  | 'custom';

export type PaymentMethod = 'UPI' | 'Cash' | 'Card' | 'NetBanking';
export type SaleStatus = 'completed' | 'cancelled' | 'refunded' | 'returned';
export type SaleSource = 'demo' | 'manual' | 'imported' | 'pos';
export type DemandLevel = 'High Demand' | 'Medium Demand' | 'Low Demand';
export type MLModelName = 'Prophet' | 'XGBoost' | 'Random Forest';
export type ConfidenceLevel = 'High' | 'Medium' | 'Low' | 'Insufficient Data';

export interface User {
  id: string;
  name: string;
  email: string;
  role: 'owner' | 'manager' | 'analyst';
  businessId: string;
  businessName: string;
  timezone: string;
}

export interface Product {
  id: string;
  businessId: string;
  isDemo: boolean;
  sku: string;
  name: string;
  category: string;
  unit: string;
  sellingPrice: number;
  costPrice: number;
  stock: number;
  minStockLevel: number;
  confirmedIncomingStock: number;
  leadTimeDays: number;
  location: string;
  createdAt: string;
  updatedAt: string;
}

export interface SaleTransaction {
  id: string;
  transactionId: string;
  businessId: string;
  isDemo: boolean;
  date: string; // YYYY-MM-DD in business timezone
  timestamp: string;
  productId: string;
  productName: string;
  category: string;
  quantity: number;
  sellingPrice: number;
  costPrice: number;
  discount: number;
  revenue: number;
  cogs: number;
  grossProfit: number;
  paymentMethod: PaymentMethod;
  status: SaleStatus;
  source: SaleSource;
  location: string;
  promotionApplied?: boolean;
  createdAt: string;
}

export interface OperatingExpense {
  id: string;
  businessId: string;
  isDemo: boolean;
  date: string;
  category: string;
  description: string;
  amount: number;
}

export interface InventoryMovement {
  id: string;
  businessId: string;
  isDemo: boolean;
  productId: string;
  productName: string;
  type: 'sale' | 'restock' | 'adjustment' | 'return';
  quantityDelta: number;
  stockAfter: number;
  referenceId: string;
  note: string;
  timestamp: string;
}

export interface POSConnection {
  id: string;
  businessId: string;
  name: string;
  type: 'api' | 'webhook' | 'local_connector';
  adapterType: 'rest_api' | 'mysql' | 'postgresql' | 'sqlite';
  apiUrl: string;
  webhookEndpoint: string;
  apiKeyPreview: string;
  status: 'connected' | 'disconnected' | 'syncing' | 'error';
  lastSyncAt: string | null;
  totalSynced: number;
  failedCount: number;
  createdAt: string;
}

export interface POSSyncLog {
  id: string;
  businessId: string;
  connectionId: string;
  connectionName: string;
  status: 'success' | 'error' | 'duplicate_skipped';
  recordsProcessed: number;
  recordsInserted: number;
  duplicatesSkipped: number;
  message: string;
  timestamp: string;
}

export interface PlannerConfig {
  leadTimeDays: number;
  safetyStockPreference: 'standard' | 'high' | 'critical';
  minStockLevel: number;
  desiredCoverageDays: number;
  purchaseBudget: number;
}

export interface ModelMetric {
  model: MLModelName;
  mae: number;
  rmse: number;
  mape: number;
  predictedNextMonth: number;
}

export interface DailySeriesPoint {
  date: string;
  actual?: number;
  predicted?: number;
  lower?: number;
  upper?: number;
}

export interface ProductDemandPrediction {
  productId: string;
  sku: string;
  productName: string;
  category: string;
  unit: string;
  sellingPrice: number;
  costPrice: number;
  currentStock: number;
  confirmedIncomingStock: number;
  unitsSoldLast7Days: number;
  unitsSoldLastMonth: number;
  unitsSoldLast90Days: number;
  historicalDaysWithData: number;
  predictedUnitsNextMonth: number;
  predictionLow: number;
  predictionHigh: number;
  expectedRevenue: number;
  expectedProfit: number;
  demandGrowthPct: number;
  safetyStock: number;
  expectedShortage: number;
  recommendedPurchaseQty: number;
  estimatedPurchaseCost: number;
  demandLevel: DemandLevel;
  selectedModel: MLModelName;
  confidenceLevel: ConfidenceLevel;
  confidenceNote: string;
  modelComparison: ModelMetric[];
  recommendationSummary: string;
  trendFactors: string[];
  historicalDaily: DailySeriesPoint[];
  forecastDaily: DailySeriesPoint[];
}

export interface PurchasePlanItem {
  productId: string;
  productName: string;
  category: string;
  unit: string;
  currentStock: number;
  predictedDemand: number;
  safetyStock: number;
  recommendedQty: number;
  plannedQty: number;
  supplierPrice: number;
  lineCost: number;
  expectedRevenue: number;
  expectedProfit: number;
  selected: boolean;
}

export interface PurchasePlan {
  id: string;
  businessId: string;
  isDemo: boolean;
  name: string;
  targetMonth: string;
  budget: number;
  totalCost: number;
  expectedRevenue: number;
  expectedProfit: number;
  config: PlannerConfig;
  items: PurchasePlanItem[];
  status: 'draft' | 'approved';
  createdAt: string;
}

export interface DashboardKPIs {
  totalRevenue: number;
  totalProfit: number; // Gross profit
  totalLoss: number;
  netProfit: number;
  totalExpenses: number;
  totalOrders: number;
  productsSold: number;
  averageOrderValue: number;
  profitMargin: number;
  bestSellingProduct: { name: string; units: number; revenue: number } | null;
  comparisons: {
    revenuePct: number;
    profitPct: number;
    netProfitPct: number;
    ordersPct: number;
    unitsPct: number;
    aovPct: number;
  };
}

export interface DashboardAnalyticsResponse {
  datasetMode: DatasetMode;
  range: { startDate: string; endDate: string; label: string };
  datasetSummary?: {
    totalAllTimeOrders: number;
    minDate: string | null;
    maxDate: string | null;
  };
  kpis: DashboardKPIs;
  dailySeries: Array<{ date: string; revenue: number; expenses: number; grossProfit: number; netProfit: number; loss: number; orders: number; units: number }>;
  weeklySeries: Array<{ week: string; revenue: number; expenses: number; netProfit: number; orders: number }>;
  monthlySeries: Array<{ month: string; revenue: number; expenses: number; netProfit: number; orders: number }>;
  topProducts: Array<{ productId: string; name: string; category: string; units: number; revenue: number; grossProfit: number; marginPct: number }>;
  categoryBreakdown: Array<{ category: string; revenue: number; profit: number; units: number; sharePct: number }>;
  paymentBreakdown: Array<{ method: string; revenue: number; orders: number; sharePct: number }>;
  locationBreakdown: Array<{ location: string; revenue: number; orders: number }>;
  recentTransactions: SaleTransaction[];
}

export interface PricingPlanConfig {
  id: string;
  name: string;
  audience: string;
  monthlyPriceInr: number;
  billingNote: string;
  limits: {
    products: string;
    posTerminals: string;
    forecastHorizon: string;
    exports: string;
  };
  features: string[];
  highlighted?: boolean;
}
