import { createHash } from 'node:crypto';
import type { DocFormat, Line, Page, Piece } from '@/domain/types';

export const sha256 = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');

export class UnreadableFile extends Error {}

/** Turns a file into numbered lines with positions. No model is involved. */
export async function readDocument(ordinal: number, format: DocFormat, bytes: Uint8Array): Promise<Page[]> {
  const id = (page: number, n: number | string) => `D${ordinal}.${page}.${n}`;
  if (format === 'email') return readText(new TextDecoder().decode(bytes), id);
  if (format === 'pdf') return readPdf(bytes, id);
  return readSheet(bytes, id);
}

type Id = (page: number, n: number | string) => string;

function readText(text: string, id: Id): Page[] {
  const lines: Line[] = text.split(/\r?\n/).filter((t) => t.trim()).map((t, i) => ({ id: id(1, i + 1), text: t.trim() }));
  return [{ n: 1, label: 'Email', lines }];
}

async function readPdf(bytes: Uint8Array, id: Id): Promise<Page[]> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  let pdf;
  try {
    pdf = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: true, verbosity: 0 }).promise;
  } catch (e) {
    const name = (e as Error).name;
    throw new UnreadableFile(name === 'PasswordException' ? 'This PDF needs a password.' : 'This PDF is damaged and could not be opened.');
  }
  const pages: Page[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const { width, height } = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const pieces: (Piece & { base: number })[] = [];
    for (const it of content.items) {
      if (!('str' in it) || !it.str.trim()) continue;
      const size = Math.hypot(it.transform[2], it.transform[3]) || it.height;
      const x = it.transform[4], base = it.transform[5];
      pieces.push({ text: it.str, base, box: { x: x / width, y: (height - base - size * 0.82) / height, w: it.width / width, h: (size * 1.08) / height } });
    }
    // Pieces that share a baseline are one line, read left to right. This keeps table rows whole.
    pieces.sort((a, b) => b.base - a.base || a.box.x - b.box.x);
    const rows: (typeof pieces)[] = [];
    for (const p of pieces) {
      const row = rows.at(-1);
      if (row && Math.abs(row[0].base - p.base) < 2.5) row.push(p); else rows.push([p]);
    }
    const lines = rows.map((row, i) => {
      row.sort((a, b) => a.box.x - b.box.x);
      let text = '';
      row.forEach((p, k) => {
        if (k) { const prev = row[k - 1]; const gap = (p.box.x - prev.box.x - prev.box.w) * width; text += gap > 8 ? ' | ' : gap > 0.8 ? ' ' : ''; }
        text += p.text;
      });
      return { id: id(n, i + 1), text: text.replace(/\s+/g, ' ').trim(), pieces: row.map(({ text, box }) => ({ text, box })) };
    });
    pages.push({ n, label: `Page ${n}`, width, height, lines });
  }
  return pages;
}

async function readSheet(bytes: Uint8Array, id: Id): Promise<Page[]> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(Buffer.from(bytes) as never);
  } catch {
    throw new UnreadableFile('This spreadsheet is damaged and could not be opened.');
  }
  const pages: Page[] = [];
  wb.worksheets.forEach((ws, s) => {
    const cells: { r: number; c: number; ref: string; text: string }[] = [];
    ws.eachRow({ includeEmpty: false }, (row, r) => row.eachCell({ includeEmpty: false }, (cell, c) => {
      if (cell.isMerged && cell.master.address !== cell.address) return;
      const text = cellText(cell.value);
      if (text) cells.push({ r, c, ref: cell.address, text });
    }));
    // The header is the first row with at least three text cells and no numbers.
    const byRow = Map.groupBy(cells, (c) => c.r);
    const header = [...byRow.entries()].find(([, cs]) => cs.length >= 3 && cs.every((c) => Number.isNaN(Number(c.text))))?.[0];
    const heads = new Map((header ? byRow.get(header)! : []).map((c) => [c.c, c.text]));
    const lines = cells.map((c): Line => {
      const row = byRow.get(c.r)!;
      const name = row.find((x) => Number.isNaN(Number(x.text)))?.text;
      const context = header && c.r > header ? [heads.get(c.c), name && name !== c.text ? `row "${name}"` : ''].filter(Boolean).join(', ') : undefined;
      return { id: id(s + 1, c.ref), text: c.text, cell: c.ref, context };
    });
    pages.push({ n: s + 1, label: ws.state === 'visible' ? ws.name : `${ws.name} (hidden)`, width: ws.columnCount, height: ws.rowCount, lines });
  });
  return pages;
}

function cellText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    const o = v as { result?: unknown; richText?: { text: string }[]; text?: unknown; error?: string };
    if (o.richText) return o.richText.map((t) => t.text).join('').trim();
    if ('result' in o) return cellText(o.result);
    if (o.text !== undefined) return cellText(o.text);
    return o.error ?? '';
  }
  return String(v).trim();
}
