import { sql } from '@/db';
import { appendEvent } from '@/db/events';
import { guideInForce } from '@/db/guides';
import { Refused } from './decide';
import { SECTIONS, type Guide } from './guide';
import type { User } from './types';

export type NewClause = { base: string; section: number; title: string; text: string; answers: Guide['answers'] | null };

/** Adds a clause by publishing a whole new version. Only the chief may, and the old version is kept word for word. */
export async function publishClause(user: User, c: NewClause): Promise<string> {
  if (user.role !== 'chief') throw new Refused('Only the Chief Underwriting Officer can change the guide.');
  const title = c.title.trim(), text = c.text.trim();
  if (!SECTIONS[c.section]) throw new Refused('Choose a section.');
  if (title.length < 4 || text.length < 20) throw new Refused('Write a title and a full sentence saying what is acceptable and what is not.');
  return sql.begin(async (tx) => {
    await tx`lock table guides in share row exclusive mode`;
    const now = await guideInForce(tx);
    if (now.version !== c.base) throw new Refused(`Version ${now.version} was published while you were writing. Reload the page and check it first.`);
    const today = new Date().toISOString().slice(0, 10), year = today.slice(0, 4);
    const [y, n] = now.version.split('.');
    const version = y === year ? `${y}.${+n + 1}` : `${year}.1`;
    const id = `${c.section}.${Math.max(0, ...now.clauses.filter((x) => x.id.startsWith(`${c.section}.`)).map((x) => +x.id.split('.')[1])) + 1}`;
    const at = now.clauses.findLastIndex((x) => +x.id.split('.')[0] <= c.section) + 1;
    const next: Guide = { ...now, version, effective: today, clauses: now.clauses.toSpliced(at, 0, { id, by: 'agent', title, text }), added: [id], by: user.name, answers: c.answers ?? undefined };
    await tx`insert into guides (version, body, published_by) values (${version}, ${tx.json(next as never)}, ${user.id})`;
    return version;
  });
}

/** Makes a new version of the file so it is checked against the guide now in force. */
export async function applyGuide(user: User, a: { submissionId: string; version: number }) {
  if (user.role === 'compliance') throw new Refused('Compliance reads every file but does not change it.');
  await sql.begin(async (tx) => {
    const [s] = await tx`select version, status from submissions where id = ${a.submissionId} for update`;
    if (!s) throw new Refused('This file does not exist.');
    if (s.status === 'decided') throw new Refused('This file is already decided, under the guide that applied then.');
    if (s.status === 'waiting_broker') throw new Refused('A message is with the broker. The reply will be checked against the new guide.');
    if (s.version !== a.version || s.status === 'preparing') throw new Refused('This file changed after you opened it. Reload it.');
    const [run] = await tx`select guide_version from runs where submission_id = ${a.submissionId} and submission_version = ${s.version} and status = 'done' order by started_at desc limit 1`;
    const guide = await guideInForce(tx);
    if (!run || run.guide_version === guide.version) throw new Refused('This file is already checked against the guide in force.');
    await tx`update submissions set version = version + 1, status = 'new' where id = ${a.submissionId}`;
    await appendEvent(tx, a.submissionId, user.id, 'guide_applied', { from: run.guide_version, to: guide.version, version: s.version + 1 });
  });
}
