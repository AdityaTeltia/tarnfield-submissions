import Link from 'next/link';
import { after } from 'next/server';
import { flushPolicy, waitingForPolicy } from '@/domain/policy';
import { GROUPS, openFiles } from '@/domain/queue';
import { lotsOf } from '@/ui/Building';
import { QueueList } from '@/ui/Queue';
import { ago } from '@/ui/time';
import { requireUser } from './session';

export const dynamic = 'force-dynamic';

export default async function Queue({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const user = await requireUser(), all = user.role === 'compliance' || (await searchParams).view === 'all';
  const [files, stuck] = await Promise.all([openFiles(user), waitingForPolicy()]);
  after(() => flushPolicy()); // Opening the queue is as good a moment as any to retry what the policy system missed.
  const mine = files.filter((f) => f.mine), late = files.filter((f) => f.late).length;
  const groups = GROUPS.map((g) => ({ title: g.title, rows: (all ? files : mine).filter((f) => g.has.includes(f.status)).map((f) => ({ id: f.id, insured: f.insured, broker: f.broker, why: f.why, value: f.value, needs: f.needs, owner: f.owner && (f.owner.id === user.id ? 'You' : f.owner.name), age: ago(f.receivedAt), late: f.late, alsoFrom: f.alsoFrom, lots: lotsOf(f.facts) })) }));
  return (
    <main className="queue">
      <div className="head"><h1>Submissions</h1>{user.role !== 'compliance' && <Link className="go" href="/new">Add a submission</Link>}</div>
      <p className="lede">Oldest first in every group. Nothing is scored or hidden.{late > 0 && ` ${late} ${late === 1 ? 'has' : 'have'} been here for more than a day.`}</p>
      {stuck > 0 && <p className="lede"><Link href="/policy-system">{stuck} {stuck === 1 ? 'decision is' : 'decisions are'} waiting to reach the policy system</Link></p>}
      {user.role !== 'compliance' && <nav className="tabs" aria-label="Whose submissions"><Link href="/" aria-current={!all ? 'page' : undefined}>For you <span>{mine.length}</span></Link><Link href="/?view=all" aria-current={all ? 'page' : undefined}>Everyone <span>{files.length}</span></Link></nav>}
      <QueueList key={String(all)} groups={groups} empty={files.length ? { text: `Nothing is waiting for you. Your colleagues have ${files.length} open.`, href: '/?view=all', link: 'See everyone’s' } : { text: 'Every submission has been decided.', href: '/records', link: 'See the records' }} />
    </main>
  );
}
