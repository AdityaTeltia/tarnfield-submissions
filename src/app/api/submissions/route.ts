import { mayNotWrite } from '@/domain/broker';
import { receive } from '@/domain/receive';
import { currentUser } from '@/app/session';
import { randomUUID } from 'node:crypto';

/** The server that runs this accepts 4.5 MB in one request, form fields included. */
const MAX_BYTES = 4_000_000, MAX_FILES = 8;

export async function POST(req: Request) {
  const no = (error: string, status = 400) => Response.json({ error }, { status });
  const user = await currentUser(); if (!user) return no('Sign in first.', 401);
  if (mayNotWrite(user)) return no('Compliance reads every file but does not add any.', 403);
  if (Number(req.headers.get('content-length')) > MAX_BYTES + 100_000) return no('Together the files are over 4 MB. Leave some out or make them smaller.', 413);
  let form: FormData; try { form = await req.formData(); } catch { return no('The form did not arrive in full. Try again.'); }
  const text = (k: string, max: number) => String(form.get(k) ?? '').replace(/\u0000/g, '').trim().slice(0, max);
  const insured = text('insured', 120), broker = text('broker', 120), from = text('from', 120), address = text('address', 200).toLowerCase(), body = text('body', 20_000).replace(/\r\n/g, '\n');
  if (!insured || !broker || !from || !body) return no('Fill in the business, the broker and the message.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return no('That is not an email address.');
  const files = form.getAll('files').filter((f): f is File => f instanceof File && !!f.name);
  if (files.length > MAX_FILES) return no(`Add up to ${MAX_FILES} files.`);
  if (files.reduce((a, f) => a + f.size, 0) > MAX_BYTES) return no('Together the files are over 4 MB. Leave some out or make them smaller.', 413);
  const id = `new-${randomUUID().slice(0, 8)}`;
  try {
    await receive({ id, from, address, broker, subject: insured, body, receivedAt: new Date(), addedBy: user, attachments: await Promise.all(files.map(async (f) => ({ name: f.name.replace(/[\u0000-\u001f/\\]/g, ' ').slice(-120), bytes: new Uint8Array(await f.arrayBuffer()) }))) });
  } catch (e) { console.error(e); return no('The submission was not saved. Try again.', 500); }
  return Response.json({ id });
}
