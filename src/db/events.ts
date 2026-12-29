import { sha256 } from '@/docs/read';
import type { Tx } from './index';

/** JSON with sorted keys, so the same content always gives the same hash. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map((x) => canonical(x ?? null)).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}

export type EventRow = { submission_id: string; seq: number; at: Date; actor: string; type: string; payload: Record<string, unknown>; prev_hash: string; hash: string };
const digest = (e: { submissionId: string; seq: number; at: string; actor: string; type: string; payload: unknown; prev: string }) => sha256(canonical(e));

/** Adds an entry. The caller must hold a lock on the submission row, which keeps the sequence unbroken. */
export async function appendEvent(tx: Tx, submissionId: string, actor: string, type: string, payload: unknown, at = new Date()) {
  const [last] = await tx`select seq, hash from events where submission_id = ${submissionId} order by seq desc limit 1`;
  const seq = (last?.seq ?? 0) + 1, prev = last?.hash ?? '';
  const clean = JSON.parse(JSON.stringify(payload));
  const hash = digest({ submissionId, seq, at: at.toISOString(), actor, type, payload: clean, prev });
  await tx`insert into events (submission_id, seq, at, actor, type, payload, prev_hash, hash) values (${submissionId}, ${seq}, ${at}, ${actor}, ${type}, ${tx.json(clean)}, ${prev}, ${hash})`;
  return { seq, hash };
}

/** Recalculates the chain. Returns the first entry that does not match, if any. */
export function firstBroken(events: EventRow[]): number | null {
  let prev = '';
  for (const [i, e] of events.entries()) {
    const hash = digest({ submissionId: e.submission_id, seq: e.seq, at: e.at.toISOString(), actor: e.actor, type: e.type, payload: e.payload, prev });
    if (e.seq !== i + 1 || e.prev_hash !== prev || e.hash !== hash) return e.seq;
    prev = e.hash;
  }
  return null;
}
