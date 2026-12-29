import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getUser } from '@/db/queries';
import { account, passFor, passHolds, sign, signedBy } from '@/domain/test-account';
import type { User } from '@/domain/types';

/** Two cookies: one says the test account was used, the other which person was chosen. */
const SEAT = 'desk', PASS = 'pass';
const options = () => ({ httpOnly: true, sameSite: 'lax' as const, secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 60 * 60 * 24 * 30 });

export async function letIn() { const a = account(); if (a) (await cookies()).set(PASS, passFor(a), options()); }
export const isIn = async () => passHolds((await cookies()).get(PASS)?.value);
export async function takeSeat(userId: string) { (await cookies()).set(SEAT, `${userId}.${sign(userId)}`, options()); }
export async function leave(all: boolean) { const c = await cookies(); c.delete(SEAT); if (all) c.delete(PASS); }

export async function currentUser(): Promise<User | null> {
  if (!(await isIn())) return null;
  const [id, mac] = ((await cookies()).get(SEAT)?.value ?? '').split('.');
  return id && mac && signedBy(id, mac) ? getUser(id) : null;
}
export async function requireUser(): Promise<User> { return (await currentUser()) ?? redirect('/sign-in'); }
