import { SCOPES, fieldOf, type Kind, type Scope } from './fields';
import { display, normalize } from './normalize';
import type { Evidence, Fact, FactState, Mention } from './types';

export type RawMention = { scope: Scope; subject: string; field: string; value: string; evidence: Evidence };

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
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

/** Groups what the documents say into facts. Whether documents agree is worked out here, never by a model. */
export function buildFacts(raw: RawMention[]): Fact[] {
  const groups = new Map<string, { scope: Scope; subject: string; field: string; mentions: Mention[] }>();
  const subjects = { location: new Map<string, string>(), claim: new Map<string, string>() };

  for (const r of joinVagueClaims(raw)) {
    const def = fieldOf(r.scope, r.field);
    if (!def) continue;
    const norm = normalize(def.kind, r.value);
    if (norm === null) continue;
    const subject = r.scope === 'account' ? '' : place(r.subject);
    if (r.scope !== 'account') { if (!slug(subject)) continue; if (!subjects[r.scope].has(slug(subject))) subjects[r.scope].set(slug(subject), subject); }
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
      const { state, best } = compare(def.kind as Kind, 'exact' in def && !!def.exact, mentions);
      facts.push({ key, scope, subject, field, label: def.label, state, value: best ? display(def.kind as Kind, best.value) : null, mentions });
    }
  };
  add('account', '');
  for (const s of subjects.location.values()) add('location', s);
  for (const s of subjects.claim.values()) add('claim', s);
  return facts;
}

export const keyOf = (scope: Scope, subject: string, field: string) => [scope, slug(subject), field].filter(Boolean).join('.');

function compare(kind: Kind, exact: boolean, ms: Mention[]): { state: FactState; best: Mention | null } {
  if (!ms.length) return { state: 'missing', best: null };
  // The most specific wording wins: "03/19/2024" over "March 2024", the full business description over the short one.
  const best = ms.reduce((a, b) => (b.norm.length > a.norm.length ? b : a));
  const loose = kind === 'text' && !exact;
  const same = (a: string) => a === best.norm || (kind === 'date' && best.norm.startsWith(a)) || loose;
  if (!ms.every((m) => same(m.norm))) return { state: 'conflict', best: null };
  return { state: new Set(ms.map((m) => m.evidence.docId)).size > 1 ? 'agree' : 'single', best };
}

/** Settled value of a fact in comparable form, or null when missing or in dispute. */
export function settled(facts: Fact[], key: string): string | null {
  const f = facts.find((x) => x.key === key);
  if (!f || f.state === 'missing' || f.state === 'conflict') return null;
  return f.mentions.reduce((a, b) => (b.norm.length > a.norm.length ? b : a)).norm;
}
export const settledNumber = (facts: Fact[], key: string) => { const v = settled(facts, key); return v === null ? null : Number(v); };
export const locationsOf = (facts: Fact[]) => [...new Set(facts.filter((f) => f.scope === 'location').map((f) => f.subject))];
export const claimsOf = (facts: Fact[]) => [...new Set(facts.filter((f) => f.scope === 'claim').map((f) => f.subject))];
