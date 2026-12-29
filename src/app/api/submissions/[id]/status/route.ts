import { currentUser } from '@/app/session';
import { getSubmission, latestRun, stepsOf } from '@/db/queries';

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return Response.json({ error: 'Sign in first.' }, { status: 401 });
  const { id } = await params;
  const [s, run] = await Promise.all([getSubmission(id), latestRun(id)]);
  if (!s) return Response.json({ error: 'Not found.' }, { status: 404 });
  return Response.json({ status: s.status, run: run && { status: run.status, error: run.error, steps: (await stepsOf(run.id)).map((x) => x.step) } });
}
