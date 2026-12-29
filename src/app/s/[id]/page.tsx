import { notFound } from 'next/navigation';
import { guideInForce } from '@/db/guides';
import { decidedBy, getSubmission, lastAsk, lastCause, lastReferral, latestRun, listUsers, loadDocs, resultBefore } from '@/db/queries';
import { blocked, exceptionsOf, mayNotReopen, referTo, ROLE_NAME } from '@/domain/authority';
import { mayNotWrite } from '@/domain/broker';
import { stalled } from '@/domain/by-hand';
import { mayNotHold } from '@/domain/assign';
import { policyStateOf } from '@/domain/policy';
import { nextFor, rivalsOf } from '@/domain/queue';
import { whatChanged } from '@/domain/changes';
import { hasSampleReply } from '@/domain/demo';
import type { Outcome } from '@/domain/types';
import { Desk } from '@/ui/Desk';
import { ago } from '@/ui/time';
import { STALLED } from '@/ui/words';
import { currentUser, requireUser } from '../../session';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;
type Props = { params: Promise<{ id: string }> };
/** The title is sent before the page is, so it must not name the business to someone who has not signed in. */
export const generateMetadata = async ({ params }: Props) => ({ title: (await currentUser()) ? (await getSubmission((await params).id))?.insured ?? 'Not found' : 'Submission' });

export default async function File({ params }: Props) {
  const user = await requireUser();
  const { id } = await params;
  const [s, run, docs] = await Promise.all([getSubmission(id), latestRun(id), loadDocs(id)]);
  if (!s) notFound();
  const prepared = run?.status === 'done' && run.submission_version === s.version ? run.result : null;
  const [guide, cause, before, ask, referral, by] = await Promise.all([guideInForce(), lastCause(id), prepared ? resultBefore(id, s.version) : null, s.status === 'waiting_broker' ? lastAsk(id) : null, s.status === 'referred' ? lastReferral(id) : null, s.status === 'decided' ? decidedBy(id) : null]);
  const [users, next, rivals, policy] = await Promise.all([listUsers(), nextFor(user, id), rivalsOf(id, prepared), s.status === 'decided' ? policyStateOf(id) : null]);
  const stops = prepared ? (Object.fromEntries((['quote', 'decline', 'refer'] as Outcome[]).map((o) => [o, blocked(user, o, prepared, s.referred_to)])) as Record<Outcome, string | null>) : null;
  return (
    <Desk me={user.id} owner={s.owner} next={next} rivals={rivals} policy={policy} people={mayNotWrite(user) ? users.filter((u) => u.id === s.owner) : users.filter((u) => u.id === s.owner || !mayNotHold(u, s.referred_to)).map(({ id, name }) => ({ id, name }))} referral={referral && { ...referral, ago: ago(referral.at) }} exceptions={prepared ? exceptionsOf(prepared) : []}
      decided={by && { said: `${by.name} ${by.outcome === 'quote' ? 'decided to quote this' : 'declined this'} ${ago(by.at)} ago`, mayNot: mayNotReopen(user, by), late: docs.some((d) => (d.version ?? 1) > s.version) }} cause={cause} guide={{ now: guide.version, used: run?.guide_version ?? guide.version }} key={`${run?.id}-${s.version}-${s.status}`} changes={prepared && before ? whatChanged(before, prepared) : null} mayWrite={!mayNotWrite(user)}
      sent={ask && { subject: ask.subject, body: ask.body, sender: ask.sender ?? 'Someone', ago: ago(ask.at) }} canPlay={hasSampleReply(id)} docs={docs} prepared={prepared} stops={stops}
      submission={{ id: s.id, insured: s.insured, broker: s.broker, version: s.version, status: s.status, waited: ago(s.received_at), referredTo: s.referred_to && ROLE_NAME[s.referred_to] }}
      clauses={prepared ? [] : guide.clauses.map(({ id, title, text }) => ({ id, title, text }))}
      run={run && run.submission_version === s.version ? (stalled(run) ? { id: run.id, status: 'failed', error: STALLED } : { id: run.id, status: run.status, error: run.error }) : null} referTarget={prepared ? ROLE_NAME[referTo(user, prepared.route)].toLowerCase() : ''} />
  );
}
