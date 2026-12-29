import { randomUUID } from 'node:crypto';
import { sql, type Tx } from '@/db';
import { appendEvent } from '@/db/events';
import { readDocument, readFile, sha256 } from '@/docs/read';
import type { User } from './types';

export type Incoming = { id?: string; from: string; address: string; broker: string; subject: string; body: string; receivedAt: Date; attachments: { name: string; bytes: Uint8Array }[]; /** Set when a person put it in, instead of the mailbox. */ addedBy?: User };

/** Reads a letter and what came with it. The same file attached twice counts once. */
export async function readAll(letter: string, body: string, attachments: Incoming['attachments'], first: number) {
  const bytes = new TextEncoder().encode(body) as Uint8Array;
  const files = [...new Map([{ name: letter, bytes, sha: sha256(bytes) }, ...attachments.map((a) => ({ ...a, sha: sha256(a.bytes) }))].map((f) => [f.sha, f])).values()];
  return Promise.all(files.map(async (f, i) => ({ ...f, ordinal: first + i, ...(f.bytes === bytes ? { format: 'email' as const, pages: await readDocument(first + i, 'email', bytes), problem: null } : await readFile(first + i, f.name, f.bytes)) })));
}

/** Stores an email and its attachments as one submission. */
export async function receive(m: Incoming): Promise<'added' | 'already there'> {
  const read = await readAll('Covering email', m.body, m.attachments, 1);
  return sql.begin((tx) => store(tx, m, read));
}

export async function store(tx: Tx, m: Incoming, read: Awaited<ReturnType<typeof readAll>>): Promise<'added' | 'already there'> {
  const id = m.id ?? `sub_${randomUUID().slice(0, 8)}`;
  const insured = m.subject.replace(/^(re|fwd?|new submission|submission|new business|quote request):?\s*/gi, '').trim() || m.subject;
  const added = await tx`insert into submissions (id, insured, broker, broker_email, subject, received_at) values (${id}, ${insured}, ${m.broker}, ${m.address}, ${m.subject}, ${m.receivedAt}) on conflict do nothing returning id`;
  if (!added.length) return 'already there' as const;
  for (const f of read) await tx`insert into documents (id, submission_id, ordinal, name, format, sha256, bytes, pages, problem) values (${`${id}-${f.ordinal}`}, ${id}, ${f.ordinal}, ${f.name}, ${f.format}, ${f.sha}, ${Buffer.from(f.bytes)}, ${tx.json(f.pages as never)}, ${f.problem})`;
  await appendEvent(tx, id, m.addedBy?.id ?? `broker:${m.address}`, 'received', { from: m.from, broker: m.broker, subject: m.subject, address: m.address, addedBy: m.addedBy && { id: m.addedBy.id, name: m.addedBy.name }, documents: read.map((f) => ({ name: f.name, sha256: f.sha, problem: f.problem ?? undefined })) }, m.receivedAt);
  return 'added' as const;
}
