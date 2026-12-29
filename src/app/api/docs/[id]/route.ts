import { sql } from '@/db';
import { currentUser } from '@/app/session';

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return new Response('Sign in first.', { status: 401 });
  const [d] = await sql`select bytes, format, name from documents where id = ${(await params).id}`;
  if (!d) return new Response('Not found.', { status: 404 });
  // Only PDFs open in the browser. Everything else is handed over as a file, because it came from outside.
  const type = { pdf: 'application/pdf', email: 'text/plain; charset=utf-8', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }[d.format as string] ?? 'application/octet-stream';
  const name = encodeURIComponent(d.format === 'email' ? `${d.name}.txt` : d.name);
  return new Response(new Uint8Array(d.bytes), { headers: { 'content-type': type, 'content-disposition': `${d.format === 'pdf' ? 'inline' : 'attachment'}; filename*=UTF-8''${name}`, 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' } });
}
