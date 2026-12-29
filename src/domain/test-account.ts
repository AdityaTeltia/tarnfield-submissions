/** The one shared account that lets the panel in. Inside, they choose which of the five people to be. */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const clean = (s: string) => s.trim().toLowerCase();
const digest = (s: string) => createHash('sha256').update(s).digest();
const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

/** Null when none is set up. On a public server that keeps everyone out, instead of letting everyone in. */
export function account() {
  const email = process.env.TEST_ACCOUNT_EMAIL, password = process.env.TEST_ACCOUNT_PASSWORD;
  return email && password ? { email: clean(email), password } : null;
}
export const openToAll = () => !account() && process.env.NODE_ENV !== 'production';

export function mayEnter(email: string, password: string): boolean {
  const a = account(); if (!a) return false;
  const e = same(clean(email), a.email), p = same(password, a.password); // Both are compared every time, so the answer takes equally long.
  return e && p;
}

function secret() { const s = process.env.SESSION_SECRET; if (!s) throw new Error('SESSION_SECRET is not set.'); return s; }
export const sign = (v: string) => createHmac('sha256', secret()).update(v).digest('base64url');
export const signedBy = (v: string, mac: string) => same(mac, sign(v));
/** Tied to the password, so changing it signs everyone out. */
export const passFor = (a: { email: string; password: string }) => sign(`pass:${a.email}:${createHash('sha256').update(a.password).digest('base64url')}`);
export function passHolds(value: string | undefined): boolean {
  const a = account(); return a ? !!value && same(value, passFor(a)) : openToAll();
}
