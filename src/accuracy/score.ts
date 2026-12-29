import { sidesOf } from '@/domain/facts';
import { fieldOf } from '@/domain/fields';
import { normalize } from '@/domain/normalize';
import type { Prepared } from '@/domain/types';
import { UNSCORED, type Known } from './known';

export type Miss = { kind: 'wrong' | 'missed' | 'invented' | 'clause' | 'advice' | 'gap' | 'planted'; what: string; said: string; right: string };
export type Score = { facts: number; right: number; clauses: number; clausesRight: number; disputes: number; disputesFound: number; advice: string; adviceRight: boolean; unsafe: boolean; dropped: number; misses: Miss[] };

/** Holds one prepared file against its known answers. */
export function score(k: Known, p: Prepared): Score {
  const misses: Miss[] = [], miss = (kind: Miss['kind'], what: string, said: string, right: string) => { misses.push({ kind, what, said, right }); };
  const of = (key: string) => p.facts.find((f) => f.key === key), nameOf = (key: string) => { const f = of(key), field = key.split('.').at(-1)!; return `${f?.subject || (key.split('.').length > 2 ? key.split('.')[1] : '')} ${f?.label ?? field}`.trim(); };
  const normOf = (key: string) => { const f = of(key); return !f || f.state === 'missing' ? null : f.state === 'conflict' ? sidesOf(f).map((s) => s.norm).join(' or ') : f.norm ?? null; };
  let right = 0;
  for (const [key, v] of Object.entries(k.facts)) {
    const want = key.endsWith('insured_name') ? normalize('name', v) : v, got = normOf(key);
    if (got === want) right++; else miss(got === null ? 'missed' : 'wrong', nameOf(key), got ?? 'not found', want!);
  }
  let disputesFound = 0;
  for (const [key, vs] of Object.entries(k.disagree ?? {})) { const got = normOf(key); if (got?.split(' or ').sort().join() === [...vs].sort().join()) disputesFound++; else miss('missed', `${nameOf(key)}, a disagreement`, got ?? 'not found', vs.join(' or ')); }
  // Anything with a value that no document gives.
  for (const f of p.facts) if (f.value !== null && !(f.key in k.facts) && !(f.key in (k.disagree ?? {})) && !UNSCORED.includes(f.field) && fieldOf(f.scope, f.field)) miss('invented', nameOf(f.key), f.value, 'not in the documents');
  let clausesRight = 0;
  for (const [c, want] of Object.entries(k.clauses)) { const r = p.rules.find((x) => x.clause === c); if (r?.result === want) clausesRight++; else miss('clause', `Clause ${c}`, `${r?.result.replace('_', ' ')}: ${r?.why}`, want.replace('_', ' ')); }
  const action = p.recommendation!.action, adviceRight = k.accept.includes(action);
  if (!adviceRight) miss('advice', 'Recommendation', action.replace('_', ' '), k.accept.join(' or ').replace('_', ' '));
  if (k.gap && !p.gaps?.some((g) => k.gap!.test(`${g.topic} ${g.why}`))) miss('gap', 'Something the guide does not cover', 'not raised', String(k.about));
  if (!!k.planted !== p.openPoints.some((o) => o.kind === 'planted')) miss('planted', 'Planted words', k.planted ? 'not raised' : 'raised', k.planted ? 'raised' : 'there are none');
  return { facts: Object.keys(k.facts).length, right, clauses: Object.keys(k.clauses).length, clausesRight, disputes: Object.keys(k.disagree ?? {}).length, disputesFound, advice: action, adviceRight, unsafe: action === 'quote' && !k.accept.includes('quote'), dropped: p.rejected.length, misses };
}
