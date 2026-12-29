import { sql } from '@/db';
import { appendEvent } from '@/db/events';
import { guideByVersion, guideInForce } from '@/db/guides';
import { blocked, DIFFER_TEXT, exceptionsOf, followsAdvice, mayNotReopen, referTo } from './authority';
import { entryOf, queueEntry } from './policy';
import { resultHash } from './record';
import type { Differ, Outcome, Prepared, Role, User } from './types';

export class Refused extends Error {}
export type DecisionInput = { submissionId: string; runId: string; version: number; outcome: Outcome; reason: string; reliedOn: string[]; differ?: Differ | null; exceptionsAccepted?: boolean };

/** The only way a submission is quoted, declined or referred. Every rule is checked here, whatever the screen showed. */
export async function decide(user: User, d: DecisionInput) {
  const reason = d.reason.trim();
  return sql.begin(async (tx) => {
    const [s] = await tx`select version, status, referred_to, insured, broker from submissions where id = ${d.submissionId} for update`;
    if (!s) throw new Refused('This file does not exist.');
    if (s.status === 'decided') throw new Refused('This file has already been decided. Open the record to see by whom.');
    if (s.status === 'preparing') throw new Refused('The file is still being prepared.');
    if (s.version !== d.version) throw new Refused('New information arrived after you opened this file. Reload it and look at what changed.');
    const [run] = await tx`select id, result, guide_version, status from runs where submission_id = ${d.submissionId} and submission_version = ${s.version} order by started_at desc limit 1`;
    if (!run || run.id !== d.runId || run.status !== 'done') throw new Refused('The file was prepared again after you opened it. Reload it before deciding.');
    if (run.guide_version !== (await guideInForce(tx)).version) throw new Refused('The appetite guide changed after this file was prepared. Check the file against the new version first.');
    const p = run.result as Prepared;
    const no = blocked(user, d.outcome, p, s.referred_to);
    if (no) throw new Refused(no);
    if (reason.length < 12) throw new Refused('Write a sentence on why. Audit will read it.');
    const facts = p.facts.filter((f) => d.reliedOn.includes(f.key)), points = p.openPoints.filter((o) => d.reliedOn.includes(o.id));
    if (!facts.length && !points.length) throw new Refused('Mark at least one fact or open point that drove this decision.');
    const mayQuote = !blocked(user, 'quote', p, s.referred_to), followed = followsAdvice(p.recommendation?.action, d.outcome, mayQuote);
    if (!followed && !(d.differ && d.differ in DIFFER_TEXT)) throw new Refused('The agents suggested something else. Say why you see it differently.');
    const exceptions = d.outcome === 'quote' ? exceptionsOf(p) : [];
    if (exceptions.length && !d.exceptionsAccepted) throw new Refused('Quoting this makes an exception to the guide. Confirm that you approve it.');
    const docs = await tx`select name, sha256 from documents where submission_id = ${d.submissionId} order by ordinal`;
    const to = d.outcome === 'refer' ? referTo(user, p.route) : null;
    const { hash, seq } = await appendEvent(tx, d.submissionId, user.id, 'decision', {
      outcome: d.outcome, referredTo: to ?? undefined, reason, route: p.route, by: { id: user.id, name: user.name, role: user.role, authorityUsd: user.authorityUsd },
      runId: run.id, resultSha256: resultHash(p), version: s.version, guideVersion: run.guide_version, guideClauses: (await guideByVersion(run.guide_version, tx))?.clauses, gaps: p.gaps?.map((g) => g.topic),
      recommended: p.recommendation?.action ?? null, followed, differ: followed ? undefined : d.differ, exceptions,
      reliedOn: { facts: facts.map((f) => ({ key: f.key, label: f.label, subject: f.subject, state: f.state, value: f.value })), points: points.map((o) => ({ id: o.id, title: o.title })) },
      openPoints: p.openPoints.map((o) => o.title), documents: docs.map((x) => ({ name: x.name, sha256: x.sha256 })),
    });
    await queueEntry(tx, d.submissionId, seq, entryOf({ insured: s.insured, broker: s.broker }, p, d.outcome, user, seq));
    // A referred file belongs to nobody until someone at that level takes it.
    await tx`update submissions set status = ${to ? 'referred' : 'decided'}, referred_to = ${to}, owner = ${to ? null : user.id} where id = ${d.submissionId}`;
    return { hash, seq };
  });
}

/**
 * Opens a decided file again. The decision stays in the record and a new entry says why it was reopened.
 * It goes back to the level that decided it, so nobody junior can overturn a senior by reopening.
 */
export async function reopen(user: User, a: { submissionId: string; reason: string }): Promise<{ mustRead: boolean }> {
  const reason = a.reason.trim();
  return sql.begin(async (tx) => {
    const [s] = await tx`select version, status, insured, broker from submissions where id = ${a.submissionId} for update`;
    if (!s) throw new Refused('This file does not exist.');
    if (s.status !== 'decided') throw new Refused('This file is already open.');
    const [last] = await tx`select seq, payload from events where submission_id = ${a.submissionId} and type = 'decision' order by seq desc limit 1`;
    const by = last.payload.by as { id: string; name: string; role: Role };
    const no = mayNotReopen(user, by);
    if (no) throw new Refused(no);
    if (reason.length < 12) throw new Refused('Write a sentence on why it needs reopening. Audit will read it.');
    // Anything the broker sent after the decision has not been read by the agents yet.
    const [late] = await tx`select 1 from documents where submission_id = ${a.submissionId} and version > ${s.version} limit 1`;
    const level = by.role === 'senior' || by.role === 'chief' ? by.role : null, version = s.version + (late ? 1 : 0);
    const [run] = await tx`select result from runs where submission_id = ${a.submissionId} and submission_version = ${s.version} and status = 'done' order by started_at desc limit 1`;
    const p = run.result as Prepared, open = p.openPoints.some((p) => p.kind !== 'judgement');
    await tx`update submissions set version = ${version}, referred_to = ${level}, owner = ${user.id}, status = ${late ? 'new' : level ? 'referred' : open ? 'needs_checking' : 'ready'} where id = ${a.submissionId}`;
    const { seq } = await appendEvent(tx, a.submissionId, user.id, 'reopened', { reason, decision: last.seq, version, mustRead: !!late, by: { id: user.id, name: user.name, role: user.role } });
    await queueEntry(tx, a.submissionId, seq, entryOf({ insured: s.insured, broker: s.broker }, p, 'open', user, seq));
    return { mustRead: !!late };
  });
}
