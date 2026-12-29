/** Puts the sample emails in the inbox. Files already there are left alone. */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { receive } from '../src/domain/receive';
import { sql } from '../src/db/index';

const root = join(import.meta.dirname, '..', 'samples');
for (const name of readdirSync(root)) {
  const dir = join(root, name);
  if (!existsSync(join(dir, 'email.json'))) continue;
  const m = JSON.parse(readFileSync(join(dir, 'email.json'), 'utf8'));
  const r = await receive({ ...m, receivedAt: new Date(m.receivedAt), id: name, attachments: m.attachments.map((f: string) => ({ name: f, bytes: readFileSync(join(dir, f)) })) });
  console.log(name, r);
}
await sql.end();
