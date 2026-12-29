'use client';
import { useEffect, useRef, useState, type Ref } from 'react';
import type { Doc, Evidence, Page } from '@/domain/types';

export function DocView({ back, boxRef, docs, docId, onDoc, marks, kinds }: { back: () => void; boxRef: Ref<HTMLDivElement>; docs: Doc[]; docId: string; onDoc: (id: string) => void; marks: Evidence[]; kinds?: Record<string, string> }) {
  const doc = docs.find((d) => d.id === docId) ?? docs[0];
  const box = useRef<HTMLDivElement>(null);
  const here = marks.filter((m) => m.docId === doc.id);
  const mark = here.map((m) => m.lineId + m.quote).join('|');
  const [drawn, setDrawn] = useState(0);
  useEffect(() => {
    const m = box.current?.querySelector('[data-mark]'), b = box.current;
    if (!m || !b) return;
    const r = m.getBoundingClientRect(), c = b.getBoundingClientRect();
    b.scrollTo({ top: b.scrollTop + r.top - c.top - c.height / 3, left: Math.max(0, b.scrollLeft + r.left - c.left - c.width / 3), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [mark, doc.id, drawn]);
  return (
    <section className="docs" aria-label="Documents" ref={boxRef}>
      <button className="link back" onClick={back}>Back to the file</button>
      <div className="tabs" role="tablist">{docs.map((d) => <button key={d.id} role="tab" aria-selected={d.id === doc.id} onClick={() => onDoc(d.id)}>{d.name.replace(/\.(pdf|xlsx)$/i, '')}{marks.some((m) => m.docId === d.id) && <i aria-label="has highlighted words" />}</button>)}</div>
      <div className="sheet" ref={box} tabIndex={0} aria-label={`${doc.name}${kinds?.[doc.id] ? `, ${kinds[doc.id].replace(/_/g, ' ')}` : ''}`}>
        {doc.problem && <p className="unread"><b>{doc.pages.some((p) => p.lines.length) ? 'Part of this was not read.' : 'The agents could not read this.'}</b> {doc.problem} <a href={`/api/docs/${doc.id}`} target="_blank" rel="noreferrer">Open the original</a></p>}
        {!doc.pages.length ? null : doc.format === 'pdf' ? <Pdf key={doc.id} doc={doc} marks={here} onDrawn={() => setDrawn((n) => n + 1)} /> : doc.format === 'xlsx' ? doc.pages.map((p) => <Sheet key={p.n} page={p} marks={here} />) : <Email page={doc.pages[0]} marks={here} />}
      </div>
    </section>
  );
}

function Email({ page, marks }: { page: Page; marks: Evidence[] }) {
  return <div className="email">{page.lines.map((l) => {
    const m = marks.find((x) => x.lineId === l.id); const at = m ? l.text.toLowerCase().indexOf(m.quote.toLowerCase()) : -1;
    if (!m) return <p key={l.id}>{l.text}</p>;
    return at < 0 ? <p key={l.id}><mark data-mark>{l.text}</mark></p> : <p key={l.id}>{l.text.slice(0, at)}<mark data-mark>{l.text.slice(at, at + m.quote.length)}</mark>{l.text.slice(at + m.quote.length)}</p>;
  })}</div>;
}

const colName = (n: number): string => (n > 26 ? colName(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26));
function Sheet({ page, marks }: { page: Page; marks: Evidence[] }) {
  const cells = new Map(page.lines.map((l) => [l.cell, l]));
  const cols = Array.from({ length: page.width ?? 0 }, (_, i) => colName(i + 1)), rows = Array.from({ length: page.height ?? 0 }, (_, i) => i + 1);
  return (
    <table className="grid"><caption>{page.label}</caption>
      <thead><tr><th />{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
      <tbody>{rows.map((r) => <tr key={r}><th>{r}</th>{cols.map((c) => {
        const l = cells.get(`${c}${r}`); const on = marks.some((m) => m.lineId === l?.id); const n = l && /^\d{4,}$/.test(l.text) && !/year/i.test(l.context ?? '');
        return <td key={c} data-mark={on || undefined} className={[on && 'on', l && /^[\d.]+$/.test(l.text) && 'n'].filter(Boolean).join(' ') || undefined}>{n ? Number(l.text).toLocaleString('en-US') : l?.text}</td>;
      })}</tr>)}</tbody>
    </table>
  );
}

function Pdf({ doc, marks, onDrawn }: { doc: Doc; marks: Evidence[]; onDrawn: () => void }) {
  const holder = useRef<HTMLDivElement>(null); const [error, setError] = useState('');
  useEffect(() => {
    let stop = false; const tasks: { cancel: () => void }[] = [];
    (async () => {
      const pdfjs = await import('pdfjs-dist');
      pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
      const pdf = await pdfjs.getDocument({ url: `/api/docs/${doc.id}` }).promise;
      for (let n = 1; n <= pdf.numPages && !stop; n++) {
        const canvas = holder.current?.querySelector<HTMLCanvasElement>(`canvas[data-page="${n}"]`); if (!canvas) return;
        const page = await pdf.getPage(n); const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: (canvas.clientWidth / base.width) * Math.min(3, Math.max(2, devicePixelRatio)) });
        canvas.width = viewport.width; canvas.height = viewport.height;
        const task = page.render({ canvas, viewport }); tasks.push(task); await task.promise;
      }
      if (!stop) onDrawn();
    })().catch((e) => { if (!stop && e?.name !== 'RenderingCancelledException') setError('This document could not be shown. Reload the page to try again.'); });
    return () => { stop = true; tasks.forEach((t) => t.cancel()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id]);
  return (
    <div ref={holder}>{error && <p className="problem">{error}</p>}
      {doc.pages.map((p) => <div key={p.n} className="page" style={{ aspectRatio: `${p.width} / ${p.height}` }}><canvas data-page={p.n} />
        {marks.filter((m) => m.page === p.n).flatMap((m) => m.boxes?.map((b, i) => <mark key={m.lineId + m.quote + i} data-mark style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }} />) ?? [])}</div>)}
    </div>
  );
}
