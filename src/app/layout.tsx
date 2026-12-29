import type { Metadata } from 'next';
import { Archivo } from 'next/font/google';
import Link from 'next/link';
import { ROLE_NAME } from '@/domain/authority';
import { leaveSeat } from './actions';
import { currentUser } from './session';
import './globals.css';

const archivo = Archivo({ subsets: ['latin'], axes: ['wdth'], variable: '--archivo' });
export const metadata: Metadata = { title: { default: 'Tarnfield submissions', template: '%s, Tarnfield submissions' }, robots: { index: false } };

export default async function Layout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  return (
    <html lang="en" className={archivo.variable}>
      <body>
        {user && (
          <header className="top">
            <Link href="/" className="brand">Tarnfield</Link>
            <nav><Link href="/">Submissions</Link><Link href="/records">Records</Link><Link href="/guide">Appetite guide</Link><Link href="/policy-system">Policy system</Link><Link href="/accuracy">Accuracy</Link></nav>
            <form action={leaveSeat} className="who"><span><b>{user.name}</b> {ROLE_NAME[user.role]}</span><button className="link">Change person</button></form>
          </header>
        )}
        {children}
      </body>
    </html>
  );
}
