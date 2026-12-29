import { possible } from './facts';
import { fieldOf } from './fields';
import { usdShort } from './normalize';
import type { Differ, Fact, Gap, Outcome, Prepared, Recommendation, Role, Route, RuleCheck, User } from './types';

/** From the client: an underwriter quotes up to $10m, a senior up to $50m, and the chief above that. */
export const QUOTE_LIMIT = { underwriter: 10_000_000, senior: 50_000_000 } as const;
export const RANK: Record<Role, number> = { assistant: 0, compliance: 0, underwriter: 1, senior: 2, chief: 3 };
export const ROLE_NAME: Record<Role, string> = { assistant: 'Underwriting assistant', underwriter: 'Underwriter', senior: 'Senior underwriter', chief: 'Chief Underwriting Officer', compliance: 'Compliance lead' };

export const A_ROLE: Record<Route['role'], string> = { underwriter: 'an underwriter', senior: 'a senior underwriter', chief: 'the Chief Underwriting Officer' };

/** The level that may quote an amount. */
export const tierFor = (tiv: number): Route['role'] => (tiv > QUOTE_LIMIT.senior ? 'chief' : tiv > QUOTE_LIMIT.underwriter ? 'senior' : 'underwriter');

/** Who may quote this file. Value sets the level; any exception to the guide, or anything it does not cover, needs at least a senior, whatever the size. */
export function routeOf(facts: Fact[], rules: RuleCheck[], gaps: Gap[] = []): Route {
  const because: string[] = [];
  let role: Route['role'] = 'underwriter';
  const raise = (to: Route['role'], why: string) => { because.push(why); if (RANK[to] > RANK[role]) role = to; };
  // While the total is in dispute, the larger figure counts.
  const all = possible(facts, 'account.total_insured_value'), tiv = Math.max(...all), said = all.length > 1 ? `The total could be ${usdShort(tiv)}, which` : usdShort(tiv);
  if (!all.length) raise('senior', 'The total insured value is not settled.');
  else if (tierFor(tiv) === 'chief') raise('chief', `${said} is above a senior underwriter's ${usdShort(QUOTE_LIMIT.senior)}.`);
  else if (tierFor(tiv) === 'senior') raise('senior', `${said} is above an underwriter's ${usdShort(QUOTE_LIMIT.underwriter)}.`);
  for (const r of rules) if (r.result !== 'met') raise('senior', `Quoting now would be an exception to clause ${r.clause}, ${r.title.toLowerCase()}.`);
  for (const g of gaps) raise('senior', `The guide does not cover this: ${g.topic}.`);
  const unsettled = facts.filter((f) => f.state === 'conflict' && fieldOf(f.scope, f.field)?.required).map((f) => (f.subject ? `${f.subject}, ${f.label.toLowerCase()}` : f.label.toLowerCase()));
  return { role, because, ...(unsettled.length ? { unsettled } : {}) };
}

/** "Cannot tell" about the very words the guide is silent on is the gap again, not a second exception. */
export const echoesGap = (r: RuleCheck, gaps: Gap[]) => {
  const lines = new Set(gaps.flatMap((g) => g.evidence.map((e) => e.lineId)));
  return r.by === 'agent' && r.result === 'cannot_tell' && r.evidence.length > 0 && r.evidence.every((e) => lines.has(e.lineId));
};

/** Everything a quote would let through that the guide does not. Whoever quotes has to accept these by name. */
export const exceptionsOf = (p: Pick<Prepared, 'rules' | 'gaps'>): string[] => [
  ...p.rules.filter((r) => r.result !== 'met' && !echoesGap(r, p.gaps ?? [])).map((r) => `Clause ${r.clause}, ${r.title.toLowerCase()}: ${r.result === 'not_met' ? 'not met' : 'could not be checked'}`),
  ...(p.gaps ?? []).map((g) => `Not covered by the guide: ${g.topic}`),
];

/**
 * Whether a decision goes the way the agents suggested. Referring a file you may not quote follows a suggestion to quote,
 * and once a file is with someone who may quote it, a suggestion to refer has done its job.
 */
export const followsAdvice = (advice: Recommendation['action'] | undefined, outcome: Outcome, mayQuote: boolean) =>
  !advice || advice === outcome || (advice === 'quote' && outcome === 'refer' && !mayQuote) || (advice === 'refer' && mayQuote);

export const DIFFER_TEXT: Record<Differ, string> = { missed: 'They missed something in the file', misread: 'They read something wrong', weighed: 'I weigh the same facts differently', outside: 'I know something that is not in the file' };

/** Why this person may not reopen a decided file, or null when they may. */
export function mayNotReopen(user: User, decidedBy: { id: string; role: Role }): string | null {
  if (user.id === decidedBy.id || (RANK[user.role] > 0 && RANK[user.role] > RANK[decidedBy.role])) return null;
  return 'Only the person who decided this, or someone senior to them, can reopen it.';
}

/** Why this person may not take this decision, or null when they may. The server and the screen use the same function. */
export function blocked(user: User, outcome: Outcome, p: Pick<Prepared, 'route'>, referredTo: 'senior' | 'chief' | null): string | null {
  if (user.role === 'assistant') return 'Assistants prepare files. An underwriter decides.';
  if (user.role === 'compliance') return 'Compliance reads every file but does not decide.';
  if (referredTo && RANK[user.role] < RANK[referredTo]) return `This file has been referred. The ${ROLE_NAME[referredTo].toLowerCase()} decides it.`;
  if (outcome === 'refer' && user.role === 'chief') return 'You hold the highest authority, so there is no one to refer this to.';
  if (outcome === 'quote' && RANK[user.role] < RANK[p.route.role]) return `${p.route.because[0]} Refer it to the ${ROLE_NAME[p.route.role].toLowerCase()}.`;
  if (outcome === 'quote' && p.route.unsettled?.length) return `The documents disagree on ${p.route.unsettled.length > 1 ? `${p.route.unsettled.length} things` : p.route.unsettled[0]}. Settle that before you quote.`;
  return null;
}

/** Where a referral goes: one step up, or straight to whoever can quote it. */
export const referTo = (user: User, route: Route): 'senior' | 'chief' => (user.role === 'senior' || route.role === 'chief' ? 'chief' : 'senior');
