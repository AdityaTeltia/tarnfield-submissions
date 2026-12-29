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
export type Cause = 'broker_replied' | 'settled' | 'guide_applied';
export const lastCause = async (submissionId: string) => ((await sql`select type from events where submission_id = ${submissionId} and type in ('broker_replied','settled','guide_applied') and coalesce(payload->>'afterDecision','false') = 'false' order by seq desc limit 1`)[0]?.type as Cause | undefined) ?? null;
export type Message = { id: string; direction: 'out' | 'in'; subject: string; body: string; asks: string[]; sent_by: string | null; sender: string | null; at: Date };
export const lastAsk = async (submissionId: string) => ((await sql`select m.*, u.name as sender from messages m left join users u on u.id = m.sent_by where submission_id = ${submissionId} and direction = 'out' order by at desc limit 1`)[0] as unknown as Message) ?? null;
export const getRun = async (id: string) => ((await sql`select * from runs where id = ${id}`)[0] as unknown as Run) ?? null;
export const stepsOf = async (runId: string) => (await sql`select step, ms, agent, finished_at from run_steps where run_id = ${runId} order by finished_at`) as unknown as { step: string; ms: number; agent: { key: string; model: string; version: string; lyzrId: string } | null }[];
export const eventsOf = async (submissionId: string) => (await sql`select * from events where submission_id = ${submissionId} order by seq`) as unknown as EventRow[];
