export function formatINR(amount: number, decimals = 2): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safe);
}

export function formatINRCompact(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const abs = Math.abs(safe);
  const sign = safe < 0 ? '-' : '';
  if (abs >= 1_00_00_000) {
    return `${sign}₹${(abs / 1_00_00_000).toFixed(2)} Cr`;
  }
  if (abs >= 1_00_000) {
    return `${sign}₹${(abs / 1_00_000).toFixed(2)} L`;
  }
  return formatINR(safe, abs >= 1000 ? 0 : 2);
}

export function formatIndianNumber(value: number, decimals = 0): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safe);
}

export function formatPct(value: number, showPlus = true): string {
  const safe = Number.isFinite(value) ? value : 0;
  const prefix = showPlus && safe > 0 ? '+' : '';
  return `${prefix}${safe.toFixed(1)}%`;
}

export function getLocalBusinessDate(timeZone = 'Asia/Kolkata', offsetDays = 0): string {
  const now = new Date();
  const target = new Date(now.getTime() + offsetDays * 86_400_000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(target);
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function getDefaultTargetMonth(timeZone = 'Asia/Kolkata'): string {
  const today = getLocalBusinessDate(timeZone, 0);
  const [yStr, mStr] = today.split('-');
  let year = Number(yStr);
  let month = Number(mStr) + 1;
  if (month > 12) {
    month = 1;
    year += 1;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  const date = new Date(Date.UTC(y, m - 1, 1));
  return new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
}

export function getDaysInMonth(ym: string): number {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return 30;
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function parseFlexibleNumber(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
  if (raw === null || raw === undefined) return NaN;
  const s = String(raw).trim();
  if (!s) return NaN;
  const withoutPrefix = s.replace(/\b(?:Rs\.?|INR|USD|MRP)\s*/gi, '');
  const cleaned = withoutPrefix.replace(/[^0-9.-]/g, '').replace(/^\.+/, '');
  if (!cleaned || !/\d/.test(cleaned)) return NaN;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : NaN;
}

const MONTH_MAP: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

function formatYMD(y: number, m: number, d: number): string | null {
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function parseFlexibleDate(raw: unknown, fallbackDate: string): string {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const shifted = new Date(raw.getTime() + 60_000);
    return (
      formatYMD(shifted.getFullYear(), shifted.getMonth() + 1, shifted.getDate()) ||
      fallbackDate
    );
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 25000 && raw < 80000) {
    // Excel serial date (days since 1899-12-30)
    const utcMs = Date.UTC(1899, 11, 30) + Math.round(raw) * 86_400_000;
    const dt = new Date(utcMs);
    return formatYMD(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()) || fallbackDate;
  }
  const s = String(raw ?? '').trim();
  if (!s) return fallbackDate;

  // YYYY-MM-DD or YYYY/MM/DD (with optional time)
  const ymd = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (ymd) {
    return formatYMD(Number(ymd[1]), Number(ymd[2]), Number(ymd[3])) || fallbackDate;
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD-MM-YY
  const dmy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:\s|$|T)/);
  if (dmy) {
    let p1 = Number(dmy[1]);
    let p2 = Number(dmy[2]);
    let yr = Number(dmy[3]);
    if (yr < 100) yr += 2000;
    // If second part > 12 (US MM/DD/YYYY), swap to DD/MM
    if (p2 > 12 && p1 <= 12) {
      [p1, p2] = [p2, p1];
    }
    return formatYMD(yr, p2, p1) || fallbackDate;
  }

  // "15 Dec 2026" or "15-Dec-2026"
  const dMonY = s.match(/^(\d{1,2})[\s-]+([A-Za-z]{3,9})[\s,-]+(\d{2,4})/);
  if (dMonY) {
    const d = Number(dMonY[1]);
    const m = MONTH_MAP[dMonY[2].toLowerCase()];
    let yr = Number(dMonY[3]);
    if (yr < 100) yr += 2000;
    if (m) return formatYMD(yr, m, d) || fallbackDate;
  }

  // "Dec 15, 2026"
  const monDY = s.match(/^([A-Za-z]{3,9})\s+(\d{1,2})[\s,]+(\d{2,4})/);
  if (monDY) {
    const m = MONTH_MAP[monDY[1].toLowerCase()];
    const d = Number(monDY[2]);
    let yr = Number(monDY[3]);
    if (yr < 100) yr += 2000;
    if (m) return formatYMD(yr, m, d) || fallbackDate;
  }

  const parsedMs = Date.parse(s);
  if (Number.isFinite(parsedMs)) {
    const dt = new Date(parsedMs);
    return formatYMD(dt.getFullYear(), dt.getMonth() + 1, dt.getDate()) || fallbackDate;
  }

  return fallbackDate;
}

