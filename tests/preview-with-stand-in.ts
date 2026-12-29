/** TEST ONLY. Fills the local database using the stand-in, to look at the screens without credits. Reset the database afterwards. */
import { versionOf } from '@/agents/definitions';
import { executeRun, startRun } from '@/agents/pipeline';
import { sql } from '@/db';
import { serve } from './fake-lyzr';
const s = await serve(4811);
for (const k of ['reader', 'analyst'] as const) await sql`insert into agents (key, lyzr_id, version, model) values (${k}, ${'fake-' + k}, ${versionOf(k)}, 'test/stand-in') on conflict (key) do update set version = excluded.version`;
await executeRun(await startRun('delmar'));
console.log(await sql`select status, error from runs`);
s.close(); await sql.end();
