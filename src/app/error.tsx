'use client';
import Link from 'next/link';
import { EmptyLot } from '@/ui/Building';

export default function Broken({ error, retry }: { error: unknown; retry: () => void }) {
  const code = error instanceof Error && 'digest' in error ? String(error.digest) : null;
  return <main className="bare"><EmptyLot /><h1>This page did not load</h1><p>Nothing you saved is lost. Try again, and if it keeps happening, the database may be out of reach.</p>
    <div className="choices"><button className="go" onClick={() => retry()}>Try again</button><Link className="go plain" href="/">Go to submissions</Link></div>{code && <p className="soft">Error {code}</p>}</main>;
}
