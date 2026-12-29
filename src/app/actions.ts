'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { z } from 'zod';
import { executeRun, startRun } from '@/agents/pipeline';
import { getSubmission, getUser } from '@/db/queries';
import { askBroker, mayNotWrite, receiveReply } from '@/domain/broker';
import { sampleReply } from '@/domain/demo';
import { decide, Refused } from '@/domain/decide';
import { requireUser, signIn, signOut } from './session';

export async function chooseSeat(form: FormData) {
  const user = await getUser(String(form.get('user')));
  if (!user) redirect('/sign-in');
  await signIn(user.id);
  redirect('/');
}
export async function leaveSeat() { await signOut(); redirect('/sign-in'); }

const Input = z.object({ submissionId: z.string(), runId: z.string(), version: z.number().int(), outcome: z.enum(['quote', 'decline', 'refer']), reason: z.string().max(2000), reliedOn: z.array(z.string()).max(100) });

export async function decideAction(raw: unknown): Promise<{ error: string } | { ok: true }> {
  const user = await requireUser();
  const input = Input.safeParse(raw);
  if (!input.success) return { error: 'The decision was not complete. Check it and try again.' };
  try { await decide(user, input.data); } catch (e) {
    if (e instanceof Refused) return { error: e.message };
    console.error(e);
    return { error: 'The decision was not saved. Try again.' };
  }
  revalidatePath('/'); revalidatePath(`/s/${input.data.submissionId}`);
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
