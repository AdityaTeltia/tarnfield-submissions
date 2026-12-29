/** Prepares one submission from the command line with the real agents and prints what they found. Usage: pnpm prepare-file delmar */
import { executeRun, startRun } from '../src/agents/pipeline';
import { getRun } from '../src/db/queries';
import { sql } from '../src/db/index';

const id = process.argv[2];
if (!id) { console.error('Name a submission, for example: pnpm prepare-file delmar'); process.exit(1); }
const t = Date.now(); const runId = await startRun(id); await executeRun(runId);
const run = (await getRun(runId))!; const p = run.result;
console.log(`${run.status} in ${Math.round((Date.now() - t) / 1000)}s ${run.error ?? ''}`);
for (const s of await sql`select step, ms from run_steps where run_id = ${runId} order by finished_at`) console.log(`  ${s.step} ${Math.round(s.ms / 1000)}s`);
if (p) {
  for (const f of p.facts) console.log(`${f.state.padEnd(8)} ${f.key} = ${f.value ?? f.mentions.map((m) => m.value).join(' / ')} [${f.mentions.map((m) => m.evidence.lineId).join(' ')}]`);
  console.log('\nRULES'); for (const r of p.rules) console.log(`${r.clause} ${r.result}: ${r.why}`);
  console.log('\nOPEN'); for (const o of p.openPoints) console.log(`${o.id} [${o.kind}] ${o.title} | ${o.why}`);
  console.log('\nREJECTED'); for (const r of p.rejected) console.log(`${r.field} "${r.value}" in "${r.quote}": ${r.reason}`);
  console.log('\nRECOMMENDS', p.recommendation?.action, '|', p.recommendation?.summary); for (const r of p.recommendation?.reasons ?? []) console.log(' -', r.text, r.evidence.map((e) => e.lineId).join(' '));
  console.log('\nBROKER', p.brokerDraft?.subject, '\n' + p.brokerDraft?.body, p.brokerDraft?.asks, '\nroute', p.route);
}
await sql.end();
