import { currentUser } from '@/app/session';
import { DIFFER_TEXT, ROLE_NAME } from '@/domain/authority';
import { csvCell, inView, listDecisions, VIEWS, type View } from '@/domain/record';

export async function GET(req: Request) {
  if (!(await currentUser())) return new Response('Sign in first.', { status: 401 });
  const v = new URL(req.url).searchParams.get('view') as View, view = v in VIEWS ? v : 'all';
  const head = ['Decided at (UTC)', 'Submission', 'Broker', 'Decision', 'Decided by', 'Role', 'Reason', 'What drove it', 'Agents recommended', 'Went against the agents', 'Why', 'Exceptions approved', 'Guide version', 'Reopened later', 'Record entry'];
  const rows = (await listDecisions()).filter((r) => inView(r, view)).map(({ insured, broker, at, d, seq, reopened, id }) => [at.toISOString(), insured, broker, d.outcome, d.by.name, ROLE_NAME[d.by.role], d.reason, [...d.reliedOn.points.map((p) => p.title), ...d.reliedOn.facts.map((f) => `${f.subject} ${f.label}: ${f.value ?? 'not found'}`.trim())].join('; '), d.recommended?.replace('_', ' ') ?? 'worked by hand', d.followed ? 'no' : 'yes', d.differ ? DIFFER_TEXT[d.differ] : '', (d.exceptions ?? []).join('; '), d.guideVersion, reopened ? 'yes' : 'no', `${id}/${seq}`]);
  // The mark at the start tells Excel the file is UTF-8.
  return new Response('\ufeff' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n'), { headers: { 'content-type': 'text/csv; charset=utf-8', 'cache-control': 'no-store', 'content-disposition': `attachment; filename="tarnfield-decisions-${view}.csv"` } });
}
