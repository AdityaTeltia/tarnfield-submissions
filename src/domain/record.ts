import { sql } from '@/db';
import { canonical, firstBroken, type EventRow } from '@/db/events';
import { eventsOf, getRun, getSubmission } from '@/db/queries';
import { sha256 } from '@/docs/read';
import type { Differ, Fact, Prepared, Role } from './types';

export type Decision = { outcome: 'quote' | 'decline' | 'refer'; referredTo?: Role; reason: string; by: { id: string; name: string; role: Role; authorityUsd: number | null }; runId: string; version: number; guideVersion: string; recommended: string | null; followed: boolean; differ?: Differ; exceptions?: string[]; gaps?: string[]; reliedOn: { facts: Pick<Fact, 'key' | 'label' | 'subject' | 'state' | 'value'>[]; points: { title: string }[] }; openPoints: string[] };
type FiledDoc = { name: string; sha256: string };

/** The fingerprint of what the agents prepared. It sits in the chained entries, so changing a prepared file later shows. */
export const resultHash = (r: unknown) => sha256(canonical(JSON.parse(JSON.stringify(r))));

/**
 * The file as it stood right after one entry, rebuilt from the entries alone. Nothing that came later can leak in:
 * documents, facts, the guide and the decision are the ones known at that moment.
 */
export async function recordOf(id: string, at?: number) {
  const [s, all] = await Promise.all([getSubmission(id), eventsOf(id)]);
  if (!s || !all.length) return null;
  const seq = at && at >= 1 && at < all.length ? Math.floor(at) : all.length;
  const events = all.slice(0, seq);
  const last = (type: string) => events.findLast((e) => e.type === type);
  const decided = last('decision'), decision = decided?.payload as Decision | undefined;
  const read = last('prepared') ?? last('by_hand');
  // A decision rests on the preparation it names. Otherwise the latest one before this moment counts.
  const newer = !!read && !!decided && read.seq > decided.seq;
  const runId = (decision && !newer ? decision.runId : read?.payload.runId) as string | undefined;
  const run = runId ? await getRun(runId) : null;
  const docs: (FiledDoc & { late: boolean })[] = events.filter((e) => e.type === 'received' || e.type === 'broker_replied').flatMap((e) => (e.payload.documents as FiledDoc[]).map((d) => ({ ...d, late: !!e.payload.afterDecision })));
  const kept = await sql`select id, sha256 from documents where submission_id = ${id}`;
  return {
    s, events, seq, total: all.length, past: seq < all.length, moment: events.at(-1)!,
    decision: decision ?? null, decidedAt: decided?.at ?? null, decidedSeq: decided?.seq ?? null, reopened: events.findLast((e) => e.type === 'reopened' && e.seq > (decided?.seq ?? 0)) ?? null, newer,
    run, result: run?.result ?? null, docs: docs.map((d) => ({ ...d, id: kept.find((k) => k.sha256 === d.sha256)?.id as string | undefined })),
    problems: await problemsIn(id, all),
  };
}

/** Everything that does not match its fingerprint: an entry, what the agents prepared, or a document. */
export async function problemsIn(id: string, events: EventRow[]): Promise<string[]> {
  const out: string[] = [], broken = firstBroken(events);
  if (broken) out.push(`Entry ${broken} does not match the ones around it.`);
  const runs = new Map((await sql`select id, result from runs where submission_id = ${id}`).map((r) => [r.id as string, r.result as Prepared | null]));
  for (const e of events) {
    const hash = e.payload.resultSha256 as string | undefined; if (!hash) continue;
    const r = runs.get(e.payload.runId as string);
    if (!r || resultHash(r) !== hash) out.push(`The facts behind entry ${e.seq} are not the ones that were recorded.`);
  }
  const docs = new Map((await sql`select name, sha256, bytes from documents where submission_id = ${id}`).map((d) => [d.sha256 as string, d]));
  for (const f of events.flatMap((e) => (['received', 'broker_replied'].includes(e.type) ? (e.payload.documents as FiledDoc[]) : []))) {
    const d = docs.get(f.sha256);
    if (!d) out.push(`${f.name} is missing.`); else if (sha256(new Uint8Array(d.bytes)) !== f.sha256) out.push(`${f.name} is not the document that was received.`);
  }
  return out;
}

export type Row = { id: string; insured: string; broker: string; seq: number; at: Date; d: Decision; reopened: boolean };
export const VIEWS = { all: 'All decisions', against: 'Went against the agents', exceptions: 'Exceptions to the guide', quote: 'Quoted', decline: 'Declined', refer: 'Referred', reopened: 'Reopened later' } as const;
export type View = keyof typeof VIEWS;
export const inView = (r: Row, v: View) => (v === 'all' ? true : v === 'against' ? !r.d.followed : v === 'exceptions' ? !!r.d.exceptions?.length : v === 'reopened' ? r.reopened : r.d.outcome === v);

/** Every decision ever made, newest first. A later change adds a row and never removes one. */
export const listDecisions = async () => (await sql`select e.submission_id as id, s.insured, s.broker, e.seq, e.at, e.payload as d, exists (select 1 from events r where r.submission_id = e.submission_id and r.type = 'reopened' and (r.payload->>'decision')::int = e.seq) as reopened
  from events e join submissions s on s.id = e.submission_id where e.type = 'decision' order by e.at desc, e.seq desc`) as unknown as Row[];

/** One finished file, chosen by the database and not by us. */
export const randomRecord = async () => ((await sql`select id from submissions where status = 'decided' order by random() limit 1`)[0]?.id as string | undefined) ?? null;

/** A copy that can be checked without this product. */
export async function exportOf(id: string, at?: number) {
  const r = await recordOf(id, at); if (!r) return null;
  return {
    about: 'Record of one submission at Tarnfield Commercial Insurance.',
    howToCheck: 'For each entry, build an object with submissionId, seq, at, actor, type, payload and prev (the hash of the entry before, or an empty string). Write it as JSON with keys sorted at every level and no spaces, leaving out undefined values. Its SHA-256 must equal hash. The SHA-256 of prepared, written the same way, must equal resultSha256 in the entry that names its runId. Each document must have the SHA-256 listed in the entry it arrived with.',
    exportedAt: new Date().toISOString(), submission: { id: r.s.id, insured: r.s.insured, broker: r.s.broker, receivedAt: r.s.received_at },
    asItStoodAfterEntry: r.seq, laterEntries: r.total - r.seq, checks: r.problems.length ? r.problems : 'Every entry, prepared file and document matches its fingerprint.',
    documents: r.docs.map(({ name, sha256 }) => ({ name, sha256 })),
    prepared: r.run && { runId: r.run.id, guideVersion: r.run.guide_version, result: r.result },
    entries: r.events.map((e) => ({ submissionId: e.submission_id, seq: e.seq, at: e.at.toISOString(), actor: e.actor, type: e.type, payload: e.payload, prev: e.prev_hash, hash: e.hash })),
  };
}

/** A cell that a spreadsheet will not run as a formula, whatever a person or a broker typed. */
export const csvCell = (v: unknown) => { const s = String(v ?? ''); return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
