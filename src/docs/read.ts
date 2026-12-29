import { createHash } from 'node:crypto';
import type { DocFormat, Line, Page, Piece } from '@/domain/types';

export const sha256 = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');

export class UnreadableFile extends Error {}

export const MAX_PAGES = 40, MAX_CHARS = 80_000;
export type ReadResult = { format: DocFormat; pages: Page[]; problem: string | null };

export function formatOf(name: string, bytes: Uint8Array): DocFormat {
  // Some PDFs have a few stray bytes before the header.
  if (Buffer.from(bytes.subarray(0, 1024)).includes('%PDF-')) return 'pdf';
  return Buffer.from(bytes.subarray(0, 2)).toString('latin1') === 'PK' && /\.xlsx$/i.test(name) ? 'xlsx' : 'other';
}

/** Reads whatever a broker sent. A file that cannot be read comes back with the reason instead of stopping everything else. */
export async function readFile(ordinal: number, name: string, bytes: Uint8Array): Promise<ReadResult> {
  const format = formatOf(name, bytes), no = (problem: string): ReadResult => ({ format, pages: [], problem });
  if (!bytes.length) return no('The file is empty.');
  if (format === 'other') return no('We can read PDF and Excel (.xlsx) files. This is neither.');
  if (format === 'xlsx' && unpackedSize(bytes) > 60_000_000) return no('This spreadsheet unpacks to something far too large to open safely.');
  let pages: Page[];
  try { pages = await readDocument(ordinal, format, bytes); } catch (e) {
    if (e instanceof UnreadableFile) return no(e.message);
    console.error(e); return no('This file could not be opened.');
  }
  if (!pages.some((p) => p.lines.length)) return no(format === 'pdf' ? 'There are no words in this PDF, only pictures. It is probably a scan.' : 'This spreadsheet has nothing in it.');
  const said: string[] = [], blank = format === 'pdf' ? pages.filter((p) => !p.lines.length).map((p) => p.n) : [];
  if (blank.length) said.push(`Page ${blank.slice(0, 5).join(', ')}${blank.length > 5 ? ' and others' : ''} had no words to read, only pictures or nothing.`);
  const real = (pages as Page[] & { total?: number }).total ?? pages.length; let left = MAX_CHARS, cut = real > pages.length;
  for (const p of pages) { const n = p.lines.findIndex((l) => (left -= l.text.length + 12) < 0); if (n >= 0) { p.lines = p.lines.slice(0, n); cut = true; } }
  if (cut) said.push('It is very long, so only the first part was read.');
  return { format, pages, problem: said.join(' ') || null };
}

/** What a zip file says it unpacks to, added up from its own table of contents. */
function unpackedSize(bytes: Uint8Array) {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength); let sum = 0;
  for (let i = b.indexOf('PK\x01\x02', 0, 'latin1'); i >= 0 && i + 28 < b.length; i = b.indexOf('PK\x01\x02', i + 4, 'latin1')) sum += b.readUInt32LE(i + 24);
  return sum;
}
/** The database cannot store some control characters that turn up in broken files. */
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').toWellFormed();

/** Turns a file into numbered lines with positions. No model is involved. */
export async function readDocument(ordinal: number, format: DocFormat, bytes: Uint8Array): Promise<Page[]> {
  const id = (page: number, n: number | string) => `D${ordinal}.${page}.${n}`;
  if (format === 'email') return readText(new TextDecoder().decode(bytes), id);
  if (format === 'pdf') return readPdf(bytes, id);
  return readSheet(bytes, id);
}

type Id = (page: number, n: number | string) => string;

function readText(text: string, id: Id): Page[] {
  const lines: Line[] = clean(text).split(/\r?\n/).filter((t) => t.trim()).map((t, i) => ({ id: id(1, i + 1), text: t.trim() }));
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
  const pages: Page[] & { total?: number } = []; pages.total = pdf.numPages;
  for (let n = 1; n <= Math.min(pdf.numPages, MAX_PAGES); n++) {
    const page = await pdf.getPage(n);
    const { width, height } = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const pieces: (Piece & { base: number })[] = [];
    for (const it of content.items) {
      if (!('str' in it) || !it.str.trim()) continue;
      const size = Math.hypot(it.transform[2], it.transform[3]) || it.height;
      const x = it.transform[4], base = it.transform[5];
      pieces.push({ text: clean(it.str), base, box: { x: x / width, y: (height - base - size * 0.82) / height, w: it.width / width, h: (size * 1.08) / height } });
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
      const text = clean(cellText(cell.value));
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
