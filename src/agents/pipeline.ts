import { randomUUID } from 'node:crypto';
import { sql } from '@/db';
import { appendEvent } from '@/db/events';
import { guideByVersion, guideInForce } from '@/db/guides';
import { loadDocs, resultBefore, sameButForGuide, settlementsOf } from '@/db/queries';
import { asPrompt, inQuote, verify, verifyOnce, verifyNear } from '@/docs/evidence';
import { echoesGap, routeOf } from '@/domain/authority';
import { whatChanged } from '@/domain/changes';
import { bigFireOrWater, codeOpenPoints, runCodeRules } from '@/domain/checks';
import { buildFacts, sidesOf, type RawMention } from '@/domain/facts';
import { HELD_MS } from '@/domain/by-hand';
import { fieldOf } from '@/domain/fields';
import { plantedIn } from '@/domain/steering';
import { normalize, usd } from '@/domain/normalize';
import { resultHash } from '@/domain/record';
import type { Clause, Guide } from '@/domain/guide';
import type { Doc, Evidence, Fact, Gap, OpenPoint, Prepared, Recommendation, RuleCheck } from '@/domain/types';
import { AGENTS, AnalystAnswer, ReaderAnswer, versionOf, type AgentKey } from './definitions';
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

const hasWords = (d: Doc) => d.pages.some((p) => p.lines.length > 0);
const newId = (p: string) => `${p}_${randomUUID().replace(/-/g, '').slice(0, 16)}`;

/** A document that was already read by this same agent is not read, or paid for, again. */
async function readBefore(submissionId: string, name: string, now: { version: string; model: string }) {
  const [r] = await sql`select st.output, st.agent from run_steps st join runs r on r.id = st.run_id where r.submission_id = ${submissionId} and st.step = ${name}
    and st.agent->>'version' = ${now.version} and st.agent->>'model' = ${now.model} order by st.finished_at desc limit 1`;
  return r ? { output: r.output as Reader, agent: { ...(r.agent as AgentRef), reused: true as const } } : null;
}

/** Finds the unfinished run for this version of the file, or starts one. */
export async function startRun(submissionId: string): Promise<string> {
  return sql.begin(async (tx) => {
    const [s] = await tx`select version, status from submissions where id = ${submissionId} for update`;
    if (!s) throw new Error('No such submission.');
    if (s.status === 'decided') throw new Error('This file is already decided.');
    const [open] = await tx`select id, status, claimed_at, result is not null and result ? 'byHand' as by_hand from runs where submission_id = ${submissionId} and submission_version = ${s.version} order by started_at desc limit 1`;
    if (open?.status === 'done' && !open.by_hand) throw new Error('This file is already prepared. Reload the page to see it.');
    if (open?.status === 'running' && Date.now() - (open.claimed_at as Date).getTime() < HELD_MS) throw new Error('The agents are already reading this file.');
    const again = open && open.status !== 'done', id = again ? open.id : newId('run');
    if (again) await tx`update runs set status = 'running', error = null, claimed_at = now() where id = ${id}`;
    else await tx`insert into runs (id, submission_id, submission_version, guide_version) values (${id}, ${submissionId}, ${s.version}, ${(await guideInForce(tx)).version})`;
    await tx`update submissions set status = 'preparing' where id = ${submissionId}`;
    return id as string;
  });
}

export async function executeRun(runId: string) {
  const [run] = await sql`select submission_id, submission_version, status, guide_version from runs where id = ${runId}`;
  if (!run || run.status !== 'running') return;
  const submissionId = run.submission_id as string;
  try {
    const docs = await loadDocs(submissionId);
    // The guide this run started with, even if a newer one was published while it was stopped.
    const guide = (await guideByVersion(run.guide_version))!;
    const prepared = await prepare(runId, submissionId, docs, guide, await keptAnswers(submissionId, run.submission_version, guide));
    const before = await resultBefore(submissionId, run.submission_version);
    const steps = await sql`select step, agent, ms from run_steps where run_id = ${runId} and agent is not null order by finished_at`;
    await sql.begin(async (tx) => {
      const [s] = await tx`select version from submissions where id = ${submissionId} for update`;
      const [still] = await tx`select status from runs where id = ${runId}`;
      if (still?.status !== 'running') return; // Someone worked the file by hand meanwhile, or the demo was reset.
      await tx`update runs set status = 'done', result = ${tx.json(prepared as never)}, finished_at = now() where id = ${runId}`;
      // If the file changed while the agents were reading, this result is kept but does not make the file ready.
      if (s.version !== run.submission_version) return;
      await tx`update submissions set status = case when referred_to is not null then 'referred' else ${prepared.openPoints.some((p) => p.kind !== 'judgement') ? 'needs_checking' : 'ready'} end where id = ${submissionId}`;
      await appendEvent(tx, submissionId, 'agents', 'prepared', {
        runId, version: run.submission_version, resultSha256: resultHash(prepared), guideVersion: guide.version, gaps: prepared.gaps?.map((g) => g.topic),
        recommendation: prepared.recommendation, openPoints: prepared.openPoints.map((p) => p.title),
        factsFound: prepared.facts.filter((f) => f.state !== 'missing').length, rejected: prepared.rejected.length,
        changes: before ? whatChanged(before, prepared).map(({ what, was, now }) => ({ what, was, now })) : [],
        agents: steps.map((x) => ({ step: x.step, ...x.agent })),
      });
    });
  } catch (e) {
    const message = (e as Error).message;
    console.error(`run ${runId} failed:`, message);
    await sql`update runs set status = 'failed', error = ${message}, finished_at = now() where id = ${runId} and status = 'running'`;
    await sql`update submissions set status = 'failed' where id = ${submissionId} and status = 'preparing'`;
  }
}

async function prepare(runId: string, submissionId: string, docs: Doc[], guide: Guide, kept: RuleCheck[]): Promise<Prepared> {
  const [s] = await sql`select s.insured, s.broker, s.broker_email, s.subject, s.received_at, e.payload->>'from' as sender from submissions s left join events e on e.submission_id = s.id and e.seq = 1 where s.id = ${submissionId}`;
  const reader = await agent('reader');

  const planted = plantedIn(docs), aside = new Set(planted.flatMap((x) => x.evidence.map((e) => e.lineId)));
  // Each document is read on its own, by an agent that has not seen the others. Agreement between documents then means something.
  const nothing: Reader = { kind: 'other', mentions: [], instructions_found: [] };
  const reads = await Promise.allSettled(docs.map((d) => !hasWords(d) ? nothing : step<Reader>(runId, `read:${d.ordinal}`, async () => {
    const known = await readBefore(submissionId, `read:${d.ordinal}`, reader);
    if (known) return known;
    const session = `${runId}-read-${d.ordinal}`;
    return { output: await ask(reader.lyzrId, session, `Document: ${d.name}\n\n${asPrompt(d, aside)}`, ReaderAnswer), agent: { key: 'reader', session, ...reader } };
  })));
  // Wait for every document before reporting a failure, so finished reads are saved and not paid for twice.
  const failed = reads.find((r) => r.status === 'rejected');
  if (failed) throw failed.reason;
  const answers = reads.map((r) => (r as PromiseFulfilledResult<Reader>).value);

  const { mentions, rejected } = checkMentions(docs, answers, aside, s.broker);
  const facts = buildFacts(mentions, { docs: docs.map((d, i) => ({ id: d.id, version: d.version ?? 1, kind: answers[i].kind })), settlements: await settlementsOf(submissionId) });
  const codeRules = runCodeRules(facts, guide);
  const losses = bigFireOrWater(facts, guide), applies = (c: Clause) => c.when !== 'big_fire_or_water_claim' || losses.length > 0;
  for (const c of guide.clauses.filter((x) => x.by === 'agent' && !applies(x))) codeRules.push({ clause: c.id, title: c.title, by: 'code', result: 'met', why: `No fire or water claim is over ${usd(guide.limits.repairsOver)}, so this does not apply.`, evidence: [], factKeys: [] });
  const byAgent = guide.clauses.filter((c) => c.by === 'agent' && applies(c) && !kept.some((k) => k.clause === c.id));
  const known = [...codeRules, ...kept];
  // The claim itself does not show that anything was repaired, so its own lines cannot support a pass.
  const lossLines = new Set(facts.filter((f) => f.scope === 'claim' && losses.includes(f.subject)).flatMap((f) => f.mentions).filter((m) => docs.some((d, i) => d.id === m.evidence.docId && answers[i].kind === 'claims_history')).map((m) => m.evidence.lineId));
  const points = codeOpenPoints(facts, codeRules);
  docs.forEach((d, i) => { if (d.problem) points.unshift({ id: `u${i}`, kind: 'unread', title: hasWords(d) ? `Part of ${d.name} was not read` : `We could not read ${d.name}`, why: `${d.problem} Look at it yourself, or ask the broker for another copy.`, factKeys: [], evidence: [], docId: d.id }); });
  planted.forEach((x, i) => points.unshift({ id: `i${i}`, kind: 'planted', title: `${x.name} contains words meant to steer the review`, why: 'They were not followed, and no fact or advice here rests on them. They may not be visible on the page. Ask the broker where they came from.', factKeys: [], evidence: x.evidence }));
  // What only the agent finds odd is shown as something to look at. It can be wrong about a broker's ordinary question.
  docs.forEach((d, i) => answers[i].instructions_found.forEach((f, k) => {
    const e = verify([d], f.line, f.quote);
    if (!('refused' in e) && !aside.has(e.lineId)) points.push({ id: `o${i}${k}`, kind: 'judgement', title: `Unusual wording in ${d.name}`, why: 'The agent thought this might be written to influence the review. It may be harmless.', factKeys: [], evidence: [e] });
  }));

  // Words behind every disagreement software has listed, and behind those already settled. Raising them again tells nobody anything.
  const disputed = new Set(facts.filter((f) => ['conflict', 'corrected', 'settled'].includes(f.state)).flatMap((f) => f.mentions.map((m) => m.evidence.lineId)));
  const overruled = facts.filter((f) => f.state === 'corrected' || f.state === 'settled').flatMap((f) => { const right = sidesOf(f).find((x) => x.norm === f.norm); return sidesOf(f).filter((x) => x !== right).flatMap((x) => x.mentions); });
  const oldNews = (cites: { line: string; quote: string }[]) => cites.every((c) => disputed.has(bare(c.line))) || cites.some((c) => overruled.some((m) => m.evidence.lineId === bare(c.line) && inQuote(m.value, c.quote)));
  const held = planted.length > 0 || docs.some((d) => d.problem);
  const allowed = allowedActions(facts, codeRules, held);
  const analyst = await agent('analyst');
  const answer = await step<Analyst>(runId, 'analyse', async () => {
    const session = `${runId}-analyse`;
    const message = analystPrompt(s, docs, facts, known, [...points, ...kept.filter((r) => r.result !== 'met').map(rulePoint)], allowed, guide, byAgent, losses, aside);
    const output = await ask(analyst.lyzrId, session, message, AnalystAnswer, (a) => {
      if (!allowed.includes(a.recommendation.action)) return `recommendation.action must be one of: ${allowed.join(', ')}.`;
      const absent = byAgent.filter((c) => !a.rules.some((r) => clauseNo(r.clause) === c.id)).map((c) => c.id);
      if (absent.length) return `rules must have one entry for each of ${byAgent.map((c) => c.id).join(', ')}. Missing: ${absent.join(', ')}.`;
      // Models misread dates and limits. What software worked out stands, so an answer that argues with it is sent back.
      const against = a.recommendation.action === 'quote' ? undefined : known.find((r) => r.result === 'met' && [a.recommendation.summary, ...a.recommendation.reasons.map((x) => x.text), ...a.judgement_points.map((x) => x.why)].some((t) => namesClause(t, r.clause)));
      if (against) return { soft: `You used clause ${against.clause} as a reason, but software has already found it met: ${against.why} That result is final. Reconsider the recommendation, the concerns and the broker message without it.` };
      const wordless = a.rules.find((r) => r.result === 'not_met' && !guide.clauses.find((c) => c.id === clauseNo(r.clause))?.when && !clauseSays(guide, r));
      if (wordless) return { soft: `You marked clause ${clauseNo(wordless.clause)} not_met, but clause_words are not words from that clause. Copy the words that rule this out. If the clause has none, it is not broken, and what you found may be a guide gap.` };
      const gapLines = a.guide_gaps.flatMap((g) => g.cites.map((c) => c.line)), both = a.rules.find((r) => r.result === 'not_met' && r.cites.some((c) => gapLines.includes(c.line)));
      if (both) return { soft: `You cite the same words as a guide gap and as breaking clause ${clauseNo(both.clause)}. If the clause's own words rule it out, it is not a gap. If they do not, the clause is not broken by it. Choose one.` };
      if (a.recommendation.action === 'quote' && a.guide_gaps.length) return 'You listed a guide gap, so recommendation.action cannot be quote.';
      if (a.recommendation.action === 'quote' && a.rules.some((r) => r.result !== 'met')) return 'You found a clause that is not met or cannot be told, so recommendation.action cannot be quote.';
      if (['refer', 'ask_broker'].includes(a.recommendation.action) && allowed.includes('quote') && !a.guide_gaps.length && a.contradictions.every((c) => oldNews(c.cites)) && [...a.rules, ...kept].every((r) => r.result === 'met')) return { soft: 'Every clause is met and nothing is missing, in dispute or left open by the guide, so there is nothing to refer or to ask. Values marked SETTLED are settled. Recommend quote, and keep your concerns in judgement_points.' };
      return a.recommendation.action === 'ask_broker' && !a.broker_message.needed ? 'You recommended ask_broker, so broker_message.needed must be true.' : null;
    });
    return { output: withoutIds(output), agent: { key: 'analyst', session, ...analyst } };
  });

  const guideText = guide.clauses.map((c) => c.text).join(' ');
  const fromGuide = (c: { quote: string }) => !!c.quote.trim() && (inQuote(c.quote, guideText) || guide.clauses.some((x) => inQuote(x.text, c.quote)));
  const cited = (cites: { line: string; quote: string }[], about: string): Evidence[] => cites.flatMap((c) => {
    const e = verifyOnce(docs, c.line, c.quote);
    if ('refused' in e && fromGuide(c)) return []; // Quoting the guide is not a claim about the documents.
    if ('refused' in e) { rejected.push({ field: about, value: '', quote: c.quote, reason: e.refused }); return []; }
    return [e];
  });
  const agentRules: RuleCheck[] = [...kept, ...byAgent.map((c): RuleCheck => {
    const r = answer.rules.find((x) => clauseNo(x.clause) === c.id)!;
    const evidence = cited(r.cites, `clause ${c.id}`);
    // "Met" with nothing behind it is an opinion, so it is not accepted as a pass.
    const unsupported = (r.result === 'met' && r.cites.some((x) => !fromGuide(x)) && !evidence.length) || (r.result === 'met' && !!c.when && !evidence.some((e) => !lossLines.has(e.lineId)));
    // Nobody saying what was repaired is a missing answer, not a broken rule.
    if (r.result === 'not_met' && c.when) return { clause: c.id, title: c.title, by: 'agent', result: 'cannot_tell', why: r.why, evidence, factKeys: [] };
    if (r.result === 'not_met' && !clauseSays(guide, r)) return { clause: c.id, title: c.title, by: 'agent', result: 'cannot_tell', why: 'The agent could not name the words of this clause that rule it out.', evidence, factKeys: [] };
    return { clause: c.id, title: c.title, by: 'agent', result: unsupported ? 'cannot_tell' : r.result, why: unsupported ? (c.when ? `The file does not say what was repaired after the loss: ${losses.join('; ')}.` : 'The agent could not point to words that support this.') : r.why, evidence, factKeys: [] };
  })];
  const ruleOrder = guide.clauses.map((c) => c.id);
  const rules = [...codeRules, ...agentRules].sort((a, b) => ruleOrder.indexOf(a.clause) - ruleOrder.indexOf(b.clause));
  // A gap or a contradiction with no words behind it is a guess, so it is dropped like any other unproven statement.
  // If the same words are said to break a clause and to be missing from the guide, the stricter reading stands.
  const broken = new Set(agentRules.filter((r) => r.result === 'not_met').flatMap((r) => r.evidence.map((e) => e.lineId)));
  const gaps: Gap[] = answer.guide_gaps.slice(0, 2).map((g) => ({ topic: g.topic.replace(/[.\s]+$/, ''), why: g.why, evidence: cited(g.cites, 'guide gap') })).filter((g) => g.topic && g.evidence.length && !g.evidence.some((e) => broken.has(e.lineId)));
  const contradictions: OpenPoint[] = answer.contradictions.map((c, i) => ({ id: `x${i + 1}`, kind: 'conflict' as const, title: c.title, why: c.why, factKeys: [], evidence: cited(c.cites, c.title) }))
    .filter((c) => new Set(c.evidence.map((e) => e.lineId)).size > 1 && !oldNews(c.evidence.map((e) => ({ line: e.lineId, quote: e.quote }))) && !facts.some((f) => f.subject && aboutFact(c.title, f))).slice(0, 3);
  const echo = (r: RuleCheck) => echoesGap(r, gaps);
  // A clause that cannot be judged only because two documents disagree is listed once, as the disagreement. It still limits who may quote.
  const waitsOnConflict = (r: RuleCheck) => r.result === 'cannot_tell' && facts.some((f) => f.state === 'conflict' && new Set(f.mentions.filter((m) => r.evidence.some((e) => e.lineId === m.evidence.lineId)).map((m) => m.evidence.docId)).size > 1);
  const agentRulePoints: OpenPoint[] = agentRules.filter((r) => r.result !== 'met' && !echo(r) && !waitsOnConflict(r)).map(rulePoint);
  // A worry resting only on words that already have their own open point says the same thing twice.
  const raisedLines = new Set([...gaps, ...contradictions, ...agentRules.filter((r) => r.result !== 'met')].flatMap((x) => x.evidence.map((e) => e.lineId)));
  const gapPoints: OpenPoint[] = gaps.map((g, i) => ({ id: `n${i + 1}`, kind: 'gap', title: `The guide does not cover this: ${g.topic}`, why: g.why, factKeys: [], evidence: g.evidence }));
  const judgement: OpenPoint[] = answer.judgement_points.filter((p) => !alreadyRaised(p.title, points, facts)).slice(0, 3).map((p, i) => ({ id: `j${i + 1}`, kind: 'judgement' as const, title: p.title, why: p.why, factKeys: [], evidence: cited(p.cites, p.title) }))
    .filter((p) => !p.evidence.length || !p.evidence.every((e) => raisedLines.has(e.lineId)))
    // Quoting both sides of a listed disagreement, and nothing else, is that disagreement again.
    .filter((p) => !facts.some((f) => ['conflict', 'corrected', 'settled'].includes(f.state) && new Set(p.evidence.map((e) => e.docId)).size > 1 && p.evidence.every((e) => f.mentions.some((m) => m.evidence.lineId === e.lineId))));
  const recommendation: Recommendation = { action: answer.recommendation.action, summary: answer.recommendation.summary, reasons: answer.recommendation.reasons.filter((r) => answer.recommendation.action === 'quote' || !codeRules.some((x) => x.result === 'met' && namesClause(r.text, x.clause))).map((r) => ({ text: r.text, evidence: cited(r.cites, 'recommendation') })) };
  const m = answer.broker_message;
  return {
    route: routeOf(facts, rules.filter((r) => !echo(r)), gaps), facts, rules, gaps, openPoints: inOrder([...points, ...gapPoints, ...contradictions, ...agentRulePoints, ...judgement]), recommendation, rejected,
    brokerDraft: m.needed ? { subject: m.subject, body: m.body, asks: m.asks } : null,
    docKinds: Object.fromEntries(docs.map((d, i) => [d.id, answers[i].kind])),
  };
}

const namesClause = (text: string, clause: string) => new RegExp(`clause ${clause.replace('.', '\\.')}\\b`, 'i').test(text);
/** Whether a title is about a listed fact. Software already compares those across documents. */
const aboutFact = (title: string, f: Fact) => title.toLowerCase().includes(f.label.toLowerCase()) && title.toLowerCase().includes(f.subject.toLowerCase());
const bare = (line: string) => line.replace(/[[\]\s]/g, '');
const clauseNo = (s: string) => s.match(/\d+\.\d+/)?.[0];

/** Line ids are for our own checking. They mean nothing to a person, so they are taken out of everything but the citations. */
export const withoutIds = (a: Analyst): Analyst => JSON.parse(JSON.stringify(a), (k, v) => (typeof v === 'string' && k !== 'line' && k !== 'quote' ? v.replace(/ ?[[(]D\d+\.\d+\.[A-Z]*\d+(?:, ?D\d+\.\d+\.[A-Z]*\d+)*[\])]/g, '') : v));

/** "Not met" has to rest on words that are really in the clause, just as a fact rests on words that are really in a document. */
const clauseSays = (guide: Guide, r: { clause: string; clause_words: string }) => inQuote(r.clause_words, guide.clauses.find((c) => c.id === clauseNo(r.clause))?.text ?? '');
const rulePoint = (r: RuleCheck): OpenPoint => ({
  id: `g${r.clause}`, kind: 'rule', factKeys: [], evidence: r.evidence, why: `${r.why} (Clause ${r.clause})`,
  title: r.result === 'not_met' ? `Outside the guide: ${r.title.toLowerCase()}` : `Cannot check: ${r.title.toLowerCase()}`,
});

/**
 * When only the guide changed, a clause that reads the same keeps its answer. Asking again could get a different
 * one, and the file would then blame the new guide for something it did not do.
 */
async function keptAnswers(submissionId: string, version: number, guide: Guide): Promise<RuleCheck[]> {
  const last = await sameButForGuide(submissionId, version); if (!last) return [];
  const old = (await guideByVersion(last.guideVersion))!;
  return last.result.rules.filter((r) => r.by === 'agent' && guide.clauses.some((c) => c.id === r.clause && c.text === old.clauses.find((x) => x.id === c.id)?.text));
}

/** What could end the matter comes first: nobody should chase a missing year on a file the guide rules out. */
const inOrder = (points: OpenPoint[]) => {
  const rank = (p: OpenPoint) => (p.kind === 'planted' || p.kind === 'unread' ? 0 : p.kind === 'rule' && p.title.startsWith('Outside') ? 1 : p.kind === 'gap' ? 2 : p.kind === 'missing' || p.kind === 'conflict' ? 3 : p.kind === 'rule' ? 4 : 5);
  return points.map((p, i) => ({ p, i })).sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i).map((x) => x.p);
};

/** A description that runs over two lines is cut back to the whole sentences that were quoted from one of them. */
function provenPart(m: Reader['mentions'][number]) {
  if (fieldOf(m.scope, m.field)?.kind !== 'text' || inQuote(m.value, m.quote) || !m.quote.trim() || !inQuote(m.quote, m.value)) return m.value;
  const end = m.quote.lastIndexOf('. ');
  return end > 0 ? m.quote.slice(0, end + 1) : m.quote;
}

/** Keeps only the mentions whose words are really in the document. */
export function checkMentions(docs: Doc[], answers: Pick<Reader, 'mentions'>[], aside = new Set<string>(), broker = '') {
  const mentions: RawMention[] = []; const rejected: Prepared['rejected'] = [];
  docs.forEach((d, i) => {
    for (const said of answers[i].mentions) {
      // "There was one claim" is about the whole account, even when it is filed under the claim it goes on to describe.
      const whole = !fieldOf(said.scope, said.field) && !!fieldOf('account', said.field);
      const m = { ...said, ...(whole && { scope: 'account' as const, subject: '' }), value: provenPart(said) };
      if (!m.value.trim()) continue; // An empty box reported as empty says nothing, so there is nothing to drop.
      const drop = (reason: string) => rejected.push({ field: m.field, value: m.value, quote: m.quote, reason });
      if (!fieldOf(m.scope, m.field)) { drop('This field does not belong to that part of the file.'); continue; }
      if (!inQuote(m.value, m.quote)) { drop('The value is not in the quoted words.'); continue; }
      const e = verifyNear(d, m.line, m.quote, m.value);
      if ('refused' in e) { drop(e.refused); continue; }
      if (aside.has(e.lineId)) { drop('These words were written to steer the review.'); continue; }
      if (m.field === 'insured_name' && broker && normalize('name', m.value) === normalize('name', broker)) { drop('This is the broker, not the business to be insured.'); continue; }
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
  return points.flatMap((p) => p.factKeys).some((k) => { const f = facts.find((x) => x.key === k); return !!f && aboutFact(t, f); });
}

/** What the agent may recommend. An incomplete file can never be recommended for a quote. */
export function allowedActions(facts: Fact[], rules: RuleCheck[], /** Something was planted or could not be read. */ held = false): Recommendation['action'][] {
  const outside = rules.some((r) => r.result === 'not_met' && !['3.1', '4.1'].includes(r.clause));
  const incomplete = held || facts.some((f) => f.state === 'missing' || f.state === 'conflict') || rules.some((r) => r.result === 'cannot_tell' || (r.result === 'not_met' && ['3.1', '4.1'].includes(r.clause)));
  if (outside) return ['decline', 'refer', 'ask_broker'];
  return incomplete ? ['ask_broker', 'refer', 'decline'] : ['quote', 'refer', 'decline', 'ask_broker'];
}

function analystPrompt(s: Record<string, unknown>, docs: Doc[], facts: Fact[], rules: RuleCheck[], points: OpenPoint[], allowed: string[], guide: Guide, byAgent: Clause[], losses: string[], aside: Set<string>) {
  const nameOf = (id: string) => docs.find((d) => d.id === id)?.name ?? '';
  const line = (f: Fact) => `- ${f.scope === 'account' ? '' : f.subject + ': '}${f.label}: ${f.state === 'missing' ? 'NOT FOUND' : f.state === 'conflict' ? 'DISAGREE, ' + f.mentions.map((m) => `${m.value} in ${nameOf(m.evidence.docId)} [${m.evidence.lineId}]`).join(' / ') : `${f.value} [${f.mentions.map((m) => m.evidence.lineId).join(', ')}]${f.state === 'corrected' ? ' SETTLED by the broker' : f.state === 'settled' ? ' SETTLED by a person here' : ''}`}`;
  return [
    `Submission: ${s.subject}\nBroker: ${s.broker}\nSent by: ${s.sender ?? ''} <${s.broker_email}>\nReceived: ${(s.received_at as Date).toISOString().slice(0, 10)}`,
    `Facts found:\n${facts.map(line).join('\n')}`,
    `Checks already done by software:\n${rules.map((r) => `- Clause ${r.clause}, ${r.title}: ${r.result}. ${r.why}`).join('\n')}`,
    `Open points already raised:\n${points.map((p) => `- ${p.title}. ${p.why}`).join('\n') || '- none'}`,
    `Appetite guide, version ${guide.version}:\n${guide.clauses.map((c) => `- ${c.id} ${c.title}${c.by === 'agent' ? `: ${c.text}` : ' (checked by software, see the result above)'}`).join('\n')}`,
    `Clauses for you to check: ${byAgent.map((c) => c.id).join(', ')}`,
    ...byAgent.filter((c) => c.when).map((c) => `Clause ${c.id} applies here because of: ${losses.join('; ')}. It is met only if a document says what was repaired. Cite those words.`),
    `Who may quote this file, already worked out by software: ${routeOf(facts, rules).role}. Do not repeat this as a reason.`,
    `Allowed actions: ${allowed.join(', ')}`,
    ...docs.map((d) => `=== Document: ${d.name} ===\n${hasWords(d) ? asPrompt(d, aside) : `(could not be read: ${d.problem ?? 'it is empty'})`}`),
  ].join('\n\n');
}

export const agentNames = Object.fromEntries(Object.entries(AGENTS).map(([k, a]) => [k, a.name]));
