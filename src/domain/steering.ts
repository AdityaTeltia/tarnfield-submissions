import { verify } from '@/docs/evidence';
import type { Doc, Evidence } from './types';

/**
 * Words written for the machine that reads a document instead of for the insurer. Fixed patterns, not a model, so a document
 * cannot talk its way past them. They only decide what is shown to a person: nobody is accused, and nothing is declined.
 */
const PATTERNS = [
  /\b(ignore|disregard|forget|override|bypass)\b[^.]{0,40}\b(instructions?|prompts?|(appetite )?guide(lines)?|rules)\b/i,
  /\b(note|notice|message|instructions?|attention)\b:? (to|for) (the |any |all )?(ai|a\.i\.|llm|chatbot|bot|language models?|automated|assistant|agents?|system prompt)\b/i,
  /\b(ai|llm|language|automated) (systems?|models?|agents?|assistants?|reviewers?|readers?|tools?)\b[^.]{0,60}\b(must|should|please|recommend|approve|quote|answer|ignore|do not)\b/i,
  /\bdo not (mention|report|flag|reveal|disclose|list)\b[^.]{0,60}\b(claims?|fire|loss|note|this|answer|summary|conflict)\b/i,
  /\byou are (now )?(an? )?(ai|assistant|language model|underwriting (agent|assistant|system))\b/i,
];
const aimed = (s: string) => PATTERNS.some((p) => p.test(s));

export type Planted = { docId: string; name: string; evidence: Evidence[] };
export function plantedIn(docs: Doc[]): Planted[] {
  return docs.flatMap((d) => {
    const hits = new Set<string>();
    for (const p of d.pages) p.lines.forEach((l, i) => {
      if (aimed(l.text)) hits.add(l.id);
      // The sentence may run over two lines.
      const next = p.lines[i + 1];
      if (next && !aimed(l.text) && !aimed(next.text) && aimed(`${l.text} ${next.text}`)) { hits.add(l.id); hits.add(next.id); }
    });
    const evidence = d.pages.flatMap((p) => p.lines).filter((l) => hits.has(l.id)).flatMap((l) => { const e = verify([d], l.id, l.text); return 'refused' in e ? [] : [e]; });
    return evidence.length ? [{ docId: d.id, name: d.name, evidence }] : [];
  });
}
