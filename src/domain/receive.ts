import { randomUUID } from 'node:crypto';
import { sql } from '@/db';
import { appendEvent } from '@/db/events';
import { readDocument, sha256 } from '@/docs/read';
import type { DocFormat } from './types';

export type Incoming = { id?: string; from: string; address: string; broker: string; subject: string; body: string; receivedAt: Date; attachments: { name: string; bytes: Uint8Array }[] };

export function formatOf(name: string, bytes: Uint8Array): DocFormat | null {
  const head = Buffer.from(bytes.subarray(0, 4)).toString('latin1');
  if (head === '%PDF') return 'pdf';
  if (head.startsWith('PK') && /\.xlsx$/i.test(name)) return 'xlsx';
  return null;
}

/** Stores an email and its attachments as one submission. */
export async function receive(m: Incoming): Promise<'added' | 'already there'> {
  const id = m.id ?? `sub_${randomUUID().slice(0, 8)}`;
  const files = [{ name: 'Covering email', format: 'email' as DocFormat, bytes: new TextEncoder().encode(m.body) as Uint8Array }];
  for (const a of m.attachments) { const f = formatOf(a.name, a.bytes); if (!f) throw new Error(`${a.name} is not a PDF or Excel file.`); files.push({ name: a.name, format: f, bytes: a.bytes }); }
  const read = await Promise.all(files.map(async (f, i) => ({ ...f, ordinal: i + 1, sha: sha256(f.bytes), pages: await readDocument(i + 1, f.format, f.bytes) })));
  return sql.begin(async (tx) => {
    const insured = m.subject.replace(/^(re|fwd?|new submission|submission|new business|quote request):?\s*/gi, '').trim() || m.subject;
    const added = await tx`insert into submissions (id, insured, broker, broker_email, subject, received_at) values (${id}, ${insured}, ${m.broker}, ${m.address}, ${m.subject}, ${m.receivedAt}) on conflict do nothing returning id`;
    if (!added.length) return 'already there' as const;
    for (const f of read) await tx`insert into documents (id, submission_id, ordinal, name, format, sha256, bytes, pages) values (${`${id}-${f.ordinal}`}, ${id}, ${f.ordinal}, ${f.name}, ${f.format}, ${f.sha}, ${Buffer.from(f.bytes)}, ${tx.json(f.pages as never)})`;
    await appendEvent(tx, id, `broker:${m.address}`, 'received', { from: m.from, broker: m.broker, subject: m.subject, documents: read.map((f) => ({ name: f.name, sha256: f.sha })) }, m.receivedAt);
    return 'added' as const;
  });
}
