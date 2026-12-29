/**
 * Puts the demonstration back to its starting point. A real installation would not have this: its record can only be added to.
 * It runs only when DEMO=on, and every reset is itself kept in demo_resets.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql, type Tx } from '@/db';
import { appendEvent } from '@/db/events';
import { readAll, store, type Incoming } from './receive';
import { resultHash } from './record';
import type { Prepared, User } from './types';

const ROOT = join(process.cwd(), 'samples');
export const SAVED = join(ROOT, 'prepared.json');
/** What the real agents answered for one sample, and when. */
export type Saved = { readOn: string; guide: string; result: Prepared; steps: { step: string; output: unknown; agent: Record<string, string> | null; ms: number }[] };

export const demoOn = () => process.env.DEMO === 'on';

export function sampleMail(): Incoming[] {
  return readdirSync(ROOT).filter((d) => existsSync(join(ROOT, d, 'email.json'))).map((id) => {
    const m = JSON.parse(readFileSync(join(ROOT, id, 'email.json'), 'utf8'));
    return { ...m, id, receivedAt: new Date(m.receivedAt), attachments: m.attachments.map((f: string) => ({ name: f, bytes: new Uint8Array(readFileSync(join(ROOT, id, f))) })) };
  });
}

export type Touched = { decisions: number; added: number; letters: number; clauses: number; other: number };
/** What people have done since the last reset. "other" is work on a file that is none of the rest, such as taking it. */
export async function touched(tx: Tx | typeof sql = sql): Promise<Touched> {
  const [r] = await tx`select
    (select count(*) from events where type = 'decision')::int as decisions,
    (select count(*) from events where type = 'received' and payload ? 'addedBy')::int as added,
    (select count(*) from messages where direction = 'out')::int as letters,
    (select greatest(count(*) - 1, 0) from guides)::int as clauses,
    (select count(*) from events where type not in ('received', 'prepared', 'decision', 'entered', 'asked_broker', 'broker_replied') or (type = 'prepared' and seq > 2))::int
      + (select count(*) from submissions where status = 'preparing' or owner is not null)::int as other`;
  return r as unknown as Touched;
}
export const isTouched = (t: Touched) => Object.values(t).some((n) => n > 0);

const n = (k: number, one: string, many = `${one}s`) => (k ? [`${k} ${k === 1 ? one : many}`] : []);
export function touchedText(t: Touched): string {
  const parts = [...n(t.decisions, 'decision'), ...n(t.added, 'added submission'), ...n(t.letters, 'letter to a broker', 'letters to brokers'), ...n(t.clauses, 'change to the guide', 'changes to the guide')];
  if (!parts.length) return t.other ? 'work on open files' : '';
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}
export const lastReset = async () => ((await sql`select at from demo_resets order by at desc limit 1`)[0]?.at as Date | undefined) ?? null;

const HOUR = 3_600_000, STALE = 12 * HOUR;
/** The newest sample came in this long before the reset. The others keep their distance from it, so the queue has a believable age. */
const NEWEST = 3 * HOUR;

export async function resetDemo(by: User | null, opts: { onlyIfUntouched?: boolean } = {}): Promise<boolean> {
  if (!demoOn()) throw new Error('This is not a demonstration, so it cannot be reset.');
  const saved = JSON.parse(readFileSync(SAVED, 'utf8')) as Record<string, Saved>, mail = sampleMail();
  const read = await Promise.all(mail.map((m) => readAll('Covering email', m.body, m.attachments, 1)));
  const now = Date.now(), shift = now - NEWEST - Math.max(...mail.map((m) => m.receivedAt.getTime()));
  return sql.begin(async (tx) => {
    // Everything that writes takes a submission first, so holding them all keeps anyone from writing halfway through.
    await tx`lock table submissions in access exclusive mode`;
    const lost = await touched(tx);
    if (opts.onlyIfUntouched && (isTouched(lost) || !(await isStale(tx)))) return false;
    await tx`alter table events disable trigger events_no_change`; await tx`alter table guides disable trigger guides_no_change`;
    for (const t of ['policy_outbox', 'standin_policies', 'settlements', 'messages', 'run_steps', 'runs', 'events', 'documents', 'submissions']) await tx`delete from ${tx(t)}`;
    await tx`delete from guides where seq > (select min(seq) from guides)`;
    await tx`alter table events enable trigger events_no_change`; await tx`alter table guides enable trigger guides_no_change`;
    await tx`alter table standin_policies alter column number restart`; await tx`update standin_switch set offline = false`;
    // Calls to Lyzr are still counted for the day. Resetting must not lift the spending limit.
    for (const [i, m] of mail.entries()) {
      const id = m.id!, s = saved[id];
      await store(tx, { ...m, receivedAt: new Date(m.receivedAt.getTime() + shift) }, read[i]);
      if (!s) continue; // A new sample waits in the queue until someone has it read.
      const runId = `run_${randomUUID().replace(/-/g, '').slice(0, 16)}`, p = s.result;
      await tx`insert into runs (id, submission_id, submission_version, status, guide_version, result, finished_at) values (${runId}, ${id}, 1, 'done', ${s.guide}, ${tx.json(p as never)}, now())`;
      for (const x of s.steps) await tx`insert into run_steps (run_id, step, output, agent, ms) values (${runId}, ${x.step}, ${tx.json(x.output as never)}, ${x.agent ? tx.json(x.agent) : null}, ${x.ms})`;
      await tx`update submissions set status = ${p.openPoints.some((o) => o.kind !== 'judgement') ? 'needs_checking' : 'ready'} where id = ${id}`;
      await appendEvent(tx, id, 'agents', 'prepared', {
        runId, version: 1, resultSha256: resultHash(p), guideVersion: s.guide, gaps: p.gaps?.map((g) => g.topic), recommendation: p.recommendation, openPoints: p.openPoints.map((o) => o.title),
        factsFound: p.facts.filter((f) => f.state !== 'missing').length, rejected: p.rejected.length, changes: [], agents: s.steps.filter((x) => x.agent).map((x) => ({ step: x.step, ...x.agent })), readOn: s.readOn,
      }, new Date(now));
    }
    await tx`insert into demo_resets (by_user, lost) values (${by?.id ?? null}, ${tx.json(lost)})`;
    return true;
  });
}

const isStale = async (tx: Tx | typeof sql) => { const [r] = await tx`select max(at) as at from demo_resets`; return !r.at || Date.now() - (r.at as Date).getTime() > STALE; };
/** Someone who arrives days later should not find a queue of files that are all days old. Nothing anyone did is ever removed by this. */
export async function freshen() {
  if (!demoOn() || !(await isStale(sql)) || isTouched(await touched())) return;
  try { await resetDemo(null, { onlyIfUntouched: true }); } catch (e) { console.error('The demo was not refreshed:', e); }
}

let facts: Prepared['facts'][] | null = null;
/** For the drawing at the door. The same business sent by two brokers is drawn once. */
export const sampleFacts = () => (facts ??= Object.entries(JSON.parse(readFileSync(SAVED, 'utf8')) as Record<string, Saved>).filter(([id]) => id !== 'ridgeway-orchard').map(([, s]) => s.result.facts));
