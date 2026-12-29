'use client';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { Footprints, type Lot } from './Building';
import { Help, useKeys } from './Keys';

export type Row = { id: string; insured: string; broker: string; why: string; value: string; needs: string | null; owner: string | null; age: string; late: boolean; alsoFrom: string[]; lots: Lot[] };
type Empty = { text: string; href: string; link: string };
export function QueueList({ groups, empty }: { groups: { title: string; rows: Row[] }[]; empty: Empty }) {
  const [find, setFind] = useState(''); const box = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null);
  const words = find.toLowerCase().split(/\s+/).filter(Boolean), fits = (r: Row) => words.every((w) => `${r.insured} ${r.broker} ${r.owner ?? ''}`.toLowerCase().includes(w));
  const shown = groups.map((g) => ({ ...g, rows: g.rows.filter(fits) })).filter((g) => g.rows.length);
  const step = (d: number) => { const all = [...(list.current?.querySelectorAll<HTMLAnchorElement>('li a') ?? [])], i = all.indexOf(document.activeElement as HTMLAnchorElement); all[i < 0 ? (d > 0 ? 0 : all.length - 1) : Math.max(0, Math.min(all.length - 1, i + d))]?.focus(); };
  useKeys({ j: () => step(1), k: () => step(-1), '/': () => box.current?.focus() });
  return (
    <div ref={list}>
      <div className="find"><input ref={box} type="search" aria-label="Find a submission" placeholder="Find a business, broker or person" value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setFind(''); e.currentTarget.blur(); } if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); step(1); } }} />
        <Help keys={[['j', 'Next submission'], ['k', 'Previous submission'], ['Enter', 'Open it'], ['/', 'Find'], ['?', 'Show this list']]} /></div>
      {shown.map((g) => <section key={g.title}><h2>{g.title} <span>{g.rows.length}</span></h2><ul>{g.rows.map((r) => (
        <li key={r.id}><Link href={`/s/${r.id}`}><div><b>{r.insured}</b><span>{r.broker}</span></div><div className="why">{r.why}{r.alsoFrom.length > 0 && <span>Also sent by {r.alsoFrom.join(' and ')}</span>}</div>
          <div className="lots"><Footprints lots={r.lots} /></div><div className="worth">{r.value}{r.needs && <span>{r.needs}</span>}</div><div className="who-has">{r.owner ?? <span>Nobody yet</span>}</div><div className={r.late ? 'num late' : 'num'}>{r.age}</div></Link></li>))}</ul></section>)}
      {!shown.length && <p className="none">{find ? <>Nothing open matches “{find}”. Decided files are in <Link href="/records">Records</Link>.</> : <>{empty.text} <Link href={empty.href}>{empty.link}</Link></>}</p>}
    </div>
  );
}
