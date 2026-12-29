import { after } from 'next/server';
import { executeRun, startRun } from '@/agents/pipeline';
import { currentUser } from '@/app/session';

export const maxDuration = 300;

export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return Response.json({ error: 'Sign in first.' }, { status: 401 });
  try {
    const runId = await startRun((await params).id);
    after(() => executeRun(runId));
    return Response.json({ runId });
  } catch (e) { return Response.json({ error: (e as Error).message }, { status: 409 }); }
}
