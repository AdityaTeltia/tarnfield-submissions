import Link from 'next/link';
import { waitingForPolicy } from '@/domain/policy';
import { allPolicies, isOffline } from '@/domain/policy-stand-in';
import { when } from '@/ui/time';
import { sendAgain, switchPolicySystem } from '../actions';
import { requireUser } from '../session';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Policy system stand-in' };

export default async function PolicySystem() {
  await requireUser();
  const [rows, off, waiting] = await Promise.all([allPolicies(), isOffline(), waitingForPolicy()]);
  return (
    <main className="legacy">
      <div className="about"><p><b>This page stands in for Tarnfield’s own policy system.</b> Every decision is entered here with the facts already filled in, so nobody types them again. Take it offline to see what happens to decisions made meanwhile.</p>
        <form action={switchPolicySystem}><input type="hidden" name="offline" value={off ? 'no' : 'yes'} /><button>{off ? 'Bring it back' : 'Take it offline'}</button></form>
        {waiting > 0 && <form action={sendAgain.bind(null, null)}><span>{waiting} waiting to be entered</span><button disabled={off}>Send now</button></form>}</div>
      <div className="window"><div className="bar">Policy administration{off && ' (offline)'}</div>
        {off ? <p className="off">The system is not available.</p> : rows.length ? rows.map((r) => (
          <details key={r.number}><summary><span>TC-{r.number}</span><span>{r.body.insured}</span><span>{r.body.broker}</span><span>{r.body.status}</span><span>{when(r.updated_at)}</span></summary>
            <p>Entered from <Link href={`/s/${r.their_ref}/record?at=${r.revision}`}>the record</Link> after {r.body.decidedBy} acted. {r.body.lines.length} values.</p>
            <table><tbody>{r.body.lines.map((l, i, all) => <tr key={i}><th>{l.group !== all[i - 1]?.group ? l.group : ''}</th><td>{l.label}</td><td>{l.value}</td></tr>)}</tbody></table></details>)) : <p className="off">No entries. Quote, decline or refer a submission and it is entered here.</p>}</div>
    </main>
  );
}
