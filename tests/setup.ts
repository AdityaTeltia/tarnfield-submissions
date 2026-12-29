/** Gives one test file its own database and its own stand-in for Lyzr, so files can run side by side. */
import { readFileSync } from 'node:fs';
import postgres from 'postgres';
import { serve } from './fake-lyzr';

export async function prepareWorld(name: string, port: number) {
  const base = process.env.TEST_DATABASE_ROOT ?? 'postgres://localhost:5433';
  Object.assign(process.env, { LYZR_BASE_URL: `http://localhost:${port}`, LYZR_API_KEY: 'test', DATABASE_URL: `${base}/${name}` });
  const admin = postgres(`${base}/postgres`, { onnotice: () => {} });
  await admin`drop database if exists ${admin(name)}`; await admin`create database ${admin(name)}`; await admin.end();
  const server = await serve(port);
  const { sql } = await import('@/db');
  await sql.unsafe(readFileSync('src/db/schema.sql', 'utf8'));
  await (await import('@/db/guides')).ensureFirstGuide();
  for (const [u, role, a] of [['maya', 'assistant', 0], ['tom', 'underwriter', 10e6], ['ruth', 'senior', 50e6], ['helen', 'chief', null], ['daniel', 'compliance', 0]] as const) await sql`insert into users values (${u}, ${u}, ${role}, ${a})`;
  const { versionOf } = await import('@/agents/definitions');
  for (const k of ['reader', 'analyst'] as const) await sql`insert into agents (key, lyzr_id, version, model) values (${k}, ${'fake-' + k}, ${versionOf(k)}, 'test/stand-in')`;
  const { receive } = await import('@/domain/receive');
  const mail = (id: string) => { const m = JSON.parse(readFileSync(`samples/${id}/email.json`, 'utf8')); return { ...m, id, receivedAt: new Date(m.receivedAt), attachments: m.attachments.map((f: string) => ({ name: f, bytes: readFileSync(`samples/${id}/${f}`) })) }; };
  return { sql, add: (id: string) => receive(mail(id)), first: await receive(mail('delmar')), again: await receive(mail('delmar')), close: async () => { server.close(); await sql.end(); } };
}
