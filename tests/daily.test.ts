/** The working day: whose file it is, what comes next, and entries that reach the policy system once and only once. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prepareWorld } from './setup';
import type { User } from '@/domain/types';

let world: Awaited<ReturnType<typeof prepareWorld>>;
const load = async () => ({ ...(await import('@/agents/pipeline')), ...(await import('@/domain/decide')), ...(await import('@/domain/assign')), ...(await import('@/domain/queue')), ...(await import('@/domain/policy')), ...(await import('@/domain/policy-stand-in')), ...(await import('@/db/queries')) });
const user = async (u: string) => (await (await load()).getUser(u))!;
const prepare = async (id: string) => { const m = await load(); const r = await m.startRun(id); await m.executeRun(r); return r; };
const decide = async (who: string, id: string, x: object) => { const m = await load(), r = (await m.latestRun(id))!; return m.decide(await user(who), { submissionId: id, runId: r.id, version: r.submission_version, reason: 'A sentence that says why.', reliedOn: ['account.total_insured_value'], ...x } as never); };
const names = async (who: string, mine = true) => (await (await load()).openFiles(await user(who))).filter((f) => !mine || f.mine).map((f) => f.id);
beforeAll(async () => { world = await prepareWorld('tarnfield_test_daily', 4816); for (const id of ['tolland', 'lakefront', 'ridgeway-carrow', 'ridgeway-orchard']) await world.add(id); for (const id of ['tolland', 'lakefront']) await prepare(id); });
afterAll(() => world?.close());

describe('whose file it is', () => {
  it('gives each person the files they can move forward, oldest first', async () => {
    expect(await names('maya')).toEqual(['delmar', 'ridgeway-carrow', 'tolland', 'lakefront', 'ridgeway-orchard']);
    expect(await names('tom')).toEqual(['tolland', 'lakefront']); expect(await names('ruth')).toEqual([]); expect(await names('daniel')).toEqual([]);
    expect(await names('daniel', false)).toHaveLength(5);
  });
  it('moves a file off other lists once someone has it, and stops nobody from acting on it', async () => {
    const m = await load();
    await m.assign(await user('maya'), { submissionId: 'lakefront', to: await user('tom'), from: null });
    expect(await names('maya')).not.toContain('lakefront'); expect(await names('tom')).toContain('lakefront');
    expect((await m.nextFor(await user('tom'), 'tolland'))?.id).toBe('lakefront');
    expect((await m.eventsOf('lakefront')).at(-1)).toMatchObject({ type: 'assigned', actor: 'maya', payload: { from: null, to: 'tom' } });
  });
  it('refuses when a colleague was quicker, when compliance tries, and when the person could not decide it', async () => {
    const m = await load();
    await expect(m.assign(await user('ruth'), { submissionId: 'lakefront', to: await user('ruth'), from: null })).rejects.toThrow('tom took this file a moment ago');
    await expect(m.assign(await user('daniel'), { submissionId: 'lakefront', to: null, from: 'tom' })).rejects.toThrow('does not work on them');
    expect(m.mayNotHold({ role: 'underwriter' } as User, 'senior')).toContain('with the senior underwriter'); expect(m.mayNotHold({ role: 'chief' } as User, 'senior')).toBeNull();
  });
  it('clears the name when a file is referred, so the whole level sees it', async () => {
    const m = await load(); await decide('tom', 'lakefront', { outcome: 'refer' });
    expect(await m.getSubmission('lakefront')).toMatchObject({ owner: null, referred_to: 'senior' }); expect(await names('ruth')).toEqual(['lakefront']); expect(await names('tom')).toEqual(['tolland']);
  });
  it('links the same business from two brokers without merging them', async () => {
    const files = await (await load()).openFiles(await user('maya'));
    expect(files.find((f) => f.id === 'ridgeway-carrow')!.alsoFrom).toEqual(['Orchard Risk']); expect(files.find((f) => f.id === 'tolland')!.alsoFrom).toEqual([]);
  });
});

describe('the policy system', () => {
  const rows = async () => (await load()).allPolicies(); const entered = async (id: string) => (await (await load()).eventsOf(id)).filter((e) => e.type === 'entered');
  it('receives the decision with the facts filled in', async () => {
    const m = await load(); expect(await m.flushPolicy()).toEqual({ sent: 1, failed: 0 });
    const [p] = await rows(); expect(p.body).toMatchObject({ insured: 'Lakefront Self Storage', status: 'Referred' }); expect(p.body.lines).toContainEqual({ group: 'Account', label: 'Total insured value', value: '$8,600,000' });
    expect(await entered('lakefront')).toHaveLength(1); expect(await m.flushPolicy()).toEqual({ sent: 0, failed: 0 });
  });
  it('keeps a decision safe while it is down, then enters it once', async () => {
    const m = await load(); await m.setOffline(true);
    await decide('tom', 'tolland', { outcome: 'decline' }); expect((await m.getSubmission('tolland')).status).toBe('decided');
    expect(await m.flushPolicy()).toEqual({ sent: 0, failed: 1 }); expect(await m.flushPolicy()).toEqual({ sent: 0, failed: 0 }); // Not due again yet.
    expect(await m.policyStateOf('tolland')).toMatchObject({ ref: null, waiting: true, problem: 'The policy system is not answering.' }); expect(await m.waitingForPolicy()).toBe(1);
    await m.setOffline(false); const all = await Promise.all([1, 2, 3, 4, 5, 6].map(() => m.flushPolicy({ now: true })));
    expect(all.reduce((a, r) => a + r.sent, 0)).toBe(1); expect(await entered('tolland')).toHaveLength(1); expect(await rows()).toHaveLength(2);
  });
  it('sends again after stopping halfway, without a second policy or a second entry', async () => {
    const m = await load(); await world.sql`update policy_outbox set sent_at = null, next_try = now() where submission_id = 'lakefront'`;
    const before = (await rows()).find((r) => r.their_ref === 'lakefront')!; await m.flushPolicy(); const now = (await rows()).filter((r) => r.their_ref === 'lakefront');
    expect(now).toHaveLength(1); expect(now[0]).toMatchObject({ number: before.number, revision: before.revision });
  });
  it('never lets an older entry replace a newer one', async () => {
    const m = await load(); const [p] = (await rows()).filter((r) => r.their_ref === 'lakefront');
    await m.enter('lakefront', p.revision - 1, { ...p.body, status: 'Old news' }); expect((await rows()).find((r) => r.their_ref === 'lakefront')!.body.status).toBe('Referred');
  });
  it('is told when a decision is reopened', async () => {
    const m = await load(); await m.reopen(await user('tom'), { submissionId: 'tolland', reason: 'The client sold the foam line.' }); await m.flushPolicy();
    expect((await rows()).find((r) => r.their_ref === 'tolland')!.body.status).toBe('Open'); expect(await m.getSubmission('tolland')).toMatchObject({ owner: 'tom' });
  });
});
