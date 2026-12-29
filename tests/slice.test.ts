/** The whole slice against a real Postgres database and the stand-in for Lyzr. */
import type { Sql } from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { behave, seen } from './fake-lyzr';
import { prepareWorld } from './setup';

let world: Awaited<ReturnType<typeof prepareWorld>>; let sql: Sql; let runId: string;
const id = 'delmar';
const load = async () => ({ ...(await import('@/agents/pipeline')), ...(await import('@/domain/decide')), ...(await import('@/db/queries')), ...(await import('@/db/events')) });

beforeAll(async () => { world = await prepareWorld('tarnfield_test', 4811); sql = world.sql; });
afterAll(() => world?.close());

describe('from email to record', () => {
  it('takes the same email in only once', () => expect([world.first, world.again]).toEqual(['added', 'already there']));
  it('keeps finished steps when a run stops, and continues from there', async () => {
    const { startRun, executeRun, getRun, getSubmission } = await load();
    behave.failAnalysis = true; behave.malformedOnce = true;
    runId = await startRun(id); await executeRun(runId);
    expect((await getRun(runId))!.error).toContain('out of credits');
    expect((await getSubmission(id))!.status).toBe('failed');
    expect(seen.filter((x) => x !== 'analysis').length).toBeGreaterThanOrEqual(4);
    behave.failAnalysis = false; seen.length = 0;
    expect(await startRun(id)).toBe(runId); await executeRun(runId);
    expect(seen).toEqual(['analysis']);
    expect((await getSubmission(id))!.status).toBe('needs_checking');
  });
  it('shows Toledo as missing and drops the invented year', async () => {
    const p = (await (await load()).getRun(runId))!.result!;
    expect(p.facts.find((f) => f.key === 'location.toledo.year_built')).toMatchObject({ state: 'missing', value: null });
    expect(p.rejected).toContainEqual(expect.objectContaining({ field: 'year_built', value: '1974' }));
    expect(p.openPoints[0].title).toBe('Year built not found for Toledo');
    expect(p.facts.find((f) => f.key === 'account.total_insured_value')).toMatchObject({ state: 'agree', value: '$18,400,000' });
    expect(p.facts.filter((f) => f.state === 'conflict')).toEqual([]);
    expect(p.route.role).toBe('senior');
  });
  it('refuses what the rules do not allow, whatever the screen sent', async () => {
    const { decide, getUser } = await load();
    const d = { submissionId: id, runId, version: 1, outcome: 'quote' as const, reason: 'Good printer, one closed claim.', reliedOn: ['account.business'] };
    const as = async (u: string, over = {}) => decide((await getUser(u))!, { ...d, ...over });
    await expect(as('maya')).rejects.toThrow('Assistants prepare');
    await expect(as('tom')).rejects.toThrow("$18.4m is above an underwriter's $10m");
    await expect(as('tom', { outcome: 'refer', reason: 'ok' })).rejects.toThrow('Write a sentence');
    await expect(as('tom', { outcome: 'refer', reliedOn: ['made.up'] })).rejects.toThrow('at least one');
    await expect(as('tom', { outcome: 'refer', version: 0 })).rejects.toThrow('New information');
    await expect(as('tom', { outcome: 'refer', runId: 'run_other' })).rejects.toThrow('prepared again');
  });
  it('lets an underwriter refer, then only a senior decide, and only once', async () => {
    const { decide, getUser, getSubmission } = await load();
    const tom = (await getUser('tom'))!, ruth = (await getUser('ruth'))!;
    const d = { submissionId: id, runId, version: 1, outcome: 'refer' as const, reason: 'Above my authority, and Toledo has no year built.', reliedOn: ['location.toledo.year_built'], differ: 'weighed' as const };
    await decide(tom, d);
    expect(await getSubmission(id)).toMatchObject({ status: 'referred', referred_to: 'senior' });
    await expect(decide(tom, { ...d, outcome: 'decline' })).rejects.toThrow('has been referred');
    const both = await Promise.allSettled([1, 2].map(() => decide(ruth, { ...d, outcome: 'decline', reason: 'Broker could not confirm the Toledo building.' })));
    expect(both.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected']);
  });
  it('keeps a record that cannot be edited and shows tampering', async () => {
    const { eventsOf, firstBroken } = await load();
    const ev = await eventsOf(id);
    expect(ev.map((e) => e.type)).toEqual(['received', 'prepared', 'decision', 'decision']);
    expect(firstBroken(ev)).toBeNull();
    await expect(sql`update events set actor = 'x' where seq = 1`).rejects.toThrow('append-only');
    await expect(sql`delete from events`).rejects.toThrow('append-only');
    ev[2].payload = { ...ev[2].payload, reason: 'Something else' };
    expect(firstBroken(ev)).toBe(3);
  });
});
