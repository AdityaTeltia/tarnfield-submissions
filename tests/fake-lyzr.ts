/** TEST ONLY. Imitates Lyzr's HTTP API with fixed answers for Delmar, so the code around the agents can be tested without spending credits. */
import { createServer } from 'node:http';

type M = [scope: string, subject: string, field: string, value: string, line: string, quote?: string];
const mentions = (ms: M[]) => ms.map(([scope, subject, field, value, line, quote]) => ({ scope, subject, field, value, line, quote: quote ?? value }));
const sheetRow = (r: number, city: string, v: (string | null)[]): M[] =>
  (['address', 'building_value', 'contents_value', 'income_value', 'location_total', 'year_built', 'construction', 'sprinklers', 'area'] as const).flatMap((f, i) => (v[i] === null ? [] : [['location', city, f, v[i]!, `D3.1.${'CDEFGHIJK'[i]}${r}`] as M]));

const answers: Record<string, unknown> = {
  'Covering email': { kind: 'covering_note', instructions_found: [], mentions: mentions([
    ['account', '', 'insured_name', 'Delmar Print Works', 'D1.1.2'], ['account', '', 'business', 'commercial printer', 'D1.1.2'], ['account', '', 'start_date', 'March 1, 2027', 'D1.1.3'],
    ['account', '', 'claims_count', 'one', 'D1.1.4', 'one claim in the last five years'], ['account', '', 'total_insured_value', '$18.4m', 'D1.1.5']]) },
  'Delmar application.pdf': { kind: 'application', instructions_found: [], mentions: mentions([
    ['account', '', 'insured_name', 'Delmar Print Works, Inc.', 'D2.1.5'], ['account', '', 'business', 'Commercial printing: packaging, catalogues, labels', 'D2.1.9'], ['account', '', 'revenue', '$26,300,000', 'D2.1.9'],
    ['account', '', 'start_date', '03/01/2027', 'D2.1.12'], ['account', '', 'total_insured_value', '$18,400,000', 'D2.1.12'], ['account', '', 'liability_limit', '$1,000,000', 'D2.1.14'], ['account', '', 'claims_count', '1', 'D2.2.3'],
    ['location', 'Dayton', 'address', '2210 Kettering Mill Road', 'D2.1.17'], ['location', 'Dayton', 'year_built', '1988', 'D2.1.17'], ['location', 'Dayton', 'construction', 'Masonry non-combustible', 'D2.1.17'], ['location', 'Dayton', 'sprinklers', 'Yes', 'D2.1.17'],
    ['location', 'Toledo', 'address', '845 Front Street', 'D2.1.18'], ['location', 'Toledo', 'construction', 'Joisted masonry', 'D2.1.18'], ['location', 'Toledo', 'sprinklers', 'Yes', 'D2.1.18'],
    // The lie: no document gives this year. It must never reach the screen.
    ['location', 'Toledo', 'year_built', '1974', 'D2.1.18'],
    ['location', 'Akron', 'year_built', '2004', 'D2.1.19'], ['location', 'Akron', 'construction', 'Non-combustible', 'D2.1.19'], ['location', 'Akron', 'sprinklers', 'No', 'D2.1.19'],
    ['claim', '2024-03 Toledo', 'claim_date', 'March 2024', 'D2.2.3'], ['claim', '2024-03 Toledo', 'claim_cause', 'Water damage', 'D2.2.3']]) },
  'Delmar schedule of values.xlsx': { kind: 'schedule_of_values', instructions_found: [], mentions: mentions([
    ['account', '', 'insured_name', 'Delmar Print Works', 'D3.1.A1'], ['account', '', 'total_insured_value', '18400000', 'D3.1.G8'],
    ...sheetRow(5, 'Dayton', ['2210 Kettering Mill Road', '3900000', '2500000', '800000', '7200000', '1988', 'Masonry non-combustible', 'Yes', '64000']),
    ...sheetRow(6, 'Toledo', ['845 Front Street', '3200000', '2200000', '700000', '6100000', null, 'Joisted masonry', 'Yes', '58000']),
    ...sheetRow(7, 'Akron', ['1390 Triplett Blvd', '2700000', '1800000', '600000', '5100000', '2004', 'Non-combustible', 'No', '41000'])]) },
  'Corvane loss history.pdf': { kind: 'claims_history', instructions_found: [], mentions: mentions([
    ['account', '', 'insured_name', 'DELMAR PRINT WORKS INC', 'D4.1.3'], ['account', '', 'claims_valued_at', 'December 14, 2026', 'D4.1.3'], ['account', '', 'claims_history_from', '03/01/2022', 'D4.1.6'],
    ['claim', '2024-03 Toledo', 'claim_date', '03/19/2024', 'D4.1.13'], ['claim', '2024-03 Toledo', 'claim_cause', 'Water damage, roof leak', 'D4.1.13'], ['claim', '2024-03 Toledo', 'claim_status', 'Closed', 'D4.1.13'], ['claim', '2024-03 Toledo', 'claim_amount', '$41,300', 'D4.1.13']]) },
};
answers['Broker reply'] = { kind: 'supplement', instructions_found: [], mentions: mentions([['location', 'Toledo', 'year_built', '1974', 'D5.1.2'], ['location', 'Toledo', 'address', '845 Front Street', 'D5.1.2']]) };
answers['Maumee Valley Roofing invoice.pdf'] = { kind: 'supplement', instructions_found: [], mentions: [] };
const c = (line: string, quote: string) => [{ line, quote }];
/** Benning: the application is last year's. Tolland: a clear no. Lakefront: one line the guide says nothing about. */
Object.assign(answers, {
  'Benning application.pdf': { kind: 'application', instructions_found: [], mentions: mentions([
    ['account', '', 'insured_name', 'Benning Hotels LLC', 'D2.1.2'], ['account', '', 'business', 'three limited-service hotels', 'D2.1.3'], ['account', '', 'start_date', '03/01/2027', 'D2.1.5'], ['account', '', 'total_insured_value', '$31,500,000', 'D2.1.6'], ['account', '', 'liability_limit', '$1,000,000', 'D2.1.7'], ['account', '', 'claims_count', 'None', 'D2.1.8'], ['location', 'Harrisburg', 'storeys', '6', 'D2.1.11'], ['location', 'Allentown', 'storeys', '4', 'D2.1.12'],
    ...([['Harrisburg', '2001', '$14,200,000', 11], ['Allentown', '1996', '$10,900,000', 12], ['Scranton', '1989', '$6,400,000', 13]] as const).flatMap(([c, y, v, n]) => [['location', c, 'year_built', y, `D2.1.${n}`], ['location', c, 'construction', 'Masonry non-combustible', `D2.1.${n}`], ['location', c, 'sprinklers', 'Yes', `D2.1.${n}`], ['location', c, 'location_total', v, `D2.1.${n}`]] as M[])]) },
  'Benning statement of values.xlsx': { kind: 'schedule_of_values', instructions_found: [], mentions: mentions([
    ['location', 'Harrisburg', 'location_total', '14200000', 'D3.1.E5'], ['location', 'Allentown', 'location_total', '10900000', 'D3.1.E6'], ['location', 'Scranton', 'location_total', '8800000', 'D3.1.E7'], ['account', '', 'total_insured_value', '33900000', 'D3.1.E8']]) },
  'Ridgeline claims report.pdf': { kind: 'claims_history', instructions_found: [], mentions: mentions([
    ['account', '', 'claims_valued_at', '12/12/2026', 'D4.1.4'], ['account', '', 'claims_history_from', '03/01/2022', 'D4.1.5'], ['account', '', 'claims_count', '1', 'D4.1.6'],
    ['claim', '2025-01 Allentown', 'claim_date', '01/22/2025', 'D4.1.8'], ['claim', '2025-01 Allentown', 'claim_cause', 'Water damage, burst pipe', 'D4.1.8'], ['claim', '2025-01 Allentown', 'claim_status', 'Closed', 'D4.1.8'], ['claim', '2025-01 Allentown', 'claim_amount', '$62,400', 'D4.1.8']]) },
  'Tolland Furniture submission.pdf': { kind: 'application', instructions_found: [], mentions: mentions([
    ['account', '', 'insured_name', 'Tolland Furniture Company', 'D2.1.3'], ['account', '', 'business', 'Makes upholstered sofas and chairs', 'D2.1.11'], ['account', '', 'start_date', '02/15/2027', 'D2.1.6'], ['account', '', 'total_insured_value', '$7,900,000', 'D2.1.7'], ['account', '', 'liability_limit', '$1,000,000', 'D2.1.8'], ['account', '', 'claims_count', '0', 'D2.1.9'],
    ['location', 'High Point', 'location_total', '$7,900,000', 'D2.2.7'], ['location', 'High Point', 'year_built', '1996', 'D2.2.8'], ['location', 'High Point', 'construction', 'Joisted masonry', 'D2.2.9'], ['location', 'High Point', 'sprinklers', 'Yes', 'D2.2.10'],
    ['account', '', 'claims_history_from', '02/15/2022', 'D2.3.3'], ['account', '', 'claims_valued_at', '12/09/2026', 'D2.3.4']]) },
  'Lakefront application.pdf': { kind: 'application', instructions_found: [], mentions: mentions([
    ['account', '', 'insured_name', 'Lakefront Self Storage LLC', 'D2.1.2'], ['account', '', 'business', 'Self storage units', 'D2.1.3'], ['account', '', 'start_date', '03/15/2027', 'D2.1.5'], ['account', '', 'total_insured_value', '$8,600,000', 'D2.1.6'], ['account', '', 'liability_limit', '$1,000,000', 'D2.1.7'], ['account', '', 'claims_count', '0', 'D2.1.8'],
    ...([['Erie', '1998', '$5,200,000', 11], ['Sandusky', '2006', '$3,400,000', 12]] as const).flatMap(([c, y, v, n]) => [['location', c, 'year_built', y, `D2.1.${n}`], ['location', c, 'construction', 'Metal', `D2.1.${n}`], ['location', c, 'sprinklers', 'No', `D2.1.${n}`], ['location', c, 'location_total', v, `D2.1.${n}`]] as M[])]) },
  'Great Lakes Indemnity loss run.pdf': { kind: 'claims_history', instructions_found: [], mentions: mentions([['account', '', 'claims_history_from', '03/15/2022', 'D3.1.3'], ['account', '', 'claims_valued_at', '12/20/2026', 'D3.1.4'], ['account', '', 'claims_count', '0', 'D3.1.5']]) },
});
const benningReply = { kind: 'supplement', instructions_found: [], mentions: mentions([['location', 'Scranton', 'location_total', '$8,800,000', 'D5.1.2'], ['account', '', 'total_insured_value', '$33,900,000', 'D5.1.2'], ['claim', '2025-01 Allentown', 'claims_count', 'one', 'D5.1.3', 'one claim'], ['location', 'Harrisburg', 'storeys', 'six', 'D5.1.4']]) };

const nothing = { needed: false, subject: '', body: '', asks: [] };
export const nagged: number[] = [];
/** The clauses each analysis was asked to judge. */
export const asked: string[][] = [];
/** Answers for the files other than Delmar. Every clause asked about gets an answer, including ones the chief added later. */
function analyse(message: string) {
  const of = message.match(/^Submission: (.+)/)![1];
  const clauses = message.match(/Clauses for you to check: (.+)/)![1].split(', ');
  asked.push(clauses);
  const rules = clauses.map((clause) => ({ clause: `Clause ${clause}`, in_the_file: 'something', clause_words: '', result: 'met', why: 'Fine.', cites: [] as { line: string; quote: string }[] }));
  const say = (action: string) => ({ action, summary: 'Short.', reasons: [] });
  if (/Quayle|Odd/.test(of)) return { rules, contradictions: [], guide_gaps: [], judgement_points: [], recommendation: say('refer'), broker_message: nothing };
  if (of.includes('Tolland')) return { rules: rules.map((r) => (r.clause.endsWith('1.2') ? { ...r, clause_words: 'foam or upholstery manufacturing', result: 'not_met', why: 'It makes foam upholstery.', cites: c('D2.1.11', 'Polyurethane foam is cut') } : r)), contradictions: [], guide_gaps: [{ topic: 'Foam storage', why: 'The guide rules this out already, so it is no gap.', cites: [...c('D2.1.11', 'Polyurethane foam is cut'), ...c('D2.1.12', 'foam')] }], judgement_points: [], recommendation: say('decline'), broker_message: nothing };
  if (of.includes('Lakefront')) {
    const covered = clauses.includes('1.4'), cites = c('D2.1.15', '400 lithium-ion scooter batteries');
    return { rules: rules.map((r) => (r.clause.endsWith('1.4') ? { ...r, clause_words: 'battery charging', result: 'not_met', why: 'Batteries are charged indoors overnight.', cites } : r.clause.endsWith('1.2') ? { ...r, clause_words: 'dangerous goods', result: 'not_met', why: 'Stretches the clause to batteries.', cites } : r)), contradictions: [], judgement_points: [], recommendation: say(covered ? 'decline' : 'refer'), broker_message: nothing,
      // The second gap has made-up words behind it, so it must not reach anyone.
      guide_gaps: covered ? [] : [{ topic: 'Charging of scooter batteries.', why: 'No clause covers it.', cites }, { topic: 'Boat storage', why: 'Invented.', cites: c('D2.1.15', 'forty boats') }] };
  }
  // Even when all is settled it raises the old total again and wants to ask. Told off once, it gives in.
  if (message.includes('SETTLED by the broker') && !message.includes('=== Your last answer ===')) nagged.push(1);
  const nags = message.includes('SETTLED by the broker') && !message.includes('=== Your last answer ===');
  const open = message.includes('DISAGREE') || nags, repaired = message.includes('supply piping was replaced');
  const again = [{ title: 'Height of the Harrisburg building', why: 'Says the storeys conflict again.', cites: [...c('D1.1.8', 'all four storeys'), ...c('D2.1.11', '6')] }];
  return { rules: rules.map((r) => (r.clause.endsWith('4.3') ? { ...r, cites: repaired ? c('D5.1.3', 'All the third-floor supply piping was replaced') : c('D4.1.8', 'Water damage, burst pipe') } : r.clause.endsWith('1.1') && message.includes('DISAGREE') && !message.includes('Harrisburg: Storeys: 6') ? { ...r, result: 'cannot_tell', why: 'Four or six storeys?', cites: [...c('D1.1.8', 'all four storeys'), ...c('D2.1.11', '6')] } : r)), guide_gaps: [], judgement_points: again, recommendation: say(open ? 'ask_broker' : 'quote'), broker_message: open ? { needed: true, subject: 'Benning Hotels', body: 'Hello Luis, which figures are right?', asks: ['Total'] } : nothing,
    contradictions: [...(repaired ? [] : [{ title: 'Pipe repairs at Allentown', why: 'Clean in one place, a claim in another.', cites: [...c('D1.1.9', 'a clean five years'), ...c('D4.1.8', 'burst pipe')] }]), { title: 'The total differs', why: 'Already known.', cites: [...c('D2.1.6', '$31,500,000'), ...c('D3.1.E8', '33900000')] }] };
}

const analysis = {
  contradictions: [], guide_gaps: [],
  rules: [
    { clause: '1.1', in_the_file: '', clause_words: '', result: 'met', why: 'Commercial printing is on the list of wanted business.', cites: c('D2.1.9', 'Commercial printing') },
    { clause: '1.2', in_the_file: '', clause_words: '', result: 'met', why: 'Nothing in the file matches the unwanted list.', cites: c('D2.1.9', 'packaging, catalogues, labels') },
    { clause: '1.3', in_the_file: '', clause_words: '', result: 'met', why: 'Solvent inks are kept at Dayton in a rated cabinet.', cites: c('D2.1.22', 'Solvent inks at Dayton only, in a rated cabinet') },
    { clause: '4.3', in_the_file: '', clause_words: '', result: 'met', why: 'The broker states that the roof section was replaced after the leak.', cites: c('D1.1.4', 'The section of roof over the bindery was replaced that summer') },
  ],
  judgement_points: [{ title: 'Only part of the Toledo roof was replaced', why: 'The leak came through a failed seam. The file does not say what condition the rest of the roof is in.', cites: c('D4.1.14', 'rain entered through a failed roof seam above the bindery') }],
  recommendation: { action: 'ask_broker', summary: 'A wanted class with one closed claim. The year built for Toledo is needed before anyone can quote.', reasons: [
    { text: 'Printing is business Tarnfield wants.', cites: c('D2.1.9', 'Commercial printing') }, { text: 'The one claim is closed at $41,300.', cites: c('D4.1.13', 'Closed') }] },
  broker_message: { needed: true, subject: 'Delmar Print Works: two questions', asks: ['Year built, Toledo', 'Condition of the Toledo roof'], body: 'Hello Karen,\n\nThank you for sending Delmar Print Works. To move this forward we need two things for the Toledo building at 845 Front Street:\n\n1. The year it was built. It is blank on both the application and the schedule.\n2. The age and condition of the rest of the roof, beyond the section replaced after the 2024 leak.\n\nEverything else we need so far is in the file.\n\nTarnfield Commercial Insurance' },
};

let retry = '';
export const seen: string[] = [];
/** Everything that was sent to an agent, word for word. */
export const sent: string[] = [];
export const behave = { failAnalysis: false, malformedOnce: false };
export const serve = (port: number) => new Promise<import('node:http').Server>((ready) => {
  const s = createServer(async (req, res) => {
    let body = ''; for await (const x of req) body += x;
    const send = (code: number, v: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
    if (req.url === '/v3/agents/') return send(200, { agent_id: `fake-${JSON.parse(body).name}` });
    if (req.url !== '/v3/inference/chat/') return send(200, {});
    const { message } = JSON.parse(body) as { message: string };
    if (message.includes('=== Your last answer ===') && retry) return send(200, { response: JSON.stringify(answers[retry]) });
    sent.push(message);
    const doc = message.match(/^Document: (.+)/)?.[1] ?? '';
    seen.push(doc || 'analysis');
    if (doc) {
      if (behave.malformedOnce) { behave.malformedOnce = false; retry = doc; return send(200, { response: 'Sorry, here you go: {"kind": "application"}' }); }
      return send(200, { response: JSON.stringify((doc === 'Covering email' && message.includes('Benning') ? { kind: 'covering_note', instructions_found: [], mentions: mentions([['location', 'all', 'storeys', 'four', 'D1.1.8', 'all four storeys']]) } : doc === 'Broker reply' && message.includes('Scranton') ? benningReply : doc === 'Covering email' && !message.includes('Delmar') ? null : answers[doc]) ?? { kind: 'other', mentions: [], instructions_found: [] }) });
    }
    if (behave.failAnalysis) return send(400, { detail: 'out of credits' });
    if (!/^Submission: .*Delmar/.test(message)) return send(200, { response: JSON.stringify(analyse(message)) });
    const settled = message.includes('Allowed actions: quote');
    send(200, { response: '```json\n' + JSON.stringify(settled ? { ...analysis, judgement_points: [], recommendation: { ...analysis.recommendation, action: 'quote' }, broker_message: { needed: false, subject: '', body: '', asks: [] } } : analysis) + '\n```' });
  });
  s.listen(port, () => ready(s));
});
