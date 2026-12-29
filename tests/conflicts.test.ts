/** Documents that disagree, business the guide rules out, and a question the guide does not answer. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asked, nagged, seen } from './fake-lyzr';
import { prepareWorld } from './setup';

let world: Awaited<ReturnType<typeof prepareWorld>>;
const load = async () => ({ ...(await import('@/agents/pipeline')), ...(await import('@/domain/decide')), ...(await import('@/domain/settle')), ...(await import('@/domain/guides')), ...(await import('@/domain/broker')), ...(await import('@/domain/demo')), ...(await import('@/domain/changes')), ...(await import('@/db/guides')), ...(await import('@/db/queries')), ...(await import('@/db/events')) });
const prepare = async (id: string) => { const { startRun, executeRun, getRun } = await load(); const run = await startRun(id); await executeRun(run); const r = (await getRun(run))!; expect(r.error).toBeNull(); return { runId: run, p: r.result!, guide: r.guide_version }; };
const user = async (u: string) => (await (await load()).getUser(u))!;
beforeAll(async () => { world = await prepareWorld('tarnfield_test_conflicts', 4813); for (const id of ['benning', 'tolland', 'lakefront']) await world.add(id); });
afterAll(() => world?.close());

describe('Benning: the documents disagree', () => {
  const id = 'benning'; let runId: string;
  it('finds the disagreements, including "all four storeys" against a six-storey hotel, and one only a reader would notice', async () => {
    const r = await prepare(id); runId = r.runId;
    expect(r.p.facts.filter((f) => f.state === 'conflict').map((f) => f.key)).toEqual(['account.total_insured_value', 'account.claims_count', 'location.harrisburg.storeys', 'location.scranton.location_total']);
    expect(r.p.openPoints.map((o) => o.title)).toContain('Pipe repairs at Allentown');
    expect(r.p.openPoints.map((o) => o.title)).not.toContain('The total differs');
    expect(r.p.openPoints.map((o) => o.title)).not.toContain('Height of the Harrisburg building');
    // Clause 1.1 waits on the storeys. That is listed once, as the disagreement, but it still needs a senior.
    expect(r.p.openPoints.map((o) => o.id)).not.toContain('g1.1'); expect(r.p.route.because.join(' ')).toContain('clause 1.1');
    // The stand-in calls the repair clause met, citing only the loss itself. That is not proof of a repair.
    expect(r.p.rules.find((x) => x.clause === '4.3')).toMatchObject({ result: 'cannot_tell', why: 'The file does not say what was repaired after the loss: 2025-01 Allentown.' });
    expect(r.p.openPoints[0].why).toBe('The whole $2,400,000 gap is at Scranton. Whichever is right, quoting it needs a senior underwriter.');
  });
  it('refuses a quote until it is settled, and a settlement that is not in the documents', async () => {
    const { decide, settle } = await load();
    const a = { submissionId: id, runId, version: 1, reason: 'The schedule is newer and explains the change.', picks: [{ key: 'account.total_insured_value', norm: '33900000' }] };
    await expect(decide(await user('ruth'), { submissionId: id, runId, version: 1, outcome: 'quote', reason: 'Good hotels, one claim.', reliedOn: ['account.business'] })).rejects.toThrow('3 things');
    await expect(settle(await user('daniel'), a)).rejects.toThrow('Compliance');
    await expect(settle(await user('maya'), { ...a, reason: 'ok' })).rejects.toThrow('how you know');
    await expect(settle(await user('maya'), { ...a, picks: [{ key: 'account.total_insured_value', norm: '34000000' }] })).rejects.toThrow('not one the documents give');
    await expect(settle(await user('maya'), { ...a, picks: [{ key: 'account.start_date', norm: '2027-03-01' }] })).rejects.toThrow('not one the documents give');
  });
  it('settles one thing once, keeps both values and reads nothing again', async () => {
    const { settle, eventsOf, getSubmission } = await load(); const maya = await user('maya');
    const a = { submissionId: id, runId, version: 1, reason: 'The schedule is newer and explains the change.', picks: [{ key: 'location.scranton.location_total', norm: '8800000' }] };
    const both = await Promise.allSettled([settle(maya, a), settle(maya, a)]);
    expect(both.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await getSubmission(id)).toMatchObject({ version: 2, status: 'new' });
    seen.length = 0; const r = await prepare(id); runId = r.runId;
    expect(seen).toEqual(['analysis']);
    const f = r.p.facts.find((x) => x.key === 'location.scranton.location_total')!;
    expect(f).toMatchObject({ state: 'settled', value: '$8,800,000' }); expect(f.mentions).toHaveLength(2);
    expect((await eventsOf(id)).find((e) => e.type === 'settled')!.payload).toMatchObject({ by: { id: 'maya' }, picks: [{ value: '$8,800,000', instead: ['$6,400,000'] }] });
  });
  it('lets the broker’s reply settle the rest', async () => {
    const { askBroker, receiveReply, sampleReply, resultBefore, whatChanged } = await load();
    await askBroker(await user('maya'), { submissionId: id, runId, version: 2, subject: 'Benning Hotels', body: 'Hello Luis,\n\nWhich total is right, and was there a claim?', promisesAccepted: false });
    expect(await receiveReply(sampleReply(id)!)).toBe('filed');
    const r = await prepare(id);
    expect(r.p.facts.filter((f) => f.state === 'corrected').map((f) => [f.key, f.value])).toEqual([['account.total_insured_value', '$33,900,000'], ['account.claims_count', '1'], ['location.harrisburg.storeys', '6']]);
    expect(r.p.facts.find((x) => x.key === 'location.scranton.location_total')!.state).toBe('settled');
    expect(r.p.rules.find((x) => x.clause === '4.3')!.result).toBe('met');
    expect(nagged).toHaveLength(1); expect(r.p.openPoints.map((o) => o.title)).toEqual([]);
    expect(r.p.route.unsettled).toBeUndefined(); expect(r.p.recommendation!.action).toBe('quote');
    expect(whatChanged((await resultBefore(id, 3))!, r.p).map((c) => `${c.what}: ${c.was} > ${c.now}`)).toEqual(expect.arrayContaining(['Total insured value: $31,500,000 or $33,900,000 > $33,900,000', 'Harrisburg, storeys: 4 or 6 > 6']));
  });
});

describe('Tolland: outside the guide', () => {
  it('puts the reason first and recommends a decline, which a person makes', async () => {
    const { decide, getSubmission } = await load(); const r = await prepare('tolland');
    expect(r.p.openPoints[0].title).toBe('Outside the guide: business we do not want');
    expect(r.p.rules.find((x) => x.clause === '4.3')).toMatchObject({ by: 'code', result: 'met' });
    expect(r.p.gaps).toEqual([]);
    expect(r.p.recommendation!.action).toBe('decline'); expect(r.p.brokerDraft).toBeNull();
    expect((await getSubmission('tolland'))!.status).toBe('needs_checking');
    const d = { submissionId: 'tolland', runId: r.runId, version: 1, reason: 'We do not write foam upholstery.', reliedOn: [r.p.openPoints[0].id] };
    await expect(decide(await user('tom'), { ...d, outcome: 'quote' })).rejects.toThrow('exception to clause 1.2');
    await decide(await user('tom'), { ...d, outcome: 'decline' });
    expect((await getSubmission('tolland'))!.status).toBe('decided');
  });
});

describe('Lakefront: the guide is silent', () => {
  const id = 'lakefront'; let runId: string;
  it('says so with proof, drops the gap it made up, and sends it to a senior', async () => {
    const { blocked } = await import('@/domain/authority'); const r = await prepare(id); runId = r.runId;
    expect(r.p.gaps!.map((g) => g.topic)).toEqual(['Charging of scooter batteries']);
    expect(r.p.rejected).toContainEqual(expect.objectContaining({ field: 'guide gap', quote: 'forty boats' }));
    expect(r.p.openPoints.map((o) => o.title)).toEqual(['The guide does not cover this: Charging of scooter batteries']);
    expect(r.p.rules.find((x) => x.clause === '1.2')!.result).toBe('cannot_tell');
    expect(r.p.route.role).toBe('senior'); expect(blocked(await user('tom'), 'quote', r.p, null)).toContain('does not cover');
    expect((await (await load()).openGaps()).map((g) => g.insured)).toEqual(['Lakefront Self Storage']);
  });
  const clause = { base: '2026.4', section: 1, title: 'Battery charging', text: 'We accept battery charging only in a separate fire-rated room.', answers: { submissionId: id, insured: 'Lakefront Self Storage', topic: 'Charging of scooter batteries' } };
  it('lets only the chief change the guide, once at a time, and never edits an old version', async () => {
    const { publishClause, guideByVersion, guideInForce, openGaps } = await load(); const helen = await user('helen');
    await expect(publishClause(await user('ruth'), clause)).rejects.toThrow('Only the Chief');
    const both = await Promise.allSettled([publishClause(helen, clause), publishClause(helen, clause)]);
    expect(both.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected']);
    const now = await guideInForce(); expect(now.clauses.slice(0, 5).map((x) => x.id)).toEqual(['1.1', '1.2', '1.3', '1.4', '2.1']);
    expect((await guideByVersion('2026.4'))!.clauses.some((x) => x.id === '1.4')).toBe(false);
    await expect(world.sql`update guides set body = '{}'`).rejects.toThrow('append-only');
    expect(await openGaps()).toEqual([]);
  });
  it('stops a decision under the old guide, then checks the file against the new one', async () => {
    const { decide, applyGuide, resultBefore, whatChanged, eventsOf, firstBroken, guideInForce } = await load(); const ruth = await user('ruth');
    const d = { submissionId: id, runId, version: 1, outcome: 'decline' as const, reason: 'Too many batteries charged indoors.', reliedOn: ['account.business'] };
    await expect(decide(ruth, d)).rejects.toThrow('guide changed');
    await applyGuide(ruth, { submissionId: id, version: 1 });
    seen.length = 0; asked.length = 0; const r = await prepare(id);
    // Only the new clause goes to the agent. The others keep the answers they had.
    expect(asked).toEqual([['1.4']]); expect(r.p.rules.filter((x) => x.by === 'agent').map((x) => x.clause)).toEqual(['1.1', '1.2', '1.3', '1.4']);
    expect(seen).toEqual(['analysis']); expect(r.guide).toBe((await guideInForce()).version); expect(r.p.gaps).toEqual([]);
    await expect(applyGuide(ruth, { submissionId: id, version: 2 })).rejects.toThrow('already checked');
    expect(whatChanged((await resultBefore(id, 2))!, r.p).map((c) => `${c.what}: ${c.was} > ${c.now}`)).toEqual(['Clause 1.4, battery charging: not in the guide > not met']);
    await decide(ruth, { ...d, runId: r.runId, version: 2 });
    const ev = await eventsOf(id); expect(ev.map((e) => e.type)).toEqual(['received', 'prepared', 'guide_applied', 'prepared', 'decision']);
    expect((ev.at(-1)!.payload.guideClauses as { id: string }[]).some((x) => x.id === '1.4')).toBe(true); expect(firstBroken(ev)).toBeNull();
  });
});
