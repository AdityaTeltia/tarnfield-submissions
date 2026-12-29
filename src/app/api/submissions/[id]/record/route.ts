import { currentUser } from '@/app/session';
import { exportOf } from '@/domain/record';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return new Response('Sign in first.', { status: 401 });
  const { id } = await params, at = Number(new URL(req.url).searchParams.get('at')) || undefined;
  const r = await exportOf(id, at);
  if (!r) return new Response('Not found.', { status: 404 });
  return new Response(JSON.stringify(r, null, 2), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'content-disposition': `attachment; filename="tarnfield-record-${id}-entry-${r.asItStoodAfterEntry}.json"` } });
}
