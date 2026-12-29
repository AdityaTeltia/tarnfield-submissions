import { currentUser } from '@/app/session';
import { guideInForce } from '@/db/guides';
import { stalled } from '@/domain/by-hand';
import { getSubmission, lastNews, latestRun, stepsOf } from '@/db/queries';

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return Response.json({ error: 'Sign in first.' }, { status: 401 });
  const { id } = await params;
  const [s, run] = await Promise.all([getSubmission(id), latestRun(id)]);
  if (!s) return Response.json({ error: 'Not found.' }, { status: 404 });
  const [guide, news] = await Promise.all([guideInForce(), lastNews(id)]);
  return Response.json({ status: s.status, version: s.version, guide: guide.version, news, run: run && { id: run.id, status: run.status, error: run.error, stalled: stalled(run), steps: (await stepsOf(run.id)).map((x) => x.step) } });
}
