import Link from 'next/link';
import { EmptyLot } from '@/ui/Building';

export default function NotFound() {
  return <main className="bare"><EmptyLot /><h1>There is no such submission</h1><p>If it was one someone added, a reset of the demo has removed it.</p><Link className="go" href="/">Go to submissions</Link></main>;
}
