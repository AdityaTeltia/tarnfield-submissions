import { listUsers } from '@/db/queries';
import { sql } from '@/db';
import { ROLE_NAME } from '@/domain/authority';
import { demoOn, lastReset, sampleFacts, touched, touchedText } from '@/domain/demo-reset';
import { usdShort } from '@/domain/normalize';
import { account, openToAll } from '@/domain/test-account';
import type { User } from '@/domain/types';
import { lotsOf } from '@/ui/Building';
import { Enter } from '@/ui/Enter';
import { Reset } from '@/ui/Reset';
import { ago } from '@/ui/time';
import { Town } from '@/ui/Town';
import { chooseSeat, signOut } from '../actions';
import { isIn } from '../session';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Sign in' };
const can = (u: User) => ({ assistant: 'Checks files and writes to brokers', underwriter: `Quotes up to ${usdShort(u.authorityUsd ?? 0)}`, senior: `Quotes up to ${usdShort(u.authorityUsd ?? 0)}, and takes referrals`, chief: 'Quotes any value, and changes the guide', compliance: 'Reads every record' })[u.role];
/** Somewhere to begin as each person, for as long as that file is still where it started. */
const START: Record<string, { file: string | null; text: string }> = {
  assistant: { file: 'delmar', text: 'Delmar Print Works has no year for one building. Ask the broker.' },
  underwriter: { file: 'kessler', text: 'Kessler Machine Shop is ready to decide.' },
  senior: { file: 'benning', text: 'The papers for Benning Hotels contradict each other.' },
  chief: { file: 'lakefront', text: 'Lakefront Self Storage raises something the guide does not cover.' },
  compliance: { file: null, text: 'Pick any decided file and see what was known at the time.' },
};

export default async function SignIn() {
  const inside = await isIn(), town = <Town lots={sampleFacts().flatMap(lotsOf)} />;
  if (!inside) return (
    <main className="door">{town}<div className="panel"><h1>Tarnfield Submissions</h1><p>From a broker’s email to a decision someone can explain.</p>
      {account() ? <><Enter /><p className="soft">This is a demonstration with made-up businesses. Use the test account that came with the link.</p></> : <p className="problem">No test account is set up on this server, so nobody can sign in. Set TEST_ACCOUNT_EMAIL and TEST_ACCOUNT_PASSWORD.</p>}</div></main>
  );
  const [users, fresh, work, reset] = await Promise.all([listUsers(), sql`select id from submissions where version = 1 and status in ('ready', 'needs_checking')`, demoOn() ? touched() : null, lastReset()]);
  const decided = !!work?.decisions, open = (f: string | null) => (f === null ? decided : fresh.some((x) => x.id === f));
  return (
    <main className="door">{town}<div className="panel"><h1>Who are you today?</h1><p>Everyone sees the same files. What they may do with them differs, and you can change person at any time.</p>
      <form action={chooseSeat} className="seats">
        {users.map((u) => <button key={u.id} name="user" value={u.id}><b>{u.name}</b><span>{ROLE_NAME[u.role]}</span><em>{can(u)}</em>{open(START[u.role].file) && <small>{START[u.role].text}</small>}</button>)}
      </form>
      {work && <section className="demo-data"><h2>Sample data</h2><Reset loses={touchedText(work)} />{reset && <p className="soft">Last put back {ago(reset)} ago. The agents’ first reading of each sample was saved and is put back with it. Anything you do after that runs them live.</p>}</section>}
      {!openToAll() && <form action={signOut}><button className="link">Sign out</button></form>}</div></main>
  );
}
