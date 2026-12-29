/** Creates or updates our agents in Lyzr. Safe to run again: unchanged agents are skipped. */
import { AGENTS, versionOf, type AgentKey } from '../src/agents/definitions';
import { agentBody, ask, createAgent, updateAgent } from '../src/agents/lyzr';
import { ReaderAnswer } from '../src/agents/definitions';
import { sql } from '../src/db/index';

const candidates = process.env.LYZR_MODEL ? [process.env.LYZR_MODEL] : ['anthropic/claude-sonnet-5', 'anthropic/claude-sonnet-4-5', 'openai/gpt-5.1', 'openai/gpt-4.1'];

async function put(key: AgentKey, model: string) {
  const [had] = await sql`select lyzr_id, version, model from agents where key = ${key}`;
  if (had && had.version === versionOf(key) && had.model === model) return { id: had.lyzr_id as string, did: 'unchanged' };
  const body = agentBody(AGENTS[key], model);
  let id = had?.lyzr_id as string | undefined;
  if (id) await updateAgent(id, body); else id = await createAgent(body);
  await sql`insert into agents (key, lyzr_id, version, model) values (${key}, ${id}, ${versionOf(key)}, ${model}) on conflict (key) do update set lyzr_id = excluded.lyzr_id, version = excluded.version, model = excluded.model, updated_at = now()`;
  return { id, did: had ? 'updated' : 'created' };
}

let chosen = '';
for (const model of candidates) {
  try {
    const { id } = await put('reader', model);
    await ask(id, `setup-${Date.now()}`, 'Document: test.txt\n\n--- Email ---\n[D1.1.1] The building in Dayton was built in 1988.', ReaderAnswer);
    chosen = model; break;
  } catch (e) { console.log(`${model}: not usable. ${(e as Error).message.slice(0, 200)}`); }
}
if (!chosen) { console.error('No model worked. Check the key and credits in Lyzr Studio.'); process.exit(1); }
for (const key of Object.keys(AGENTS) as AgentKey[]) { const r = await put(key, chosen); console.log(`${AGENTS[key].name}: ${r.did}, ${chosen}, id ${r.id}`); }
await sql.end();
