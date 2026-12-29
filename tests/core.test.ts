import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { allowedActions, alreadyRaised, checkMentions, withoutIds } from '@/agents/pipeline';
import { canonical, firstBroken, type EventRow } from '@/db/events';
import { inQuote, verify, verifyNear, verifyOnce } from '@/docs/evidence';
import { readDocument, UnreadableFile } from '@/docs/read';
import { blocked, referTo, routeOf } from '@/domain/authority';
import { codeOpenPoints, runCodeRules, sumProblems } from '@/domain/checks';
import { buildFacts, sidesOf, type About, type RawMention } from '@/domain/facts';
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
  it('finds the line when the words are right and the number is wrong, but only if there is one such line', () => {
    const d = (texts: string[]): Doc => ({ id: 'x-1', ordinal: 1, name: 'a', format: 'email', pages: [{ n: 1, label: 'Email', lines: texts.map((text, i) => ({ id: `D1.1.${i + 1}`, text })) }] });
    expect(verifyOnce([d(['Hello', 'Commercial printing of labels'])], 'D1.1.1', 'Commercial printing')).toMatchObject({ lineId: 'D1.1.2' });
    expect(verifyOnce([d(['Hello', 'Commercial printing', 'Commercial printing'])], 'D1.1.1', 'Commercial printing')).toHaveProperty('refused');
    expect(verifyOnce([d(['Hello', 'Built 1974'])], 'D1.1.1', '1974')).toHaveProperty('refused');
    expect(verifyOnce([d(['Hello', 'Commercial printing'])], 'D1.1.1', 'Commercial baking')).toHaveProperty('refused');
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
  it('answers a limit when every disputed value gives the same answer, and only then', () => {
    const two = (a: string, b: string, clause: string) => result(full([m('account', '', 'total_insured_value', a, 'b')]).map((x) => (x.value === '$7,200,000' && x.field === 'total_insured_value' ? { ...x, value: b } : x)), clause);
    expect([two('$31.5m', '$33.9m', '2.1'), two('$90m', '$110m', '2.1'), two('$110m', '$120m', '2.1')]).toEqual(['met', 'cannot_tell', 'not_met']);
  });
});

describe('when documents disagree', () => {
  const tiv = (v: string, doc: string) => m('account', '', 'total_insured_value', v, doc);
  const get = (raw: RawMention[], about?: About, field = 'total_insured_value') => buildFacts(raw, about).find((x) => x.field === field)!;
  const docs = [{ id: 'a', version: 1, kind: 'application' }, { id: 'b', version: 1, kind: 'claims_history' }, { id: 'r', version: 2, kind: 'supplement' }, { id: 'z', version: 4, kind: 'supplement' }];
  it('does not call a rounded figure a disagreement', () => {
    expect(get([tiv('$18.4m', 'a'), tiv('$18,412,000', 'b')])).toMatchObject({ state: 'agree', value: '$18,412,000' });
    expect(get([tiv('$18.4m', 'a'), tiv('$18,460,000', 'b')]).state).toBe('conflict');
  });
  it('puts each value with the documents that give it', () => expect(sidesOf(get([tiv('$31.5m', 'a'), tiv('$33,900,000', 'b'), tiv('$31,500,000', 'c')])).map((s) => [s.value, s.mentions.map((x) => x.evidence.docId).sort()])).toEqual([['$31,500,000', ['a', 'c']], ['$33,900,000', ['b']]]));
  it('lets a later reply settle it only by backing a value already on file', () => {
    const was = [tiv('$31.5m', 'a'), tiv('$33.9m', 'b')];
    expect(get([...was, tiv('$33,900,000', 'r')], { docs })).toMatchObject({ state: 'corrected', value: '$33,900,000' });
    expect(get([...was, tiv('$35,000,000', 'r')], { docs }).state).toBe('conflict');
  });
  it('never lets a broker talk away what the claims report says', () => {
    const n = (v: string, d: string) => m('account', '', 'claims_count', v, d);
    expect(get([n('None', 'a'), n('1', 'b'), n('none', 'r')], { docs }, 'claims_count').state).toBe('conflict');
    expect(get([n('None', 'a'), n('1', 'b'), n('one', 'r')], { docs }, 'claims_count')).toMatchObject({ state: 'corrected', norm: '1' });
  });
  it('keeps a person’s choice until a later document disputes it', () => {
    const was = [tiv('$31.5m', 'a'), tiv('$33.9m', 'b')], settlements = [{ key: 'account.total_insured_value', norm: '33900000', version: 3 }];
    expect(get(was, { docs, settlements })).toMatchObject({ state: 'settled', value: '$33,900,000' });
    expect(get([...was, tiv('$33.9m', 'z')], { docs, settlements }).state).toBe('settled');
    expect(get([...was, tiv('$31.5m', 'z')], { docs, settlements }).state).toBe('conflict');
  });
  it('says where the gap is, and routes by the larger figure', () => {
    const f = buildFacts([tiv('$9.5m', 'a'), tiv('$11.9m', 'b'), m('location', 'Scranton', 'location_total', '$6.4m', 'a'), m('location', 'Scranton', 'location_total', '$8.8m', 'b')]);
    expect(codeOpenPoints(f, []).find((p) => p.title.includes('total insured value'))!.why).toBe('The whole $2,400,000 gap is at Scranton. It also decides who may quote this file.');
    expect(routeOf(f, []).because[0]).toContain('could be $11.9m');
  });
});

describe('what a real agent got wrong', () => {
  it('spots a promise to a broker, and leaves a plain request alone', () => {
    expect(promises('We can move forward, but we need two items.\n\nA statement from you is sufficient for us to quote. We are aiming to give your client options by the end of next week.')).toHaveLength(3);
    expect(promises('Hello Karen,\n\nWe need the year the Toledo building was built before we can quote. Please send the roof invoice too.')).toEqual([]);
  });
  it('spots wording that assumes there will be a policy', () => expect(promises('This helps us confirm the repair before we bind the policy.')).toHaveLength(1));
  it('keeps the proven sentence of a description that runs over two lines, and never a city as an address', () => {
    const quote = 'Makes sofas. Foam is cut on site. About 30 tonnes';
    const d: Doc = { id: 'x-1', ordinal: 1, name: 'a', format: 'email', pages: [{ n: 1, label: 'Email', lines: [{ id: 'D1.1.1', text: quote }, { id: 'D1.1.2', text: 'of foam is held.' }] }] };
    const r = checkMentions([d], [{ mentions: [{ scope: 'account', subject: '', field: 'business', value: `${quote} of foam is held.`, line: 'D1.1.1', quote }] }]);
    expect(r.mentions.map((x) => x.value)).toEqual(['Makes sofas. Foam is cut on site.']);
    expect(buildFacts([m('location', 'High Point', 'address', 'High Point, North Carolina')]).some((f) => f.field === 'address')).toBe(false);
  });
  it('takes our line ids out of anything a person reads, but not out of the citations', () => {
    const a = withoutIds({ broker_message: { body: 'Is it $31,500,000 [D2.1.6] or $33,900,000 (D3.1.E8)?' }, rules: [{ cites: [{ line: 'D2.1.6', quote: '[D2.1.6]' }] }] } as never);
    expect(a.broker_message.body).toBe('Is it $31,500,000 or $33,900,000?'); expect(a.rules[0].cites[0].line).toBe('D2.1.6');
  });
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
  it('lets nobody quote while documents disagree, not even the chief', () => {
    const route = routeOf(buildFacts([m('account', '', 'total_insured_value', '$5m', 'a'), m('account', '', 'total_insured_value', '$6m', 'b')]), []);
    expect(blocked(who('chief'), 'quote', { route }, null)).toContain('Settle that before you quote'); expect(blocked(who('chief'), 'decline', { route }, null)).toBeNull();
  });
  it('sends what the guide does not cover to a senior, however small', () => expect(blocked(who('underwriter'), 'quote', { route: routeOf(buildFacts([m('account', '', 'total_insured_value', '$1m')]), [], [{ topic: 'Battery charging', why: '', evidence: [] }]) }, null)).toContain('does not cover this: Battery charging'));
  it('keeps a referred file out of the hands of whoever referred it', () => expect(blocked(who('underwriter'), 'decline', p('$1m'), 'senior')).toContain('referred'));
  it('does not route to a tier that cannot tell the value', () => expect(blocked(who('underwriter'), 'quote', { route: routeOf([], []) }, null)).toContain('not settled'));
  it('never lets an assistant or compliance decide', () => { for (const o of ['quote', 'decline', 'refer'] as const) for (const r of ['assistant', 'compliance'] as const) expect(blocked(who(r), o, p('$1m'), null)).toBeTruthy(); });
});

describe('record', () => {
  it('hashes the same content the same way whatever the key order', () => expect(canonical({ b: 1, a: { d: 2, c: 3 } })).toBe(canonical({ a: { c: 3, d: 2 }, b: 1 })));
  it('notices an unknown entry', () => expect(firstBroken([{ submission_id: 's', seq: 1, at: new Date(0), actor: 'x', type: 't', payload: {}, prev_hash: '', hash: 'nope' } as EventRow])).toBe(1));
});
