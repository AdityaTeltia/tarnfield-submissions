'use client';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { settleAction } from '@/app/actions';
import { sidesOf } from '@/domain/facts';
import { display } from '@/domain/normalize';
import { fieldOf } from '@/domain/fields';
import type { Doc, Evidence, Fact } from '@/domain/types';

export const docNames = (docs: Doc[], es: Evidence[]) => [...new Set(es.map((e) => docs.find((d) => d.id === e.docId)?.name.replace(/\.(pdf|xlsx)$/i, '') ?? 'Unknown document'))].join(', ');

/** What each document says, next to each other. Click a value to read the words. */
export function Sides({ fact, docs, show, picked, onPick }: { fact: Fact; docs: Doc[]; show: (e: Evidence[]) => void; picked?: string; onPick?: (norm: string) => void }) {
  const kind = fieldOf(fact.scope, fact.field)?.kind ?? 'text';
  return (
    <div className="sides">{sidesOf(fact).map((s) => {
      const es = s.mentions.map((m) => m.evidence);
      return (
        <div key={s.norm} className={picked === s.norm ? 'on' : undefined}>
          <button className="value" onClick={() => show(es)}>{display(kind, s.value)}</button>
          <small>{docNames(docs, es)}</small>
          {onPick && <label><input type="radio" name={fact.key} checked={picked === s.norm} onChange={() => onPick(s.norm)} /> This is right</label>}
        </div>
      );
    })}</div>
  );
}

/** Appears once a side is picked. One reason covers everything settled together. */
export function SettleForm({ id, runId, version, picks, total, clear }: { id: string; runId: string; version: number; picks: Record<string, string>; total: number; clear: () => void }) {
  const [reason, setReason] = useState(''); const [error, setError] = useState(''); const [busy, start] = useTransition(); const router = useRouter();
  const n = Object.keys(picks).length;
  const send = () => start(async () => {
    const r = await settleAction({ submissionId: id, runId, version, reason, picks: Object.entries(picks).map(([key, norm]) => ({ key, norm })) });
    if ('error' in r) setError(r.error); else router.refresh();
  });
  return (
    <form className="settle" onSubmit={(e) => { e.preventDefault(); send(); }}>
      <label htmlFor="know">How do you know?</label>
      <textarea id="know" rows={2} maxLength={1000} value={reason} onChange={(e) => { setReason(e.target.value); setError(''); }} />
      <p>{n} of {total} chosen. The agents then check the file again. The other values stay on the record.</p>
      {error && <p className="problem" role="alert">{error}</p>}
      <div className="choices"><button className="go" disabled={busy}>{busy ? 'Saving' : n > 1 ? 'Settle these' : 'Settle this'}</button><button type="button" onClick={clear}>Cancel</button></div>
    </form>
  );
}
