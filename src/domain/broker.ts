import { randomUUID } from 'node:crypto';
import { sql } from '@/db';
import { appendEvent } from '@/db/events';
import { readDocument, sha256 } from '@/docs/read';
import { Refused } from './decide';
import { promises } from './promises';
import { formatOf } from './receive';
import type { DocFormat, Prepared, User } from './types';

export type AskInput = { submissionId: string; runId: string; version: number; subject: string; body: string; promisesAccepted: boolean };

/** Why this person may not write to the broker, or null when they may. */
export const mayNotWrite = (user: User) => (user.role === 'compliance' ? 'Compliance reads every file but does not write to brokers.' : null);

/** Sends a message to the broker, in the name of the person who approved it. Agents have no way to call this. */
export async function askBroker(user: User, a: AskInput) {
  const no = mayNotWrite(user);
  if (no) throw new Refused(no);
  const subject = a.subject.trim(), body = a.body.trim();
  if (!subject || body.length < 40) throw new Refused('Write a subject and a message first.');
  const risky = promises(body);
  if (risky.length && !a.promisesAccepted) throw new Refused('Some of this reads like a promise. Change it, or confirm that you mean it.');
  await sql.begin(async (tx) => {
    const [s] = await tx`select version, status, broker, broker_email from submissions where id = ${a.submissionId} for update`;
    if (!s) throw new Refused('This file does not exist.');
    if (s.status === 'decided') throw new Refused('This file has already been decided.');
    if (s.status === 'waiting_broker') throw new Refused('A message is already with the broker.');
    if (s.version !== a.version || s.status === 'preparing') throw new Refused('New information arrived after you opened this file. Reload it before you write.');
    const [run] = await tx`select id, result from runs where submission_id = ${a.submissionId} and submission_version = ${s.version} and status = 'done' order by started_at desc limit 1`;
    if (!run || run.id !== a.runId) throw new Refused('The file was prepared again after you opened it. Reload it before you write.');
    const draft = (run.result as Prepared).brokerDraft;
    const asks = draft?.asks ?? [];
    await tx`insert into messages (id, submission_id, direction, subject, body, asks, sent_by) values (${`msg_${randomUUID().slice(0, 12)}`}, ${a.submissionId}, 'out', ${subject}, ${body}, ${tx.json(asks)}, ${user.id})`;
    await tx`update submissions set status = 'waiting_broker', owner = coalesce(owner, ${user.id}) where id = ${a.submissionId}`;
    await appendEvent(tx, a.submissionId, user.id, 'asked_broker', {
      to: s.broker_email, subject, body, asks, runId: run.id, version: s.version, by: { id: user.id, name: user.name, role: user.role },
      drafted: draft ? { subject: draft.subject, body: draft.body } : null, edited: !!draft && (draft.subject.trim() !== subject || draft.body.trim() !== body),
      promisesAccepted: risky,
    });
  });
}

export type Reply = { submissionId: string; from: string; address: string; subject: string; body: string; attachments: { name: string; bytes: Uint8Array }[] };

/**
 * Files a broker's reply. New information makes a new version, so nobody can decide on the old one by accident.
 * A reply to a decided file is kept and noted, but never reopens the decision by itself.
 */
export async function receiveReply(r: Reply): Promise<'filed' | 'filed after the decision' | 'already there'> {
  const files = [{ name: 'Broker reply', format: 'email' as DocFormat, bytes: new TextEncoder().encode(r.body) as Uint8Array }];
  for (const a of r.attachments) { const f = formatOf(a.name, a.bytes); if (!f) throw new Error(`${a.name} is not a PDF or Excel file.`); files.push({ name: a.name, format: f, bytes: a.bytes }); }
  return sql.begin(async (tx) => {
    const [s] = await tx`select version, status from submissions where id = ${r.submissionId} for update`;
    if (!s) throw new Error('No such submission.');
    const had = await tx`select sha256, name, ordinal from documents where submission_id = ${r.submissionId}`;
    const fresh = files.map((f) => ({ ...f, sha: sha256(f.bytes) })).filter((f) => !had.some((h) => h.sha256 === f.sha));
    if (!fresh.length) return 'already there' as const;
    let n = Math.max(...had.map((h) => h.ordinal as number));
    const replies = had.filter((h) => (h.name as string).startsWith('Broker reply')).length;
    for (const f of fresh) {
      n += 1;
      const name = f.format === 'email' && replies ? `Broker reply ${replies + 1}` : f.name;
      const pages = await readDocument(n, f.format, f.bytes);
      await tx`insert into documents (id, submission_id, ordinal, name, format, sha256, bytes, pages, version) values (${`${r.submissionId}-${n}`}, ${r.submissionId}, ${n}, ${name}, ${f.format}, ${f.sha}, ${Buffer.from(f.bytes)}, ${tx.json(pages as never)}, ${s.version + 1})`;
    }
    await tx`insert into messages (id, submission_id, direction, subject, body) values (${`msg_${randomUUID().slice(0, 12)}`}, ${r.submissionId}, 'in', ${r.subject}, ${r.body})`;
    const late = s.status === 'decided';
    if (!late) await tx`update submissions set version = version + 1, status = 'new' where id = ${r.submissionId}`;
    await appendEvent(tx, r.submissionId, `broker:${r.address}`, 'broker_replied', { from: r.from, subject: r.subject, body: r.body, documents: fresh.map((f) => ({ name: f.name, sha256: f.sha })), afterDecision: late });
    return late ? ('filed after the decision' as const) : ('filed' as const);
  });
}
