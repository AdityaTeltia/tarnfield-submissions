/** Stands in for the mailbox. The sample brokers have replies ready, and nothing here ever sends or fetches real email. */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Reply } from './broker';

const dirOf = (id: string) => (/^[a-z0-9-]+$/.test(id) ? join(process.cwd(), 'samples', id, 'reply') : null);
export function hasSampleReply(id: string) { const d = dirOf(id); return !!d && existsSync(join(d, 'email.json')); }
export function sampleReply(id: string): Reply | null {
  if (!hasSampleReply(id)) return null;
  const d = dirOf(id)!; const m = JSON.parse(readFileSync(join(d, 'email.json'), 'utf8'));
  return { submissionId: id, from: m.from, address: m.address, subject: m.subject, body: m.body, attachments: m.attachments.map((f: string) => ({ name: f, bytes: new Uint8Array(readFileSync(join(d, f))) })) };
}
