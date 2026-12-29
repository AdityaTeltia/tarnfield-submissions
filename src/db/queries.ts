import { sql } from './index';
import type { EventRow } from './events';
import type { Settlement } from '@/domain/facts';
import type { Doc, Prepared, User } from '@/domain/types';

const toUser = (r: Record<string, unknown>): User => ({ id: r.id as string, name: r.name as string, role: r.role as User['role'], authorityUsd: r.authority_usd === null ? null : Number(r.authority_usd) });

export const listUsers = async () => (await sql`select * from users order by case role when 'assistant' then 1 when 'underwriter' then 2 when 'senior' then 3 when 'chief' then 4 else 5 end, name`).map(toUser);
export const getUser = async (id: string) => { const [r] = await sql`select * from users where id = ${id}`; return r ? toUser(r) : null; };

export const loadDocs = async (submissionId: string): Promise<Doc[]> =>
  (await sql`select id, ordinal, name, format, pages, version from documents where submission_id = ${submissionId} order by ordinal`) as unknown as Doc[];

export type Submission = { id: string; insured: string; broker: string; broker_email: string; subject: string; received_at: Date; version: number; status: string; referred_to: 'senior' | 'chief' | null };
export const listSubmissions = async () => (await sql`select id, insured, broker, broker_email, subject, received_at, version, status, referred_to from submissions order by received_at`) as unknown as Submission[];
export const getSubmission = async (id: string) => ((await sql`select id, insured, broker, broker_email, subject, received_at, version, status, referred_to from submissions where id = ${id}`)[0] as unknown as Submission) ?? null;

export type Run = { id: string; submission_version: number; status: 'running' | 'done' | 'failed'; error: string | null; result: Prepared | null; guide_version: string; started_at: Date; finished_at: Date | null };
export const latestRun = async (submissionId: string) => ((await sql`select * from runs where submission_id = ${submissionId} order by started_at desc limit 1`)[0] as unknown as Run) ?? null;
/** The result people were looking at before the latest information arrived. */
export const resultBefore = async (submissionId: string, version: number) => ((await sql`select result from runs where submission_id = ${submissionId} and submission_version < ${version} and status = 'done' order by submission_version desc, started_at desc limit 1`)[0]?.result as Prepared | undefined) ?? null;
/** The run just before this version, if the only thing that changed since is the guide. The documents and facts are then the same. */
export async function sameButForGuide(submissionId: string, version: number) {
  if ((await lastCause(submissionId)) !== 'guide_applied') return null;
  const [r] = await sql`select result, guide_version from runs where submission_id = ${submissionId} and submission_version = ${version - 1} and status = 'done' order by started_at desc limit 1`;
  return r ? { result: r.result as Prepared, guideVersion: r.guide_version as string } : null;
}
export const settlementsOf = async (submissionId: string) => (await sql`select fact_key as key, norm, version from settlements where submission_id = ${submissionId}`) as unknown as Settlement[];
/** What last made the file change, so the screen can say why it was checked again. */
export type Cause = 'broker_replied' | 'settled' | 'guide_applied' | 'reopened';
export const lastCause = async (submissionId: string) => ((await sql`select type from events where submission_id = ${submissionId} and (type in ('broker_replied','settled','guide_applied') or (type = 'reopened' and payload->>'mustRead' = 'true')) and coalesce(payload->>'afterDecision','false') = 'false' order by seq desc limit 1`)[0]?.type as Cause | undefined) ?? null;
export type Message = { id: string; direction: 'out' | 'in'; subject: string; body: string; asks: string[]; sent_by: string | null; sender: string | null; at: Date };
export const lastAsk = async (submissionId: string) => ((await sql`select m.*, u.name as sender from messages m left join users u on u.id = m.sent_by where submission_id = ${submissionId} and direction = 'out' order by at desc limit 1`)[0] as unknown as Message) ?? null;
export type Referral = { name: string; reason: string; drove: string[]; at: Date };
/** What the person now holding a referred file is being asked. */
export async function lastReferral(submissionId: string): Promise<Referral | null> {
  const [e] = await sql`select at, payload from events where submission_id = ${submissionId} and type = 'decision' order by seq desc limit 1`;
  if (!e || e.payload.outcome !== 'refer') return null;
  const { by, reason, reliedOn } = e.payload as { by: { name: string }; reason: string; reliedOn: { facts: { label: string; subject: string; value: string | null }[]; points: { title: string }[] } };
  return { name: by.name, reason, at: e.at, drove: [...reliedOn.points.map((p) => p.title), ...reliedOn.facts.map((f) => `${f.subject ? `${f.subject}, ` : ''}${f.label}${f.value ? `: ${f.value}` : ''}`)] };
}
/** Who made the last decision, for the reopening rule. */
export async function decidedBy(submissionId: string) {
  const [e] = await sql`select at, payload from events where submission_id = ${submissionId} and type = 'decision' order by seq desc limit 1`;
  return e ? { ...(e.payload.by as { id: string; name: string; role: User['role'] }), outcome: e.payload.outcome as 'quote' | 'decline', at: e.at as Date } : null;
}
/** The last thing that happened, in words, for someone whose screen is out of date. */
export async function lastNews(submissionId: string): Promise<string> {
  const [e] = await sql`select e.type, e.payload, u.name from events e left join users u on u.id = e.actor where submission_id = ${submissionId} and type not in ('assigned','entered') order by seq desc limit 1`;
  const who = e?.name ?? 'Someone';
  const said: Record<string, string> = { broker_replied: 'The broker sent something new.', settled: `${who} settled a disagreement.`, guide_applied: `${who} had it checked against the new guide.`, asked_broker: `${who} wrote to the broker.`, reopened: `${who} reopened it.`, prepared: 'The agents finished checking it again.', decision: e?.payload.outcome === 'refer' ? `${who} referred it.` : `${who} decided it.` };
  return said[e?.type] ?? 'Something on it changed.';
}
export const getRun = async (id: string) => ((await sql`select * from runs where id = ${id}`)[0] as unknown as Run) ?? null;
export const stepsOf = async (runId: string) => (await sql`select step, ms, agent, finished_at from run_steps where run_id = ${runId} order by finished_at`) as unknown as { step: string; ms: number; agent: { key: string; model: string; version: string; lyzrId: string } | null }[];
export const eventsOf = async (submissionId: string) => (await sql`select * from events where submission_id = ${submissionId} order by seq`) as unknown as EventRow[];
