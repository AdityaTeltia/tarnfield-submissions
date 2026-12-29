import { Fragment } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { firstBroken } from '@/db/events';
import { eventsOf, getRun, getSubmission, listUsers } from '@/db/queries';
import { DIFFER_TEXT, ROLE_NAME } from '@/domain/authority';
import { sidesOf } from '@/domain/facts';
import type { Differ, Evidence, Fact, Role } from '@/domain/types';
import { STATE_TEXT } from '@/ui/words';
import { when } from '@/ui/time';
import { requireUser } from '../../../session';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Record' };

type Decision = { outcome: 'quote' | 'decline' | 'refer'; referredTo?: Role; reason: string; by: { name: string; role: Role; authorityUsd: number | null }; runId: string; guideVersion: string; recommended: string; followed: boolean; differ?: Differ; exceptions?: string[]; gaps?: string[]; reliedOn: { facts: Pick<Fact, 'key' | 'label' | 'subject' | 'state' | 'value'>[]; points: { title: string }[] }; openPoints: string[]; documents: { name: string; sha256: string }[] };
type PreparedEvent = { recommendation: { action: string }; changes?: { what: string; was: string; now: string }[]; factsFound: number; rejected: number; agents: { step: string; key: string; model: string; version: string }[] };
const DID = { quote: 'decided to quote', decline: 'declined', refer: 'referred' } as const;
const REC: Record<string, string> = { quote: 'Quote', decline: 'Decline', refer: 'Refer', ask_broker: 'Ask the broker before deciding' };

/** Where a value was found, in words: the cell, the page, or just the email. */
function source(d: Decision, e: Evidence) {
  const n = Number(e.docId.split('-').at(-1));
  const name = d.documents[n - 1]?.name ?? 'Unknown document';
  return !/\.(pdf|xlsx)$/i.test(name) ? name : `${name}, ${e.cell ? `cell ${e.cell}` : `page ${e.page}`}`;
}

export default async function Record({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const [s, events, users] = await Promise.all([getSubmission(id), eventsOf(id), listUsers()]);
  if (!s) notFound();
  const broken = firstBroken(events);
  const decisions = events.filter((e) => e.type === 'decision');
  const last = decisions.at(-1); const d = last?.payload as Decision | undefined;
  const run = d ? await getRun(d.runId) : null;
  const nameOf = (a: string) => (a === 'agents' ? 'Agents' : a.startsWith('broker:') ? s.broker : users.find((u) => u.id === a)?.name ?? a);
  const say = (e: (typeof events)[number]) => {
    if (e.type === 'received') { const n = (e.payload.documents as unknown[]).length - 1; return `Sent the submission with ${n} attachment${n === 1 ? '' : 's'}.`; }
    if (e.type === 'prepared') { const p = e.payload as PreparedEvent; return `Read the file and found ${p.factsFound} facts. ${p.rejected ? `${p.rejected} statement${p.rejected > 1 ? 's were' : ' was'} dropped because the words could not be found. ` : ''}${p.changes?.length ? `Changed: ${p.changes.map((c) => `${c.what}, ${c.was} to ${c.now}`).join('; ')}. ` : ''}Recommended: ${REC[p.recommendation.action].toLowerCase()}.`; }
    if (e.type === 'decision') { const x = e.payload as Decision; return `${x.outcome === 'refer' ? `Referred to the ${ROLE_NAME[x.referredTo!].toLowerCase()}` : x.outcome === 'quote' ? 'Decided to quote' : 'Declined'}. “${x.reason}”`; }
    if (e.type === 'reopened') return `Reopened the file. “${e.payload.reason as string}”`;
    if (e.type === 'settled') { const x = e.payload as { picks: { subject: string; label: string; value: string; instead: string[] }[]; reason: string }; return `${x.picks.map((p) => `Settled ${p.subject ? `${p.subject}, ` : ''}${p.label.toLowerCase()} as ${p.value}, not ${p.instead.join(' or ')}`).join('. ')}. “${x.reason}”`; }
    if (e.type === 'guide_applied') { const x = e.payload as { from: string; to: string }; return `Had the file checked against guide version ${x.to}, instead of ${x.from}.`; }
    if (e.type === 'asked_broker') { const x = e.payload as { edited: boolean; drafted: unknown; promisesAccepted: string[] }; return `Wrote to the broker. ${!x.drafted ? 'The agents had not drafted anything.' : x.edited ? 'The agents’ draft was changed first.' : 'The agents’ draft was sent as written.'}${x.promisesAccepted.length ? ` Confirmed wording that could read as a promise: “${x.promisesAccepted.join(' ')}”` : ''}`; }
    if (e.type === 'broker_replied') { const x = e.payload as { documents: { name: string }[]; afterDecision: boolean }; return `Replied with ${x.documents.map((d) => d.name).join(' and ')}.${x.afterDecision ? ' This came after the decision, which was not reopened.' : ''}`; }
    return e.type;
  };
  return (
    <main className="record">
      <nav><Link href={`/s/${id}`}>Back to the file</Link></nav>
      <h1>{s.insured}</h1>
      {d && last ? (
        <>
          <p className="verdict">{d.by.name}, {ROLE_NAME[d.by.role].toLowerCase()}, {DID[d.outcome]}{d.outcome === 'refer' ? ` this file to the ${ROLE_NAME[d.referredTo!].toLowerCase()}` : d.outcome === 'decline' ? ' this file' : ''} on {when(last.at)}.</p>
          <dl>
            <dt>Why</dt><dd className="reason">{d.reason}</dd>
            <dt>What drove it</dt><dd><ul>{d.reliedOn.points.map((p) => <li key={p.title}>{p.title}</li>)}{d.reliedOn.facts.map((f) => <li key={f.key}>{f.subject ? `${f.subject}, ${f.label.toLowerCase()}` : f.label}: {f.value ?? STATE_TEXT[f.state].toLowerCase()}</li>)}</ul></dd>
            <dt>What the agents recommended</dt><dd>{REC[d.recommended]}. {run?.result?.recommendation.summary} {!d.followed && <b>{d.by.name} decided differently{d.differ ? `: “${DIFFER_TEXT[d.differ]}”` : ''}.</b>}</dd>
            {!!d.exceptions?.length && <><dt>Exceptions approved</dt><dd><ul>{d.exceptions.map((x) => <li key={x}>{x}</li>)}</ul></dd></>}
            <dt>Still open at the time</dt><dd>{d.openPoints.length ? <ul>{d.openPoints.map((p) => <li key={p}>{p}</li>)}</ul> : 'Nothing.'}</dd>
            <dt>Appetite guide</dt><dd>Version <Link href={`/guide?v=${d.guideVersion}`}>{d.guideVersion}</Link>{d.gaps?.length ? <>. It did not cover: {d.gaps.join('; ')}.</> : ''}</dd>
          </dl>
          <h2>Information used</h2>
          <p>The facts as they stood when the decision was made.</p>
          <table><thead><tr><th>Fact</th><th>Value</th><th>Found in</th></tr></thead><tbody>
            {run?.result?.facts.map((f, i, all) => <Fragment key={f.key}>{f.subject && f.subject !== all[i - 1]?.subject && <tr className="group"><th colSpan={3} scope="colgroup">{f.scope === 'claim' ? `Claim, ${f.subject}` : f.subject}</th></tr>}<tr><td>{f.label}</td><td>{f.value}{(f.state === 'corrected' || f.state === 'settled') && <small> {STATE_TEXT[f.state].toLowerCase()}, not {sidesOf(f).filter((x) => x.norm !== f.norm).map((x) => x.value).join(' or ')}</small>}{f.value === null && (f.state === 'conflict' ? [...new Set(f.mentions.map((m) => m.value))].join(' or ') : 'Not found')}</td><td>{[...new Set(f.mentions.map((m) => source(d, m.evidence)))].join('; ') || 'No document'}</td></tr></Fragment>)}
          </tbody></table>
          <h2>Documents</h2>
          <table><thead><tr><th>Name</th><th>Fingerprint (SHA-256)</th></tr></thead><tbody>{d.documents.map((x) => <tr key={x.sha256}><td>{x.name}</td><td className="hash">{x.sha256}</td></tr>)}</tbody></table>
        </>
      ) : <p className="verdict">No decision has been made on this file yet.</p>}
      <h2>What happened</h2>
      <ol className="events">{events.map((e) => <li key={e.seq}><time>{when(e.at)}</time><b>{nameOf(e.actor)}</b><span>{say(e)}</span>
        {(e.type === 'asked_broker' || e.type === 'broker_replied') && <details><summary>Read the message</summary><b>{e.payload.subject as string}</b><pre>{e.payload.body as string}</pre></details>}
        {e.type === 'prepared' && <small>{[...new Map((e.payload as PreparedEvent).agents.map((a) => [a.key, a])).values()].map((a) => `${a.key === 'reader' ? 'Reader' : 'Analyst'}: ${a.model}, instructions ${a.version}`).join('. ')}</small>}
      </li>)}</ol>
      <p className={broken ? 'seal bad' : 'seal'}>{broken ? `Entry ${broken} does not match the ones around it. This record has been altered.` : `All ${events.length} entries were checked just now and none has been altered.`}</p>
    </main>
  );
}
