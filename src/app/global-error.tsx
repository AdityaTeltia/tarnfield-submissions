'use client';
import './globals.css';

/** Shown when even the frame around the pages fails, most likely because the database is out of reach. */
export default function Down({ retry }: { error: unknown; retry: () => void }) {
  return <html lang="en"><body><title>Not available, Tarnfield submissions</title><main className="bare"><h1>Tarnfield Submissions is not available</h1><p>It could not reach its own records. Nothing you saved is lost. Try again in a minute.</p><button className="go" onClick={() => retry()}>Try again</button></main></body></html>;
}
