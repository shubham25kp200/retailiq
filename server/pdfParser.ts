import { GoogleGenAI } from '@google/genai';
import { getLocalBusinessDate, parseFlexibleDate, parseFlexibleNumber } from '../src/utils/format.ts';

export interface ParsedPdfSaleRow {
  transactionId: string;
  date: string;
  productName: string;
  category: string;
  quantity: number;
  sellingPrice: number;
  costPrice: number;
  discount: number;
  revenue: number;
  paymentMethod: string;
}

export interface PdfParseResult {
  rows: ParsedPdfSaleRow[];
  pageCount: number;
  extractionMethod: 'selectable_table' | 'gemini_ocr';
  extractedTextPreview: string;
  warnings: string[];
}

interface PositionedText {
  str: string;
  x: number;
  y: number;
  width: number;
}

interface CellSpan {
  text: string;
  xStart: number;
  xEnd: number;
  xCenter: number;
}

interface RowBand {
  y: number;
  cells: CellSpan[];
}

interface HeaderColumn {
  field: string | null;
  xStart: number;
  xEnd: number;
  xCenter: number;
  boundLeft: number;
  boundRight: number;
}

const HEADER_ALIASES: Record<string, string[]> = {
  transactionId: ['transaction id', 'transactionid', 'txn id', 'bill no', 'invoice no', 'invoice', 'bill id', 'order id'],
  date: ['date', 'transaction date', 'order date', 'sale date', 'bill date', 'sale_date'],
  productName: ['product', 'product name', 'productname', 'item', 'item name', 'particulars', 'description', 'sku name'],
  category: ['category', 'department', 'dept', 'group'],
  quantity: ['quantity', 'qty', 'units', 'nos', 'pcs'],
  sellingPrice: ['selling price', 'sellingprice', 'unit price', 'price', 'rate', 'mrp'],
  costPrice: ['cost price', 'costprice', 'cost', 'purchase price', 'buy price', 'cogs'],
  discount: ['discount', 'disc', 'rebate'],
  revenue: ['revenue', 'total', 'sales amount', 'amount', 'net amount', 'line total', 'gross', 'subtotal'],
  paymentMethod: ['payment method', 'paymentmethod', 'payment', 'mode', 'pay mode'],
};

function matchHeaderField(cell: string): string | null {
  const norm = cell.trim().toLowerCase().replace(/[:_]/g, ' ').replace(/\s+/g, ' ');
  if (!norm) return null;
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    if (aliases.includes(norm)) return field;
  }
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    if (aliases.some((a) => norm.includes(a) && norm.length <= a.length + 10)) return field;
  }
  return null;
}

function cleanNumber(raw: string | undefined): number {
  return parseFlexibleNumber(raw);
}

function normalizeDate(raw: string | undefined, fallbackDate: string): string {
  return parseFlexibleDate(raw, fallbackDate);
}

async function extractSelectableBands(buffer: Buffer): Promise<{ pages: RowBand[][]; fullText: string; pageCount: number }> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(buffer),
    verbosity: 0,
  }).promise;

  const pages: RowBand[][] = [];
  const textLines: string[] = [];

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();

    const items: PositionedText[] = [];
    for (const rawItem of content.items) {
      if (!('str' in rawItem) || !rawItem.str || !rawItem.str.trim()) continue;
      const transform = rawItem.transform as number[];
      const str = rawItem.str.trim();
      const width = typeof rawItem.width === 'number' && rawItem.width > 0 ? rawItem.width : str.length * 4.5;
      items.push({
        str,
        x: transform[4] ?? 0,
        y: transform[5] ?? 0,
        width,
      });
    }

    // Group items into horizontal rows by Y coordinate (top-to-bottom)
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const rowGroups: PositionedText[][] = [];
    for (const it of items) {
      const lastGroup = rowGroups[rowGroups.length - 1];
      if (lastGroup && Math.abs(lastGroup[0].y - it.y) <= 4) {
        lastGroup.push(it);
      } else {
        rowGroups.push([it]);
      }
    }

    const pageBands: RowBand[] = [];
    for (const grp of rowGroups) {
      grp.sort((a, b) => a.x - b.x);
      const cells: CellSpan[] = [];
      for (const frag of grp) {
        const lastCell = cells[cells.length - 1];
        const fragEnd = frag.x + frag.width;
        if (!lastCell || frag.x - lastCell.xEnd > 5.5) {
          cells.push({
            text: frag.str,
            xStart: frag.x,
            xEnd: fragEnd,
            xCenter: (frag.x + fragEnd) / 2,
          });
        } else {
          lastCell.text = `${lastCell.text} ${frag.str}`;
          lastCell.xEnd = Math.max(lastCell.xEnd, fragEnd);
          lastCell.xCenter = (lastCell.xStart + lastCell.xEnd) / 2;
        }
      }
      if (cells.length > 0) {
        pageBands.push({ y: grp[0].y, cells });
        textLines.push(cells.map((c) => c.text).join(' | '));
      }
    }
    pages.push(pageBands);
  }

  return {
    pages,
    fullText: textLines.slice(0, 60).join('\n'),
    pageCount: doc.numPages,
  };
}

function mergeTwoHeaderBands(top: RowBand, next: RowBand): CellSpan[] {
  const merged = top.cells.map((c) => ({ ...c }));
  for (const sub of next.cells) {
    // Find best horizontal match in top band
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < merged.length; i++) {
      const m = merged[i];
      const overlap = Math.min(m.xEnd, sub.xEnd) - Math.max(m.xStart, sub.xStart);
      const dist = overlap >= -4 ? -overlap : Math.abs(m.xCenter - sub.xCenter);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0 && bestDist <= 25) {
      const target = merged[bestIdx];
      target.text = `${target.text} ${sub.text}`;
      target.xStart = Math.min(target.xStart, sub.xStart);
      target.xEnd = Math.max(target.xEnd, sub.xEnd);
      target.xCenter = (target.xStart + target.xEnd) / 2;
    } else {
      merged.push({ ...sub });
    }
  }
  merged.sort((a, b) => a.xStart - b.xStart);
  return merged;
}

function buildHeaderColumns(spans: CellSpan[]): { columns: HeaderColumn[]; matchedCount: number; hasProd: boolean; hasNumeric: boolean } {
  const sorted = [...spans].sort((a, b) => a.xStart - b.xStart);
  const cols: HeaderColumn[] = [];
  let matchedCount = 0;
  let hasProd = false;
  let hasNumeric = false;

  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i];
    const prev = sorted[i - 1];
    const next = sorted[i + 1];
    const field = matchHeaderField(cur.text);
    if (field) {
      matchedCount++;
      if (field === 'productName') hasProd = true;
      if (field === 'sellingPrice' || field === 'revenue' || field === 'quantity') hasNumeric = true;
    }
    const boundLeft = prev ? (prev.xEnd + cur.xStart) / 2 : -Infinity;
    const boundRight = next ? (cur.xEnd + next.xStart) / 2 : Infinity;
    cols.push({
      field,
      xStart: cur.xStart,
      xEnd: cur.xEnd,
      xCenter: cur.xCenter,
      boundLeft,
      boundRight,
    });
  }

  return { columns: cols, matchedCount, hasProd, hasNumeric };
}

function assignSpanToColumn(span: CellSpan, columns: HeaderColumn[]): HeaderColumn | null {
  // 1. Best horizontal overlap with header column X-interval or column bounds
  let bestCol: HeaderColumn | null = null;
  let bestScore = -Infinity;

  for (const col of columns) {
    const boxOverlap = Math.min(span.xEnd, col.boundRight) - Math.max(span.xStart, col.boundLeft);
    const headerOverlap = Math.min(span.xEnd, col.xEnd) - Math.max(span.xStart, col.xStart);
    if (headerOverlap > 0) {
      const score = 1000 + headerOverlap;
      if (score > bestScore) {
        bestScore = score;
        bestCol = col;
      }
    } else if (boxOverlap > 0) {
      const score = 500 + boxOverlap;
      if (score > bestScore) {
        bestScore = score;
        bestCol = col;
      }
    }
  }
  if (bestCol) return bestCol;

  // 2. Nearest header center fallback
  let nearest: HeaderColumn | null = null;
  let minDist = Infinity;
  for (const col of columns) {
    const dist = Math.abs(span.xCenter - col.xCenter);
    if (dist < minDist) {
      minDist = dist;
      nearest = col;
    }
  }
  return nearest;
}

function looksLikeHeaderContinuation(band: RowBand): boolean {
  const joined = band.cells.map((c) => c.text).join(' ');
  // Must not contain ISO dates or long numeric price/amount lists
  if (/\d{4}-\d{2}-\d{2}/.test(joined)) return false;
  if (/\d{1,2}[/-]\d{1,2}[/-]\d{4}/.test(joined)) return false;
  const numericOnlyCells = band.cells.filter((c) => /^[\d.,₹Rs\s-]+$/i.test(c.text.trim())).length;
  if (numericOnlyCells > 0) return false;
  return band.cells.some((c) => /\b(price|name|id|date|method|amount|qty|quantity|total|cost|discount)\b/i.test(c.text));
}

function parseRowsFromTables(
  pages: RowBand[][],
  fallbackDate: string
): { rows: ParsedPdfSaleRow[]; warnings: string[] } {
  const rows: ParsedPdfSaleRow[] = [];
  const warnings: string[] = [];
  let activeColumns: HeaderColumn[] | null = null;
  let assumedCostCount = 0;

  for (const pageBands of pages) {
    for (let i = 0; i < pageBands.length; i++) {
      const band = pageBands[i];

      // Check single-line header or 2-line wrapped header
      const singleCandidate = buildHeaderColumns(band.cells);
      const nextBand = pageBands[i + 1];
      let mergedCandidate: ReturnType<typeof buildHeaderColumns> | null = null;
      let consumedNextHeaderLine = false;

      if (nextBand && Math.abs(band.y - nextBand.y) <= 16 && looksLikeHeaderContinuation(nextBand)) {
        const mergedSpans = mergeTwoHeaderBands(band, nextBand);
        mergedCandidate = buildHeaderColumns(mergedSpans);
      }

      const bestCandidate =
        mergedCandidate && mergedCandidate.matchedCount > singleCandidate.matchedCount
          ? ((consumedNextHeaderLine = true), mergedCandidate)
          : singleCandidate;

      if (bestCandidate.matchedCount >= 2 && bestCandidate.hasProd && bestCandidate.hasNumeric) {
        activeColumns = bestCandidate.columns;
        if (consumedNextHeaderLine) i++;
        continue;
      }

      if (!activeColumns) continue;

      const joined = band.cells.map((c) => c.text).join(' ').toLowerCase();
      if (joined.startsWith('total') || joined.startsWith('grand total') || joined.startsWith('page ')) {
        continue;
      }

      const record: Record<string, string> = {};
      for (const span of band.cells) {
        const col = assignSpanToColumn(span, activeColumns);
        if (!col || !col.field) continue;
        record[col.field] = record[col.field] ? `${record[col.field]} ${span.text}` : span.text;
      }

      // Check if this is a wrapped text continuation line (e.g. "Oils" or "(10 kg)" under Category/Product)
      const hasNumericOrDate = Boolean(
        record.date ||
        record.transactionId ||
        record.quantity ||
        record.sellingPrice ||
        record.costPrice ||
        record.revenue
      );
      if (!hasNumericOrDate && rows.length > 0 && (record.productName || record.category)) {
        const prevRow = rows[rows.length - 1];
        if (record.productName) prevRow.productName = `${prevRow.productName} ${record.productName.trim()}`;
        if (record.category) {
          prevRow.category =
            prevRow.category === 'Imported PDF'
              ? record.category.trim()
              : `${prevRow.category} ${record.category.trim()}`;
        }
        continue;
      }

      if (band.cells.length < 2) continue;

      const productName = (record.productName || '').trim();
      if (!productName || productName.length < 2 || /^[\d.,₹Rs\s-]+$/i.test(productName)) continue;

      const qtyRaw = cleanNumber(record.quantity);
      const quantity = Number.isFinite(qtyRaw) && qtyRaw > 0 ? qtyRaw : 1;
      const sellRaw = cleanNumber(record.sellingPrice);
      const revRaw = cleanNumber(record.revenue);
      const discRaw = cleanNumber(record.discount);
      const discount = Number.isFinite(discRaw) && discRaw >= 0 ? discRaw : 0;

      let sellingPrice = Number.isFinite(sellRaw) && sellRaw > 0 ? sellRaw : NaN;
      let revenue = Number.isFinite(revRaw) && revRaw > 0 ? revRaw : NaN;

      if (!Number.isFinite(sellingPrice) && Number.isFinite(revenue)) {
        sellingPrice = Math.round(((revenue + discount) / quantity) * 100) / 100;
      }
      if (!Number.isFinite(revenue) && Number.isFinite(sellingPrice)) {
        revenue = Math.max(0, Math.round((quantity * sellingPrice - discount) * 100) / 100);
      }

      if (!Number.isFinite(sellingPrice) || sellingPrice <= 0) continue;

      const costRaw = cleanNumber(record.costPrice);
      let costPrice = Number.isFinite(costRaw) && costRaw >= 0 ? costRaw : NaN;
      if (!Number.isFinite(costPrice)) {
        costPrice = Math.round(sellingPrice * 0.75 * 100) / 100;
        assumedCostCount++;
      }

      const pmRaw = (record.paymentMethod || 'UPI').trim();
      const paymentMethod = ['UPI', 'Cash', 'Card', 'NetBanking'].find(
        (m) => m.toLowerCase() === pmRaw.toLowerCase()
      ) || 'UPI';

      rows.push({
        transactionId: (record.transactionId || '').trim(),
        date: normalizeDate(record.date, fallbackDate),
        productName,
        category: (record.category || 'Imported PDF').trim() || 'Imported PDF',
        quantity,
        sellingPrice,
        costPrice,
        discount,
        revenue: Number.isFinite(revenue) ? revenue : Math.max(0, quantity * sellingPrice - discount),
        paymentMethod,
      });
    }
  }

  if (assumedCostCount > 0) {
    warnings.push(`${assumedCostCount} row(s) had no Cost Price column in the PDF; defaulted cost estimate to 75% of selling price (editable in preview).`);
  }

  return { rows, warnings };
}

async function extractWithGeminiOCR(base64Data: string, fallbackDate: string): Promise<ParsedPdfSaleRow[]> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error(
      'This PDF appears to be scanned or has no standard sales table headers, and GEMINI_API_KEY is not configured for OCR fallback.'
    );
  }

  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    input: [
      {
        type: 'document',
        mime_type: 'application/pdf',
        data: base64Data,
      },
      {
        type: 'text',
        text: `Extract every retail sales line item from this PDF report. Return JSON array items. Use YYYY-MM-DD for dates (default to ${fallbackDate} if missing). Never invent rows that are not on the document.`,
      },
    ],
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          rows: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                transactionId: { type: 'string' },
                date: { type: 'string' },
                productName: { type: 'string' },
                category: { type: 'string' },
                quantity: { type: 'number' },
                sellingPrice: { type: 'number' },
                costPrice: { type: 'number' },
                discount: { type: 'number' },
                revenue: { type: 'number' },
                paymentMethod: { type: 'string' },
              },
              required: ['productName', 'quantity', 'sellingPrice'],
            },
          },
        },
        required: ['rows'],
      },
    },
  });

  const rawText = interaction.output_text?.trim() || '{"rows":[]}';
  const parsed = JSON.parse(rawText) as { rows?: Array<Partial<ParsedPdfSaleRow>> };
  const items = Array.isArray(parsed.rows) ? parsed.rows : [];

  return items
    .filter((r) => r.productName && Number(r.sellingPrice) > 0)
    .map((r) => {
      const qty = Math.max(1, Number(r.quantity) || 1);
      const sell = Number(r.sellingPrice);
      const disc = Math.max(0, Number(r.discount) || 0);
      const cost = r.costPrice !== undefined && Number(r.costPrice) >= 0 ? Number(r.costPrice) : Math.round(sell * 0.75 * 100) / 100;
      const rev = r.revenue !== undefined && Number(r.revenue) > 0 ? Number(r.revenue) : Math.max(0, qty * sell - disc);
      return {
        transactionId: String(r.transactionId || '').trim(),
        date: normalizeDate(r.date, fallbackDate),
        productName: String(r.productName || '').trim(),
        category: String(r.category || 'Imported PDF').trim() || 'Imported PDF',
        quantity: qty,
        sellingPrice: sell,
        costPrice: cost,
        discount: disc,
        revenue: rev,
        paymentMethod: String(r.paymentMethod || 'UPI').trim() || 'UPI',
      };
    });
}

export async function parseSalesPdf(base64Input: string, timeZone = 'Asia/Kolkata'): Promise<PdfParseResult> {
  const cleanBase64 = base64Input.replace(/^data:application\/pdf;base64,/, '').trim();
  const buffer = Buffer.from(cleanBase64, 'base64');
  if (buffer.length === 0) {
    throw new Error('Uploaded PDF file is empty.');
  }

  const fallbackDate = getLocalBusinessDate(timeZone, 0);
  const { pages, fullText, pageCount } = await extractSelectableBands(buffer);
  const tableRes = parseRowsFromTables(pages, fallbackDate);

  if (tableRes.rows.length > 0) {
    return {
      rows: tableRes.rows,
      pageCount,
      extractionMethod: 'selectable_table',
      extractedTextPreview: fullText,
      warnings: tableRes.warnings,
    };
  }

  // Fallback to Gemini multimodal OCR / table extraction for scanned or non-standard PDFs
  const ocrRows = await extractWithGeminiOCR(cleanBase64, fallbackDate);
  if (ocrRows.length === 0) {
    throw new Error('No recognizable sales transactions were found in this PDF.');
  }

  return {
    rows: ocrRows,
    pageCount,
    extractionMethod: 'gemini_ocr',
    extractedTextPreview: fullText || 'Scanned PDF processed via OCR fallback.',
    warnings: ['Extracted via OCR/multimodal PDF fallback. Please review quantities and prices in the preview before importing.'],
  };
}
