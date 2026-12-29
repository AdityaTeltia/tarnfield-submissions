/** Saves what the real agents found in each sample, so a reset can put it back without paying for it again. Run it after preparing every sample. */
import { writeFileSync } from 'node:fs';
import { sql } from '../src/db/index';
import { sampleMail, SAVED, type Saved } from '../src/domain/demo-reset';

const out: Record<string, Saved> = {};
for (const { id } of sampleMail()) {
  const [r] = await sql`select id, guide_version, result, finished_at from runs where submission_id = ${id!} and submission_version = 1 and status = 'done' order by started_at desc limit 1`;
  if (!r) { console.error(`${id} has not been prepared. Nothing was saved.`); process.exit(1); }
  const steps = await sql`select step, output, agent, ms, finished_at from run_steps where run_id = ${r.id} order by finished_at`;
  if (steps.some((s) => String(s.agent?.lyzrId).startsWith('fake-'))) { console.error(`${id} was prepared by the test stand-in, not by Lyzr. Nothing was saved.`); process.exit(1); }
  out[id!] = { readOn: (steps.at(-1)!.finished_at as Date).toISOString(), guide: r.guide_version, result: r.result, steps: steps.map(({ step, output, agent, ms }) => ({ step, output, agent, ms })) as Saved['steps'] };
}
writeFileSync(SAVED, JSON.stringify(out) + '\n');
console.log(`Saved ${Object.keys(out).length} samples.`);
await sql.end();
