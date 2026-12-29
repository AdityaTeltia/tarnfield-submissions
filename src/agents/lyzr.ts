import { z } from 'zod';
import { callsPerDay, spend } from './budget';

/** Tests point this at a local stand-in. A deployed app always talks to Lyzr. */
const BASE = (process.env.NODE_ENV !== 'production' && process.env.LYZR_BASE_URL) || 'https://agent-prod.studio.lyzr.ai';

export class LyzrError extends Error {
  constructor(message: string, readonly status: number, readonly retryable: boolean) { super(message); }
}

const PROVIDERS: Record<string, { id: string; credential: string }> = {
  anthropic: { id: 'Anthropic', credential: 'lyzr_anthropic' },
  openai: { id: 'OpenAI', credential: 'lyzr_openai' },
  google: { id: 'Google', credential: 'lyzr_google' },
};

function apiKey() {
  const k = process.env.LYZR_API_KEY;
  if (!k) throw new LyzrError('LYZR_API_KEY is not set.', 0, false);
  return k;
}

async function call<T>(method: string, path: string, body?: unknown, timeoutMs = 30_000): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method, signal: AbortSignal.timeout(timeoutMs),
      headers: { 'x-api-key': apiKey(), 'content-type': 'application/json', accept: 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    if (e instanceof LyzrError) throw e;
    throw new LyzrError((e as Error).name === 'TimeoutError' ? 'Lyzr took too long to answer.' : 'Lyzr could not be reached.', 0, true);
  }
  const text = await res.text();
  if (res.status === 402) throw new LyzrError('The Lyzr account has run out of credits. The agents can start again once it is topped up.', 402, false);
  if (!res.ok) throw new LyzrError(`Lyzr answered ${res.status}: ${text.slice(0, 300)}`, res.status, res.status === 429 || res.status >= 500);
  try { return JSON.parse(text) as T; } catch { throw new LyzrError('Lyzr sent an answer that is not JSON.', res.status, true); }
}

export type AgentConfig = { name: string; description: string; role: string; goal: string; instructions: string; schemaName: string; schema: z.ZodType };

export function agentBody(a: AgentConfig, model: string) {
  const [provider, ...rest] = model.split('/');
  const p = PROVIDERS[provider.toLowerCase()];
  if (!p || !rest.length) throw new Error(`Unknown model "${model}". Use anthropic/…, openai/… or google/….`);
  return {
    name: a.name, description: a.description, agent_role: a.role, agent_goal: a.goal, agent_instructions: a.instructions,
    provider_id: p.id, llm_credential_id: p.credential, model: rest.join('/'), temperature: 0, top_p: 1,
    features: [], tools: [], tool_configs: [], managed_agents: [], store_messages: true, file_output: false,
    response_format: { type: 'json_schema', json_schema: { name: a.schemaName, strict: true, schema: jsonSchema(a.schema) } },
  };
}

export function jsonSchema(s: z.ZodType) {
  const { $schema: _, ...rest } = z.toJSONSchema(s) as Record<string, unknown>;
  return rest;
}

export const createAgent = (body: unknown) => call<{ agent_id: string }>('POST', '/v3/agents/', body).then((r) => r.agent_id);
export const updateAgent = (id: string, body: unknown) => call('PUT', `/v3/agents/${id}`, body);

const chat = async (agentId: string, sessionId: string, message: string) => {
  if (!(await spend())) throw new LyzrError(`Today’s limit of ${callsPerDay()} calls to the agents has been reached. It starts again at midnight UTC.`, 0, false);
  return call<{ response: unknown }>('POST', '/v3/inference/chat/', { user_id: 'tarnfield-desk', agent_id: agentId, session_id: sessionId, message }, 200_000).then((r) => r.response);
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A complaint worth one more try. If the second answer has it too, the caller deals with it instead of losing the whole answer. */
export type Soft = { soft: string };

/** Asks an agent and returns a checked answer. A malformed answer is sent back once with the reason. */
export async function ask<T>(agentId: string, sessionId: string, message: string, schema: z.ZodType<T>, extraCheck?: (v: T) => string | Soft | null): Promise<T> {
  let prompt = message, problem = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const said = await withRetry(() => chat(agentId, sessionId, prompt));
    const parsed = schema.safeParse(parseJson(said));
    const found = parsed.success ? extraCheck?.(parsed.data) ?? '' : z.prettifyError(parsed.error).slice(0, 1200);
    problem = typeof found === 'string' ? found : attempt ? '' : found.soft;
    if (parsed.success && !problem) return parsed.data;
    // The agent does not remember the question, so it is sent again together with the answer to correct.
    prompt = `${message}\n\n=== Your last answer ===\n${typeof said === 'string' ? said : JSON.stringify(said)}\n\nThat answer could not be used:\n${problem}\n\nSend the whole corrected answer again as one JSON object.`;
  }
  throw new LyzrError(`The agent's answer could not be used: ${problem}`, 200, false);
}

async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      if (!(e instanceof LyzrError) || !e.retryable || i === 2) throw e;
      await wait(1500 * 3 ** i);
    }
  }
}

export function parseJson(v: unknown): unknown {
  if (typeof v !== 'string') return v;
  const s = v.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, '');
  try { return JSON.parse(s); } catch { /* fall through */ }
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) try { return JSON.parse(s.slice(a, b + 1)); } catch { /* fall through */ }
  return null;
}
