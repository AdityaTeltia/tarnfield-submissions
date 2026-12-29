import { after } from 'next/server';
import { executeRun, startRun } from '@/agents/pipeline';
import { mayNotWrite } from '@/domain/broker';
import { currentUser } from '@/app/session';

export const maxDuration = 300;

export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser(); if (!user) return Response.json({ error: 'Sign in first.' }, { status: 401 });
  if (mayNotWrite(user)) return Response.json({ error: 'Compliance reads every file but does not start work on one.' }, { status: 403 });
  try {
    const runId = await startRun((await params).id);
    after(() => executeRun(runId));
    return Response.json({ runId });
  } catch (e) { return Response.json({ error: (e as Error).message }, { status: 409 }); }
}
