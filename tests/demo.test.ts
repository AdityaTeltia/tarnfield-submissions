import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seen } from './fake-lyzr';
import { prepareWorld } from './setup';

let world: Awaited<ReturnType<typeof prepareWorld>>;
beforeAll(async () => { world = await prepareWorld('tarnfield_test_demo', 4818); process.env.DEMO = 'on'; process.env.SESSION_SECRET = 'test-secret'; });
beforeEach(() => { process.env.DEMO = 'on'; });
afterAll(() => world?.close());

const load = async () => ({ ...(await import('@/domain/demo-reset')), ...(await import('@/domain/decide')), ...(await import('@/domain/record')), ...(await import('@/domain/queue')), ...(await import('@/domain/guides')), ...(await import('@/domain/assign')), ...(await import('@/db/queries')), ...(await import('@/db/guides')), ...(await import('@/domain/policy')), ...(await import('@/domain/policy-stand-in')), ...(await import('@/domain/receive')) });
const user = async (id: string) => (await (await load()).getUser(id))!;
const quoteKessler = async () => {
  const m = await load(), run = (await m.latestRun('kessler'))!;
  await m.decide(await user('tom'), { submissionId: 'kessler', runId: run.id, version: 1, outcome: 'quote', reason: 'A clean shop.', reliedOn: ['account.total_insured_value'], differ: null, exceptionsAccepted: false });
};

describe('resetting the demo', () => {
  it('puts all ten samples back, prepared, without asking the agents anything', async () => {
    const m = await load(); seen.length = 0;
    expect(await m.resetDemo(null)).toBe(true); expect(seen).toEqual([]);
    const files = await m.openFiles(await user('tom')); expect(files).toHaveLength(10); expect(files.every((f) => f.facts.length > 0)).toBe(true);
    expect(files.filter((f) => f.status === 'ready').map((f) => f.id).sort()).toEqual(['kessler', 'orrin', 'ridgeway-carrow']);
    expect(files.find((f) => f.id === 'delmar')).toMatchObject({ why: expect.stringContaining('Year built not found for Toledo') });
  });
  it('gives the samples a recent date and keeps their order', async () => {
    const m = await load(), files = await m.openFiles(await user('tom')), age = files.map((f) => (Date.now() - f.receivedAt.getTime()) / 3_600_000);
    expect(Math.min(...age)).toBeCloseTo(3, 1); expect(Math.max(...age)).toBeLessThan(26); expect(files[0].id).toBe('orrin'); expect(files.filter((f) => f.late)).toHaveLength(1);
  });
  it('leaves records that check out, and says when the agents really read each file', async () => {
    const m = await load();
    for (const { id } of m.sampleMail()) { const r = (await m.recordOf(id!))!; expect(r.problems, id).toEqual([]); expect(r.events.map((e) => e.type)).toEqual(['received', 'prepared']); expect(Date.parse(r.events[1].payload.readOn as string)).toBeLessThan(Date.now()); }
  });
  it('says what would be lost, removes it, and does not lift the spending limit', async () => {
    const m = await load(); expect(m.touchedText(await m.touched())).toBe('');
    await world.sql`insert into agent_calls (day, calls) values (current_date, 7) on conflict (day) do update set calls = 7`;
    await quoteKessler(); await m.flushPolicy({ now: true }); await m.setOffline(true);
    await m.publishClause(await user('helen'), { base: (await m.guideInForce()).version, section: 1, title: 'Batteries', text: 'No storage of lithium-ion batteries.', answers: null });
    await m.receive({ id: 'new-1', from: 'A', address: 'a@b.example', broker: 'B', subject: 'Added', body: 'Hello', receivedAt: new Date(), attachments: [], addedBy: await user('maya') });
    expect(m.touchedText(await m.touched())).toBe('1 decision, 1 added submission and 1 change to the guide');
    await m.resetDemo(await user('tom'));
    expect(m.isTouched(await m.touched())).toBe(false); expect(await m.getSubmission('new-1')).toBeNull(); expect(await m.listDecisions()).toEqual([]); expect(await m.listGuides()).toHaveLength(1); expect(await m.allPolicies()).toEqual([]); expect(await m.isOffline()).toBe(false);
    expect((await world.sql`select calls from agent_calls`)[0].calls).toBe(7);
    expect((await world.sql`select by_user, lost from demo_resets order by at desc limit 1`)[0]).toMatchObject({ by_user: 'tom', lost: { decisions: 1, added: 1, clauses: 1 } });
  });
  it('still protects the record afterwards', async () => {
    await expect(world.sql`delete from events`).rejects.toThrow('append-only'); await expect(world.sql`update guides set version = 'x'`).rejects.toThrow('append-only');
  });
  it('lets work go on straight after it', async () => { const m = await load(); await quoteKessler(); expect((await m.recordOf('kessler'))!.problems).toEqual([]); });
  it('notices smaller work too, such as taking a file', async () => {
    const m = await load(); await m.resetDemo(null); await m.assign(await user('tom'), { submissionId: 'orrin', to: await user('tom'), from: null });
    expect(m.touchedText(await m.touched())).toBe('work on open files');
  });
  it('is refused where the demo is not switched on', async () => { const m = await load(); process.env.DEMO = ''; await expect(m.resetDemo(null)).rejects.toThrow('cannot be reset'); expect(await m.getSubmission('delmar')).not.toBeNull(); });
  it('does not let a run that was going on change a file it no longer belongs to', async () => {
    const m = await load(), { startRun, executeRun } = await import('@/agents/pipeline'); await m.resetDemo(null);
    await world.sql`update runs set status = 'failed' where submission_id = 'delmar'`; const old = await startRun('delmar'), going = executeRun(old); await m.resetDemo(null); await going;
    expect(await m.getSubmission('delmar')).toMatchObject({ status: 'needs_checking', version: 1 }); expect((await m.recordOf('delmar'))!.problems).toEqual([]);
  });
});

describe('someone arriving days later', () => {
  const age = (h: number) => world.sql`update demo_resets set at = at - ${`${h} hours`}::interval`;
  it('finds fresh dates if nobody has done anything', async () => {
    const m = await load(); await m.resetDemo(null); await age(200); await world.sql`update submissions set received_at = received_at - interval '200 hours'`;
    await m.freshen(); expect((await m.openFiles(await user('tom'))).filter((f) => f.late)).toHaveLength(1);
  });
  it('finds everything as it was left if someone has', async () => { const m = await load(); await quoteKessler(); await age(200); await m.freshen(); expect(await m.listDecisions()).toHaveLength(1); });
  it('changes nothing within the same half day', async () => { const m = await load(); await m.resetDemo(null); const [a] = await world.sql`select count(*)::int as n from demo_resets`; await m.freshen(); expect((await world.sql`select count(*)::int as n from demo_resets`)[0].n).toBe(a.n); });
});

describe('the test account', () => {
  const env = (email?: string, password?: string, node = 'production') => { for (const [k, v] of [['TEST_ACCOUNT_EMAIL', email], ['TEST_ACCOUNT_PASSWORD', password], ['NODE_ENV', node]] as const) if (v === undefined) delete process.env[k]; else (process.env as Record<string, string>)[k] = v; };
  it('opens with the right email and password only', async () => {
    const t = await import('@/domain/test-account'); env('panel@example.com', 'correct horse');
    expect(t.mayEnter(' Panel@Example.com ', 'correct horse')).toBe(true);
    for (const [e, p] of [['panel@example.com', 'Correct horse'], ['other@example.com', 'correct horse'], ['', '']]) expect(t.mayEnter(e, p)).toBe(false);
  });
  it('signs everyone out when the password changes, and refuses a made-up pass', async () => {
    const t = await import('@/domain/test-account'); env('panel@example.com', 'one'); const pass = t.passFor(t.account()!);
    expect(t.passHolds(pass)).toBe(true); expect(t.passHolds(`${pass}x`)).toBe(false); expect(t.passHolds(undefined)).toBe(false); env('panel@example.com', 'two'); expect(t.passHolds(pass)).toBe(false);
  });
  it('keeps everyone out of a public server that has none, and lets a developer in', async () => {
    const t = await import('@/domain/test-account'); env(undefined, undefined); expect(t.passHolds(undefined)).toBe(false); expect(t.mayEnter('', '')).toBe(false); env(undefined, undefined, 'development'); expect(t.passHolds(undefined)).toBe(true);
  });
});
