/**
 * STAND-IN for the policy system Tarnfield already has. Replace this file with a client for the real one.
 * It behaves the way a real one must for the rest to be safe: the same entry sent twice is kept once, and an older entry never replaces a newer one.
 */
import { sql } from '@/db';

export type Entry = { insured: string; broker: string; status: string; lines: { group: string; label: string; value: string }[]; decidedBy: string; recordEntry: number };
export class PolicySystemDown extends Error {}

export async function enter(theirRef: string, revision: number, body: Entry): Promise<string> {
  if (await isOffline()) throw new PolicySystemDown('The policy system is not answering.');
  await sql`insert into standin_policies (their_ref, revision, body) values (${theirRef}, ${revision}, ${sql.json(body)})
    on conflict (their_ref) do update set revision = excluded.revision, body = excluded.body, updated_at = now() where standin_policies.revision < excluded.revision`;
  const [p] = await sql`select number from standin_policies where their_ref = ${theirRef}`;
  return `TC-${p.number}`;
}
export const isOffline = async () => !!(await sql`select offline from standin_switch`)[0]?.offline;
export const setOffline = async (v: boolean) => { await sql`update standin_switch set offline = ${v}`; };
export const allPolicies = async () => (await sql`select number, their_ref, revision, body, updated_at from standin_policies order by updated_at desc`) as unknown as { number: number; their_ref: string; revision: number; body: Entry; updated_at: Date }[];
