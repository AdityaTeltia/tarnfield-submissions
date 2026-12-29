'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { getUser } from '@/db/queries';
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
