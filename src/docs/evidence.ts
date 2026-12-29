import type { Box, Doc, Evidence, Line } from '@/domain/types';

/** Letters and digits only, lower case, with a map back to the original positions. */
function squash(s: string) {
  let out = ''; const at: number[] = [];
  for (let i = 0; i < s.length; i++) { const c = s[i].toLowerCase(); if (/[a-z0-9$%.]/.test(c)) { out += c; at.push(i); } }
  return { out, at };
}

export function findLine(docs: Doc[], lineId: string): { doc: Doc; page: number; line: Line } | null {
  for (const doc of docs) for (const p of doc.pages) { const line = p.lines.find((l) => l.id === lineId); if (line) return { doc, page: p.n, line }; }
  return null;
}

/**
 * The rule that keeps the agents honest: a statement counts only if its quoted words
 * are really on the line it cites. Returns where they are, or why they were refused.
 */
export function verify(docs: Doc[], lineId: string, quote: string): Evidence | { refused: string } {
  const hit = findLine(docs, lineId.replace(/[[\]\s]/g, ''));
  if (!hit) return { refused: 'The cited line does not exist.' };
  // Cells are shown to agents with a column note in brackets. Copying the note along with the cell does no harm.
  if (hit.line.cell) quote = quote.replace(/^\s*\([^)]*\)\s*(?=\S)/, '');
  const want = squash(quote).out;
  if (!want) return { refused: 'No words were quoted.' };
  const { line, doc, page } = hit;
  const from = squash(line.text).out.indexOf(want);
  if (from < 0) return { refused: 'The quoted words are not on the cited line.' };
  const base = { docId: doc.id, page, lineId: line.id, quote };
  if (line.cell) return { ...base, cell: line.cell };
  return line.pieces ? { ...base, boxes: boxesFor(line, from, from + want.length) } : base;
}

/**
 * Agents sometimes quote a label and the answer below it as one piece. If one part of such a quote holds
 * the value and is word for word on the cited line or one close to it, that line is the evidence.
 */
export function verifyNear(doc: Doc, lineId: string, quote: string, value: string): Evidence | { refused: string } {
  const first = verify([doc], lineId, quote);
  if (!('refused' in first) || !quote.includes('\n')) return first;
  const hit = findLine([doc], lineId.replace(/[[\]\s]/g, ''));
  if (!hit) return first;
  const lines = doc.pages.find((p) => p.n === hit.page)!.lines, at = lines.indexOf(hit.line);
  for (const part of quote.split('\n').filter((x) => inQuote(value, x))) for (const l of lines.slice(Math.max(0, at - 3), at + 4)) {
    const e = verify([doc], l.id, part);
    if (!('refused' in e)) return e;
  }
  return first;
}

/** The right words with the wrong line number. If a quote long enough to be telling is on exactly one line of the file, that line is the evidence. */
export function verifyOnce(docs: Doc[], lineId: string, quote: string): Evidence | { refused: string } {
  const first = verify(docs, lineId, quote);
  if (!('refused' in first) || squash(quote).out.length < 12) return first;
  const found = docs.flatMap((d) => d.pages.flatMap((p) => p.lines)).filter((l) => inQuote(quote, l.text));
  return found.length === 1 ? verify(docs, found[0].id, quote) : first;
}

/** Boxes covering the squashed range [from, to) of a line. */
function boxesFor(line: Line, from: number, to: number): Box[] {
  const boxes: Box[] = []; let pos = 0;
  for (const p of line.pieces!) {
    const { out, at } = squash(p.text);
    const a = Math.max(from, pos) - pos, b = Math.min(to, pos + out.length) - pos;
    if (b > a) {
      const x0 = at[a] / p.text.length, x1 = (at[b - 1] + 1) / p.text.length;
      boxes.push({ x: p.box.x + p.box.w * x0, y: p.box.y, w: p.box.w * (x1 - x0), h: p.box.h });
    }
    pos += out.length;
  }
  return boxes;
}

/** Whether a value really is part of the words quoted for it. */
export const inQuote = (value: string, quote: string) => { const v = squash(value).out; return v !== '' && squash(quote).out.includes(v); };

/** A document as an agent sees it. Lines in `without` keep their number and lose their words. */
export function asPrompt(doc: Doc, without?: Set<string>): string {
  return doc.pages.map((p) => `--- ${p.label} ---\n` + p.lines.map((l) => `[${l.id}] ${l.context ? `(${l.context}) ` : ''}${without?.has(l.id) ? '(left out: not about the business)' : l.text}`).join('\n')).join('\n');
}
