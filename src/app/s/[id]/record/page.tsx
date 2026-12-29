import { Fragment } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { EventRow } from '@/db/events';
import { listUsers } from '@/db/queries';
import { DIFFER_TEXT, ROLE_NAME } from '@/domain/authority';
import { sidesOf } from '@/domain/facts';
import { recordOf, type Decision } from '@/domain/record';
import type { Evidence, Fact, User } from '@/domain/types';
import { mayNotWrite } from '@/domain/broker';
import { policyStateOf } from '@/domain/policy';
import { nextFor } from '@/domain/queue';
import { Next } from '@/ui/Keys';
import { PolicyLine } from '@/ui/Owner';
import { Print } from '@/ui/Print';
import { STATE_TEXT } from '@/ui/words';
import { when } from '@/ui/time';
import { requireUser } from '../../../session';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Record' };

type PreparedEvent = { recommendation: { action: string }; changes?: { what: string; was: string; now: string }[]; factsFound: number; rejected: number; readOn?: string; agents: { step: string; key: string; model: string; version: string }[] };
const DID = { quote: 'decided to quote', decline: 'declined', refer: 'referred' } as const;
const REC: Record<string, string> = { quote: 'Quote', decline: 'Decline', refer: 'Refer', ask_broker: 'Ask the broker before deciding' };
const lower = (s: string) => s.toLowerCase();

export default async function Record({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ at?: string }> }) {
  const user = await requireUser();
  const { id } = await params, at = Number((await searchParams).at) || undefined;
  const [r, users, next, policy] = await Promise.all([recordOf(id, at), listUsers(), nextFor(user, id), policyStateOf(id)]);
  if (!r) notFound();
  const { s, events, decision: d, result: p, docs, past } = r;
  const nameOf = (a: string) => (a === 'agents' ? 'Agents' : a === 'policy-system' ? 'Policy system' : a.startsWith('broker:') ? s.broker : users.find((u) => u.id === a)?.name ?? a);
  const verdict = d && `${d.by.name}, ${lower(ROLE_NAME[d.by.role])}, ${DID[d.outcome]}${d.outcome === 'refer' ? ` this file to the ${lower(ROLE_NAME[d.referredTo!])}` : d.outcome === 'decline' ? ' this file' : ''} on ${when(r.decidedAt!)}.`;
  /** Where a value was found, and the words that say it. */
  const source = (e: Evidence, f: Fact) => {
    const name = docs[Number(e.docId.split('-').at(-1)) - 1]?.name ?? 'Unknown document';
    const place = !/\.(pdf|xlsx)$/i.test(name) ? name : `${name}, ${e.cell ? `cell ${e.cell}` : `page ${e.page}`}`;
    return { place, words: e.quote && e.quote !== f.value ? e.quote : null };
  };
  return (
    <main className="record">
      <nav><Link href={`/s/${id}`}>Back to the file</Link><a href={`/api/submissions/${id}/record${past ? `?at=${r.seq}` : ''}`}>Download the data</a><Print /></nav>
      {past && <p className="past"><b>This is the file as it stood on {when(r.moment.at)}</b>, right after entry {r.seq} of {r.total}. Nothing that came later is shown. <Link href={`/s/${id}/record`}>See the latest</Link></p>}
      <h1>{s.insured}</h1>
      <p className="verdict">{r.reopened ? `${nameOf(r.reopened.actor)} reopened this file on ${when(r.reopened.at)}. Before that, ${verdict}` : verdict ?? 'No decision had been made on this file.'}</p>
      {!past && policy && <PolicyLine id={id} state={policy} may={!mayNotWrite(user)} />}
      {!past && user.role !== 'compliance' && <p className="onward"><Next file={next} big /></p>}
      <dl>
        {d && <><dt>Why</dt><dd className="reason">{d.reason}</dd>
          <dt>What drove it</dt><dd><ul>{d.reliedOn.points.map((x) => <li key={x.title}>{x.title}</li>)}{d.reliedOn.facts.map((f) => <li key={f.key}>{f.subject ? `${f.subject}, ${lower(f.label)}` : f.label}: {f.value ?? lower(STATE_TEXT[f.state])}</li>)}</ul></dd></>}
        {d && !!d.exceptions?.length && <><dt>Exceptions approved</dt><dd><ul>{d.exceptions.map((x) => <li key={x}>{x}</li>)}</ul></dd></>}
        {p && <><dt>What the agents recommended</dt><dd>{p.recommendation ? `${REC[p.recommendation.action]}. ${p.recommendation.summary}` : `Nothing. ${p.byHand?.name ?? 'A person'} worked this file by hand: “${p.byHand?.note}”`} {d && !d.followed && !r.newer && <b>{d.by.name} decided differently{d.differ ? `: “${DIFFER_TEXT[d.differ]}”` : ''}.</b>}</dd>
          <dt>{d && !r.newer ? 'Still open at the time' : 'Open on the file'}</dt><dd>{p.openPoints.length ? <ul>{p.openPoints.map((o) => <li key={o.id}>{o.title}</li>)}</ul> : 'Nothing.'}</dd>
          <dt>Appetite guide</dt><dd>Version <Link href={`/guide?v=${r.run!.guide_version}`}>{r.run!.guide_version}</Link>{p.gaps?.length ? <>. It did not cover: {p.gaps.map((g) => g.topic).join('; ')}.</> : ''}</dd></>}
      </dl>
      {p ? <><h2>Information used</h2>
        <p>{r.newer ? 'The facts since the file was last checked. The decision above rests on earlier ones: open that entry below to see them.' : d ? 'The facts as they stood when the decision was made.' : 'The facts as they stood at this point.'}</p>
        <table><thead><tr><th>Fact</th><th>Value</th><th>Found in</th></tr></thead><tbody>
          {p.facts.map((f, i, all) => <Fragment key={f.key}>{f.subject && f.subject !== all[i - 1]?.subject && <tr className="group"><th colSpan={3} scope="colgroup">{f.scope === 'claim' ? `Claim, ${f.subject}` : f.subject}</th></tr>}
            <tr><td>{f.label}</td><td>{f.value}{(f.state === 'corrected' || f.state === 'settled') && f.mentions.length > 0 && <small> {lower(STATE_TEXT[f.state])}, not {sidesOf(f).filter((x) => x.norm !== f.norm).map((x) => x.value).join(' or ')}</small>}{f.value === null && (f.state === 'conflict' ? [...new Set(f.mentions.map((m) => m.value))].join(' or ') : 'Not found')}</td>
              <td>{!f.mentions.length && p.byHand ? `Entered by ${p.byHand.name}` : f.mentions.length ? <ul>{[...new Map(f.mentions.map((m) => source(m.evidence, f)).map((x) => [x.place + x.words, x])).values()].map((x) => <li key={x.place + x.words}>{x.place}{x.words && <small>“{x.words}”</small>}</li>)}</ul> : 'No document'}</td></tr></Fragment>)}
        </tbody></table></> : <p>The agents had not read the file yet.</p>}
      <h2>Documents</h2>
      <table><thead><tr><th>Name</th><th>Fingerprint (SHA-256)</th></tr></thead><tbody>{docs.map((x) => <tr key={x.sha256}><td>{x.id ? <a href={`/api/docs/${x.id}`}>{x.name}</a> : x.name}{x.late && <small>Arrived after the decision</small>}</td><td className="hash">{x.sha256}</td></tr>)}</tbody></table>
      <h2>What happened</h2>
      <ol className="events">{events.map((e) => <li key={e.seq}><time>{when(e.at)}</time><b>{nameOf(e.actor)}</b><span>{say(e, users)}</span>
        {(e.type === 'asked_broker' || e.type === 'broker_replied') && <details><summary>Read the message</summary><b>{e.payload.subject as string}</b><pre>{e.payload.body as string}</pre></details>}
        {e.type === 'prepared' && <small>{[...new Map((e.payload as PreparedEvent).agents.map((a) => [a.key, a])).values()].map((a) => `${a.key === 'reader' ? 'Reader' : 'Analyst'}: ${a.model}, instructions ${a.version}`).join('. ')}</small>}
        {e.seq !== r.seq && <Link className="then" href={`/s/${id}/record?at=${e.seq}`}>The file at this point</Link>}
      </li>)}</ol>
      {r.problems.length ? <div className="seal bad"><p>This record has been altered.</p><ul>{r.problems.map((x) => <li key={x}>{x}</li>)}</ul></div>
        : <p className="seal">All {r.total} entries, the facts behind them and every document were checked just now, and none has been altered.</p>}
    </main>
  );
}

const unread = (e: EventRow) => { const bad = (e.payload.documents as { name: string; problem?: string }[]).filter((d) => d.problem); return bad.length ? ` Not read, or not in full: ${bad.map((d) => d.name).join(', ')}.` : ''; };

function say(e: EventRow, users: User[]): string {
  switch (e.type) {
    case 'received': { const n = (e.payload.documents as unknown[]).length - 1, x = e.payload as { addedBy?: unknown; from: string; address: string }, files = `${n} attachment${n === 1 ? '' : 's'}`; return `${x.addedBy ? `Added this submission from ${x.from} (${x.address}), with ${files}.` : `Sent the submission with ${files}.`}${unread(e)}`; }
    case 'prepared': { const p = e.payload as PreparedEvent; return `Read the file and found ${p.factsFound} facts. ${p.rejected ? `${p.rejected} statement${p.rejected > 1 ? 's were' : ' was'} dropped because the words could not be found. ` : ''}${p.changes?.length ? `Changed: ${p.changes.map((c) => `${c.what}, ${c.was} to ${c.now}`).join('; ')}. ` : ''}Recommended: ${lower(REC[p.recommendation.action])}.${p.readOn ? ` They read it on ${when(p.readOn)}, and a reset of the demo put that reading back.` : ''}`; }
    case 'decision': { const x = e.payload as Decision; return `${x.outcome === 'refer' ? `Referred to the ${lower(ROLE_NAME[x.referredTo!])}` : x.outcome === 'quote' ? 'Decided to quote' : 'Declined'}. “${x.reason}”`; }
    case 'reopened': return `Reopened the file. “${e.payload.reason as string}”`;
    case 'settled': { const x = e.payload as { picks: { subject: string; label: string; value: string; instead: string[] }[]; reason: string }; return `${x.picks.map((p) => `Settled ${p.subject ? `${p.subject}, ` : ''}${lower(p.label)} as ${p.value}, not ${p.instead.join(' or ')}`).join('. ')}. “${x.reason}”`; }
    case 'guide_applied': { const x = e.payload as { from: string; to: string }; return `Had the file checked against guide version ${x.to}, instead of ${x.from}.`; }
    case 'asked_broker': { const x = e.payload as { edited: boolean; drafted: unknown; promisesAccepted: string[] }; return `Wrote to the broker. ${!x.drafted ? 'The agents had not drafted anything.' : x.edited ? 'The agents’ draft was changed first.' : 'The agents’ draft was sent as written.'}${x.promisesAccepted.length ? ` Confirmed wording that could read as a promise: “${x.promisesAccepted.join(' ')}”` : ''}`; }
    case 'broker_replied': { const x = e.payload as { documents: { name: string }[]; afterDecision: boolean }; return `Replied with ${x.documents.map((d) => d.name).join(' and ')}.${x.afterDecision ? ' This came after the decision, which was not reopened.' : ''}${unread(e)}`; }
    case 'by_hand': { const x = e.payload as { total: string; met: number; notMet: string[]; unchecked: string[]; note: string }; return `Worked the file by hand, because the agents could not. Total insured value ${x.total}. ${x.met} clause${x.met === 1 ? '' : 's'} met${x.notMet.length ? `, not met: ${x.notMet.join(', ')}` : ''}${x.unchecked.length ? `, not checked: ${x.unchecked.join(', ')}` : ''}. “${x.note}”`; }
    case 'assigned': { const x = e.payload as { to: string | null; from: string | null }; const by = users.find((u) => u.id === e.actor)?.name; return !x.to ? 'Put the file back for anyone to take.' : x.to === by ? `Took the file${x.from ? ` over from ${x.from}` : ''}.` : `Gave the file to ${x.to}.`; }
    case 'entered': { const x = e.payload as { ref: string; status: string; values: number }; return `Entered it as ${x.ref}, ${lower(x.status)}, with ${x.values} values.`; }
    default: return e.type;
  }
}
