/** Asking the broker, and what happens when the answer comes back. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seen } from './fake-lyzr';
import { prepareWorld } from './setup';

let world: Awaited<ReturnType<typeof prepareWorld>>; let runId: string;
const id = 'delmar';
const load = async () => ({ ...(await import('@/agents/pipeline')), ...(await import('@/domain/decide')), ...(await import('@/domain/broker')), ...(await import('@/domain/demo')), ...(await import('@/domain/changes')), ...(await import('@/db/queries')), ...(await import('@/db/events')) });
beforeAll(async () => {
  world = await prepareWorld('tarnfield_test_broker', 4812);
  const { startRun, executeRun } = await load();
  runId = await startRun(id); await executeRun(runId);
});
afterAll(() => world?.close());

const letter = { submissionId: id, version: 1, subject: 'Delmar Print Works', body: 'Hello Karen,\n\nPlease tell us the year the Toledo building was built.', promisesAccepted: false };

describe('asking the broker', () => {
  it('refuses the wrong person, an old screen, an empty letter and an unconfirmed promise', async () => {
    const { askBroker, getUser } = await load();
    const as = async (u: string, over = {}) => askBroker((await getUser(u))!, { ...letter, runId, ...over });
    await expect(as('daniel')).rejects.toThrow('Compliance');
    await expect(as('maya', { version: 0 })).rejects.toThrow('New information');
    await expect(as('maya', { runId: 'run_other' })).rejects.toThrow('prepared again');
    await expect(as('maya', { body: 'Hi' })).rejects.toThrow('Write a subject');
    await expect(as('maya', { body: `${letter.body} We will quote as soon as you reply.` })).rejects.toThrow('promise');
  });
  it('does not pay for the same reading twice', async () => {
    const { startRun } = await load();
    await expect(startRun(id)).rejects.toThrow('already prepared');
  });
  it('sends once, even when two people press send together', async () => {
    const { askBroker, getUser, getSubmission, lastAsk } = await load();
    const maya = (await getUser('maya'))!;
    const both = await Promise.allSettled([1, 2].map(() => askBroker(maya, { ...letter, runId })));
    expect(both.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect((await getSubmission(id))!.status).toBe('waiting_broker');
    expect(await lastAsk(id)).toMatchObject({ sender: 'maya', body: letter.body });
  });
});

describe('the reply', () => {
  it('makes a new version, so a decision on the old one is refused', async () => {
    const { receiveReply, sampleReply, decide, getUser, getSubmission, loadDocs } = await load();
    expect(await receiveReply(sampleReply(id)!)).toBe('filed');
    expect(await receiveReply(sampleReply(id)!)).toBe('already there');
    expect(await getSubmission(id)).toMatchObject({ version: 2, status: 'new' });
    expect((await loadDocs(id)).map((d) => d.name).slice(4)).toEqual(['Broker reply', 'Maumee Valley Roofing invoice.pdf']);
    await expect(decide((await getUser('ruth'))!, { submissionId: id, runId, version: 1, outcome: 'decline', reason: 'Decided on the old version.', reliedOn: ['account.business'] })).rejects.toThrow('New information');
  });
  it('reads only the new documents, and lets one person start the reading', async () => {
    const { startRun, executeRun, getSubmission } = await load();
    seen.length = 0;
    const run2 = await startRun(id);
    await expect(startRun(id)).rejects.toThrow('already reading');
    await executeRun(run2); runId = run2;
    expect([...seen].sort()).toEqual(['Broker reply', 'Maumee Valley Roofing invoice.pdf', 'analysis']);
    expect((await getSubmission(id))!.status).toBe('ready');
  });
  it('says exactly what changed', async () => {
    const { getRun, resultBefore, whatChanged } = await load();
    const now = (await getRun(runId))!.result!;
    expect(whatChanged((await resultBefore(id, 2))!, now).map((c) => `${c.what}: ${c.was} > ${c.now}`)).toEqual([
      'Toledo, year built: not found > 1974', 'Clause 3.1, year built is required: not met > met', 'Clause 3.2, older buildings: unclear > met',
    ]);
    expect(now.recommendation!.action).toBe('quote');
    expect(now.route).toEqual({ role: 'senior', because: ["$18.4m is above an underwriter's $10m."] });
  });
  it('keeps a late reply without reopening the decision', async () => {
    const { decide, getUser, getSubmission, receiveReply, eventsOf, firstBroken } = await load();
    await decide((await getUser('ruth'))!, { submissionId: id, runId, version: 2, outcome: 'quote', reason: 'Wanted class, one closed claim, roof repaired.', reliedOn: ['location.toledo.year_built'] });
    expect(await receiveReply({ submissionId: id, from: 'Karen', address: 'k@x.example', subject: 'One more thing', body: 'The client also has a small shed.', attachments: [] })).toBe('filed after the decision');
    expect(await getSubmission(id)).toMatchObject({ status: 'decided', version: 2 });
    const ev = await eventsOf(id);
    expect(ev.map((e) => e.type)).toEqual(['received', 'prepared', 'asked_broker', 'broker_replied', 'prepared', 'decision', 'broker_replied']);
    expect(ev[2].payload).toMatchObject({ edited: true, by: { id: 'maya' } });
    expect(firstBroken(ev)).toBeNull();
  });
});
