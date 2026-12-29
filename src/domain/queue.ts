import { sql } from '@/db';
import { guideInForce } from '@/db/guides';
import { possible } from './facts';
import { display, normalize, usdShort } from './normalize';
import { fieldOf } from './fields';
import type { Fact, Prepared, User } from './types';

export type Item = {
  id: string; insured: string; broker: string; receivedAt: Date; status: string; referredTo: 'senior' | 'chief' | null;
  owner: { id: string; name: string } | null; why: string; value: string; needs: string | null; alsoFrom: string[]; late: boolean; mine: boolean; facts: Fact[];
};
export const GROUPS = [
  { title: 'Referred', has: ['referred'] },
  { title: 'Ready to decide', has: ['ready'] },
  { title: 'Something to settle first', has: ['needs_checking'] },
  { title: 'Not read yet', has: ['new', 'failed', 'preparing'] },
  { title: 'Waiting for the broker', has: ['waiting_broker'] },
];
const DAY = 86_400_000;

/** Whether a file is this person's to work on. Everyone can still open every file. */
export function isFor(u: User, f: { status: string; referredTo: string | null; ownerId: string | null }): boolean {
  if (f.status === 'decided' || u.role === 'compliance') return false;
  if (f.ownerId) return f.ownerId === u.id;
  if (f.status === 'referred' || f.referredTo) return f.referredTo === u.role;
  if (u.role === 'assistant') return f.status !== 'ready'; // The assistant's part is done.
  return u.role === 'underwriter' && ['ready', 'needs_checking'].includes(f.status);
}

/** Every open file, oldest first. Nothing is scored, and nothing is left out. */
export async function openFiles(user: User): Promise<Item[]> {
  const [rows, guide] = await Promise.all([sql`
    select s.id, s.insured, s.broker, s.received_at, s.status, s.referred_to, s.owner, u.name as owner_name, r.status as run_status, r.guide_version, r.result, m.at as asked_at, m.asks
    from submissions s left join users u on u.id = s.owner
    left join lateral (select status, guide_version, result from runs where submission_id = s.id and submission_version = s.version order by started_at desc limit 1) r on true
    left join lateral (select at, asks from messages where submission_id = s.id and direction = 'out' order by at desc limit 1) m on s.status = 'waiting_broker'
    where s.status <> 'decided' order by s.received_at, s.id`, guideInForce()]);
  const twins = await sameBusiness();
  return rows.map((r) => {
    const p = r.run_status === 'done' ? (r.result as Prepared) : null, open = p?.openPoints ?? [];
    const asks = (r.asks as string[] | null) ?? [], list = (xs: string[]) => `${xs[0]}${xs.length > 1 ? `, and ${xs.length - 1} more` : ''}`;
    const why = r.status === 'waiting_broker' ? (asks.length ? `Asked for ${list(asks.map(lowerFirst))}` : 'Asked the broker')
      : r.status === 'preparing' ? 'The agents are reading it' : r.status === 'failed' ? 'Reading stopped. Open it to try again' : r.status === 'new' ? 'Waiting to be read'
      : p && r.guide_version !== guide.version ? 'The guide changed. Check it again' : open.length ? list(open.map((o) => o.title)) : 'Nothing open';
    const referredTo = r.referred_to as Item['referredTo'];
    return {
      id: r.id, insured: r.insured, broker: r.broker, receivedAt: r.received_at, status: r.status, referredTo, owner: r.owner && { id: r.owner, name: r.owner_name }, why,
      value: p ? possible(p.facts, 'account.total_insured_value').map(usdShort).join(' or ') : '', needs: p && p.route.role !== 'underwriter' ? (p.route.role === 'chief' ? 'Only the chief can quote' : 'Needs a senior to quote') : null,
      alsoFrom: (twins.get(r.id) ?? []).map((t) => t.broker), facts: p?.facts ?? [], late: Date.now() - (r.received_at as Date).getTime() > DAY, mine: isFor(user, { status: r.status, referredTo, ownerId: r.owner }),
    };
  });
}
const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

/** The file this person should open next: their oldest one that somebody can act on now. */
export async function nextFor(user: User, except?: string) {
  const files = (await openFiles(user)).filter((f) => f.mine && f.id !== except && !['waiting_broker', 'preparing'].includes(f.status));
  return files[0] ? { id: files[0].id, insured: files[0].insured } : null;
}

type Twin = { id: string; broker: string; insured: string; status: string };
/** Files about the same business from different senders. They are linked and never merged, because choosing the broker is a person's call. */
async function sameBusiness(): Promise<Map<string, Twin[]>> {
  const rows = (await sql`select id, broker, insured, status from submissions order by received_at`) as unknown as Twin[];
  const groups = Map.groupBy(rows, (r) => normalize('name', r.insured) ?? r.id);
  return new Map([...groups.values()].filter((g) => g.length > 1).flatMap((g) => g.map((r) => [r.id, g.filter((x) => x.id !== r.id)] as const)));
}

export type Rival = Twin & { differs: { label: string; here: string; there: string }[]; /** What rules the business out, or has no rule, according to the other broker's papers. */ outside: string[] };
/** The other files for this business, and where the two brokers tell us different things. */
export async function rivalsOf(id: string, here: Prepared | null): Promise<Rival[]> {
  const twins = (await sameBusiness()).get(id) ?? [];
  return Promise.all(twins.map(async (t) => {
    const [r] = await sql`select result from runs where submission_id = ${t.id} and status = 'done' order by started_at desc limit 1`;
    const there = r?.result as Prepared | undefined;
    const differs = here && there ? here.facts.flatMap((f) => {
      const o = there.facts.find((x) => x.key === f.key), kind = fieldOf(f.scope, f.field)?.kind;
      return f.scope === 'claim' || !o || f.value === null || o.value === null || !kind || kind === 'name' || normalize(kind, f.value) === normalize(kind, o.value) ? [] : [{ label: f.subject ? `${f.subject}, ${f.label.toLowerCase()}` : f.label, here: display(kind, f.value), there: display(kind, o.value) }];
    }) : [];
    const outside = (there?.openPoints ?? []).filter((o) => o.kind === 'gap' || (o.kind === 'rule' && o.title.startsWith('Outside'))).map((o) => o.why);
    return { ...t, differs, outside };
  }));
}
