import { sidesOf } from './facts';
import { fieldOf } from './fields';
import { display } from './normalize';
import type { Change, Fact, Prepared } from './types';

const say = (f: Fact | undefined) => (!f || f.state === 'missing' ? 'not found' : f.state === 'conflict' ? sidesOf(f).map((x) => display(fieldOf(f.scope, f.field)!.kind, x.value)).join(' or ') : f.value!);
const settledAs = (f: Fact | undefined) => (f?.norm ? f.norm : f && f.value !== null ? [...f.mentions].sort((a, b) => b.norm.length - a.norm.length)[0]?.norm : f?.state ?? 'missing');

/** What new information did to a file. Worked out by comparing the two versions, not by asking a model. */
export function whatChanged(before: Prepared, after: Prepared): Change[] {
  const out: Change[] = [];
  for (const f of after.facts) {
    const was = before.facts.find((x) => x.key === f.key);
    if (settledAs(was) === settledAs(f)) continue;
    out.push({ what: [f.subject, f.subject ? f.label.toLowerCase() : f.label].filter(Boolean).join(', '), was: say(was), now: say(f), good: f.value !== null, evidence: f.mentions.map((m) => m.evidence) });
  }
  const WORD = { met: 'met', not_met: 'not met', cannot_tell: 'unclear', not_covered: 'not covered' } as const;
  for (const r of after.rules) {
    const was = before.rules.find((x) => x.clause === r.clause);
    if (was?.result !== r.result) out.push({ what: `Clause ${r.clause}, ${r.title.toLowerCase()}`, was: was ? WORD[was.result] : 'not in the guide', now: WORD[r.result], good: r.result === 'met', evidence: r.evidence });
  }
  return out;
}
