import Link from 'next/link';
import { notFound } from 'next/navigation';
import { listGuides, openGaps } from '@/db/guides';
import { SECTIONS } from '@/domain/guide';
import { longDate } from '@/domain/normalize';
import { AddClause, type GapView } from '@/ui/AddClause';
import { requireUser } from '../session';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Appetite guide' };

export default async function GuidePage({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const user = await requireUser();
  const { v } = await searchParams;
  const [guides, gaps] = await Promise.all([listGuides(), openGaps()]);
  const g = v ? guides.find((x) => x.version === v) : guides[0];
  if (!g) notFound();
  const now = guides[0], old = g !== now, next = guides[guides.indexOf(g) - 1];
  return (
    <main className="guide">
      <article>
        <h1>Appetite guide</h1>
        <p className="lede">Version {g.version}, in force from {longDate(g.effective)}{old ? ` until version ${next.version} replaced it on ${longDate(next.effective)}. ` : '. '}{old && <Link href="/guide">See the guide in force</Link>}</p>
        {Object.entries(SECTIONS).map(([n, name]) => (
          <section key={n}><h2>{name}</h2>
            <dl>{g.clauses.filter((c) => c.id.startsWith(`${n}.`)).map((c) => (
              <div key={c.id} className={g.added?.includes(c.id) ? 'new' : undefined}>
                <dt>{c.id}</dt>
                <dd><b>{c.title}</b><p>{c.text}</p><small>{c.by === 'code' ? 'Checked by software, from the facts.' : 'Judged by an agent, which must quote the documents.'}{g.added?.includes(c.id) && ` Added in this version by ${g.by}${g.answers ? `, because of ${g.answers.insured}` : ''}.`}</small></dd>
              </div>))}</dl></section>
        ))}
      </article>
      <aside>
        <h2>Where the guide is silent</h2>
        {!gaps.length && <p>No open file raises a question the guide leaves unanswered.</p>}
        <AddClause key={now.version} base={now.version} may={user.role === 'chief' && !old} gaps={gaps.map(({ submissionId, insured, topic, why }): GapView => ({ submissionId, insured, topic, why }))} />
        {user.role !== 'chief' && <p className="soft">Only the Chief Underwriting Officer can change the guide.</p>}
        <h2>Versions</h2>
        <ul className="versions">{guides.map((x) => <li key={x.version}><Link href={x === now ? '/guide' : `/guide?v=${x.version}`} aria-current={x === g ? 'page' : undefined}>{x.version}</Link> <span>{longDate(x.effective)}. {x.added ? `${x.by} added clause ${x.added.join(' and ')}.` : 'First version loaded.'}</span></li>)}</ul>
        <p className="soft">Old versions are never edited or removed. Each decision points at the version it was made under.</p>
      </aside>
    </main>
  );
}
