import { sql } from '@/db';
import { appendEvent } from '@/db/events';
import { Refused } from './decide';
import { sidesOf } from './facts';
import { fieldOf } from './fields';
import { display } from './normalize';
import type { Prepared, User } from './types';

export type SettleInput = { submissionId: string; runId: string; version: number; picks: { key: string; norm: string }[]; reason: string };

/** Why this person may not settle a disagreement, or null when they may. */
export const mayNotSettle = (user: User) => (user.role === 'compliance' ? 'Compliance reads every file but does not change it.' : null);

/**
 * Records which document a person trusts. They can only choose something a document says: a figure nobody wrote down
 * has to come from the broker. It makes a new version, so the checks run again and nobody decides on the old answer.
 */
export async function settle(user: User, a: SettleInput) {
  const no = mayNotSettle(user);
  if (no) throw new Refused(no);
  const reason = a.reason.trim();
  if (!a.picks.length) throw new Refused('Choose which value is right first.');
  if (reason.length < 12) throw new Refused('Write a sentence on how you know. Audit will read it.');
  await sql.begin(async (tx) => {
    const [s] = await tx`select version, status from submissions where id = ${a.submissionId} for update`;
    if (!s) throw new Refused('This file does not exist.');
    if (s.status === 'decided') throw new Refused('This file has already been decided.');
    if (s.status === 'waiting_broker') throw new Refused('A message is with the broker. Wait for the reply before settling this.');
    if (s.version !== a.version || s.status === 'preparing') throw new Refused('This file changed after you opened it. Reload it.');
    const [run] = await tx`select id, result from runs where submission_id = ${a.submissionId} and submission_version = ${s.version} and status = 'done' order by started_at desc limit 1`;
    if (!run || run.id !== a.runId) throw new Refused('The file was prepared again after you opened it. Reload it.');
    const picks = [...new Map(a.picks.map((x) => [x.key, x])).values()].map(({ key, norm }) => {
      const f = (run.result as Prepared).facts.find((x) => x.key === key && x.state === 'conflict');
      const sides = f ? sidesOf(f) : []; const side = sides.find((x) => x.norm === norm);
      if (!f || !side) throw new Refused('That value is not one the documents give. Reload the file.');
      const show = (v: string) => display(fieldOf(f.scope, f.field)!.kind, v);
      return { key, norm, subject: f.subject, label: f.label, value: show(side.value), instead: sides.filter((x) => x !== side).map((x) => show(x.value)) };
    });
    const next = s.version + 1;
    for (const p of picks) await tx`insert into settlements (submission_id, fact_key, version, norm, by_user, reason) values (${a.submissionId}, ${p.key}, ${next}, ${p.norm}, ${user.id}, ${reason})`;
    await tx`update submissions set version = ${next}, status = 'new' where id = ${a.submissionId}`;
    await appendEvent(tx, a.submissionId, user.id, 'settled', { picks, reason, version: next, runId: run.id, by: { id: user.id, name: user.name, role: user.role } });
  });
}
