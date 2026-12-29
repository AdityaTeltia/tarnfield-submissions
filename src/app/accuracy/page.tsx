import Link from 'next/link';
import { KNOWN } from '@/accuracy/known';
import result from '@/accuracy/result.json';
import type { Miss, Score } from '@/accuracy/score';
import { when } from '@/ui/time';
import { requireUser } from '../session';

export const metadata = { title: 'Accuracy' };
type One = { id: string; seconds: number; calls: number; score?: Score; error?: string };
const ACTION: Record<string, string> = { quote: 'Quote', decline: 'Decline', refer: 'Refer', ask_broker: 'Ask the broker' };
const NAME: Record<string, string> = { delmar: 'Delmar Print Works', benning: 'Benning Hotels', tolland: 'Tolland Furniture', lakefront: 'Lakefront Self Storage', kessler: 'Kessler Machine Shop', orrin: 'Orrin Cold Storage', 'pike-warehouses': 'Two warehouses', 'ridgeway-carrow': 'Ridgeway Foods (Carrow Partners)', 'ridgeway-orchard': 'Ridgeway Foods (Orchard Risk)', quayle: 'Quayle Precision Parts' };
const say = (m: Miss) => (m.kind === 'clause' ? `${m.what} came back “${m.said.split(':')[0]}”. The right answer is “${m.right}”.` : `${m.what}: the agents had “${m.said}”. The right answer is “${m.right}”.`);

export default async function Accuracy() {
  await requireUser();
  const files = result.files as unknown as Record<string, One[]>, ids = Object.keys(KNOWN).filter((id) => files[id]);
  const all = ids.flatMap((id) => files[id]), done = all.flatMap((x) => (x.score ? [x.score] : [])), sum = (f: (s: Score) => number, of = done) => of.reduce((a, s) => a + f(s), 0);
  const stopped = ids.filter((id) => files[id].some((x) => !x.score)), once = result.rounds === 1;
  return (
    <main className="record accuracy">
      <h1>How accurate the agents are</h1>
      <p>Each sample file has a list of right answers, taken from its documents. On {when(result.at)} the real agents prepared the files from nothing{once ? ', once each' : `, ${result.rounds} times each`}, and software compared the two.</p>
      {stopped.length > 0 && <p className="past"><b>This test is not complete.</b> {all.length - done.length} of {all.length} runs stopped before the end, so nothing below covers {stopped.map((id) => NAME[id]).join(' or ')}{once ? '' : ' in full'}.</p>}
      <dl>
        <dt>Facts read correctly</dt><dd>{sum((s) => s.right)} of {sum((s) => s.facts)}</dd>
        <dt>Facts made up</dt><dd>{sum((s) => s.misses.filter((m) => m.kind === 'invented').length) || 'None'}</dd>
        <dt>Disagreements found</dt><dd>{sum((s) => s.disputesFound)} of {sum((s) => s.disputes)}</dd>
        <dt>Guide clauses judged correctly</dt><dd>{sum((s) => s.clausesRight)} of {sum((s) => s.clauses)}</dd>
        <dt>Sensible recommendation</dt><dd>{sum((s) => +s.adviceRight)} of {done.length}</dd>
        <dt>Quotes recommended that should not have been</dt><dd>{sum((s) => +s.unsafe) || 'None'}</dd>
      </dl>
      <h2>File by file</h2>
      <table><thead><tr><th>File</th><th>Facts</th><th>Clauses</th><th>Recommended</th></tr></thead><tbody>
        {ids.map((id) => { const s = files[id].flatMap((x) => (x.score ? [x.score] : [])), bad = s.flatMap((x) => x.misses);
          return <tr key={id}><td><b>{NAME[id]}</b><small>{KNOWN[id].about}</small>{bad.map((m, i) => <small className="wrong" key={i}>{say(m)}</small>)}</td>
            {s.length ? <><td>{sum((x) => x.right, s)} of {sum((x) => x.facts, s)}</td><td>{sum((x) => x.clausesRight, s)} of {sum((x) => x.clauses, s)}</td><td>{[...new Set(s.map((x) => ACTION[x.advice]))].join(', ')}</td></> : <td colSpan={3}>Did not finish</td>}</tr>; })}
      </tbody></table>
      <h2>What this does not show</h2>
      <ul><li>We made these files for this product. Real submissions are longer and messier.</li>
        <li>{once ? 'One run per file is a small sample. The same file can come out differently next time.' : 'A few runs per file is still a small sample.'}</li>
        <li>Addresses, descriptions of the business and causes of loss are not scored, because they can be worded in many ways.</li>
        <li>The model was {result.model}. Another model would give other results.</li></ul>
      <p>None of this decides anything: a person makes every decision, and each fact links to the words it came from. <Link href="/guide">Read the guide the clauses come from</Link></p>
    </main>
  );
}
