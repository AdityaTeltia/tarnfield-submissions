'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { assignAction, sendAgain } from '@/app/actions';
import type { PolicyState } from '@/domain/policy';
import { useKeys } from './Keys';

export type Person = { id: string; name: string };
/** Says who has the file. Colleagues can still act on it: people cover for each other. */
export function Owner({ id, owner, me, people }: { id: string; owner: string | null; me: string; people: Person[] }) {
  const [error, setError] = useState(''); const [busy, start] = useTransition(); const router = useRouter();
  const give = (to: string | null) => start(async () => { const r = await assignAction(id, to, owner); setError('error' in r ? r.error : ''); router.refresh(); });
  useKeys({ t: owner !== me && people.some((p) => p.id === me) && (() => give(me)) });
  return <><label className="owner">With <select value={owner ?? ''} disabled={busy} onChange={(e) => give(e.target.value || null)}><option value="">nobody yet</option>{people.map((p) => <option key={p.id} value={p.id}>{p.id === me ? 'you' : p.name}</option>)}</select></label>{error && <span className="problem" role="alert"> {error}</span>}</>;
}

export function PolicyLine({ id, state, may }: { id: string; state: PolicyState; may: boolean }) {
  const router = useRouter(); const [busy, start] = useTransition(); const [looks, setLooks] = useState(0);
  const soon = state.waiting && !state.problem;
  useEffect(() => { if (!soon || looks > 4) return; const t = setTimeout(() => { setLooks(looks + 1); router.refresh(); }, 1200); return () => clearTimeout(t); }, [soon, looks, router]);
  if (!state.waiting) return <p className="policy">Entered in the policy system as <b>{state.ref}</b>, with {state.values} values filled in from this file.</p>;
  if (soon) return <p className="policy">On its way to the policy system.</p>;
  return <p className="policy">The policy system did not answer. The decision is safe and will be sent again by itself.{may && <> <button className="link" disabled={busy} onClick={() => start(() => sendAgain(id))}>{busy ? 'Sending' : 'Send it now'}</button></>}</p>;
}
