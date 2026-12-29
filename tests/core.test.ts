import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { allowedActions, alreadyRaised, checkMentions } from '@/agents/pipeline';
import { canonical, firstBroken, type EventRow } from '@/db/events';
import { inQuote, verify, verifyNear } from '@/docs/evidence';
import { readDocument, UnreadableFile } from '@/docs/read';
import { blocked, referTo, routeOf } from '@/domain/authority';
import { codeOpenPoints, runCodeRules, sumProblems } from '@/domain/checks';
import { buildFacts, type RawMention } from '@/domain/facts';
import { promises } from '@/domain/promises';
import type { Scope } from '@/domain/fields';
import { normalize, parseMoney } from '@/domain/normalize';
import type { Doc, User } from '@/domain/types';

const dir = new URL('../samples/delmar/', import.meta.url);
let docs: Doc[];
beforeAll(async () => {
  const doc = async (ordinal: number, name: string, format: Doc['format']): Promise<Doc> => ({ id: `d${ordinal}`, ordinal, name, format, pages: await readDocument(ordinal, format, readFileSync(new URL(encodeURI(name), dir))) });
  docs = await Promise.all([doc(2, 'Delmar application.pdf', 'pdf'), doc(3, 'Delmar schedule of values.xlsx', 'xlsx')]);
});

const m = (scope: Scope, subject: string, field: string, value: string, doc = 'a', line = value): RawMention => ({ scope, subject, field, value, evidence: { docId: doc, page: 1, lineId: `${doc}:${line}`, quote: value } });

describe('values', () => {
  it.each([['$18.4m', 18_400_000], ['18,400,000', 18_400_000], ['$1,000,000 each', 1_000_000], ['7.2 million', 7_200_000], ['$41,300', 41_300], ['$25k', 25_000]])('reads money %s', (s, n) => expect(parseMoney(s)).toBe(n));
  it('treats a blank answer as no answer', () => { for (const v of ['', 'TBD', 'N/A', 'unknown', '-']) expect(normalize('year', v)).toBeNull(); });
  it('tells zero claims from no answer', () => { expect(normalize('count', 'None')).toBe('0'); expect(normalize('count', 'TBA')).toBeNull(); });
  it('reads US dates and rejects impossible ones', () => { expect(normalize('date', '03/01/2027')).toBe('2027-03-01'); expect(normalize('date', '02/31/2027')).toBeNull(); });
});

describe('proof', () => {
  it('accepts words that are on the cited line and says where they are', () => {
    const line = docs[0].pages[0].lines.find((l) => l.text.includes('Akron'))!;
    const e = verify(docs, line.id, '2004');
    expect(e).toMatchObject({ docId: 'd2', page: 1 });
    expect('boxes' in e && e.boxes![0].w).toBeLessThan(0.06);
  });
  it('refuses invented words, wrong lines and values missing from the quote', () => {
    const toledo = docs[0].pages[0].lines.find((l) => l.text.includes('Toledo'))!;
    expect(verify(docs, toledo.id, '1974')).toHaveProperty('refused');
    expect(verify(docs, 'D9.1.1', 'Toledo')).toHaveProperty('refused');
    expect(inQuote('1974', 'Joisted masonry')).toBe(false);
  });
  it('drops an invented year built instead of showing it', () => {
    const toledo = docs[0].pages[0].lines.find((l) => l.text.includes('Toledo'))!;
    const r = checkMentions([docs[0]], [{ mentions: [{ scope: 'location', subject: 'Toledo', field: 'year_built', value: '1974', line: toledo.id, quote: '1974' }] }]);
    expect(r.mentions).toHaveLength(0); expect(r.rejected).toHaveLength(1);
  });
  it('reads a formula cell as its result', () => expect(docs[1].pages[0].lines.find((l) => l.cell === 'G8')?.text).toBe('18400000'));
  it('says so when a file is damaged', async () => { await expect(readDocument(1, 'pdf', new TextEncoder().encode('%PDF-nope'))).rejects.toThrow(UnreadableFile); });
});

describe('facts', () => {
  it('agrees across documents whatever the wording', () => {
    const f = buildFacts([m('account', '', 'total_insured_value', '$18.4m', 'a'), m('account', '', 'total_insured_value', '18400000', 'b')]).find((x) => x.field === 'total_insured_value')!;
    expect(f).toMatchObject({ state: 'agree', value: '$18,400,000' });
  });
  it('does not call one document two sources', () => expect(buildFacts([m('account', '', 'revenue', '$5m', 'a', '1'), m('account', '', 'revenue', '$5,000,000', 'a', '2')]).find((x) => x.field === 'revenue')!.state).toBe('single'));
  it('shows no value when documents disagree', () => expect(buildFacts([m('location', 'Dayton', 'year_built', '1988', 'a'), m('location', 'Dayton, OH', 'year_built', '1968', 'b')]).find((x) => x.field === 'year_built')!).toMatchObject({ state: 'conflict', value: null }));
  it('lists a required fact nobody gave', () => expect(buildFacts([m('location', 'Toledo', 'address', '845 Front Street')]).find((x) => x.field === 'year_built')!.state).toBe('missing'));
  it('treats March 2024 and 03/19/2024 as the same date', () => expect(buildFacts([m('claim', '2024-03 Toledo', 'claim_date', 'March 2024', 'a'), m('claim', '2024-03 Toledo', 'claim_date', '03/19/2024', 'b')]).find((x) => x.field === 'claim_date')!).toMatchObject({ state: 'agree', value: 'March 19, 2024' }));
});

describe('rules', () => {
  const full = (over: RawMention[] = []) => [
    m('account', '', 'insured_name', 'Delmar'), m('account', '', 'business', 'Printing'), m('account', '', 'start_date', '03/01/2027'), m('account', '', 'total_insured_value', '$7,200,000'), m('account', '', 'liability_limit', '$1,000,000'),
    m('account', '', 'claims_count', '0'), m('account', '', 'claims_history_from', '03/01/2022'), m('account', '', 'claims_valued_at', '12/14/2026'),
    m('location', 'Dayton', 'location_total', '$7,200,000'), m('location', 'Dayton', 'construction', 'Masonry'), m('location', 'Dayton', 'sprinklers', 'Yes'), ...over];
  const result = (raw: RawMention[], clause: string) => runCodeRules(buildFacts(raw)).find((r) => r.clause === clause)!.result;
  it('blocks a quote while the year built is missing', () => { const f = buildFacts(full()); expect(result(full(), '3.1')).toBe('not_met'); expect(allowedActions(f, runCodeRules(f))).not.toContain('quote'); });
  it('allows a quote when the file is complete', () => { const f = buildFacts(full([m('location', 'Dayton', 'year_built', '1988')])); expect(codeOpenPoints(f, runCodeRules(f))).toEqual([]); expect(allowedActions(f, runCodeRules(f))).toContain('quote'); });
  it('asks for repair dates on old buildings', () => expect(result(full([m('location', 'Dayton', 'year_built', '1969')]), '3.2')).toBe('cannot_tell'));
  it('does not treat a missing claims report as no claims', () => expect(result(full().filter((x) => !x.field.startsWith('claims_')), '4.1')).toBe('cannot_tell'));
  it('finds locations that do not add up to the total', () => expect(sumProblems(buildFacts([m('account', '', 'total_insured_value', '$9m'), m('location', 'Dayton', 'location_total', '$7m')]))[0].why).toContain('$2,000,000'));
});

describe('what a real agent got wrong', () => {
  it('spots a promise to a broker, and leaves a plain request alone', () => {
    expect(promises('We can move forward, but we need two items.\n\nA statement from you is sufficient for us to quote. We are aiming to give your client options by the end of next week.')).toHaveLength(3);
    expect(promises('Hello Karen,\n\nWe need the year the Toledo building was built before we can quote. Please send the roof invoice too.')).toEqual([]);
  });
  it('spots wording that assumes there will be a policy', () => expect(promises('This helps us confirm the repair before we bind the policy.')).toHaveLength(1));
  it('drops a point that repeats a missing fact', () => {
    const facts = buildFacts([m('location', 'Toledo', 'construction', 'Joisted masonry')]); const points = codeOpenPoints(facts, []);
    expect(alreadyRaised('Toledo year built missing', points, facts)).toBe(true);
    expect(alreadyRaised('Water damage repair needs confirmation', points, facts)).toBe(false);
  });
  it('joins a vaguely described claim to the exact one, but never guesses between two', () => {
    const exact = (when: string, cause: string) => m('claim', `${when} Toledo`, 'claim_cause', cause, 'b');
    const claims = (...r: RawMention[]) => new Set(buildFacts(r).filter((f) => f.scope === 'claim').map((f) => f.subject)).size;
    const vague = m('claim', '2024 Toledo', 'claim_cause', 'water damage', 'a');
    expect(claims(vague, exact('2024-03', 'Water damage, roof leak'))).toBe(1);
    expect(claims(vague, exact('2024-03', 'Water damage'), exact('2024-09', 'Water damage'))).toBe(3);
    expect(claims(vague, exact('2024-03', 'Fire'))).toBe(2);
  });
  it('accepts a quote that joins a label and its answer only when the answer is really there', () => {
    const d: Doc = { id: 'x-1', ordinal: 1, name: 'a', format: 'email', pages: [{ n: 1, label: 'Email', lines: [{ id: 'D1.1.1', text: 'Proposed start date' }, { id: 'D1.1.2', text: '03/01/2027' }] }] };
    expect(verifyNear(d, 'D1.1.1', 'Proposed start date\n03/01/2027', '03/01/2027')).toMatchObject({ lineId: 'D1.1.2' });
    expect(verifyNear(d, 'D1.1.1', 'Proposed start date\n04/01/2027', '04/01/2027')).toHaveProperty('refused');
  });
});

describe('authority', () => {
  const who = (role: User['role'], authorityUsd: number | null = 0): User => ({ id: role, name: role, role, authorityUsd });
  const p = (v: string, rules: Parameters<typeof routeOf>[1] = []) => ({ route: routeOf(buildFacts([m('account', '', 'total_insured_value', v)]), rules) });
  const may = (role: User['role'], v: string) => blocked(who(role), 'quote', p(v), null) === null;
  it('follows the client limits to the dollar', () => {
    expect([may('underwriter', '$10,000,000'), may('underwriter', '$10,000,001')]).toEqual([true, false]);
    expect([may('senior', '$50,000,000'), may('senior', '$50,000,001'), may('chief', '$50,000,001')]).toEqual([true, false, true]);
  });
  it('refers any exception to the guide, however small', () => {
    const rule = { clause: '3.1', title: 'Year built is required', by: 'code' as const, result: 'not_met' as const, why: '', evidence: [], factKeys: [] };
    expect(blocked(who('underwriter'), 'quote', p('$1m', [rule]), null)).toContain('exception');
    expect(blocked(who('senior'), 'quote', p('$1m', [rule]), null)).toBeNull();
  });
  it('sends a referral to someone who can act on it', () => { expect(referTo(who('underwriter'), p('$18.4m').route)).toBe('senior'); expect(referTo(who('underwriter'), p('$60m').route)).toBe('chief'); expect(referTo(who('senior'), p('$18.4m').route)).toBe('chief'); });
  it('keeps a referred file out of the hands of whoever referred it', () => expect(blocked(who('underwriter'), 'decline', p('$1m'), 'senior')).toContain('referred'));
  it('does not route to a tier that cannot tell the value', () => expect(blocked(who('underwriter'), 'quote', { route: routeOf([], []) }, null)).toContain('not settled'));
  it('never lets an assistant or compliance decide', () => { for (const o of ['quote', 'decline', 'refer'] as const) for (const r of ['assistant', 'compliance'] as const) expect(blocked(who(r), o, p('$1m'), null)).toBeTruthy(); });
});

describe('record', () => {
  it('hashes the same content the same way whatever the key order', () => expect(canonical({ b: 1, a: { d: 2, c: 3 } })).toBe(canonical({ a: { c: 3, d: 2 }, b: 1 })));
  it('notices an unknown entry', () => expect(firstBroken([{ submission_id: 's', seq: 1, at: new Date(0), actor: 'x', type: 't', payload: {}, prev_hash: '', hash: 'nope' } as EventRow])).toBe(1));
});
