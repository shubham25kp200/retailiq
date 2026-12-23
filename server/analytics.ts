import type {
  DashboardAnalyticsResponse,
  DateRangePreset,
  DatasetMode,
  SaleTransaction,
  OperatingExpense,
} from '../src/types/retailiq.ts';
import { getLocalBusinessDate } from '../src/utils/format.ts';

export function resolveDateRange(
  preset: DateRangePreset,
  timeZone = 'Asia/Kolkata',
  customStart?: string,
  customEnd?: string,
  allSales?: SaleTransaction[]
): { startDate: string; endDate: string; prevStartDate: string; prevEndDate: string; label: string } {
  const today = getLocalBusinessDate(timeZone, 0);
  const yesterday = getLocalBusinessDate(timeZone, -1);

  let startDate = today;
  let endDate = today;
  let label = 'Today';

  if (preset === 'today') {
    startDate = today;
    endDate = today;
    label = 'Today';
  } else if (preset === 'yesterday') {
    startDate = yesterday;
    endDate = yesterday;
    label = 'Yesterday';
  } else if (preset === 'last7') {
    startDate = getLocalBusinessDate(timeZone, -6);
    endDate = today;
    label = 'Last 7 Days';
  } else if (preset === 'last30') {
    startDate = getLocalBusinessDate(timeZone, -29);
    endDate = today;
    label = 'Last 30 Days';
  } else if (preset === 'last90') {
    startDate = getLocalBusinessDate(timeZone, -89);
    endDate = today;
    label = 'Last 90 Days';
  } else if (preset === 'thisMonth') {
    startDate = `${today.slice(0, 7)}-01`;
    endDate = today;
    label = 'This Month';
  } else if (preset === 'previousMonth') {
    const [y, m] = today.split('-').map(Number);
    const prevM = m === 1 ? 12 : m - 1;
    const prevY = m === 1 ? y - 1 : y;
    const days = new Date(Date.UTC(prevY, prevM, 0)).getUTCDate();
    startDate = `${prevY}-${String(prevM).padStart(2, '0')}-01`;
    endDate = `${prevY}-${String(prevM).padStart(2, '0')}-${String(days).padStart(2, '0')}`;
    label = 'Previous Month';
  } else if (preset === 'thisYear') {
    startDate = `${today.slice(0, 4)}-01-01`;
    endDate = today;
    label = 'This Year';
  } else if (preset === 'allTime') {
    const dates = (allSales || []).map((s) => s.date).filter(Boolean).sort();
    startDate = dates[0] || getLocalBusinessDate(timeZone, -29);
    endDate = dates[dates.length - 1] || today;
    label = 'All Time';
  } else if (preset === 'custom' && customStart && customEnd) {
    startDate = customStart <= customEnd ? customStart : customEnd;
    endDate = customStart <= customEnd ? customEnd : customStart;
    label = `${startDate} to ${endDate}`;
  }

  // Compute previous equal-length comparison window
  const sMs = Date.parse(`${startDate}T00:00:00Z`);
  const eMs = Date.parse(`${endDate}T00:00:00Z`);
  const spanDays = Math.max(1, Math.round((eMs - sMs) / 86_400_000) + 1);
  const prevEndMs = sMs - 86_400_000;
  const prevStartMs = prevEndMs - (spanDays - 1) * 86_400_000;

  const prevStartDate = new Date(prevStartMs).toISOString().slice(0, 10);
  const prevEndDate = new Date(prevEndMs).toISOString().slice(0, 10);

  return { startDate, endDate, prevStartDate, prevEndDate, label };
}

function enumerateDates(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  let curr = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  // Guard against giant custom ranges > 730 days
  let guard = 0;
  while (curr <= end && guard < 730) {
    dates.push(new Date(curr).toISOString().slice(0, 10));
    curr += 86_400_000;
    guard++;
  }
  return dates;
}

function pctChange(curr: number, prev: number): number {
  if (prev === 0) return curr > 0 ? 100 : 0;
  return ((curr - prev) / Math.abs(prev)) * 100;
}

function summarizePeriod(sales: SaleTransaction[], expenses: OperatingExpense[]) {
  // Cancelled/refunded/returned sales do not count as completed revenue
  const completed = sales.filter((s) => s.status === 'completed');
  let totalRevenue = 0;
  let totalCogs = 0;
  let productsSold = 0;
  const orderIds = new Set<string>();

  for (const s of completed) {
    totalRevenue += s.revenue;
    totalCogs += s.cogs;
    productsSold += s.quantity;
    orderIds.add(s.transactionId || s.id);
  }

  const grossProfit = totalRevenue - totalCogs;
  const operatingExpenses = expenses.reduce((acc, e) => acc + e.amount, 0);
  const totalExpenses = totalCogs + operatingExpenses;
  const netProfit = grossProfit - operatingExpenses;
  const totalLoss = netProfit < 0 ? Math.abs(netProfit) : 0;
  const totalOrders = orderIds.size;
  const averageOrderValue = totalOrders > 0 ? totalRevenue / totalOrders : 0;
  const profitMargin = totalRevenue > 0 ? (netProfit / totalRevenue) * 100 : 0;

  return {
    completed,
    totalRevenue,
    grossProfit,
    operatingExpenses,
    totalExpenses,
    netProfit,
    totalLoss,
    totalOrders,
    productsSold,
    averageOrderValue,
    profitMargin,
  };
}

export function computeDashboardAnalytics(
  allSales: SaleTransaction[],
  allExpenses: OperatingExpense[],
  datasetMode: DatasetMode,
  preset: DateRangePreset,
  timeZone = 'Asia/Kolkata',
  customStart?: string,
  customEnd?: string
): DashboardAnalyticsResponse {
  const range = resolveDateRange(preset, timeZone, customStart, customEnd, allSales);

  const allCompleted = allSales.filter((s) => s.status === 'completed');
  const sortedDates = allCompleted.map((s) => s.date).filter(Boolean).sort();
  const allOrderIds = new Set(allCompleted.map((s) => s.transactionId || s.id));
  const datasetSummary = {
    totalAllTimeOrders: allOrderIds.size,
    minDate: sortedDates[0] ?? null,
    maxDate: sortedDates[sortedDates.length - 1] ?? null,
  };

  const periodSales = allSales
    .filter((s) => s.date >= range.startDate && s.date <= range.endDate)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const periodExpenses = allExpenses.filter((e) => e.date >= range.startDate && e.date <= range.endDate);

  const prevSales = allSales.filter((s) => s.date >= range.prevStartDate && s.date <= range.prevEndDate);
  const prevExpenses = allExpenses.filter((e) => e.date >= range.prevStartDate && e.date <= range.prevEndDate);

  const curr = summarizePeriod(periodSales, periodExpenses);
  const prev = summarizePeriod(prevSales, prevExpenses);

  // Daily series
  const dates = enumerateDates(range.startDate, range.endDate);
  const dailyMap = new Map<string, { revenue: number; cogs: number; opEx: number; orders: Set<string>; units: number }>();
  for (const d of dates) {
    dailyMap.set(d, { revenue: 0, cogs: 0, opEx: 0, orders: new Set(), units: 0 });
  }
  for (const s of curr.completed) {
    const entry = dailyMap.get(s.date) ?? { revenue: 0, cogs: 0, opEx: 0, orders: new Set(), units: 0 };
    entry.revenue += s.revenue;
    entry.cogs += s.cogs;
    entry.orders.add(s.transactionId);
    entry.units += s.quantity;
    dailyMap.set(s.date, entry);
  }
  for (const e of periodExpenses) {
    const entry = dailyMap.get(e.date);
    if (entry) entry.opEx += e.amount;
  }

  const dailySeries = Array.from(dailyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, v]) => {
      const grossProfit = v.revenue - v.cogs;
      const netProfit = grossProfit - v.opEx;
      return {
        date,
        revenue: Math.round(v.revenue),
        expenses: Math.round(v.cogs + v.opEx),
        grossProfit: Math.round(grossProfit),
        netProfit: Math.round(netProfit),
        loss: netProfit < 0 ? Math.round(Math.abs(netProfit)) : 0,
        orders: v.orders.size,
        units: v.units,
      };
    });

  // Weekly series
  const weeklyMap = new Map<string, { revenue: number; expenses: number; netProfit: number; orders: number }>();
  dailySeries.forEach((d, idx) => {
    const weekNum = Math.floor(idx / 7) + 1;
    const key = `Wk ${weekNum} (${d.date.slice(5)})`;
    const bucketKey = `W${String(weekNum).padStart(2, '0')}`;
    const existing = weeklyMap.get(bucketKey) ?? { revenue: 0, expenses: 0, netProfit: 0, orders: 0 };
    existing.revenue += d.revenue;
    existing.expenses += d.expenses;
    existing.netProfit += d.netProfit;
    existing.orders += d.orders;
    weeklyMap.set(bucketKey, existing);
    void key;
  });
  const weeklySeries = Array.from(weeklyMap.entries()).map(([week, v]) => ({
    week,
    ...v,
  }));

  // Monthly series
  const monthlyMap = new Map<string, { revenue: number; expenses: number; netProfit: number; orders: number }>();
  for (const d of dailySeries) {
    const mKey = d.date.slice(0, 7);
    const ex = monthlyMap.get(mKey) ?? { revenue: 0, expenses: 0, netProfit: 0, orders: 0 };
    ex.revenue += d.revenue;
    ex.expenses += d.expenses;
    ex.netProfit += d.netProfit;
    ex.orders += d.orders;
    monthlyMap.set(mKey, ex);
  }
  const monthlySeries = Array.from(monthlyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, v]) => ({ month, ...v }));

  // Product breakdown
  const prodMap = new Map<string, { productId: string; name: string; category: string; units: number; revenue: number; grossProfit: number }>();
  for (const s of curr.completed) {
    const ex = prodMap.get(s.productId) ?? {
      productId: s.productId,
      name: s.productName,
      category: s.category,
      units: 0,
      revenue: 0,
      grossProfit: 0,
    };
    ex.units += s.quantity;
    ex.revenue += s.revenue;
    ex.grossProfit += s.grossProfit;
    prodMap.set(s.productId, ex);
  }
  const topProducts = Array.from(prodMap.values())
    .map((p) => ({
      ...p,
      marginPct: p.revenue > 0 ? (p.grossProfit / p.revenue) * 100 : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue);

  const bestSellingByUnits = [...topProducts].sort((a, b) => b.units - a.units)[0] ?? null;

  // Category breakdown
  const catMap = new Map<string, { category: string; revenue: number; profit: number; units: number }>();
  for (const s of curr.completed) {
    const ex = catMap.get(s.category) ?? { category: s.category, revenue: 0, profit: 0, units: 0 };
    ex.revenue += s.revenue;
    ex.profit += s.grossProfit;
    ex.units += s.quantity;
    catMap.set(s.category, ex);
  }
  const categoryBreakdown = Array.from(catMap.values())
    .map((c) => ({
      ...c,
      sharePct: curr.totalRevenue > 0 ? (c.revenue / curr.totalRevenue) * 100 : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue);

  // Payment breakdown
  const payMap = new Map<string, { method: string; revenue: number; orders: number }>();
  for (const s of curr.completed) {
    const ex = payMap.get(s.paymentMethod) ?? { method: s.paymentMethod, revenue: 0, orders: 0 };
    ex.revenue += s.revenue;
    ex.orders += 1;
    payMap.set(s.paymentMethod, ex);
  }
  const paymentBreakdown = Array.from(payMap.values())
    .map((p) => ({
      ...p,
      sharePct: curr.totalRevenue > 0 ? (p.revenue / curr.totalRevenue) * 100 : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue);

  // Location breakdown
  const locMap = new Map<string, { location: string; revenue: number; orders: number }>();
  for (const s of curr.completed) {
    const loc = s.location || 'Main Counter';
    const ex = locMap.get(loc) ?? { location: loc, revenue: 0, orders: 0 };
    ex.revenue += s.revenue;
    ex.orders += 1;
    locMap.set(loc, ex);
  }
  const locationBreakdown = Array.from(locMap.values()).sort((a, b) => b.revenue - a.revenue);

  return {
    datasetMode,
    range: { startDate: range.startDate, endDate: range.endDate, label: range.label },
    datasetSummary,
    kpis: {
      totalRevenue: Math.round(curr.totalRevenue),
      totalProfit: Math.round(curr.grossProfit),
      totalLoss: Math.round(curr.totalLoss),
      netProfit: Math.round(curr.netProfit),
      totalExpenses: Math.round(curr.totalExpenses),
      totalOrders: curr.totalOrders,
      productsSold: curr.productsSold,
      averageOrderValue: Math.round(curr.averageOrderValue),
      profitMargin: Number(curr.profitMargin.toFixed(1)),
      bestSellingProduct: bestSellingByUnits
        ? { name: bestSellingByUnits.name, units: bestSellingByUnits.units, revenue: Math.round(bestSellingByUnits.revenue) }
        : null,
      comparisons: {
        revenuePct: Number(pctChange(curr.totalRevenue, prev.totalRevenue).toFixed(1)),
        profitPct: Number(pctChange(curr.grossProfit, prev.grossProfit).toFixed(1)),
        netProfitPct: Number(pctChange(curr.netProfit, prev.netProfit).toFixed(1)),
        ordersPct: Number(pctChange(curr.totalOrders, prev.totalOrders).toFixed(1)),
        unitsPct: Number(pctChange(curr.productsSold, prev.productsSold).toFixed(1)),
        aovPct: Number(pctChange(curr.averageOrderValue, prev.averageOrderValue).toFixed(1)),
      },
    },
    dailySeries,
    weeklySeries,
    monthlySeries,
    topProducts,
    categoryBreakdown,
    paymentBreakdown,
    locationBreakdown,
    recentTransactions: periodSales.slice(0, 20),
  };
}
