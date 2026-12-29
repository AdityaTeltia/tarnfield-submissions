import { randomUUID } from 'node:crypto';
import { sql } from '@/db';
import { appendEvent } from '@/db/events';
import { guideInForce } from '@/db/guides';
import { mayNotWrite } from './broker';
import { routeOf } from './authority';
import { Refused } from './decide';
import { display, normalize } from './normalize';
import { resultHash } from './record';
import type { Fact, OpenPoint, Prepared, RuleCheck, User } from './types';

/** Longer than any request may live, so a run held longer than this has stopped. */
export const HELD_MS = 6 * 60_000;
export const stalled = (run: { status: string; claimed_at: Date } | null) => run?.status === 'running' && Date.now() - run.claimed_at.getTime() > HELD_MS;

export type ByHandInput = { submissionId: string; version: number; total: string; clauses: Record<string, 'met' | 'not_met'>; note: string };

/**
 * The work goes on when the agents cannot. A person enters the total and what they found against each clause. Authority limits,
 * exceptions and the record apply exactly as before, and a clause nobody checked counts as not checked.
 */
export async function workByHand(user: User, a: ByHandInput) {
  const no = mayNotWrite(user); if (no) throw new Refused('Compliance reads every file but does not work on it.');
  const note = a.note.trim(), norm = normalize('money', a.total);
  if (norm === null || Number(norm) <= 0) throw new Refused('Enter the total insured value, such as $18.4m.');
  if (note.length < 12) throw new Refused('Write a sentence on what you read and found.');
  await sql.begin(async (tx) => {
    const [s] = await tx`select version, status, referred_to from submissions where id = ${a.submissionId} for update`;
    if (!s) throw new Refused('This file does not exist.');
    if (s.version !== a.version || !['new', 'failed', 'preparing'].includes(s.status)) throw new Refused('This file changed after you opened it. Reload it.');
    const [last] = await tx`select id, status, claimed_at from runs where submission_id = ${a.submissionId} and submission_version = ${s.version} order by started_at desc limit 1`;
    if (last?.status !== 'failed' && !stalled(last as never)) throw new Refused(last?.status === 'running' ? 'The agents are reading this file.' : 'Let the agents try first.');
    if (last.status === 'running') await tx`update runs set status = 'failed', error = 'It stopped, and the file was worked by hand.', finished_at = now() where id = ${last.id}`;
    const guide = await guideInForce(tx);
    const fact: Fact = { key: 'account.total_insured_value', scope: 'account', subject: '', field: 'total_insured_value', label: 'Total insured value', state: 'settled', value: display('money', a.total), norm, mentions: [] };
    const rules: RuleCheck[] = guide.clauses.map((c) => { const r = a.clauses[c.id]; return { clause: c.id, title: c.title, by: 'person', result: r === 'met' || r === 'not_met' ? r : 'cannot_tell', why: r ? `Checked by ${user.name}.` : 'Nobody has checked this.', evidence: [], factKeys: [] }; });
    const openPoints: OpenPoint[] = rules.filter((r) => r.result !== 'met').map((r) => ({ id: `g${r.clause}`, kind: 'rule', title: r.result === 'not_met' ? `Outside the guide: ${r.title.toLowerCase()}` : `Not checked: ${r.title.toLowerCase()}`, why: `${r.why} (Clause ${r.clause})`, factKeys: [], evidence: [] }));
    const p: Prepared = { route: routeOf([fact], rules), facts: [fact], rules, gaps: [], openPoints, recommendation: null, brokerDraft: null, docKinds: {}, rejected: [], byHand: { name: user.name, note } };
    const runId = `run_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    await tx`insert into runs (id, submission_id, submission_version, status, guide_version, result, finished_at) values (${runId}, ${a.submissionId}, ${s.version}, 'done', ${guide.version}, ${tx.json(p as never)}, now())`;
    await tx`update submissions set status = ${s.referred_to ? 'referred' : openPoints.length ? 'needs_checking' : 'ready'}, owner = coalesce(owner, ${user.id}) where id = ${a.submissionId}`;
    await appendEvent(tx, a.submissionId, user.id, 'by_hand', { runId, version: s.version, resultSha256: resultHash(p), guideVersion: guide.version, total: fact.value, note, met: rules.filter((r) => r.result === 'met').length, notMet: rules.filter((r) => r.result === 'not_met').map((r) => r.clause), unchecked: rules.filter((r) => r.result === 'cannot_tell').map((r) => r.clause), by: { id: user.id, name: user.name, role: user.role } });
  });
}
