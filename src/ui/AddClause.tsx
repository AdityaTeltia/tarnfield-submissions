'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { publishClauseAction } from '@/app/actions';
import { SECTIONS } from '@/domain/guide';

export type GapView = { submissionId: string; insured: string; topic: string; why: string };

/** The questions agents could not answer from the guide, and a way for the chief to answer them once, for every file. */
export function AddClause({ base, may, gaps }: { base: string; may: boolean; gaps: GapView[] }) {
  const [on, setOn] = useState<GapView | 'plain' | null>(null);
  const [title, setTitle] = useState(''); const [text, setText] = useState(''); const [section, setSection] = useState(1);
  const [error, setError] = useState(''); const [busy, start] = useTransition(); const router = useRouter();
  const open = (g: GapView | 'plain') => { setOn(g); setTitle(g === 'plain' ? '' : g.topic); setText(''); setError(''); };
  const send = () => start(async () => {
    const r = await publishClauseAction({ base, section, title, text, answers: on && on !== 'plain' ? { submissionId: on.submissionId, insured: on.insured, topic: on.topic } : null });
    if ('error' in r) setError(r.error); else router.refresh();
  });
  const form = (
    <form onSubmit={(e) => { e.preventDefault(); send(); }}>
      <label htmlFor="section">Section</label><select id="section" value={section} onChange={(e) => setSection(+e.target.value)}>{Object.entries(SECTIONS).map(([n, name]) => <option key={n} value={n}>{name}</option>)}</select>
      <label htmlFor="title">Title</label><input id="title" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
      <label htmlFor="text">What is acceptable, and what is not?</label><textarea id="text" rows={5} autoFocus maxLength={1000} value={text} onChange={(e) => { setText(e.target.value); setError(''); }} />
      <p className="soft">Publishing makes a new version for everyone. Files not yet decided must be checked against it first.</p>
      {error && <p className="problem" role="alert">{error}</p>}
      <div className="choices"><button className="go" disabled={busy}>{busy ? 'Publishing' : 'Publish new version'}</button><button type="button" onClick={() => setOn(null)}>Cancel</button></div>
    </form>
  );
  return (
    <>
      <ul className="gaps">{gaps.map((g) => { const mine = on !== null && on !== 'plain' && on.submissionId === g.submissionId && on.topic === g.topic; return (
        <li key={`${g.submissionId}${g.topic}`}><b>{g.topic}</b><p>{g.why}</p><p>Raised by <Link href={`/s/${g.submissionId}`}>{g.insured}</Link></p>
          {may && (mine ? form : <button className="link" onClick={() => open(g)}>Write a clause for this</button>)}</li>); })}</ul>
      {may && (on === 'plain' ? form : <button className="link" onClick={() => open('plain')}>Add another clause</button>)}
    </>
  );
}
