'use client';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { byHandAction } from '@/app/actions';

export type ClauseText = { id: string; title: string; text: string };
/** What an assistant does today, on one page, for when the agents cannot help. */
export function ByHand({ id, version, clauses, cancel }: { id: string; version: number; clauses: ClauseText[]; cancel: () => void }) {
  const [found, setFound] = useState<Record<string, 'met' | 'not_met'>>({}); const [total, setTotal] = useState(''); const [note, setNote] = useState('');
  const [error, setError] = useState(''); const [busy, start] = useTransition(); const router = useRouter();
  const save = () => start(async () => { const r = await byHandAction({ submissionId: id, version, total, clauses: found, note }); if ('error' in r) setError(r.error); else router.refresh(); });
  const left = clauses.length - Object.keys(found).length;
  return (
    <form className="by-hand" onSubmit={(e) => { e.preventDefault(); save(); }}><h2>Work it by hand</h2><p>Read the documents and enter what you find. The same limits apply, and a clause you leave open counts as not checked.</p>
      <label>Total insured value<input value={total} onChange={(e) => { setTotal(e.target.value); setError(''); }} placeholder="$18.4m" inputMode="text" /></label>
      <ul>{clauses.map((c) => <li key={c.id}><div><b>{c.id} {c.title}</b><p>{c.text}</p></div><fieldset aria-label={`Clause ${c.id}`}>{(['met', 'not_met'] as const).map((v) => <label key={v}><input type="radio" name={c.id} checked={found[c.id] === v} onChange={() => setFound((x) => ({ ...x, [c.id]: v }))} /> {v === 'met' ? 'Met' : 'Not met'}</label>)}</fieldset></li>)}</ul>
      <label>What did you read, and what did you find?<textarea rows={3} maxLength={2000} value={note} onChange={(e) => { setNote(e.target.value); setError(''); }} /></label>
      {left > 0 && <p>{left} {left === 1 ? 'clause is' : 'clauses are'} not checked. Quoting would then need a senior underwriter.</p>}
      {error && <p className="problem" role="alert">{error}</p>}
      <div className="choices"><button className="go" disabled={busy}>{busy ? 'Saving' : 'Save what I found'}</button><button type="button" onClick={cancel}>Cancel</button></div>
    </form>
  );
}
