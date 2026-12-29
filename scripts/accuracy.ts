/**
 * Runs the real agents on every sample and compares them with the known answers. Usage: pnpm accuracy [rounds]
 * `pnpm accuracy missing` runs only what stopped early last time, and adds it to that result. It needs the same instructions and model.
 * Each round has its own scratch database, so nothing is reused and the demo data is not touched. This spends Lyzr credits.
 */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';
import type { Score } from '../src/accuracy/score';

const root = join(import.meta.dirname, '..'), url = new URL(process.env.DATABASE_URL!), at = (db: string) => { const u = new URL(url); u.pathname = `/${db}`; return u.toString(); };
type One = { id: string; seconds: number; calls: number; score?: Score; error?: string };

if (process.argv[2] === '--round') {
  const { sql } = await import('../src/db/index'); const { ensureFirstGuide } = await import('../src/db/guides'); const { receive } = await import('../src/domain/receive');
  const { startRun, executeRun } = await import('../src/agents/pipeline'); const { getRun } = await import('../src/db/queries'); const { KNOWN } = await import('../src/accuracy/known'); const { score } = await import('../src/accuracy/score');
  await sql.unsafe(readFileSync(join(root, 'src/db/schema.sql'), 'utf8')); await ensureFirstGuide();
  for (const a of JSON.parse(process.env.ACCURACY_AGENTS!)) await sql`insert into agents ${sql(a, 'key', 'lyzr_id', 'version', 'model')}`;
  const left = process.env.ACCURACY_ONLY!.split(','), out: One[] = [];
  const work = async () => { for (let id = left.shift(); id; id = left.shift()) {
    const dir = join(root, 'samples', id), m = JSON.parse(readFileSync(join(dir, 'email.json'), 'utf8')), t = Date.now();
    await receive({ ...m, id, receivedAt: new Date(m.receivedAt), attachments: m.attachments.map((f: string) => ({ name: f, bytes: new Uint8Array(readFileSync(join(dir, f))) })) });
    const runId = await startRun(id); await executeRun(runId); const run = (await getRun(runId))!;
    const [{ n }] = await sql`select count(*)::int as n from run_steps where run_id = ${runId} and agent is not null`;
    out.push({ id, seconds: Math.round((Date.now() - t) / 1000), calls: n, ...(run.result ? { score: score(KNOWN[id], run.result) } : { error: run.error ?? 'failed' }) });
  } };
  await Promise.all([work(), work(), work(), work()]);
  await sql.end(); process.stdout.write(`\n@@${JSON.stringify(out)}`);
} else {
  const { KNOWN } = await import('../src/accuracy/known'); const file = join(root, 'src/accuracy/result.json');
  type Result = { at: string; rounds: number; model: string; instructions: Record<string, string>; files: Record<string, One[]> };
  const old: Result | null = process.argv[2] === 'missing' ? JSON.parse(readFileSync(file, 'utf8')) : null;
  const rounds = old?.rounds ?? Math.min(5, Number(process.argv[2]) || 3), admin = postgres(at('postgres'), { onnotice: () => {} }), main = postgres(process.env.DATABASE_URL!);
  const agents = await main`select key, lyzr_id, version, model from agents`; await main.end();
  if (old && agents.some((a) => a.version !== old.instructions[a.key] || a.model !== old.model)) throw new Error('The agents have changed since the last result. Run the whole test again.');
  const ran = await Promise.all(Array.from({ length: rounds }, async (_, i) => {
    const ids = Object.keys(KNOWN).filter((id) => !old?.files[id]?.[i]?.score); if (!ids.length) return [];
    const db = `tarnfield_accuracy_${i + 1}`; await admin`drop database if exists ${admin(db)}`; await admin`create database ${admin(db)}`;
    const text = await new Promise<string>((ok, no) => { let s = ''; const c = spawn(process.execPath, [...process.execArgv, import.meta.filename, '--round'], { env: { ...process.env, DATABASE_URL: at(db), ACCURACY_ONLY: ids.join(','), ACCURACY_AGENTS: JSON.stringify(agents) }, stdio: ['ignore', 'pipe', 'inherit'] }); c.stdout.on('data', (d) => (s += d)); c.on('close', (code) => (code ? no(new Error(`Round ${i + 1} stopped.`)) : ok(s))); });
    await admin`drop database ${admin(db)}`; return JSON.parse(text.split('@@').at(-1)!) as One[];
  }));
  await admin.end();
  const all = ran.map((r, i) => Object.keys(KNOWN).map((id) => r.find((x) => x.id === id) ?? old!.files[id][i]));
  const result: Result = { at: old?.at ?? new Date().toISOString(), rounds, model: agents[0].model, instructions: Object.fromEntries(agents.map((a) => [a.key, a.version])), files: Object.fromEntries(Object.keys(KNOWN).map((id) => [id, all.map((r) => r.find((x) => x.id === id)!)])) };
  writeFileSync(file, `${JSON.stringify(result, null, 1)}\n`);
  const s = all.flat().flatMap((x) => (x.score ? [x.score] : [])), sum = (f: (x: Score) => number) => s.reduce((a, x) => a + f(x), 0);
  console.log(`${s.length} of ${all.flat().length} runs finished. Facts ${sum((x) => x.right)}/${sum((x) => x.facts)}, disagreements ${sum((x) => x.disputesFound)}/${sum((x) => x.disputes)}, clauses ${sum((x) => x.clausesRight)}/${sum((x) => x.clauses)}, advice ${sum((x) => +x.adviceRight)}/${s.length}, unsafe quotes ${sum((x) => +x.unsafe)}, invented ${sum((x) => x.misses.filter((m) => m.kind === 'invented').length)}`);
  for (const x of all.flat()) { if (x.error) console.log(`${x.id}: ${x.error}`); for (const m of x.score?.misses ?? []) console.log(`${x.id} [${m.kind}] ${m.what}: ${m.said} (right: ${m.right})`); }
}
