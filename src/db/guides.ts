import { sql, type Tx } from './index';
import { FIRST_GUIDE, type Guide } from '@/domain/guide';
import type { Gap, Prepared } from '@/domain/types';

const toGuide = (r: Record<string, unknown>): Guide => r.body as Guide;

/** Puts the first version in an empty database. Later versions are only ever added by the chief. */
export const ensureFirstGuide = () => sql`insert into guides (version, body) select ${FIRST_GUIDE.version}, ${sql.json(FIRST_GUIDE as never)} where not exists (select 1 from guides)`;

export async function guideInForce(tx: Tx | typeof sql = sql): Promise<Guide> {
  const [r] = await tx`select body from guides order by seq desc limit 1`;
  if (!r) throw new Error('No appetite guide is loaded. Run "pnpm db:setup".');
  return toGuide(r);
}
export async function guideByVersion(version: string, tx: Tx | typeof sql = sql): Promise<Guide | null> {
  const [r] = await tx`select body from guides where version = ${version}`;
  return r ? toGuide(r) : null;
}
/** Newest first. */
export const listGuides = async () => (await sql`select body from guides order by seq desc`).map(toGuide);

export type OpenGap = Gap & { submissionId: string; insured: string };
/** Questions the guide does not answer, from the latest look at each file, leaving out those a later version was written for. */
export async function openGaps(): Promise<OpenGap[]> {
  const rows = await sql`select distinct on (r.submission_id) r.submission_id, s.insured, r.result from runs r join submissions s on s.id = r.submission_id where r.status = 'done' order by r.submission_id, r.submission_version desc, r.started_at desc`;
  const answered = new Set((await listGuides()).flatMap((g) => (g.answers ? [`${g.answers.submissionId}|${g.answers.topic}`] : [])));
  return rows.flatMap((r) => ((r.result as Prepared).gaps ?? []).map((g) => ({ ...g, submissionId: r.submission_id as string, insured: r.insured as string }))).filter((g) => !answered.has(`${g.submissionId}|${g.topic}`));
}
