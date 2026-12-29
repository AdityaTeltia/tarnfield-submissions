'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || t.matches('textarea, select, input:not([type=checkbox]):not([type=radio])'));
export const keysOff = () => { try { return localStorage.getItem('keys') === 'off'; } catch { return false; } };

/** Single-key shortcuts. They never fire while someone is typing, and can be switched off, because they get in the way of speech input. */
export function useKeys(map: Record<string, (() => void) | false | null | undefined>) {
  const now = useRef(map); now.current = map;
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || document.querySelector('dialog[open]') || keysOff()) return;
      const run = now.current[e.key]; if (run) { e.preventDefault(); run(); }
    };
    addEventListener('keydown', on); return () => removeEventListener('keydown', on);
  }, []);
}

export function Help({ keys }: { keys: [string, string][] }) {
  const box = useRef<HTMLDialogElement>(null); const [off, setOff] = useState(false);
  const open = () => { setOff(keysOff()); box.current?.showModal(); };
  useKeys({ '?': open });
  return <><button className="link keys" onClick={open}>Keyboard</button>
    <dialog ref={box} className="help" onClick={(e) => { if (e.target === box.current) box.current?.close(); }}><h2>Keyboard shortcuts</h2>
      <dl>{keys.map(([k, t]) => <div key={k}><dt>{k.split(' ').map((x) => <kbd key={x}>{x}</kbd>)}</dt><dd>{t}</dd></div>)}</dl>
      <label><input type="checkbox" checked={!off} onChange={(e) => { setOff(!e.target.checked); try { localStorage.setItem('keys', e.target.checked ? 'on' : 'off'); } catch { /* storage is off */ } }} /> Use these shortcuts</label>
      <button className="go" onClick={() => box.current?.close()}>Close</button></dialog></>;
}

/** Where to go when this file is done with. */
export function Next({ file, big }: { file: { id: string; insured: string } | null; big?: boolean }) {
  const router = useRouter(); useKeys({ n: () => router.push(file ? `/s/${file.id}` : '/') });
  return <Link className={big ? 'go' : undefined} href={file ? `/s/${file.id}` : '/'}>{file ? `Next file: ${file.insured}` : 'Back to submissions'}</Link>;
}
