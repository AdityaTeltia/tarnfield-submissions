import { sql, type Tx } from '@/db';
import { appendEvent } from '@/db/events';
import { enter, type Entry } from './policy-stand-in';
import type { Outcome, Prepared, User } from './types';

const STATUS: Record<Outcome | 'open', string> = { quote: 'To be quoted', decline: 'Declined', refer: 'Referred', open: 'Open' };

/** What an assistant would otherwise type in by hand: every settled value on the file. */
export const entryOf = (s: { insured: string; broker: string }, p: Prepared, status: Outcome | 'open', by: User, recordEntry: number): Entry => ({
  insured: s.insured, broker: s.broker, status: STATUS[status], decidedBy: by.name, recordEntry,
  lines: p.facts.filter((f) => f.value !== null).map((f) => ({ group: f.scope === 'account' ? 'Account' : f.scope === 'claim' ? `Claim, ${f.subject}` : f.subject, label: f.label, value: f.value! })),
});

/** Called inside the same transaction as the decision, so a decision can never be made and then lost on its way. */
export const queueEntry = (tx: Tx, submissionId: string, seq: number, body: Entry) => tx`insert into policy_outbox (submission_id, seq, body) values (${submissionId}, ${seq}, ${tx.json(body)}) on conflict do nothing`;

const backoff = (attempts: number) => Math.min(60 * 2 ** attempts, 3600); // seconds: 1 min, 2, 4, up to an hour

/**
 * Sends whatever is due. Safe to call at any time and from several places at once: an entry is claimed for a minute before it is sent,
 * and if this stops halfway it is sent again, which the policy system keeps only once.
 */
export async function flushPolicy(o: { now?: boolean; only?: string } = {}): Promise<{ sent: number; failed: number }> {
  // `now` skips the wait after a failure. It does not touch an entry someone else is sending.
  const only = o.only ?? null; let sent = 0;
  for (let i = 0; i < 20; i++) {
    const [e] = await sql`update policy_outbox set attempts = attempts + 1, problem = null, next_try = now() + interval '1 minute' where (submission_id, seq) = (
      select submission_id, seq from policy_outbox where sent_at is null and (next_try <= now() or (${o.now ?? false} and problem is not null)) and (${only}::text is null or submission_id = ${only}) order by next_try, seq limit 1 for update skip locked) returning submission_id, seq, body, attempts`;
    if (!e) break;
    const id = e.submission_id as string, body = e.body as Entry;
    try {
      const ref = await enter(id, e.seq, body);
      await sql.begin(async (tx) => {
        await tx`select 1 from submissions where id = ${id} for update`;
        const [first] = await tx`update policy_outbox set sent_at = now(), ref = ${ref}, problem = null where submission_id = ${id} and seq = ${e.seq} and sent_at is null returning 1`;
        if (first) await appendEvent(tx, id, 'policy-system', 'entered', { ref, for: e.seq, status: body.status, values: body.lines.length });
      });
      sent++;
    } catch (x) {
      await sql`update policy_outbox set problem = ${(x as Error).message}, next_try = now() + ${backoff(e.attempts - 1)} * interval '1 second' where submission_id = ${id} and seq = ${e.seq}`;
      return { sent, failed: 1 }; // If it is down for one, it is down for all.
    }
  }
  return { sent, failed: 0 };
}

export type PolicyState = { ref: string | null; waiting: boolean; problem: string | null; values: number };
export async function policyStateOf(submissionId: string): Promise<PolicyState | null> {
  const rows = await sql`select ref, sent_at, problem, jsonb_array_length(body->'lines') as n from policy_outbox where submission_id = ${submissionId} order by seq desc`;
  return rows.length ? { ref: (rows.find((r) => r.ref)?.ref as string) ?? null, waiting: !rows[0].sent_at, problem: rows[0].problem as string | null, values: rows[0].n as number } : null;
}
export const waitingForPolicy = async () => Number((await sql`select count(distinct submission_id) as n from policy_outbox where sent_at is null`)[0].n);
