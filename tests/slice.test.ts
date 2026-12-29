/** The whole slice against a real Postgres database and the stand-in for Lyzr. */
import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { behave, seen, serve } from './fake-lyzr';

process.env.LYZR_BASE_URL = 'http://localhost:4811';
process.env.LYZR_API_KEY = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://localhost:5433/tarnfield_test';

let server: Server; let sql: postgres.Sql; let runId: string;
const id = 'delmar';
const load = async () => ({ ...(await import('@/agents/pipeline')), ...(await import('@/domain/decide')), ...(await import('@/db/queries')), ...(await import('@/db/events')) });

beforeAll(async () => {
  const admin = postgres(process.env.DATABASE_URL!.replace(/\/[^/]+$/, '/postgres'), { onnotice: () => {} });
  await admin`drop database if exists tarnfield_test`; await admin`create database tarnfield_test`; await admin.end();
  server = await serve(4811);
  sql = (await import('@/db')).sql;
  await sql.unsafe(readFileSync('src/db/schema.sql', 'utf8'));
  for (const [u, role, a] of [['maya', 'assistant', 0], ['tom', 'underwriter', 10e6], ['ruth', 'senior', 50e6]] as const) await sql`insert into users values (${u}, ${u}, ${role}, ${a})`;
  const { versionOf } = await import('@/agents/definitions');
  for (const k of ['reader', 'analyst'] as const) await sql`insert into agents (key, lyzr_id, version, model) values (${k}, ${'fake-' + k}, ${versionOf(k)}, 'test/stand-in')`;
  const { receive } = await import('@/domain/receive');
  const m = JSON.parse(readFileSync('samples/delmar/email.json', 'utf8'));
  const mail = { ...m, id, receivedAt: new Date(m.receivedAt), attachments: m.attachments.map((f: string) => ({ name: f, bytes: readFileSync(`samples/delmar/${f}`) })) };
  expect(await receive(mail)).toBe('added');
  expect(await receive(mail)).toBe('already there');
});
afterAll(async () => { server?.close(); await sql?.end(); });

describe('from email to record', () => {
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
    const d = { submissionId: id, runId, version: 1, outcome: 'refer' as const, reason: 'Above my authority, and Toledo has no year built.', reliedOn: ['location.toledo.year_built'] };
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
