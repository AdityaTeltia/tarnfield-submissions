'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { reopenAction } from '@/app/actions';

export type Opened = { version: number; status: string; runId: string | null; guide: string };

/** Watches whether the file moved on while this person was reading it. The server refuses an old screen anyway; this says so before they write a page of reasons. */
export function useMoved(id: string, opened: Opened) {
  const [news, setNews] = useState<string | null>(null);
  const { version, status, runId, guide } = opened;
  useEffect(() => {
    if (status === 'preparing' || status === 'new' || status === 'failed') return; // The reading screen keeps itself up to date.
    let stop = false;
    const look = async () => {
      if (document.hidden) return;
      const r = await fetch(`/api/submissions/${id}/status`).then((x) => (x.ok ? x.json() : null)).catch(() => null);
      if (stop || !r) return;
      if (r.version !== version || r.status !== status || (r.run?.id ?? null) !== runId) setNews(r.news);
      else if (r.guide !== guide && status !== 'decided') setNews('The appetite guide changed.');
      else setNews(null);
    };
    const t = setInterval(look, 10_000);
    addEventListener('focus', look); document.addEventListener('visibilitychange', look);
    return () => { stop = true; clearInterval(t); removeEventListener('focus', look); document.removeEventListener('visibilitychange', look); };
  }, [id, version, status, runId, guide]);
  return news;
}

export function Moved({ news }: { news: string }) {
  const router = useRouter(); const [busy, start] = useTransition();
  return <section className="decide stale" role="alert"><b>This file changed while you had it open</b><p>{news} Look at it again before you do anything. A reason you were writing is kept.</p>
    <button className="go" onClick={() => start(() => router.refresh())} disabled={busy}>{busy ? 'Loading' : 'Show me the file now'}</button></section>;
}

export function Decided({ id, said, mayNot, late }: { id: string; said: string; mayNot: string | null; late: boolean }) {
  const [open, setOpen] = useState(false); const [reason, setReason] = useState(''); const [error, setError] = useState(''); const [busy, start] = useTransition(); const router = useRouter();
  const go = () => start(async () => { const r = await reopenAction(id, reason); if ('error' in r) setError(r.error); else router.refresh(); });
  return (
    <section className="decide" aria-label="Decision"><div className="advice"><b>{said}</b>{late && <p>The broker wrote again after this. Nothing has been done about it, and the decision stands until someone reopens the file.</p>}</div>
      {mayNot ? <p className="stop">{mayNot}</p> : !open ? <div className="choices"><button onClick={() => setOpen(true)}>Reopen this file</button></div> : (
        <form onSubmit={(e) => { e.preventDefault(); go(); }}><label htmlFor="why">Why does it need reopening?</label><textarea id="why" autoFocus rows={3} maxLength={2000} value={reason} onChange={(e) => { setReason(e.target.value); setError(''); }} />
          <p>The first decision stays in the record.{late && ' The agents then read what the broker sent.'}</p>{error && <p className="problem" role="alert">{error}</p>}
          <div className="choices"><button className="go" disabled={busy}>{busy ? 'Reopening' : 'Reopen'}</button><button type="button" onClick={() => setOpen(false)}>Cancel</button></div></form>)}
    </section>
  );
}
