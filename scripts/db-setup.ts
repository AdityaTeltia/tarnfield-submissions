import { readFileSync } from 'node:fs';
import { ensureFirstGuide } from '../src/db/guides';
import { sql } from '../src/db/index';
import { QUOTE_LIMIT } from '../src/domain/authority';

await sql.unsafe(readFileSync(new URL('../src/db/schema.sql', import.meta.url), 'utf8'));
const people = [
  ['maya', 'Maya Okafor', 'assistant', 0],
  ['tom', 'Tom Reyes', 'underwriter', QUOTE_LIMIT.underwriter],
  ['ruth', 'Ruth Lindqvist', 'senior', QUOTE_LIMIT.senior],
  ['helen', 'Helen Marsh', 'chief', null],
  ['daniel', 'Daniel Cho', 'compliance', 0],
] as const;
for (const [id, name, role, a] of people) await sql`insert into users (id, name, role, authority_usd) values (${id}, ${name}, ${role}, ${a}) on conflict (id) do update set name = excluded.name, role = excluded.role, authority_usd = excluded.authority_usd`;
await ensureFirstGuide();
console.log('Database ready.');
await sql.end();
