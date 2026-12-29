import { listUsers } from '@/db/queries';
import { ROLE_NAME } from '@/domain/authority';
import { usdShort } from '@/domain/normalize';
import type { User } from '@/domain/types';
import { chooseSeat } from '../actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Choose a person' };
const can = (u: User) => ({ assistant: 'Checks files and writes to brokers', underwriter: `Quotes up to ${usdShort(u.authorityUsd ?? 0)}`, senior: `Quotes up to ${usdShort(u.authorityUsd ?? 0)}, and takes referrals`, chief: 'Quotes any value', compliance: 'Reads every record' })[u.role];

export default async function SignIn() {
  const users = await listUsers();
  return (
    <main className="seats">
      <h1>Tarnfield Submissions</h1>
      <p>Choose who you are today. Each person sees the same files and may do different things with them.</p>
      <form action={chooseSeat}>
        {users.map((u) => <button key={u.id} name="user" value={u.id}><b>{u.name}</b><span>{ROLE_NAME[u.role]}</span><em>{can(u)}</em></button>)}
      </form>
    </main>
  );
}
