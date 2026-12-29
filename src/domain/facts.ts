import { SCOPES, fieldOf, type Kind, type Scope } from './fields';
import { display, moneyStep, normalize } from './normalize';
import type { Evidence, Fact, FactState, Mention } from './types';

export type RawMention = { scope: Scope; subject: string; field: string; value: string; evidence: Evidence };

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const isAll = (s: string) => /^all\b/i.test(s.trim());
const place = (s: string) => s.split(',')[0].trim();

/**
 * A broker writes "water damage in 2024" and the insurer's report says 03/19/2024. That is one claim, not two.
 * The vague one joins the exact one only when exactly one claim fits the year, place and cause. Otherwise both stay, and a person looks.
 */
export function joinVagueClaims(raw: RawMention[]): RawMention[] {
  const parts = (s: string) => { const m = s.trim().match(/^(\d{4})(-\d{2})?\s+(.+)$/); return m && { year: m[1], month: m[2], city: slug(place(m[3])) }; };
  const claims = [...new Set(raw.filter((r) => r.scope === 'claim').map((r) => place(r.subject)))];
  const words = (c: string) => new Set(raw.filter((r) => r.scope === 'claim' && place(r.subject) === c && r.field === 'claim_cause').flatMap((r) => r.value.toLowerCase().match(/[a-z]{4,}/g) ?? []));
  const to = new Map<string, string>();
  for (const c of claims) {
    const v = parts(c);
    if (!v || v.month) continue;
    const said = words(c);
    const fits = claims.filter((x) => { const p = parts(x); if (!p?.month || p.year !== v.year || p.city !== v.city) return false; const w = words(x); return !said.size || !w.size || [...said].some((y) => w.has(y)); });
    if (fits.length === 1) to.set(c, fits[0]);
  }
  return raw.map((r) => (r.scope === 'claim' && to.has(place(r.subject)) ? { ...r, subject: to.get(place(r.subject))! } : r));
}

export type Side = { value: string; norm: string; mentions: Mention[] };

/** The different answers the documents give, in the order they were met. One side means they agree. */
export function sidesOf(f: Pick<Fact, 'scope' | 'field' | 'mentions'>): Side[] {
  const def = fieldOf(f.scope, f.field); const kind = def?.kind ?? 'text';
  const loose = kind === 'text' && !def?.exact;
  const step = (m: Mention) => (kind === 'money' ? moneyStep(m.value) : 1);
  // The most exact wording speaks for its side: "03/19/2024" over "March 2024", "$18,412,000" over "$18.4m".
  const exactFirst = [...f.mentions].sort((a, b) => step(a) - step(b) || b.norm.length - a.norm.length);
  const sides: Side[] = [];
  for (const m of exactFirst) {
    const fits = (s: Side) => loose || m.norm === s.norm || (kind === 'date' && s.norm.startsWith(m.norm)) || (kind === 'money' && Math.abs(+m.norm - +s.norm) <= step(m) / 2);
    const side = sides.find(fits);
    if (side) side.mentions.push(m); else sides.push({ value: m.value, norm: m.norm, mentions: [m] });
  }
  const first = (s: Side) => Math.min(...s.mentions.map((m) => f.mentions.indexOf(m)));
  return sides.sort((a, b) => first(a) - first(b));
}

export type Settlement = { key: string; norm: string; /** Version of the file it created. */ version: number };
export type About = { docs?: { id: string; version: number; kind: string }[]; settlements?: Settlement[] };

/** Groups what the documents say into facts. Whether documents agree is worked out here, never by a model. */
export function buildFacts(raw: RawMention[], about: About = {}): Fact[] {
  const groups = new Map<string, { scope: Scope; subject: string; field: string; mentions: Mention[] }>();
  const subjects = { location: new Map<string, string>(), claim: new Map<string, string>() };

  // "All three are sprinklered" is a statement about each building, so it is held against each one.
  const cities = [...new Map(raw.filter((r) => r.scope === 'location' && !isAll(r.subject) && slug(place(r.subject))).map((r) => [slug(place(r.subject)), place(r.subject)])).values()];
  const each = raw.flatMap((r) => (r.scope === 'location' && isAll(r.subject) ? (/_value$|_total$|address|area/.test(r.field) ? [] : cities.map((c) => ({ ...r, subject: c }))) : [r]));

  for (const r of joinVagueClaims(each)) {
    const def = fieldOf(r.scope, r.field);
    if (!def) continue;
    const norm = normalize(def.kind, r.value);
    if (norm === null) continue;
    const subject = r.scope === 'account' ? '' : place(r.subject);
    if (r.scope !== 'account') { if (!slug(subject)) continue; if (!subjects[r.scope].has(slug(subject))) subjects[r.scope].set(slug(subject), subject); }
    if (r.field === 'address' && slug(place(r.value)) === slug(subject)) continue; // The name of the city is not an address.
    const key = keyOf(r.scope, subject, r.field);
    const g = groups.get(key) ?? { scope: r.scope, subject, field: r.field, mentions: [] };
    if (!g.mentions.some((m) => m.evidence.lineId === r.evidence.lineId && m.norm === norm)) g.mentions.push({ value: r.value.trim(), norm, evidence: r.evidence });
    groups.set(key, g);
  }

  const facts: Fact[] = [];
  const add = (scope: Scope, subject: string) => {
    for (const [field, def] of Object.entries(SCOPES[scope])) {
      const key = keyOf(scope, subject, field);
      const g = groups.get(key);
      const required = 'required' in def && def.required;
      if (!g && !required) continue;
      const mentions = g?.mentions ?? [];
      const { state, side } = judge(key, sidesOf({ scope, field, mentions }), about);
      facts.push({ key, scope, subject, field, label: def.label, state, value: side ? display(def.kind as Kind, side.value) : null, norm: side?.norm ?? null, mentions });
    }
  };
  add('account', '');
  for (const s of subjects.location.values()) add('location', s);
  for (const s of subjects.claim.values()) add('claim', s);
  return facts;
}

export const keyOf = (scope: Scope, subject: string, field: string) => [scope, slug(subject), field].filter(Boolean).join('.');

function judge(key: string, sides: Side[], about: About): { state: FactState; side: Side | null } {
  if (!sides.length) return { state: 'missing', side: null };
  if (sides.length === 1) return { state: new Set(sides[0].mentions.map((m) => m.evidence.docId)).size > 1 ? 'agree' : 'single', side: sides[0] };
  const doc = (m: Mention) => about.docs?.find((d) => d.id === m.evidence.docId);
  const arrived = (m: Mention) => doc(m)?.version ?? 1;

  // A person's choice stands until a later document says something else. Then it is a question again.
  const chosen = about.settlements?.filter((s) => s.key === key).sort((a, b) => b.version - a.version)[0];
  if (chosen) {
    const side = sides.find((s) => s.mentions.some((m) => m.norm === chosen.norm));
    const disputed = sides.some((s) => s !== side && s.mentions.some((m) => arrived(m) > chosen.version));
    return side && !disputed ? { state: 'settled', side } : { state: 'conflict', side: null };
  }

  // The broker's later word settles it when it backs something already on file. A third answer is one more disagreement.
  const all = sides.flatMap((s) => s.mentions), last = Math.max(...all.map(arrived));
  const backed = sides.filter((s) => s.mentions.some((m) => arrived(m) === last));
  if (last > 1 && backed.length === 1 && backed[0].mentions.some((m) => arrived(m) < last)) {
    // Except on claims, where a broker cannot talk away what the insurer's own report says.
    const report = key.includes('claim') ? all.filter((m) => doc(m)?.kind === 'claims_history') : [];
    if (report.every((m) => backed[0].mentions.includes(m))) return { state: 'corrected', side: backed[0] };
  }
  return { state: 'conflict', side: null };
}

/** Settled value of a fact in comparable form, or null when missing or in dispute. */
export function settled(facts: Fact[], key: string): string | null {
  const f = facts.find((x) => x.key === key);
  if (!f || f.state === 'missing' || f.state === 'conflict') return null;
  return f.norm ?? f.mentions.reduce((a, b) => (b.norm.length > a.norm.length ? b : a)).norm;
}
export const settledNumber = (facts: Fact[], key: string) => { const v = settled(facts, key); return v === null ? null : Number(v); };
/** Every amount this could turn out to be: one when settled, several when documents disagree, none when missing. */
export function possible(facts: Fact[], key: string): number[] {
  const f = facts.find((x) => x.key === key);
  if (f?.state === 'conflict') return sidesOf(f).map((s) => Number(s.norm));
  const v = settledNumber(facts, key); return v === null ? [] : [v];
}
export const locationsOf = (facts: Fact[]) => [...new Set(facts.filter((f) => f.scope === 'location').map((f) => f.subject))];
export const claimsOf = (facts: Fact[]) => [...new Set(facts.filter((f) => f.scope === 'claim').map((f) => f.subject))];
