'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import { applyGuideAction, decideAction } from '@/app/actions';
import { DIFFER_TEXT, followsAdvice } from '@/domain/authority';
import { claimsOf, locationsOf, sidesOf } from '@/domain/facts';
import { fieldOf } from '@/domain/fields';
import { display } from '@/domain/normalize';
import type { Change, Differ, Doc, Evidence, Fact, Outcome, Prepared } from '@/domain/types';
import type { PolicyState } from '@/domain/policy';
import type { Rival } from '@/domain/queue';
import { Ask, Waiting, type Sent } from './Ask';
import { ByHand, type ClauseText } from './ByHand';
import { DocView } from './DocView';
import { Decided, Moved, useMoved } from './Live';
import { Help, Next, useKeys } from './Keys';
import { Owner, PolicyLine, type Person } from './Owner';
import { Plots } from './Plots';
import { docNames, SettleForm, Sides } from './Settle';
import { RULE_TEXT, STALLED, STATE_TEXT } from './words';

type Props = {
  submission: { id: string; insured: string; broker: string; version: number; status: string; waited: string; referredTo: string | null };
  docs: Doc[]; prepared: Prepared | null; run: { id: string; status: string; error: string | null } | null;
  stops: Record<Outcome, string | null> | null; referTarget: string;
  changes: Change[] | null; mayWrite: boolean; sent: Sent | null; canPlay: boolean;
  cause: Cause | null; guide: { now: string; used: string };
  referral: { name: string; ago: string; reason: string; drove: string[] } | null; exceptions: string[]; me: string;
  owner: string | null; people: Person[]; rivals: Rival[]; next: { id: string; insured: string } | null; policy: PolicyState | null;
  clauses: ClauseText[];
  decided: { said: string; mayNot: string | null; late: boolean } | null;
};
type Cause = 'broker_replied' | 'settled' | 'guide_applied' | 'reopened';
const CHANGED = { reopened: 'What changed since it was decided', broker_replied: 'What the broker’s reply changed', settled: 'What settling it changed', guide_applied: 'What the new guide changed' } as const;
const ADVICE = { quote: 'Quote this', decline: 'Decline this', refer: 'Refer this', ask_broker: 'Ask the broker first' } as const;
const HELP: [string, string][] = [['j', 'Next open point, and show its words'], ['k', 'Previous open point'], ['[ ]', 'Previous or next document'], ['a', 'Write to the broker'], ['q', 'Quote'], ['d', 'Decline'], ['r', 'Refer'], ['x', 'Mark the open point as what drove it'], ['Ctrl Enter', 'Save the decision'], ['Esc', 'Cancel'], ['t', 'Take this file'], ['n', 'Next file for you'], ['?', 'Show this list']];
const VERB = { quote: 'Quote', decline: 'Decline', refer: 'Refer' } as const;

export function Desk({ submission: s, docs, prepared: p, run, stops, referTarget, changes, mayWrite, sent, canPlay, cause, guide, referral, exceptions, decided, me, owner, people, rivals, next, policy, clauses }: Props) {
  const moved = useMoved(s.id, { version: s.version, status: s.status, runId: run?.id ?? null, guide: guide.now });
  const letter = useRef<HTMLTextAreaElement>(null);
  const [writing, setWriting] = useState(false);
  const [docId, setDocId] = useState(docs[0].id);
  const [marks, setMarks] = useState<Evidence[]>([]);
  const [view, setView] = useState('Account');
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  // On a phone the documents are below the file, so the screen goes there, and the way back leads to the same spot.
  const papers = useRef<HTMLDivElement>(null), left = useRef(0);
  const visit = (doc: string) => { setDocId(doc); if (matchMedia('(max-width: 960px)').matches) { left.current = scrollY; papers.current?.scrollIntoView(); } };
  const show = (e: Evidence[]) => { if (!e.length) return; setMarks(e); visit(e[0].docId); };
  const toggle = (k: string) => setPicked((x) => (x.includes(k) ? x.filter((y) => y !== k) : [...x, k]));
  const [sides, setSides] = useState<Record<string, string>>({});
  const done = s.status === 'decided';
  const disputes = p?.facts.filter((f) => f.state === 'conflict') ?? [];
  const canSettle = guide.now === guide.used && !done && !sent && mayWrite;
  const canAsk = !!p && !done && !sent && mayWrite;
  const write = () => { setWriting(true); setTimeout(() => { letter.current?.focus({ preventScroll: true }); letter.current?.closest('section')?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }); };
  const [at, setAt] = useState(-1); const points = p?.openPoints ?? [];
  const go = (d: number) => { if (!points.length) return; const i = Math.max(0, Math.min(points.length - 1, at + d)); setAt(i); show(points[i].evidence); document.querySelectorAll<HTMLElement>('.points > ul > li')[i]?.focus(); };
  const turn = (d: number) => { const i = docs.findIndex((x) => x.id === docId); setDocId(docs[Math.max(0, Math.min(docs.length - 1, i + d))].id); };
  useKeys({ j: () => go(1), k: () => go(-1), '[': () => turn(-1), ']': () => turn(1), x: !!outcome && !!points[at] && (() => toggle(points[at].id)), a: canAsk && !outcome && write });
  const groups = p ? ['Account', ...locationsOf(p.facts), ...(claimsOf(p.facts).length ? ['Claims'] : []), 'Guide'] : [];
  const inView = (f: Fact) => (view === 'Account' ? f.scope === 'account' : view === 'Claims' ? f.scope === 'claim' : f.scope === 'location' && f.subject === view);

  return (
    <main className="desk">
      <div className="work">
        <div className="title"><h1>{s.insured}</h1><p>{s.broker}. {done ? 'Decided.' : `Received ${s.waited} ago.`} {s.referredTo && !done && `Referred to the ${s.referredTo.toLowerCase()}. `}<Link href={`/s/${s.id}/record`}>Record</Link></p>
          <div className="tools">{!done && <Owner id={s.id} owner={owner} me={me} people={people} />}<Next file={next} /><Help keys={HELP} /></div></div>
        {rivals.map((r) => <section key={r.id} className="referral"><b>{r.broker} also sent us this business</b><p>{r.differs.length ? 'The two brokers tell us different things:' : 'Quoting both would put two of our prices in front of one customer.'}</p>
          {r.differs.length > 0 && <table className="differs"><thead><tr><th /><th>{s.broker}</th><th>{r.broker}</th></tr></thead><tbody>{r.differs.map((d) => <tr key={d.label}><th>{d.label}</th><td>{d.here}</td><td>{d.there}</td></tr>)}</tbody></table>}
          {r.outside.map((x) => <p key={x}><b>From {r.broker}’s papers:</b> {x}</p>)}
          <Link href={`/s/${r.id}`}>Open the file from {r.broker}</Link></section>)}
        {done && policy && <PolicyLine id={s.id} state={policy} may={mayWrite} />}
        {!p ? <Reading id={s.id} docs={docs} run={run} cause={cause} may={mayWrite} version={s.version} clauses={clauses} /> : (
          <>
            {referral && <section className="referral"><b>{referral.name} referred this to you or your colleagues {referral.ago} ago</b><p>“{referral.reason}”</p><small>What drove it: {referral.drove.join('; ')}</small></section>}
            {p.byHand && <section className="referral"><b>{p.byHand.name} worked this file by hand</b><p>“{p.byHand.note}”</p>{mayWrite && !done && !sent && <Again id={s.id} />}</section>}
            <Plots facts={p.facts} active={view} onPick={setView} />
            {sent && <Waiting id={s.id} broker={s.broker} sent={sent} canPlay={canPlay && mayWrite} />}
            {changes && <section className="changes"><h2>{CHANGED[cause ?? 'broker_replied']}</h2>
              {changes.length ? <ul>{changes.map((c) => <li key={c.what} className={c.good ? 'good' : 'bad'}><span>{c.what}</span>{c.evidence.length ? <button className="value" onClick={() => show(c.evidence.slice(-1))}>{c.now}</button> : <b>{c.now}</b>}<small>was {c.was}</small></li>)}</ul> : <p>Nothing on the file changed.{cause === 'broker_replied' && ' Read the reply to see what the broker said.'}</p>}</section>}
            <section className="points"><h2>{!p.openPoints.length ? 'Nothing is open on this file' : done ? 'What was open when it was decided' : 'What stands between you and a decision'}</h2>
              <ul>{p.openPoints.map((o) => { const torn = o.kind === 'conflict' && o.factKeys.length === 1 ? disputes.find((f) => f.key === o.factKeys[0]) : undefined; return (
                <li key={o.id} className={o.kind} tabIndex={-1}>
                  {outcome && <input type="checkbox" aria-label={`This drove the decision: ${o.title}`} checked={picked.includes(o.id)} onChange={() => toggle(o.id)} />}
                  <div><b>{o.title}</b>{o.why && <p>{o.why}</p>}{torn ? <Sides fact={torn} docs={docs} show={show} picked={sides[torn.key]} onPick={canSettle ? (n) => setSides((x) => ({ ...x, [torn.key]: n })) : undefined} /> : o.evidence.length > 0 && <button className="link" onClick={() => show(o.evidence)}>{o.evidence.length > 1 ? 'Show the words' : 'Show where'}</button>}{o.docId && <button className="link" onClick={() => visit(o.docId!)}>Go to the document</button>}</div>
                </li>); })}</ul>
            </section>
            <section className="facts">
              <div className="tabs" role="tablist">{groups.map((g) => <button key={g} role="tab" aria-selected={view === g} onClick={() => setView(g)}>{g}</button>)}</div>
              {view === 'Guide' ? (
                <table><tbody>{p.rules.map((r) => <tr key={r.clause} className={r.result}><th>{r.clause} {r.title}</th><td>{r.evidence.length ? <button className="value" onClick={() => show(r.evidence)}>{r.why}</button> : r.why}</td><td className="state">{RULE_TEXT[r.result]}</td></tr>)}{p.gaps?.map((g) => <tr key={g.topic} className="not_covered"><th>No clause</th><td><button className="value" onClick={() => show(g.evidence)}>{g.topic}</button></td><td className="state">{RULE_TEXT.not_covered}</td></tr>)}</tbody></table>
              ) : (
                <table><tbody>{p.facts.filter(inView).map((f) => (
                  <tr key={f.key} className={f.state}>
                    {outcome && <td className="pick"><input type="checkbox" aria-label={`This drove the decision: ${f.label}`} checked={picked.includes(f.key)} onChange={() => toggle(f.key)} /></td>}
                    <th>{f.label}{view === 'Claims' && claimsOf(p.facts).length > 1 && <small>{f.subject}</small>}</th>
                    <td>{f.state === 'missing' ? 'Nobody has told us' : !f.mentions.length ? f.value : f.state === 'conflict' ? <Sides fact={f} docs={docs} show={show} /> : <Settled fact={f} docs={docs} show={show} />}</td>
                    <td className="state">{STATE_TEXT[f.state]}</td>
                  </tr>))}</tbody></table>
              )}
            </section>
            {canAsk && (p.brokerDraft || writing) && <Ask id={s.id} runId={run!.id} version={s.version} broker={s.broker} draft={p.brokerDraft} boxRef={letter} />}
            {moved ? <Moved news={moved} /> : decided ? <Decided id={s.id} {...decided} /> : !done && !sent && guide.now !== guide.used ? <GuideChanged id={s.id} version={s.version} guide={guide} may={mayWrite} /> : Object.keys(sides).length > 0 ? <section className="decide" aria-label="Settle a disagreement"><SettleForm id={s.id} runId={run!.id} version={s.version} picks={sides} total={disputes.length} clear={() => setSides({})} /></section> : !done && stops && <Decide {...{ s, p, runId: run!.id, stops, referTarget, outcome, setOutcome, picked, exceptions, me }} warn={rivals.filter((r) => r.outside.length).map((r) => r.broker)} other={owner && owner !== me ? people.find((x) => x.id === owner)?.name : undefined} show={show} still={writing && canAsk} ask={canAsk && <button className={p.recommendation?.action === 'ask_broker' ? 'go' : undefined} onClick={write}>Ask the broker</button>} waiting={!!sent} />}
          </>
        )}
      </div>
      <DocView back={() => scrollTo(0, left.current)} boxRef={papers} docs={docs} docId={docId} onDoc={(d) => { setDocId(d); }} marks={marks} kinds={p?.docKinds} />
    </main>
  );
}

/** A value, and what else was said about it before it was corrected or settled. */
function Settled({ fact: f, docs, show }: { fact: Fact; docs: Doc[]; show: (e: Evidence[]) => void }) {
  const all = sidesOf(f), mine = all.find((x) => x.norm === f.norm), others = f.state === 'corrected' || f.state === 'settled' ? all.filter((x) => x !== mine) : [];
  return <><button className="value" onClick={() => show((mine && others.length ? mine.mentions : f.mentions).map((m) => m.evidence))}>{f.value}</button>
    {others.map((x) => <small key={x.norm}>Not <button className="value" onClick={() => show(x.mentions.map((m) => m.evidence))}>{display(fieldOf(f.scope, f.field)!.kind, x.value)}</button>, as in {docNames(docs, x.mentions.map((m) => m.evidence))}</small>)}</>;
}

function GuideChanged({ id, version, guide, may }: { id: string; version: number; guide: { now: string; used: string }; may: boolean }) {
  const [error, setError] = useState(''); const [busy, start] = useTransition(); const router = useRouter();
  const go = () => start(async () => { const r = await applyGuideAction(id, version); if ('error' in r) setError(r.error); else router.refresh(); });
  return <section className="decide stale"><b>The appetite guide has changed</b><p>This file was checked against version {guide.used}. Version <Link href="/guide">{guide.now}</Link> is now in force, so it must be checked again before anyone decides.</p>
    {may && <button className="go" onClick={go} disabled={busy}>{busy ? 'Starting' : 'Check it again'}</button>}{error && <p className="problem" role="alert">{error}</p>}</section>;
}

function Decide({ s, p, runId, stops, referTarget, outcome, setOutcome, picked, show, ask, waiting, still, exceptions, me, other, warn }: { warn: string[]; other?: string; me: string; exceptions: string[]; still: boolean; ask: ReactNode; waiting: boolean; s: Props['submission']; p: Prepared; runId: string; stops: Record<Outcome, string | null>; referTarget: string; outcome: Outcome | null; setOutcome: (o: Outcome | null) => void; picked: string[]; show: (e: Evidence[]) => void }) {
  const [reason, setReason] = useState(''); const [error, setError] = useState(''); const [busy, start] = useTransition(); const router = useRouter();
  const [differ, setDiffer] = useState<Differ | ''>(''); const [approve, setApprove] = useState(false); const kept = `reason:${me}:${s.id}`;
  // The reason survives a reload, so a file that changes underneath someone does not cost them their words.
  useEffect(() => { try { setReason(sessionStorage.getItem(kept) ?? ''); } catch { /* storage is off */ } }, [kept]);
  const write = (v: string) => { setReason(v); setError(''); try { sessionStorage.setItem(kept, v); } catch { /* storage is off */ } };
  const against = !!outcome && !followsAdvice(p.recommendation?.action, outcome, !stops.quote), bends = outcome === 'quote' ? exceptions : [];
  const r = p.recommendation; const nobody = stops.quote && stops.decline && stops.refer;
  // The points to tick have to be on screen while the reason is being written.
  const choose = (o: Outcome) => { setOutcome(o); setTimeout(() => document.querySelector('.points')?.scrollIntoView({ block: 'start' })); };
  useKeys({ q: !outcome && !stops.quote && (() => choose('quote')), d: !outcome && !stops.decline && (() => choose('decline')), r: !outcome && !stops.refer && (() => choose('refer')), Escape: !!outcome && (() => setOutcome(null)) });
  const send = () => start(async () => {
    setError('');
    const res = await decideAction({ submissionId: s.id, runId, version: s.version, outcome, reason, reliedOn: picked, differ: against && differ ? differ : null, exceptionsAccepted: approve });
    if ('error' in res) setError(res.error); else { try { sessionStorage.removeItem(kept); } catch { /* storage is off */ } router.push(`/s/${s.id}/record`); }
  });
  return (
    <section className={still ? 'decide still' : 'decide'} aria-label="Decision">
      {!outcome && !r && <div className="advice"><b>No advice from the agents</b><p>They did not read this file. What a person found is above.</p></div>}
      {!outcome && r && <div className="advice"><b>{waiting && r.action === 'ask_broker' ? 'Wait for the broker' : ADVICE[r.action]}</b><p>{r.summary}</p>
        <details><summary>Why the agents suggest this</summary><ul>{r.reasons.map((x) => <li key={x.text}>{x.text} {x.evidence.length > 0 && <button className="link" onClick={() => show(x.evidence)}>Show</button>}</li>)}</ul></details></div>}
      {nobody ? <>{ask && <div className="choices">{ask}</div>}<p className="stop">{stops.decline}</p></> : !outcome ? (
        <><div className="choices">{ask}{(['quote', 'decline', 'refer'] as Outcome[]).map((o) => <button key={o} disabled={!!stops[o]} onClick={() => choose(o)}>{VERB[o]}</button>)}</div>
          {stops.quote && <p className="stop">{stops.quote}</p>}</>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); send(); }} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setOutcome(null); } if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (!busy) send(); } }}>
          {outcome === 'quote' && warn.length > 0 && <p className="problem">{warn.join(' and ')} told us something about this business that is outside the guide. See the top of this file.</p>}
          {other && <p>{other} has this file. You can still decide it.</p>}
          <label htmlFor="reason">Why are you {{ quote: 'quoting', decline: 'declining', refer: `referring this to the ${referTarget}` }[outcome]}?</label>
          <textarea id="reason" autoFocus rows={3} maxLength={2000} value={reason} onChange={(e) => write(e.target.value)} />
          {against && r && <div className="differ"><label htmlFor="differ">The agents suggested: {ADVICE[r.action].toLowerCase()}. Why do you see it differently?</label>
            <select id="differ" value={differ} onChange={(e) => { setDiffer(e.target.value as Differ); setError(''); }}><option value="" disabled>Choose one</option>{Object.entries(DIFFER_TEXT).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></div>}
          {bends.length > 0 && <div className="risky"><b>This makes {bends.length > 1 ? `${bends.length} exceptions` : 'an exception'} to the guide</b><ul>{bends.map((b) => <li key={b}>{b}</li>)}</ul><label><input type="checkbox" checked={approve} onChange={(e) => { setApprove(e.target.checked); setError(''); }} /> I approve {bends.length > 1 ? 'these exceptions' : 'this exception'}</label></div>}
          <p>{picked.length ? `${picked.length} marked as driving this decision.` : 'Tick the open points or facts above that drove this.'}</p>
          {error && <p className="problem" role="alert">{error}</p>}
          <div className="choices"><button className="go" disabled={busy}>{busy ? 'Saving' : { quote: 'Quote', decline: 'Decline', refer: `Refer to ${referTarget}` }[outcome]}</button><button type="button" onClick={() => { setOutcome(null); setError(''); }}>Cancel</button></div>
        </form>
      )}
    </section>
  );
}

/** For a file worked by hand while the agents were down. */
function Again({ id }: { id: string }) {
  const router = useRouter(); const [error, setError] = useState(''); const [busy, start] = useTransition();
  const go = () => start(async () => { const r = await fetch(`/api/submissions/${id}/prepare`, { method: 'POST' }).then((x) => x.json()).catch(() => ({ error: 'The server could not be reached.' })); if (r.error) setError(r.error); else router.refresh(); });
  return <><button className="link" disabled={busy} onClick={go}>Have the agents read it now</button>{error && <span className="problem" role="alert"> {error}</span>}</>;
}

function Reading({ id, docs, run, cause, may, version, clauses }: { may: boolean; version: number; clauses: ClauseText[]; id: string; docs: Doc[]; run: Props['run']; cause: Props['cause'] }) {
  const router = useRouter(); const [steps, setSteps] = useState<string[]>([]); const [going, setGoing] = useState(run?.status === 'running'); const [error, setError] = useState(run?.status === 'failed' ? run.error : null); const [hand, setHand] = useState(false);
  useEffect(() => {
    if (!going) return;
    const t = setInterval(async () => {
      const r = await fetch(`/api/submissions/${id}/status`).then((x) => x.json()).catch(() => null);
      if (!r?.run) return;
      setSteps(r.run.steps);
      if (r.run.status === 'done') router.refresh();
      if (r.run.status === 'failed' || r.run.stalled) { setGoing(false); setError(r.run.error ?? STALLED); }
    }, 1500);
    return () => clearInterval(t);
  }, [going, id, router]);
  const begin = async () => {
    setError(null); setSteps([]);
    const r = await fetch(`/api/submissions/${id}/prepare`, { method: 'POST' }).then((x) => x.json()).catch(() => ({ error: 'The server could not be reached.' }));
    if (r.error) setError(r.error); else setGoing(true);
  };
  const readable = docs.filter((d) => d.pages.some((p) => p.lines.length)), all = [...readable.map((d) => ({ step: `read:${d.ordinal}`, text: `Read ${d.name}` })), { step: 'analyse', text: 'Compare, check the guide and draft' }];
  if (hand) return <ByHand id={id} version={version} clauses={clauses} cancel={() => setHand(false)} />;
  return (
    <section className="reading">
      {error && <p className="problem" role="alert">{error}{run && ' What they had finished is kept.'}</p>}
      {going ? <><h2>{cause === 'broker_replied' ? 'The agents are reading the reply' : cause ? 'The agents are checking the file again' : 'The agents are reading this file'}</h2><ul>{all.map((a) => <li key={a.step} className={steps.includes(a.step) ? 'done' : ''}>{a.text}<span>{steps.includes(a.step) ? 'Done' : 'Working'}</span></li>)}</ul><p>You can read the documents yourself meanwhile.</p></>
        : <><h2>{error ? 'Not finished' : 'Not read yet'}</h2><p>The agents will read {readable.length === 1 ? 'the one document' : `${readable.length === docs.length ? 'all ' : ''}${readable.length} documents`}{readable.length < docs.length && ` out of ${docs.length}, because the rest cannot be read`}{readable.length > 1 && ', compare them'}, check the appetite guide and prepare the file for a decision.</p>{may && <div className="choices"><button className="go" onClick={begin}>{error ? 'Try again' : 'Prepare this file'}</button>{error && run && <button onClick={() => setHand(true)}>Work it by hand</button>}</div>}</>}
    </section>
  );
}
