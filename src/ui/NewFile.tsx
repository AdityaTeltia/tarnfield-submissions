'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

const size = (n: number) => (n < 100_000 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1e6).toFixed(1)} MB`);
export function NewFile() {
  const router = useRouter(); const [files, setFiles] = useState<File[]>([]); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const total = files.reduce((a, f) => a + f.size, 0);
  const send = async (form: HTMLFormElement) => {
    setError(''); setBusy(true);
    const data = new FormData(form); data.delete('files'); files.forEach((f) => data.append('files', f));
    const r = await fetch('/api/submissions', { method: 'POST', body: data }).then((x) => x.json()).catch(() => ({ error: 'The files did not arrive. Check their size and your connection, then try again.' }));
    if (r.error) { setError(r.error); setBusy(false); return; }
    await fetch(`/api/submissions/${r.id}/prepare`, { method: 'POST' }).catch(() => null); // If this fails, the file waits with its Prepare button.
    router.push(`/s/${r.id}`);
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); send(e.currentTarget); }}>
      <label>Business to be insured<input name="insured" required maxLength={120} /></label>
      <div className="pair"><label>Broker<input name="broker" required maxLength={120} /></label><label>Their name<input name="from" required maxLength={120} /></label><label>Their email<input name="address" type="email" required maxLength={200} /></label></div>
      <label>What they wrote<textarea name="body" required rows={7} maxLength={20000} /></label>
      <label>Attachments<small>PDF or Excel, up to 8 files and 4 MB together. Scans are kept, but the agents cannot read them.</small><input name="files" type="file" multiple onChange={(e) => { const more = [...(e.target.files ?? [])]; setFiles((x) => [...x, ...more.filter((m) => !x.some((y) => y.name === m.name && y.size === m.size))]); e.target.value = ''; setError(''); }} /></label>
      {files.length > 0 && <ul>{files.map((f, i) => <li key={f.name + f.size}>{f.name} <span>{size(f.size)}</span> <button type="button" className="link" onClick={() => setFiles((x) => x.filter((_, k) => k !== i))}>Remove</button></li>)}</ul>}
      {(total > 4_000_000 || files.length > 8) && <p className="problem">{files.length > 8 ? 'That is more than 8 files.' : `Together that is ${size(total)}. The most is 4 MB.`}</p>}
      {error && <p className="problem" role="alert">{error}</p>}
      <button className="go" disabled={busy || total > 4_000_000 || files.length > 8}>{busy ? 'Adding' : 'Add and prepare it'}</button>
    </form>
  );
}
