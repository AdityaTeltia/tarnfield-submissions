import Link from 'next/link';
import { DIFFER_TEXT, ROLE_NAME } from '@/domain/authority';
import { inView, listDecisions, VIEWS, type View } from '@/domain/record';
import type { Differ } from '@/domain/types';
import { when } from '@/ui/time';
import { DID_SHORT, REC_SHORT } from '@/ui/words';
import { pickAtRandom } from '../actions';
import { requireUser } from '../session';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Records' };
const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;

export default async function Records({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  await requireUser();
  const v = (await searchParams).view as View, view: View = v in VIEWS ? v : 'all';
  const all = await listDecisions(), rows = all.filter((r) => inView(r, view));
  const against = all.filter((r) => !r.d.followed), why = Object.entries(Object.groupBy(against.filter((r) => r.d.differ), (r) => r.d.differ!)) as [Differ, typeof all][];
  return (
    <main className="records">
      <div className="head"><div><h1>Records</h1>
        <p className="lede">{all.length ? `${n(all.length, 'decision')} by ${n(new Set(all.map((r) => r.d.by.id)).size, 'person', 'people')}. ${against.length} went against what the agents suggested.` : 'What was known, what the agents suggested, who decided and why.'}</p>
        {why.length > 0 && <p className="lede">The reasons given: {why.sort((a, b) => b[1].length - a[1].length).map(([k, x]) => `“${DIFFER_TEXT[k]}” ${x.length === 1 ? 'once' : `${x.length} times`}`).join(', ')}.</p>}</div>
        {all.length > 0 && <form action={pickAtRandom}><button className="go">Pick one at random</button></form>}</div>
      {!all.length && <p className="none">Nobody has decided anything yet. Each decision appears here as soon as it is made. <Link href="/?view=all">See the open submissions</Link></p>}
      {all.length > 0 && <>
        <nav className="tabs" aria-label="Which decisions">{(Object.keys(VIEWS) as View[]).map((k) => <Link key={k} href={k === 'all' ? '/records' : `/records?view=${k}`} aria-current={k === view ? 'page' : undefined}>{VIEWS[k]} <span>{all.filter((r) => inView(r, k)).length}</span></Link>)}</nav>
        {rows.length ? <table><thead><tr><th>Submission</th><th>Decision</th><th>Who</th><th>The agents suggested</th><th>When</th></tr></thead><tbody>{rows.map((r) => (
          <tr key={`${r.id}-${r.seq}`}><td><Link href={`/s/${r.id}/record?at=${r.seq}`}>{r.insured}</Link><small>{r.broker}</small></td>
            <td>{DID_SHORT[r.d.outcome]}{r.reopened && <small>Reopened later</small>}{!!r.d.exceptions?.length && <small>{n(r.d.exceptions.length, 'exception')} to the guide</small>}</td>
            <td>{r.d.by.name}<small>{ROLE_NAME[r.d.by.role]}</small></td><td className={r.d.followed ? undefined : 'against'}>{r.d.recommended ? REC_SHORT[r.d.recommended] : 'Worked by hand'}{!r.d.followed && r.d.differ && <small>{DIFFER_TEXT[r.d.differ]}</small>}</td><td>{when(r.at)}</td></tr>))}</tbody></table> : <p className="none">No decision of this kind yet.</p>}
        <p className="export"><a href={`/api/records${view === 'all' ? '' : `?view=${view}`}`}>Download this list</a> as a spreadsheet file, with every reason in full.</p></>}
    </main>
  );
}
