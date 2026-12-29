import { A_ROLE, tierFor } from './authority';
import { claimsOf, keyOf, locationsOf, possible, settled, settledNumber } from './facts';
import { FIRST_GUIDE, type Guide } from './guide';
import { longDate, usd } from './normalize';
import type { Evidence, Fact, OpenPoint, RuleCheck, RuleResult } from './types';

const DAY = 86_400_000;
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

/** Every rule that is arithmetic or a date is decided here, so the answer is the same every time.
 * When documents disagree, a rule is still answered if every value on file gives the same answer. */
export function runCodeRules(facts: Fact[], guide: Guide = FIRST_GUIDE): RuleCheck[] {
  const LIMITS = guide.limits;
  const get = (k: string) => facts.find((f) => f.key === k);
  const ev = (keys: string[]): Evidence[] => keys.flatMap((k) => get(k)?.mentions.slice(0, 2).map((m) => m.evidence) ?? []);
  const places = locationsOf(facts);
  const loc = (p: string, f: string) => keyOf('location', p, f);
  const out: RuleCheck[] = [];
  const rule = (clause: string, result: RuleResult, why: string, factKeys: string[]) =>
    out.push({ clause, title: guide.clauses.find((c) => c.id === clause)!.title, by: 'code', result, why, factKeys, evidence: ev(factKeys) });

  const under = (vs: number[], max: number): RuleResult => (!vs.length ? 'cannot_tell' : vs.every((v) => v <= max) ? 'met' : vs.every((v) => v > max) ? 'not_met' : 'cannot_tell');
  const either = (vs: number[]) => list(vs.map(usd));
  const tiv = possible(facts, 'account.total_insured_value');
  rule('2.1', under(tiv, LIMITS.totalMax),
    !tiv.length ? 'No total insured value was found.' : tiv.length > 1 ? (under(tiv, LIMITS.totalMax) === 'cannot_tell' ? `It depends which total is right: ${either(tiv)}.` : `The documents give ${either(tiv)}. The answer is the same for each, against a limit of ${usd(LIMITS.totalMax)}.`)
      : `The total is ${usd(tiv[0])} against a limit of ${usd(LIMITS.totalMax)}.`, ['account.total_insured_value']);

  const totals = places.map((p) => ({ p, v: possible(facts, loc(p, 'location_total')) }));
  const over = totals.filter((t) => under(t.v, LIMITS.locationMax) === 'not_met');
  const unknown = totals.filter((t) => !t.v.length);
  const torn = totals.filter((t) => t.v.length > 1 && under(t.v, LIMITS.locationMax) === 'cannot_tell');
  rule('2.2', over.length ? 'not_met' : unknown.length || torn.length || !places.length ? 'cannot_tell' : 'met',
    torn.length && !over.length ? `It depends which value is right for ${list(torn.map((t) => t.p))}.` : over.length ? `${list(over.map((t) => t.p))} ${over.length > 1 ? 'are' : 'is'} over ${usd(LIMITS.locationMax)}.`
      : !places.length ? 'No locations were found.' : unknown.length ? `No value was found for ${list(unknown.map((t) => t.p))}.`
      : `The largest is ${usd(Math.max(...totals.flatMap((t) => t.v)))}.`, places.map((p) => loc(p, 'location_total')));

  const noYear = places.filter((p) => settled(facts, loc(p, 'year_built')) === null);
  const yearKeys = places.map((p) => loc(p, 'year_built'));
  rule('3.1', !places.length ? 'cannot_tell' : noYear.length ? 'not_met' : 'met',
    !places.length ? 'No locations were found.' : noYear.length ? `The year built is not settled for ${list(noYear)}.` : 'The year built is given for every location.', yearKeys);

  const old = places.filter((p) => { const y = settledNumber(facts, loc(p, 'year_built')); return y !== null && y < LIMITS.oldBuilding; });
  rule('3.2', old.length || noYear.length || !places.length ? 'cannot_tell' : 'met',
    old.length ? `${list(old)} ${old.length > 1 ? 'were' : 'was'} built before ${LIMITS.oldBuilding}. We need the roof, wiring and plumbing dates.`
      : noYear.length ? `This depends on the year built for ${list(noYear)}.` : !places.length ? 'No locations were found.' : `No building is older than ${LIMITS.oldBuilding}.`, yearKeys);

  const big = totals.filter((t) => t.v.some((v) => v > LIMITS.sprinklersOver));
  const dry = big.filter((t) => t.v.every((v) => v > LIMITS.sprinklersOver) && settled(facts, loc(t.p, 'sprinklers')) === 'no');
  const unsure = big.filter((t) => !dry.includes(t) && settled(facts, loc(t.p, 'sprinklers')) !== 'yes');
  rule('3.3', dry.length ? 'not_met' : unsure.length || unknown.length || !places.length ? 'cannot_tell' : 'met',
    dry.length ? `${list(dry.map((t) => t.p))} is over ${usd(LIMITS.sprinklersOver)} and has no sprinklers.`
      : unsure.length ? `Sprinklers are not confirmed throughout at ${list(unsure.map((t) => t.p))}.`
      : unknown.length || !places.length ? 'This depends on the value of each location.'
      : big.length ? `Every location over ${usd(LIMITS.sprinklersOver)} has sprinklers.` : `No location is over ${usd(LIMITS.sprinklersOver)}.`,
    places.flatMap((p) => [loc(p, 'location_total'), loc(p, 'sprinklers')]).slice(0, 8));

  const start = settled(facts, 'account.start_date'), from = settled(facts, 'account.claims_history_from'), valued = settled(facts, 'account.claims_valued_at');
  const histKeys = ['account.claims_history_from', 'account.claims_valued_at', 'account.start_date'];
  if (!start || !from || !valued || [start, from, valued].some((d) => d.length < 10)) {
    rule('4.1', 'cannot_tell', !from && !valued ? 'No claims history was found. That is not the same as no claims.' : 'One of the dates needed is missing or in dispute.', histKeys);
  } else {
    const need = `${+start.slice(0, 4) - LIMITS.claimsYears}${start.slice(4)}`;
    const age = days(valued, start), short = from > need;
    rule('4.1', short || age > LIMITS.claimsMaxAgeDays ? 'not_met' : 'met',
      short ? `The history begins ${longDate(from)}. We need it from ${longDate(need)}.`
        : age > LIMITS.claimsMaxAgeDays ? `The report will be ${age} days old when cover starts. The limit is ${LIMITS.claimsMaxAgeDays}.`
        : `The history begins ${longDate(from)} and will be ${age} days old when cover starts.`, histKeys);
  }

  const claims = claimsOf(facts);
  const amounts = claims.map((c) => settledNumber(facts, keyOf('claim', c, 'claim_amount')));
  const stated = settledNumber(facts, 'account.claims_count');
  const count = Math.max(claims.length, stated ?? 0), sum = amounts.reduce<number>((a, b) => a + (b ?? 0), 0);
  const tooMany = count > LIMITS.claimsMaxCount || sum > LIMITS.claimsMaxTotal;
  const incomplete = !valued || amounts.includes(null) || (stated !== null && stated !== claims.length);
  rule('4.2', tooMany ? 'not_met' : incomplete ? 'cannot_tell' : 'met',
    tooMany || !incomplete ? (count ? `${count} claim${count > 1 ? 's' : ''}, ${usd(sum)} in total.` : 'No claims reported.')
      : stated !== null && stated !== claims.length ? `The broker states ${stated}, and details were found for ${claims.length}.` : 'The claims figures are not complete.',
    ['account.claims_count', ...claims.map((c) => keyOf('claim', c, 'claim_amount'))]);

  const gl = possible(facts, 'account.liability_limit');
  rule('5.1', under(gl, LIMITS.liabilityMax),
    !gl.length ? 'No liability limit was found.' : `${gl.map(usd).join(' or ')} was requested. We offer up to ${usd(LIMITS.liabilityMax)}.`, ['account.liability_limit']);

  const open = claims.filter((c) => /open|reopen/.test(settled(facts, keyOf('claim', c, 'claim_status')) ?? ''));
  const large = claims.filter((_, i) => (amounts[i] ?? 0) > LIMITS.referClaimOver);
  const unclear = claims.some((c, i) => amounts[i] === null || settled(facts, keyOf('claim', c, 'claim_status')) === null);
  rule('6.1', open.length || large.length ? 'not_met' : unclear || !valued ? 'cannot_tell' : 'met',
    open.length ? `A claim is still open: ${list(open)}.` : large.length ? `A claim is over ${usd(LIMITS.referClaimOver)}: ${list(large)}.`
      : unclear || !valued ? 'The status or amount of a claim is not settled.' : 'No claim is open or over the limit.',
    claims.flatMap((c) => [keyOf('claim', c, 'claim_status'), keyOf('claim', c, 'claim_amount')]));
  return out;
}

/** Claims that a "repairs after a loss" clause is about. An unknown cause or amount counts, because it might be. */
export const bigFireOrWater = (facts: Fact[], guide: Guide) => claimsOf(facts).filter((c) => {
  const cause = settled(facts, keyOf('claim', c, 'claim_cause')), amounts = possible(facts, keyOf('claim', c, 'claim_amount'));
  return (!cause || /fire|smoke|water|flood|leak|pipe|burst|sprinkler/.test(cause)) && (!amounts.length || amounts.some((a) => a > guide.limits.repairsOver));
});

/** Sums that should add up. */
export function sumProblems(facts: Fact[]): { title: string; why: string; factKeys: string[] }[] {
  const out: { title: string; why: string; factKeys: string[] }[] = [];
  const places = locationsOf(facts);
  const k = (p: string, f: string) => keyOf('location', p, f);
  for (const p of places) {
    const parts = ['building_value', 'contents_value', 'income_value'].map((f) => settledNumber(facts, k(p, f)));
    const total = settledNumber(facts, k(p, 'location_total'));
    if (total === null || parts.includes(null)) continue;
    const sum = (parts as number[]).reduce((a, b) => a + b, 0);
    if (sum !== total) out.push({ title: `${p}'s values do not add up`, why: `The parts come to ${usd(sum)}. The total given is ${usd(total)}.`, factKeys: [k(p, 'location_total'), k(p, 'building_value')] });
  }
  const totals = places.map((p) => settledNumber(facts, k(p, 'location_total')));
  const tiv = settledNumber(facts, 'account.total_insured_value');
  if (tiv !== null && totals.length && !totals.includes(null)) {
    const sum = (totals as number[]).reduce((a, b) => a + b, 0);
    if (sum !== tiv) out.push({ title: 'The locations do not add up to the total', why: `The locations come to ${usd(sum)}. The total given is ${usd(tiv)}, a difference of ${usd(Math.abs(tiv - sum))}.`, factKeys: ['account.total_insured_value', ...places.map((p) => k(p, 'location_total'))] });
  }
  return out;
}

/** What a disputed total comes down to: where the gap is, and whether it changes who may quote. */
function aboutTheTotal(facts: Fact[]): string {
  const vs = possible(facts, 'account.total_insured_value'), out: string[] = [];
  if (vs.length === 2) {
    const gap = Math.abs(vs[0] - vs[1]);
    const torn = locationsOf(facts).map((p) => ({ p, v: possible(facts, keyOf('location', p, 'location_total')) })).filter((x) => x.v.length === 2);
    if (torn.length && torn.reduce((a, x) => a + Math.abs(x.v[0] - x.v[1]), 0) === gap) out.push(`The whole ${usd(gap)} gap is at ${list(torn.map((x) => x.p))}.`);
  }
  const tiers = [...new Set(vs.map(tierFor))];
  out.push(tiers.length === 1 ? `Whichever is right, quoting it needs ${A_ROLE[tiers[0]]}.` : 'It also decides who may quote this file.');
  return out.join(' ');
}

const where = (f: Fact) => (f.scope === 'account' ? '' : ` for ${f.subject}`);

/** Open points that follow from the facts and rules alone. The agent may add judgement points after these. */
export function codeOpenPoints(facts: Fact[], rules: RuleCheck[]): OpenPoint[] {
  const points: Omit<OpenPoint, 'id'>[] = [];
  for (const f of facts) {
    if (f.state === 'missing') {
      const clause = f.field === 'year_built' ? ' Clause 3.1 asks for it before we quote.' : '';
      points.push({ kind: 'missing', title: `${f.label} not found${where(f)}`, why: `None of the documents give it.${clause}`, factKeys: [f.key], evidence: [] });
    }
    if (f.state === 'conflict') points.push({ kind: 'conflict', title: `The documents disagree on ${f.label.toLowerCase()}${where(f)}`, why: f.key === 'account.total_insured_value' ? aboutTheTotal(facts) : '', factKeys: [f.key], evidence: f.mentions.map((m) => m.evidence) });
  }
  for (const s of sumProblems(facts)) points.push({ kind: 'conflict', ...s, evidence: s.factKeys.flatMap((k) => facts.find((f) => f.key === k)?.mentions.slice(0, 1).map((m) => m.evidence) ?? []) });
  const covered = new Set(points.flatMap((p) => p.factKeys));
  for (const r of rules) {
    if (r.result === 'met') continue;
    // A rule that only fails because a listed fact is missing would say the same thing twice.
    if (r.factKeys.some((k) => covered.has(k))) continue;
    points.push({ kind: 'rule', title: r.result === 'not_met' ? `Outside the guide: ${r.title.toLowerCase()}` : r.result === 'not_covered' ? 'The guide does not cover this' : `Cannot check: ${r.title.toLowerCase()}`, why: `${r.why} (Clause ${r.clause})`, factKeys: r.factKeys, evidence: r.evidence });
  }
  return points.map((p, i) => ({ ...p, id: `c${i + 1}` }));
}
