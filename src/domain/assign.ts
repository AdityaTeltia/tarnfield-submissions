import { sql } from '@/db';
import { appendEvent } from '@/db/events';
import { RANK, ROLE_NAME } from './authority';
import { Refused } from './decide';
import type { User } from './types';

/** Why this person cannot be given a file, or null when they can. */
export const mayNotHold = (u: User, referredTo: 'senior' | 'chief' | null): string | null =>
  u.role === 'compliance' ? 'Compliance reads files but does not work on them.'
    : referredTo && RANK[u.role] < RANK[referredTo] ? `This file is with the ${ROLE_NAME[referredTo].toLowerCase()}.` : null;

/** Puts a name on a file. `to` is the person's own id, a colleague's, or null to put it back for anyone. */
export async function assign(user: User, a: { submissionId: string; to: User | null; from: string | null }) {
  if (user.role === 'compliance') throw new Refused('Compliance reads files but does not work on them.');
  await sql.begin(async (tx) => {
    const [s] = await tx`select s.status, s.referred_to, s.owner, u.name from submissions s left join users u on u.id = s.owner where s.id = ${a.submissionId} for update of s`;
    if (!s) throw new Refused('This file does not exist.');
    if (s.status === 'decided') throw new Refused('This file has already been decided.');
    if (s.owner !== a.from) throw new Refused(s.owner ? `${s.name} took this file a moment ago.` : 'This file was put back a moment ago.');
    const no = a.to && mayNotHold(a.to, s.referred_to); if (no) throw new Refused(no);
    if (s.owner === (a.to?.id ?? null)) return;
    await tx`update submissions set owner = ${a.to?.id ?? null} where id = ${a.submissionId}`;
    await appendEvent(tx, a.submissionId, user.id, 'assigned', { from: s.name ?? null, to: a.to?.name ?? null });
  });
}
