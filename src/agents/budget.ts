import { sql } from '@/db';

/** The most calls to Lyzr in one day (UTC), whoever starts them. One file takes about five. */
export const callsPerDay = () => Number(process.env.AGENT_CALLS_PER_DAY) || 400;

/** Counts a call before it is made. Returns false once the day's calls are used up, however many people press the button at once. */
export async function spend(): Promise<boolean> {
  const max = callsPerDay();
  const [r] = await sql`insert into agent_calls (day, calls) values ((now() at time zone 'utc')::date, 1) on conflict (day) do update set calls = agent_calls.calls + 1 where agent_calls.calls < ${max} returning calls`;
  return !!r;
}
