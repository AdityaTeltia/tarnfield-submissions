import { createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getUser } from '@/db/queries';
import type { User } from '@/domain/types';

const NAME = 'desk';
const sign = (v: string) => {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error('SESSION_SECRET is not set.');
  return createHmac('sha256', secret).update(v).digest('base64url');
};

export async function signIn(userId: string) {
  (await cookies()).set(NAME, `${userId}.${sign(userId)}`, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 60 * 60 * 24 * 14 });
}
export async function signOut() { (await cookies()).delete(NAME); }

export async function currentUser(): Promise<User | null> {
  const [id, mac] = ((await cookies()).get(NAME)?.value ?? '').split('.');
  if (!id || !mac) return null;
  const a = Buffer.from(mac), b = Buffer.from(sign(id));
  return a.length === b.length && timingSafeEqual(a, b) ? getUser(id) : null;
}
export async function requireUser(): Promise<User> { return (await currentUser()) ?? redirect('/sign-in'); }
