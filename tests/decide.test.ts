/** Limits, disagreement, exceptions, reopening and the last guard in the database. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { followsAdvice, mayNotReopen, routeOf, tierFor } from '@/domain/authority';
import type { Fact } from '@/domain/types';
import { seen } from './fake-lyzr';
import { prepareWorld } from './setup';

let world: Awaited<ReturnType<typeof prepareWorld>>;
const load = async () => ({ ...(await import('@/agents/pipeline')), ...(await import('@/domain/decide')), ...(await import('@/domain/broker')), ...(await import('@/db/queries')), ...(await import('@/db/events')) });
const user = async (u: string) => (await (await load()).getUser(u))!;
const prepare = async (id: string) => { const { startRun, executeRun, getRun } = await load(); const run = await startRun(id); await executeRun(run); const r = (await getRun(run))!; expect(r.error).toBeNull(); return { runId: run, p: r.result! }; };
beforeAll(async () => { world = await prepareWorld('tarnfield_test_decide', 4814); for (const id of ['tolland', 'lakefront']) await world.add(id); });
afterAll(() => world?.close());

describe('limits', () => {
  it('allows a value exactly on a limit, and one dollar more goes up', () => {
    expect([10_000_000, 10_000_001, 50_000_000, 50_000_001].map(tierFor)).toEqual(['underwriter', 'senior', 'senior', 'chief']);
  });
  it('sends a file with no total to a senior', () => {
    expect(routeOf([{ key: 'account.total_insured_value', scope: 'account', subject: '', field: 'total_insured_value', label: 'Total insured value', state: 'missing', value: null, mentions: [] } as Fact], [])).toMatchObject({ role: 'senior' });
  });
});

describe('disagreeing', () => {
  it('knows a referral by someone who may not quote from a real difference', () => {
    expect(followsAdvice('quote', 'refer', false)).toBe(true); expect(followsAdvice('quote', 'refer', true)).toBe(false);
    expect(followsAdvice('refer', 'decline', true)).toBe(true); expect(followsAdvice('refer', 'decline', false)).toBe(false);
    expect(followsAdvice('decline', 'quote', true)).toBe(false); expect(followsAdvice('ask_broker', 'decline', true)).toBe(false);
  });
  it('needs a reason for the difference and a named exception, then records both', async () => {
    const { decide, eventsOf, lastReferral } = await load(); const r = await prepare('tolland');
    const d = { submissionId: 'tolland', runId: r.runId, version: 1, reason: 'Long family history with us, small foam store.', reliedOn: ['account.business'] };
    await expect(decide(await user('tom'), { ...d, outcome: 'refer' })).rejects.toThrow('see it differently');
    await decide(await user('tom'), { ...d, outcome: 'refer', differ: 'outside' });
    expect(await lastReferral('tolland')).toMatchObject({ name: 'tom', reason: d.reason, drove: ['Business: Makes upholstered sofas and chairs'] });
    await expect(decide(await user('ruth'), { ...d, outcome: 'quote' })).rejects.toThrow('see it differently');
    await expect(decide(await user('ruth'), { ...d, outcome: 'quote', differ: 'weighed' })).rejects.toThrow('exception to the guide');
    await decide(await user('ruth'), { ...d, outcome: 'quote', differ: 'weighed', exceptionsAccepted: true });
    expect((await eventsOf('tolland')).at(-1)!.payload).toMatchObject({ followed: false, differ: 'weighed', exceptions: ['Clause 1.2, business we do not want: not met'] });
  });
});

describe('reopening', () => {
  it('is for the person who decided or someone above them', () => {
    const u = (id: string, role: never) => ({ id, name: id, role, authorityUsd: 0 }); const by = { id: 'ruth', role: 'senior' as const };
    expect(['chief', 'senior', 'underwriter', 'assistant', 'compliance'].map((r) => !mayNotReopen(u('x', r as never), by))).toEqual([true, false, false, false, false]);
    expect(mayNotReopen(u('ruth', 'senior' as never), by)).toBeNull();
  });
  it('keeps the first decision, returns to the same level, and does not ask the agents again', async () => {
    const { reopen, decide, eventsOf, getSubmission, latestRun, firstBroken } = await load();
    await expect(reopen(await user('tom'), { submissionId: 'tolland', reason: 'I would like another look at this.' })).rejects.toThrow('senior to them');
    await expect(reopen(await user('ruth'), { submissionId: 'tolland', reason: 'oops' })).rejects.toThrow('Write a sentence');
    seen.length = 0;
    expect(await reopen(await user('ruth'), { submissionId: 'tolland', reason: 'I approved this on the wrong file.' })).toEqual({ mustRead: false });
    expect(await getSubmission('tolland')).toMatchObject({ status: 'referred', referred_to: 'senior', version: 1 });
    await expect(reopen(await user('ruth'), { submissionId: 'tolland', reason: 'I approved this on the wrong file.' })).rejects.toThrow('already open');
    const d = { submissionId: 'tolland', runId: (await latestRun('tolland'))!.id, version: 1, outcome: 'decline' as const, reason: 'Foam upholstery is outside clause 1.2.', reliedOn: ['g1.2'] };
    await expect(decide(await user('tom'), d)).rejects.toThrow('has been referred');
    await decide(await user('ruth'), d); expect(seen).toEqual([]);
    const ev = await eventsOf('tolland'); expect(ev.map((e) => e.type)).toEqual(['received', 'prepared', 'decision', 'decision', 'reopened', 'decision']); expect(firstBroken(ev)).toBeNull();
  });
  it('has the agents read what arrived after the decision', async () => {
    const { reopen, decide, receiveReply, getSubmission } = await load(); const r = await prepare('lakefront');
    await decide(await user('ruth'), { submissionId: 'lakefront', runId: r.runId, version: 1, outcome: 'decline', reason: 'Too many batteries charged indoors.', reliedOn: ['n1'] });
    await receiveReply({ submissionId: 'lakefront', from: 'W', address: 'w@x.example', subject: 'Batteries', body: 'Skoot Mobility moved out last week.', attachments: [] });
    expect(await reopen(await user('helen'), { submissionId: 'lakefront', reason: 'The tenant with the batteries has left.' })).toEqual({ mustRead: true });
    expect(await getSubmission('lakefront')).toMatchObject({ status: 'new', version: 2 });
    seen.length = 0; await prepare('lakefront'); expect(new Set(seen)).toEqual(new Set(['Broker reply', 'analysis']));
    expect((await getSubmission('lakefront'))!.status).toBe('referred');
  });
});

it('refuses a decision from an agent in the database itself', async () => {
  const { appendEvent } = await load();
  for (const actor of ['agents', 'maya', 'daniel']) await expect(world.sql.begin((tx) => appendEvent(tx, 'delmar', actor, 'decision', { outcome: 'quote' }))).rejects.toThrow('must come from an underwriter');
});
