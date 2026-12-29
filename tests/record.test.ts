/** What compliance can rely on: the file at any past moment, tampering that shows, and exports that stand on their own. */
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { prepareWorld } from './setup';

let world: Awaited<ReturnType<typeof prepareWorld>>; const id = 'delmar';
const load = async () => ({ ...(await import('@/agents/pipeline')), ...(await import('@/domain/decide')), ...(await import('@/domain/broker')), ...(await import('@/domain/demo')), ...(await import('@/domain/record')), ...(await import('@/db/queries')) });
beforeAll(async () => {
  world = await prepareWorld('tarnfield_test_record', 4815);
  const m = await load(), user = async (u: string) => (await m.getUser(u))!, prepare = async () => { const r = await m.startRun(id); await m.executeRun(r); return r; };
  const first = await prepare();                                                                                                                                      // 2
  await m.askBroker(await user('maya'), { submissionId: id, runId: first, version: 1, subject: 'Delmar', body: 'Hello Karen, please tell us the year the Toledo building was built.', promisesAccepted: false }); // 3
  await m.receiveReply(m.sampleReply(id)!); const second = await prepare();                                                                                           // 4, 5
  await m.decide(await user('ruth'), { submissionId: id, runId: second, version: 2, outcome: 'quote', reason: '=Wanted class, "one" closed claim.', reliedOn: ['location.toledo.year_built'] }); // 6
  await m.reopen(await user('helen'), { submissionId: id, reason: 'The roof invoice needs a second look.' });                                                          // 7
});
afterAll(() => world?.close());

it('shows only what was known at that moment', async () => {
  const { recordOf } = await load();
  const early = (await recordOf(id, 2))!, later = (await recordOf(id, 6))!, now = (await recordOf(id))!;
  const year = (r: typeof early) => r.result!.facts.find((f) => f.key === 'location.toledo.year_built')!.value;
  expect([year(early), year(later)]).toEqual([null, '1974']);
  expect([early.docs.length, later.docs.length]).toEqual([4, 6]);
  expect([early.decision, early.past, early.events.length]).toEqual([null, true, 2]);
  expect(later).toMatchObject({ decision: { outcome: 'quote' }, reopened: null, past: true });
  expect(now).toMatchObject({ past: false, total: 7, problems: [], reopened: { type: 'reopened' } });
  expect((await recordOf(id, 1))!.result).toBeNull(); expect((await recordOf(id, 999))!.past).toBe(false); expect(await recordOf('nobody')).toBeNull();
});
it('lists every decision, says which were reopened, and picks only finished files at random', async () => {
  const { listDecisions, inView, randomRecord } = await load(); const rows = await listDecisions();
  expect(rows).toHaveLength(1); expect(rows[0]).toMatchObject({ id, seq: 6, reopened: true, d: { followed: true } });
  expect(['all', 'against', 'quote', 'reopened'].map((v) => rows.filter((r) => inView(r, v as never)).length)).toEqual([1, 0, 1, 1]);
  expect(await randomRecord()).toBeNull();
});
it('exports a copy that someone else can check with nothing but SHA-256', async () => {
  const x = JSON.parse(JSON.stringify(await (await load()).exportOf(id)));
  const sort = (v: unknown): unknown => (Array.isArray(v) ? v.map(sort) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, y]) => [k, sort(y)])) : v);
  const sha = (v: unknown) => createHash('sha256').update(JSON.stringify(sort(v))).digest('hex');
  let prev = '';
  for (const { hash, ...e } of x.entries) { expect(e.prev).toBe(prev); expect(sha(e)).toBe(hash); prev = hash; }
  expect(sha(x.prepared.result)).toBe(x.entries.find((e: { type: string }) => e.type === 'decision').payload.resultSha256);
});
it('keeps formulas out of the spreadsheet file', async () => {
  const { csvCell } = await load();
  expect(csvCell('=1+1')).toBe('"\'=1+1"'); expect(csvCell('say "yes"')).toBe('"say ""yes"""'); expect(csvCell(null)).toBe('""');
});
it('notices when the facts, a document or an entry is changed behind its back', async () => {
  const { recordOf } = await load(); const { sql } = world;
  await sql`update runs set result = jsonb_set(result, '{recommendation,summary}', '"Changed later"') where submission_id = ${id} and submission_version = 2`;
  expect((await recordOf(id))!.problems).toEqual(['The facts behind entry 5 are not the ones that were recorded.', 'The facts behind entry 6 are not the ones that were recorded.']);
  await sql`update documents set bytes = 'x' where id = 'delmar-2'`;
  expect((await recordOf(id, 2))!.problems).toContain('Delmar application.pdf is not the document that was received.');
  await sql`alter table events disable trigger all`; await sql`update events set actor = 'tom' where seq = 6`; await sql`alter table events enable trigger all`;
  expect((await recordOf(id))!.problems[0]).toBe('Entry 6 does not match the ones around it.');
});
