import Link from 'next/link';
import { EmptyLot } from '@/ui/Building';

export const metadata = { title: 'Not found' };
export default function NotFound() {
  return <main className="bare"><EmptyLot /><h1>There is nothing at this address</h1><p>The link may be old or mistyped.</p><Link className="go" href="/">Go to submissions</Link></main>;
}
