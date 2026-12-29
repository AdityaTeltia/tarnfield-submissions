import { notFound } from 'next/navigation';
import { getSubmission, latestRun, loadDocs } from '@/db/queries';
import { blocked, referTo, ROLE_NAME } from '@/domain/authority';
import type { Outcome } from '@/domain/types';
import { Desk } from '@/ui/Desk';
import { ago } from '@/ui/time';
import { requireUser } from '../../session';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ id: string }> };
export const generateMetadata = async ({ params }: Props) => ({ title: (await getSubmission((await params).id))?.insured ?? 'Not found' });

export default async function File({ params }: Props) {
  const user = await requireUser();
  const { id } = await params;
  const [s, run, docs] = await Promise.all([getSubmission(id), latestRun(id), loadDocs(id)]);
  if (!s) notFound();
  const prepared = run?.status === 'done' && run.submission_version === s.version ? run.result : null;
  const stops = prepared ? (Object.fromEntries((['quote', 'decline', 'refer'] as Outcome[]).map((o) => [o, blocked(user, o, prepared, s.referred_to)])) as Record<Outcome, string | null>) : null;
  return (
    <Desk key={`${run?.id}-${s.status}`} docs={docs} prepared={prepared} stops={stops}
      submission={{ id: s.id, insured: s.insured, broker: s.broker, version: s.version, status: s.status, waited: ago(s.received_at), referredTo: s.referred_to && ROLE_NAME[s.referred_to] }}
      run={run && { id: run.id, status: run.status, error: run.error }} referTarget={prepared ? ROLE_NAME[referTo(user, prepared.route)].toLowerCase() : ''} />
  );
}
