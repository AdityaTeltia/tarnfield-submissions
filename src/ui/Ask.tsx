'use client';
import { useRouter } from 'next/navigation';
import { useState, useTransition, type RefObject } from 'react';
import { askAction, sampleReplyAction } from '@/app/actions';
import { promises } from '@/domain/promises';
import type { BrokerDraft } from '@/domain/types';

export type Sent = { subject: string; body: string; sender: string; ago: string };
type Props = { id: string; runId: string; version: number; broker: string; draft: BrokerDraft; boxRef: RefObject<HTMLTextAreaElement | null> };

/** The agents' draft, open for a person to change. Nothing leaves until they send it. */
export function Ask({ id, runId, version, broker, draft, boxRef }: Props) {
  const [subject, setSubject] = useState(draft?.subject ?? ''); const [body, setBody] = useState(draft?.body ?? '');
  const [meant, setMeant] = useState(false); const [error, setError] = useState(''); const [busy, start] = useTransition(); const router = useRouter();
  const risky = promises(body);
  const send = () => start(async () => {
    const r = await askAction({ submissionId: id, runId, version, subject, body, promisesAccepted: meant });
    if ('error' in r) setError(r.error); else router.refresh();
  });
  return (
    <section className="ask">
      <h2>Message to {broker}</h2>
      <p>{draft ? 'Drafted by the agents. Change anything, then send it in your name.' : 'The agents see nothing to ask. You can still write.'}</p>
      <form onSubmit={(e) => { e.preventDefault(); send(); }}>
        <label htmlFor="subject">Subject</label><input id="subject" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} />
        <label htmlFor="body">Message</label><textarea id="body" ref={boxRef} rows={draft ? 13 : 6} value={body} onChange={(e) => { setBody(e.target.value); setMeant(false); setError(''); }} maxLength={6000} />
        {risky.length > 0 && <div className="risky" role="status"><b>This could read as a promise</b><ul>{risky.map((s) => <li key={s}>“{s}”</li>)}</ul>
          <label><input type="checkbox" checked={meant} onChange={(e) => setMeant(e.target.checked)} /> I mean this, and want to send it as written</label></div>}
        {error && <p className="problem" role="alert">{error}</p>}
        <button className="go" disabled={busy || (risky.length > 0 && !meant)}>{busy ? 'Sending' : `Send to ${broker}`}</button>
      </form>
    </section>
  );
}

export function Waiting({ id, broker, sent, canPlay }: { id: string; broker: string; sent: Sent; canPlay: boolean }) {
  const [error, setError] = useState(''); const [busy, start] = useTransition(); const router = useRouter();
  const play = () => start(async () => { const r = await sampleReplyAction(id); if ('error' in r) setError(r.error); else router.refresh(); });
  return (
    <section className="ask">
      <h2>Waiting for {broker}</h2>
      <p>{sent.sender} wrote {sent.ago} ago. When the reply arrives, the agents read it and show what changed.</p>
      <details><summary>{sent.subject}</summary><pre>{sent.body}</pre></details>
      {canPlay && <div className="demo"><p>This is a demonstration, so no email was really sent. The broker’s sample reply is ready.</p><button onClick={play} disabled={busy}>{busy ? 'Delivering' : 'Deliver the reply'}</button></div>}
      {error && <p className="problem" role="alert">{error}</p>}
    </section>
  );
}
