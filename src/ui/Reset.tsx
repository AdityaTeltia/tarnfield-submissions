'use client';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { resetAction } from '@/app/actions';

export function Reset({ loses }: { loses: string }) {
  const [asked, setAsked] = useState(false); const [said, setSaid] = useState<{ error?: string } | null>(null); const [busy, start] = useTransition(); const router = useRouter();
  const go = () => start(async () => { const r = await resetAction(loses); setSaid('error' in r ? r : {}); setAsked('error' in r); router.refresh(); });
  if (!loses) return <p role="status">{said && !said.error ? 'The samples are back at the start.' : 'The samples are at their starting point.'}</p>;
  if (!asked) return <><p>Changed since the last reset: {loses}.</p><button className="link" onClick={() => { setAsked(true); setSaid(null); }}>Reset the demo</button></>;
  return <div className="sure"><p><b>Reset for everyone using this account?</b> This removes {loses} and puts the ten samples back as they arrived. It cannot be undone.</p>
    {said?.error && <p className="problem" role="alert">{said.error}</p>}
    <div className="choices"><button className="go" disabled={busy} onClick={go}>{busy ? 'Resetting' : 'Reset the demo'}</button><button autoFocus onClick={() => { setAsked(false); setSaid(null); }}>Keep everything</button></div></div>;
}
