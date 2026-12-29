'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const PAGES = [['/', 'Submissions'], ['/records', 'Records'], ['/guide', 'Appetite guide'], ['/policy-system', 'Policy system'], ['/accuracy', 'Accuracy']] as const;
export function Nav() {
  const at = usePathname(), here = at.endsWith('/record') ? '/records' : at.startsWith('/s/') || at === '/new' ? '/' : at;
  return <nav aria-label="Main">{PAGES.map(([href, text]) => <Link key={href} href={href} aria-current={href === here ? (at === href ? 'page' : 'true') : undefined}>{text}</Link>)}</nav>;
}
