import { sql } from '@/db';
import { currentUser } from '@/app/session';

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return new Response('Sign in first.', { status: 401 });
  const [d] = await sql`select bytes, format, sha256 from documents where id = ${(await params).id}`;
  if (!d || d.format !== 'pdf') return new Response('Not found.', { status: 404 });
  return new Response(new Uint8Array(d.bytes), { headers: { 'content-type': 'application/pdf', 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' } });
}
