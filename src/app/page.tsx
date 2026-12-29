import Link from 'next/link';
import { lastAsk, latestRun, listSubmissions } from '@/db/queries';
import { guideInForce } from '@/db/guides';
import { possible } from '@/domain/facts';
import { usdShort } from '@/domain/normalize';
import { ago } from '@/ui/time';
import { requireUser } from './session';

export const dynamic = 'force-dynamic';

const GROUPS = [
  { title: 'Not read yet', has: ['new', 'failed', 'preparing'] },
  { title: 'Ready to decide', has: ['ready'] },
  { title: 'Something to settle first', has: ['needs_checking'] },
  { title: 'Waiting for the broker', has: ['waiting_broker'] },
  { title: 'Referred', has: ['referred'] },
  { title: 'Decided', has: ['decided'] },
];

export default async function Queue() {
  await requireUser();
  const [subs, guide] = await Promise.all([listSubmissions(), guideInForce()]);
  const rows = await Promise.all(subs.map(async (s) => ({ s, run: await latestRun(s.id), ask: s.status === 'waiting_broker' ? await lastAsk(s.id) : null })));
  return (
    <main className="queue">
      <h1>Submissions</h1>
      <p className="lede">Oldest first in every group. Nothing is scored or hidden.</p>
      {GROUPS.map((g) => {
        const items = rows.filter((r) => g.has.includes(r.s.status));
        if (!items.length) return null;
        return (
          <section key={g.title}>
            <h2>{g.title} <span>{items.length}</span></h2>
            <ul>{items.map(({ s, run, ask }) => {
              const p = run?.status === 'done' ? run.result : null;
              const totals = p ? possible(p.facts, 'account.total_insured_value') : [];
              const why = ask ? `Asked ${ago(ask.at)} ago${ask.asks.length ? `: ${ask.asks[0]}${ask.asks.length > 1 ? `, and ${ask.asks.length - 1} more` : ''}` : ''}` : s.status === 'preparing' ? 'The agents are reading it' : s.status === 'failed' ? 'Reading stopped. Open it to try again' : s.status === 'new' ? 'Waiting to be read' : p && s.status !== 'decided' && run!.guide_version !== guide.version ? 'The guide changed. Check it again' : p?.openPoints[0]?.title ?? 'Nothing open';
              return (
                <li key={s.id}><Link href={`/s/${s.id}`}>
                  <b>{s.insured}</b><span>{s.broker}</span><span className="why">{why}{!ask && p && p.openPoints.length > 1 ? `, and ${p.openPoints.length - 1} more` : ''}</span><span className="num">{totals.map(usdShort).join(' or ')}</span><span className="num">{ago(s.received_at)}</span>
                </Link></li>
              );
            })}</ul>
          </section>
        );
      })}
      {!subs.length && <p>The inbox is empty. New broker emails appear here.</p>}
    </main>
  );
}
