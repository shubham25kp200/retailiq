import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { formatINR } from './format';

export function exportToCSV(filename: string, headers: string[], rows: Array<Array<string | number>>): void {
  const escape = (val: string | number) => {
    const s = String(val ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`);
}

export function exportToExcel(
  filename: string,
  sheetName: string,
  headers: string[],
  rows: Array<Array<string | number>>,
  summaryLines?: Array<[string, string | number]>
): void {
  const wb = XLSX.utils.book_new();
  const data: Array<Array<string | number>> = [];
  if (summaryLines && summaryLines.length > 0) {
    for (const line of summaryLines) {
      data.push(line);
    }
    data.push([]);
  }
  data.push(headers);
  for (const r of rows) {
    data.push(r);
  }
  const ws = XLSX.utils.aoa_to_sheet(data);
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function exportToPDF(
  filename: string,
  title: string,
  subtitle: string,
  summaryMetrics: Array<{ label: string; value: string }>,
  headers: string[],
  rows: Array<Array<string | number>>,
  notes?: string[]
): void {
  const doc = new jsPDF({ orientation: headers.length > 6 ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 68, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(`RetailIQ — ${title}`, 40, 30);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225);
  doc.text(subtitle, 40, 49);

  let yPos = 90;
  if (summaryMetrics.length > 0) {
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    const cols = Math.min(4, summaryMetrics.length);
    const pageW = doc.internal.pageSize.getWidth() - 80;
    const colW = pageW / cols;

    summaryMetrics.forEach((m, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = 40 + col * colW;
      const y = yPos + row * 36;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text(m.label, x, y);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(15, 23, 42);
      // jsPDF Helvetica lacks the Unicode rupee glyph ₹; substitute "INR " cleanly inside PDF canvas
      doc.text(m.value.replace(/₹/g, 'Rs. '), x, y + 14);
    });

    yPos += Math.ceil(summaryMetrics.length / cols) * 36 + 14;
  }

  const pdfRows = rows.map((r) =>
    r.map((cell) => (typeof cell === 'string' ? cell.replace(/₹/g, 'Rs. ') : String(cell)))
  );

  autoTable(doc, {
    startY: yPos,
    head: [headers],
    body: pdfRows,
    styles: { fontSize: 8.5, cellPadding: 5, textColor: [30, 41, 59] },
    headStyles: { fillColor: [30, 64, 175], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    margin: { left: 40, right: 40 },
  });

  if (notes && notes.length > 0) {
    const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? yPos + 40;
    let ny = finalY + 22;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('Key Notes & Recommendations', 40, ny);
    ny += 14;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    for (const n of notes.slice(0, 6)) {
      const clean = n.replace(/₹/g, 'Rs. ');
      const lines = doc.splitTextToSize(`• ${clean}`, doc.internal.pageSize.getWidth() - 80);
      doc.text(lines, 40, ny);
      ny += lines.length * 12;
    }
  }

  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

export function formatPdfINR(amount: number): string {
  return formatINR(amount, 2).replace(/₹/g, 'Rs. ');
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
