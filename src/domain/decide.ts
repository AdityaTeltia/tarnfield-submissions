import { sql } from '@/db';
import { appendEvent } from '@/db/events';
import { guideByVersion, guideInForce } from '@/db/guides';
import { blocked, referTo } from './authority';
import type { Outcome, Prepared, User } from './types';

export class Refused extends Error {}
export type DecisionInput = { submissionId: string; runId: string; version: number; outcome: Outcome; reason: string; reliedOn: string[] };

/** The only way a submission is quoted, declined or referred. Every rule is checked here, whatever the screen showed. */
export async function decide(user: User, d: DecisionInput) {
  const reason = d.reason.trim();
  return sql.begin(async (tx) => {
    const [s] = await tx`select version, status, referred_to from submissions where id = ${d.submissionId} for update`;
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
    const docs = await tx`select name, sha256 from documents where submission_id = ${d.submissionId} order by ordinal`;
    const to = d.outcome === 'refer' ? referTo(user, p.route) : null;
    const { hash, seq } = await appendEvent(tx, d.submissionId, user.id, 'decision', {
      outcome: d.outcome, referredTo: to ?? undefined, reason, route: p.route, by: { id: user.id, name: user.name, role: user.role, authorityUsd: user.authorityUsd },
      runId: run.id, version: s.version, guideVersion: run.guide_version, guideClauses: (await guideByVersion(run.guide_version, tx))?.clauses, gaps: p.gaps?.map((g) => g.topic),
      recommended: p.recommendation.action, // Referring a file you are not allowed to quote follows a recommendation to quote.
      followed: p.recommendation.action === d.outcome || (d.outcome === 'refer' && p.recommendation.action === 'quote' && !!blocked(user, 'quote', p, s.referred_to)),
      reliedOn: { facts: facts.map((f) => ({ key: f.key, label: f.label, subject: f.subject, state: f.state, value: f.value })), points: points.map((o) => ({ id: o.id, title: o.title })) },
      openPoints: p.openPoints.map((o) => o.title), documents: docs.map((x) => ({ name: x.name, sha256: x.sha256 })),
    });
    await tx`update submissions set status = ${to ? 'referred' : 'decided'}, referred_to = ${to} where id = ${d.submissionId}`;
    return { hash, seq };
  });
}
