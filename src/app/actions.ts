'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { z } from 'zod';
import { executeRun, startRun } from '@/agents/pipeline';
import { getSubmission, getUser } from '@/db/queries';
import { askBroker, mayNotWrite, receiveReply } from '@/domain/broker';
import { sampleReply } from '@/domain/demo';
import { applyGuide, publishClause } from '@/domain/guides';
import { workByHand } from '@/domain/by-hand';
import { assign } from '@/domain/assign';
import { flushPolicy } from '@/domain/policy';
import { setOffline } from '@/domain/policy-stand-in';
import { randomRecord } from '@/domain/record';
import { settle } from '@/domain/settle';
import { decide, Refused, reopen } from '@/domain/decide';
import { isTouched, resetDemo, touched, touchedText, freshen } from '@/domain/demo-reset';
import { mayEnter } from '@/domain/test-account';
import { currentUser, isIn, leave, letIn, requireUser, takeSeat } from './session';

export async function enterAction(_: { error: string; email: string }, form: FormData): Promise<{ error: string; email: string }> {
  const email = String(form.get('email') ?? '').slice(0, 200);
  if (!mayEnter(email, String(form.get('password') ?? '').slice(0, 200))) {
    await new Promise((ok) => setTimeout(ok, 600)); // Makes guessing slow.
    return { error: 'That email and password do not match the test account.', email };
  }
  await letIn(); await freshen();
  redirect('/sign-in');
}

export async function chooseSeat(form: FormData) {
  if (!(await isIn())) redirect('/sign-in');
  const user = await getUser(String(form.get('user')));
  if (!user) redirect('/sign-in');
  await freshen(); await takeSeat(user.id);
  redirect(user.role === 'compliance' ? '/records' : '/');
}
export async function leaveSeat() { await leave(false); redirect('/sign-in'); }
export async function signOut() { await leave(true); redirect('/sign-in'); }

/** Demonstration only. `seen` is what the person was told they would lose, so work done meanwhile is not removed behind their back. */
export async function resetAction(seen: string): Promise<{ error: string } | { ok: true }> {
  if (!(await isIn())) return { error: 'Sign in first.' };
  try {
    const now = await touched();
    if (touchedText(now) !== seen) { revalidatePath('/sign-in'); return { error: isTouched(now) ? `Someone has worked here since you opened this. It would now remove ${touchedText(now)}. Reset again if that is all right.` : 'The samples were already put back.' }; }
    await resetDemo(await currentUser());
  } catch (e) { console.error(e); return { error: 'Nothing was reset. Try again.' }; }
  revalidatePath('/', 'layout');
  return { ok: true };
}

/** Compliance picks a finished file the way an outside reviewer would: blindly. */
export async function pickAtRandom() { await requireUser(); const id = await randomRecord(); redirect(id ? `/s/${id}/record` : '/records'); }

const Input = z.object({ submissionId: z.string(), runId: z.string(), version: z.number().int(), outcome: z.enum(['quote', 'decline', 'refer']), reason: z.string().max(2000), reliedOn: z.array(z.string()).max(100), differ: z.enum(['missed', 'misread', 'weighed', 'outside']).nullable(), exceptionsAccepted: z.boolean() });

export async function decideAction(raw: unknown): Promise<{ error: string } | { ok: true }> {
  const user = await requireUser();
  const input = Input.safeParse(raw);
  if (!input.success) return { error: 'The decision was not complete. Check it and try again.' };
  try { await decide(user, input.data); } catch (e) {
    if (e instanceof Refused) return { error: e.message };
    console.error(e);
    return { error: 'The decision was not saved. Try again.' };
  }
  after(() => flushPolicy({ only: input.data.submissionId }));
  revalidatePath('/'); revalidatePath(`/s/${input.data.submissionId}`);
  return { ok: true };
}

export async function reopenAction(submissionId: string, reason: string): Promise<{ error: string } | { ok: true }> {
  const user = await requireUser(), id = String(submissionId);
  let mustRead = false;
  try { ({ mustRead } = await reopen(user, { submissionId: id, reason: String(reason).slice(0, 2000) })); } catch (e) {
    if (e instanceof Refused) return { error: e.message };
    console.error(e);
    return { error: 'The file was not reopened. Try again.' };
  }
  after(() => flushPolicy({ only: id }));
  if (mustRead) return checkAgain(id);
  revalidatePath('/'); revalidatePath(`/s/${id}`);
  return { ok: true };
}

const AskInput = z.object({ submissionId: z.string(), runId: z.string(), version: z.number().int(), subject: z.string().max(200), body: z.string().max(6000), promisesAccepted: z.boolean() });

export async function askAction(raw: unknown): Promise<{ error: string } | { ok: true }> {
  const user = await requireUser();
  const input = AskInput.safeParse(raw);
  if (!input.success) return { error: 'The message was not complete. Check it and try again.' };
  try { await askBroker(user, input.data); } catch (e) {
    if (e instanceof Refused) return { error: e.message };
    console.error(e);
    return { error: 'The message was not sent. Try again.' };
  }
  revalidatePath('/'); revalidatePath(`/s/${input.data.submissionId}`);
  return { ok: true };
}

const SettleInput = z.object({ submissionId: z.string(), runId: z.string(), version: z.number().int(), reason: z.string().max(1000), picks: z.array(z.object({ key: z.string(), norm: z.string() })).max(50) });

/** Saves which side is right, then has the agents check the file again. */
export async function settleAction(raw: unknown): Promise<{ error: string } | { ok: true }> {
  const user = await requireUser();
  const input = SettleInput.safeParse(raw);
  if (!input.success) return { error: 'That was not complete. Check it and try again.' };
  try { await settle(user, input.data); } catch (e) {
    if (e instanceof Refused) return { error: e.message };
    console.error(e);
    return { error: 'That was not saved. Try again.' };
  }
  return checkAgain(input.data.submissionId);
}

export async function applyGuideAction(submissionId: string, version: number): Promise<{ error: string } | { ok: true }> {
  const user = await requireUser();
  try { await applyGuide(user, { submissionId: String(submissionId), version: Number(version) }); } catch (e) {
    if (e instanceof Refused) return { error: e.message };
    console.error(e);
    return { error: 'The check did not start. Try again.' };
  }
  return checkAgain(String(submissionId));
}

/** The change is already saved, so if the agents cannot start, the file simply waits with its "Prepare" button. */
async function checkAgain(id: string): Promise<{ ok: true }> {
  try { const runId = await startRun(id); after(() => executeRun(runId)); } catch (e) { console.error(e); }
  revalidatePath('/'); revalidatePath(`/s/${id}`);
  return { ok: true };
}

const ClauseInput = z.object({ base: z.string(), section: z.number().int(), title: z.string().max(80), text: z.string().max(1000), answers: z.object({ submissionId: z.string(), insured: z.string(), topic: z.string() }).nullable() });

export async function publishClauseAction(raw: unknown): Promise<{ error: string } | { ok: true }> {
  const user = await requireUser();
  const input = ClauseInput.safeParse(raw);
  if (!input.success) return { error: 'The clause was not complete. Check it and try again.' };
  try { await publishClause(user, input.data); } catch (e) {
    if (e instanceof Refused) return { error: e.message };
    console.error(e);
    return { error: 'The new version was not published. Try again.' };
  }
  revalidatePath('/', 'layout');
  return { ok: true };
}

const ByHandInput = z.object({ submissionId: z.string(), version: z.number().int(), total: z.string().max(40), clauses: z.record(z.string(), z.enum(['met', 'not_met'])), note: z.string().max(2000) });

export async function byHandAction(raw: unknown): Promise<{ error: string } | { ok: true }> {
  const user = await requireUser();
  const input = ByHandInput.safeParse(raw);
  if (!input.success) return { error: 'That was not complete. Check it and try again.' };
  try { await workByHand(user, input.data); } catch (e) {
    if (e instanceof Refused) return { error: e.message };
    console.error(e);
    return { error: 'That was not saved. Try again.' };
  }
  revalidatePath('/'); revalidatePath(`/s/${input.data.submissionId}`);
  return { ok: true };
}

export async function assignAction(submissionId: string, to: string | null, from: string | null): Promise<{ error: string } | { ok: true }> {
  const user = await requireUser(), id = String(submissionId);
  const person = to === null ? null : await getUser(String(to));
  if (to !== null && !person) return { error: 'That person was not found.' };
  try { await assign(user, { submissionId: id, to: person, from }); } catch (e) {
    if (e instanceof Refused) return { error: e.message };
    console.error(e);
    return { error: 'That was not saved. Try again.' };
  }
  revalidatePath('/'); revalidatePath(`/s/${id}`);
  return { ok: true };
}

export async function sendAgain(submissionId: string | null) {
  await requireUser(); await flushPolicy({ now: true, only: submissionId ?? undefined });
  revalidatePath('/', 'layout');
}
/** Demonstration only: takes the stand-in policy system down, or brings it back and sends what was waiting. */
export async function switchPolicySystem(form: FormData) {
  await requireUser(); const off = form.get('offline') === 'yes';
  await setOffline(off); if (!off) await flushPolicy({ now: true });
  revalidatePath('/', 'layout');
}

/** Demonstration only: files the sample broker's reply, then has the agents read it. */
export async function sampleReplyAction(submissionId: string): Promise<{ error: string } | { ok: true }> {
  const user = await requireUser();
  const no = mayNotWrite(user);
  if (no) return { error: no };
  const reply = sampleReply(String(submissionId));
  if (!reply || (await getSubmission(reply.submissionId))?.status !== 'waiting_broker') return { error: 'There is no reply to deliver.' };
  try {
    if ((await receiveReply(reply)) === 'filed') { const runId = await startRun(reply.submissionId); after(() => executeRun(runId)); }
  } catch (e) { console.error(e); return { error: 'The reply could not be filed. Try again.' }; }
  revalidatePath('/'); revalidatePath(`/s/${reply.submissionId}`);
  return { ok: true };
}
