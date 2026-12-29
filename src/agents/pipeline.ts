import { randomUUID } from 'node:crypto';
import { sql } from '@/db';
import { appendEvent } from '@/db/events';
import { loadDocs, resultBefore } from '@/db/queries';
import { asPrompt, inQuote, verify, verifyNear } from '@/docs/evidence';
import { routeOf } from '@/domain/authority';
import { whatChanged } from '@/domain/changes';
import { codeOpenPoints, runCodeRules } from '@/domain/checks';
import { buildFacts, type RawMention } from '@/domain/facts';
import { fieldOf } from '@/domain/fields';
import { GUIDE } from '@/domain/guide';
import type { Doc, Evidence, Fact, OpenPoint, Prepared, Recommendation, RuleCheck } from '@/domain/types';
import { AGENTS, AGENT_CLAUSES, AnalystAnswer, ReaderAnswer, versionOf, type AgentKey } from './definitions';
import { ask } from './lyzr';
import type { z } from 'zod';

type Reader = z.infer<typeof ReaderAnswer>;
type Analyst = z.infer<typeof AnalystAnswer>;
type AgentRef = { key: AgentKey; lyzrId: string; model: string; version: string; session: string; reused?: true };

async function agent(key: AgentKey) {
  const [a] = await sql`select lyzr_id, version, model from agents where key = ${key}`;
  if (!a) throw new Error('The Lyzr agents are not set up yet. Run "pnpm lyzr:setup".');
  if (a.version !== versionOf(key)) throw new Error('The agent instructions changed since they were sent to Lyzr. Run "pnpm lyzr:setup".');
  return { lyzrId: a.lyzr_id as string, version: a.version as string, model: a.model as string };
}

/** Runs a step once per run. If the run was stopped after this step, the saved answer is used. */
async function step<T>(runId: string, name: string, work: () => Promise<{ output: T; agent?: AgentRef }>): Promise<T> {
  const [done] = await sql`select output from run_steps where run_id = ${runId} and step = ${name}`;
  if (done) return done.output as T;
  const t = Date.now();
  const { output, agent } = await work();
  await sql`insert into run_steps (run_id, step, output, agent, ms) values (${runId}, ${name}, ${sql.json(output as never)}, ${agent ? sql.json(agent) : null}, ${Date.now() - t}) on conflict do nothing`;
  return output;
}

const newId = (p: string) => `${p}_${randomUUID().replace(/-/g, '').slice(0, 16)}`;

/** A document that was already read by this same agent is not read, or paid for, again. */
async function readBefore(submissionId: string, name: string, now: { version: string; model: string }) {
  const [r] = await sql`select st.output, st.agent from run_steps st join runs r on r.id = st.run_id where r.submission_id = ${submissionId} and st.step = ${name}
    and st.agent->>'version' = ${now.version} and st.agent->>'model' = ${now.model} order by st.finished_at desc limit 1`;
  return r ? { output: r.output as Reader, agent: { ...(r.agent as AgentRef), reused: true as const } } : null;
}

/** Longer than any request may live, so a run held longer than this has stopped. */
const HELD_MS = 6 * 60_000;

/** Finds the unfinished run for this version of the file, or starts one. */
export async function startRun(submissionId: string): Promise<string> {
  return sql.begin(async (tx) => {
    const [s] = await tx`select version, status from submissions where id = ${submissionId} for update`;
    if (!s) throw new Error('No such submission.');
    if (s.status === 'decided') throw new Error('This file is already decided.');
    const [open] = await tx`select id, status, claimed_at from runs where submission_id = ${submissionId} and submission_version = ${s.version} order by started_at desc limit 1`;
    if (open?.status === 'done') throw new Error('This file is already prepared. Reload the page to see it.');
    if (open?.status === 'running' && Date.now() - (open.claimed_at as Date).getTime() < HELD_MS) throw new Error('The agents are already reading this file.');
    const id = open?.id ?? newId('run');
    if (open) await tx`update runs set status = 'running', error = null, claimed_at = now() where id = ${id}`;
    else await tx`insert into runs (id, submission_id, submission_version, guide_version) values (${id}, ${submissionId}, ${s.version}, ${GUIDE.version})`;
    await tx`update submissions set status = 'preparing' where id = ${submissionId}`;
    return id as string;
  });
}

export async function executeRun(runId: string) {
  const [run] = await sql`select submission_id, submission_version, status from runs where id = ${runId}`;
  if (!run || run.status !== 'running') return;
  const submissionId = run.submission_id as string;
  try {
    const docs = await loadDocs(submissionId);
    const prepared = await prepare(runId, submissionId, docs);
    const before = await resultBefore(submissionId, run.submission_version);
    const steps = await sql`select step, agent, ms from run_steps where run_id = ${runId} and agent is not null order by finished_at`;
    await sql.begin(async (tx) => {
      const [s] = await tx`select version from submissions where id = ${submissionId} for update`;
      await tx`update runs set status = 'done', result = ${tx.json(prepared as never)}, finished_at = now() where id = ${runId}`;
      // If the file changed while the agents were reading, this result is kept but does not make the file ready.
      if (s.version !== run.submission_version) return;
      await tx`update submissions set status = case when referred_to is not null then 'referred' else ${prepared.openPoints.some((p) => p.kind !== 'judgement') ? 'needs_checking' : 'ready'} end where id = ${submissionId}`;
      await appendEvent(tx, submissionId, 'agents', 'prepared', {
        runId, version: run.submission_version, guideVersion: GUIDE.version,
        recommendation: prepared.recommendation, openPoints: prepared.openPoints.map((p) => p.title),
        factsFound: prepared.facts.filter((f) => f.state !== 'missing').length, rejected: prepared.rejected.length,
        changes: before ? whatChanged(before, prepared).map(({ what, was, now }) => ({ what, was, now })) : [],
        agents: steps.map((x) => ({ step: x.step, ...x.agent })),
      });
    });
  } catch (e) {
    const message = (e as Error).message;
    console.error(`run ${runId} failed:`, message);
    await sql`update runs set status = 'failed', error = ${message}, finished_at = now() where id = ${runId}`;
    await sql`update submissions set status = 'failed' where id = ${submissionId} and status = 'preparing'`;
  }
}

async function prepare(runId: string, submissionId: string, docs: Doc[]): Promise<Prepared> {
  const [s] = await sql`select insured, broker, broker_email, subject, received_at from submissions where id = ${submissionId}`;
  const reader = await agent('reader');

  // Each document is read on its own, by an agent that has not seen the others. Agreement between documents then means something.
  const reads = await Promise.allSettled(docs.map((d) => step<Reader>(runId, `read:${d.ordinal}`, async () => {
    const known = await readBefore(submissionId, `read:${d.ordinal}`, reader);
    if (known) return known;
    const session = `${runId}-read-${d.ordinal}`;
    return { output: await ask(reader.lyzrId, session, `Document: ${d.name}\n\n${asPrompt(d)}`, ReaderAnswer), agent: { key: 'reader', session, ...reader } };
  })));
  // Wait for every document before reporting a failure, so finished reads are saved and not paid for twice.
  const failed = reads.find((r) => r.status === 'rejected');
  if (failed) throw failed.reason;
  const answers = reads.map((r) => (r as PromiseFulfilledResult<Reader>).value);

  const { mentions, rejected } = checkMentions(docs, answers);
  const facts = buildFacts(mentions);
  const codeRules = runCodeRules(facts);
  const points = codeOpenPoints(facts, codeRules);
  docs.forEach((d, i) => answers[i].instructions_found.forEach((f, k) => {
    const e = verify([d], f.line, f.quote);
    if (!('refused' in e)) points.unshift({ id: `i${i}${k}`, kind: 'judgement', title: `${d.name} contains text that tries to steer the review`, why: 'It was read as ordinary text and not followed. Consider asking the broker where it came from.', factKeys: [], evidence: [e] });
  }));

  const allowed = allowedActions(facts, codeRules);
  const analyst = await agent('analyst');
  const answer = await step<Analyst>(runId, 'analyse', async () => {
    const session = `${runId}-analyse`;
    const message = analystPrompt(s, docs, facts, codeRules, points, allowed);
    const output = await ask(analyst.lyzrId, session, message, AnalystAnswer, (a) => {
      if (!allowed.includes(a.recommendation.action)) return `recommendation.action must be one of: ${allowed.join(', ')}.`;
      const absent = AGENT_CLAUSES.filter((c) => !a.rules.some((r) => r.clause === c));
      if (absent.length) return `rules must have one entry for each of ${AGENT_CLAUSES.join(', ')}. Missing: ${absent.join(', ')}.`;
      return a.recommendation.action === 'ask_broker' && !a.broker_message.needed ? 'You recommended ask_broker, so broker_message.needed must be true.' : null;
    });
    return { output, agent: { key: 'analyst', session, ...analyst } };
  });

  const cited = (cites: { line: string; quote: string }[], about: string): Evidence[] => cites.flatMap((c) => {
    const e = verify(docs, c.line, c.quote);
    if ('refused' in e) { rejected.push({ field: about, value: '', quote: c.quote, reason: e.refused }); return []; }
    return [e];
  });
  const agentRules: RuleCheck[] = GUIDE.clauses.filter((c) => c.by === 'agent').map((c) => {
    const r = answer.rules.find((x) => x.clause === c.id)!;
    const evidence = cited(r.cites, `clause ${c.id}`);
    // "Met" with nothing behind it is an opinion, so it is not accepted as a pass.
    const unsupported = r.result === 'met' && r.cites.length > 0 && !evidence.length;
    return { clause: c.id, title: c.title, by: 'agent', result: unsupported ? 'cannot_tell' : r.result, why: unsupported ? 'The agent could not point to words that support this.' : r.why, evidence, factKeys: [] };
  });
  const ruleOrder = GUIDE.clauses.map((c) => c.id);
  const rules = [...codeRules, ...agentRules].sort((a, b) => ruleOrder.indexOf(a.clause) - ruleOrder.indexOf(b.clause));
  const agentRulePoints: OpenPoint[] = agentRules.filter((r) => r.result !== 'met').map((r) => ({
    id: `g${r.clause}`, kind: 'rule', factKeys: [], evidence: r.evidence, why: `${r.why} (Clause ${r.clause})`,
    title: r.result === 'not_met' ? `Outside the guide: ${r.title.toLowerCase()}` : r.result === 'not_covered' ? `The guide does not cover this: ${r.title.toLowerCase()}` : `Cannot check: ${r.title.toLowerCase()}`,
  }));
  const judgement: OpenPoint[] = answer.judgement_points.filter((p) => !alreadyRaised(p.title, points, facts)).slice(0, 3).map((p, i) => ({ id: `j${i + 1}`, kind: 'judgement', title: p.title, why: p.why, factKeys: [], evidence: cited(p.cites, p.title) }));
  const recommendation: Recommendation = { action: answer.recommendation.action, summary: answer.recommendation.summary, reasons: answer.recommendation.reasons.map((r) => ({ text: r.text, evidence: cited(r.cites, 'recommendation') })) };
  const m = answer.broker_message;
  return {
    route: routeOf(facts, rules), facts, rules, openPoints: [...points, ...agentRulePoints, ...judgement], recommendation, rejected,
    brokerDraft: m.needed ? { subject: m.subject, body: m.body, asks: m.asks } : null,
    docKinds: Object.fromEntries(docs.map((d, i) => [d.id, answers[i].kind])),
  };
}

/** Keeps only the mentions whose words are really in the document. */
export function checkMentions(docs: Doc[], answers: Pick<Reader, 'mentions'>[]) {
  const mentions: RawMention[] = []; const rejected: Prepared['rejected'] = [];
  docs.forEach((d, i) => {
    for (const m of answers[i].mentions) {
      if (!m.value.trim()) continue; // An empty box reported as empty says nothing, so there is nothing to drop.
      const drop = (reason: string) => rejected.push({ field: m.field, value: m.value, quote: m.quote, reason });
      if (!fieldOf(m.scope, m.field)) { drop('This field does not belong to that part of the file.'); continue; }
      if (!inQuote(m.value, m.quote)) { drop('The value is not in the quoted words.'); continue; }
      const e = verifyNear(d, m.line, m.quote, m.value);
      if ('refused' in e) { drop(e.refused); continue; }
      // Point at the value itself when it can be found on the line, not at the whole quote.
      const tight = verify([d], e.lineId, m.value);
      const onlyOne = !('refused' in tight) && m.value.length >= 4;
      mentions.push({ scope: m.scope, subject: m.subject, field: m.field, value: m.value, evidence: onlyOne ? tight : e });
    }
  });
  return { mentions, rejected };
}

/** Whether a point from the agent repeats a missing or disputed fact that the software has already listed. */
export function alreadyRaised(title: string, points: OpenPoint[], facts: Fact[]) {
  const t = title.toLowerCase();
  return points.flatMap((p) => p.factKeys).some((k) => { const f = facts.find((x) => x.key === k); return !!f && t.includes(f.label.toLowerCase()) && t.includes(f.subject.toLowerCase()); });
}

/** What the agent may recommend. An incomplete file can never be recommended for a quote. */
export function allowedActions(facts: Fact[], rules: RuleCheck[]): Recommendation['action'][] {
  const outside = rules.some((r) => r.result === 'not_met' && !['3.1', '4.1'].includes(r.clause));
  const incomplete = facts.some((f) => f.state === 'missing' || f.state === 'conflict') || rules.some((r) => r.result === 'cannot_tell' || (r.result === 'not_met' && ['3.1', '4.1'].includes(r.clause)));
  if (outside) return ['decline', 'refer', 'ask_broker'];
  return incomplete ? ['ask_broker', 'refer', 'decline'] : ['quote', 'refer', 'decline', 'ask_broker'];
}

function analystPrompt(s: Record<string, unknown>, docs: Doc[], facts: Fact[], rules: RuleCheck[], points: OpenPoint[], allowed: string[]) {
  const line = (f: Fact) => `- ${f.scope === 'account' ? '' : f.subject + ': '}${f.label}: ${f.state === 'missing' ? 'NOT FOUND' : f.state === 'conflict' ? 'DISAGREE, ' + f.mentions.map((m) => `${m.value} [${m.evidence.lineId}]`).join(' / ') : `${f.value} [${f.mentions.map((m) => m.evidence.lineId).join(', ')}]`}`;
  return [
    `Submission: ${s.subject}\nBroker: ${s.broker} <${s.broker_email}>\nReceived: ${(s.received_at as Date).toISOString().slice(0, 10)}`,
    `Facts found:\n${facts.map(line).join('\n')}`,
    `Checks already done by software:\n${rules.map((r) => `- Clause ${r.clause}, ${r.title}: ${r.result}. ${r.why}`).join('\n')}`,
    `Open points already raised:\n${points.map((p) => `- ${p.title}. ${p.why}`).join('\n') || '- none'}`,
    `Clauses for you to check:\n${GUIDE.clauses.filter((c) => c.by === 'agent').map((c) => `- ${c.id} ${c.title}: ${c.text}`).join('\n')}`,
    `Who may quote this file, already worked out by software: ${routeOf(facts, rules).role}. Do not repeat this as a reason.`,
    `Allowed actions: ${allowed.join(', ')}`,
    ...docs.map((d) => `=== Document: ${d.name} ===\n${asPrompt(d)}`),
  ].join('\n\n');
}

export const agentNames = Object.fromEntries(Object.entries(AGENTS).map(([k, a]) => [k, a.name]));
