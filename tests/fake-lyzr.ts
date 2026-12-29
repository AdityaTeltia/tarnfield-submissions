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
const analysis = {
  rules: [
    { clause: '1.1', result: 'met', why: 'Commercial printing is on the list of wanted business.', cites: c('D2.1.9', 'Commercial printing') },
    { clause: '1.2', result: 'met', why: 'Nothing in the file matches the unwanted list.', cites: c('D2.1.9', 'packaging, catalogues, labels') },
    { clause: '1.3', result: 'met', why: 'Solvent inks are kept at Dayton in a rated cabinet.', cites: c('D2.1.22', 'Solvent inks at Dayton only, in a rated cabinet') },
    { clause: '4.3', result: 'met', why: 'The broker states that the roof section was replaced after the leak.', cites: c('D1.1.4', 'The section of roof over the bindery was replaced that summer') },
  ],
  judgement_points: [{ title: 'Only part of the Toledo roof was replaced', why: 'The leak came through a failed seam. The file does not say what condition the rest of the roof is in.', cites: c('D4.1.14', 'rain entered through a failed roof seam above the bindery') }],
  recommendation: { action: 'ask_broker', summary: 'A wanted class with one closed claim. The year built for Toledo is needed before anyone can quote.', reasons: [
    { text: 'Printing is business Tarnfield wants.', cites: c('D2.1.9', 'Commercial printing') }, { text: 'The one claim is closed at $41,300.', cites: c('D4.1.13', 'Closed') }] },
  broker_message: { needed: true, subject: 'Delmar Print Works: two questions', asks: ['Year built, Toledo', 'Condition of the Toledo roof'], body: 'Hello Karen,\n\nThank you for sending Delmar Print Works. To move this forward we need two things for the Toledo building at 845 Front Street:\n\n1. The year it was built. It is blank on both the application and the schedule.\n2. The age and condition of the rest of the roof, beyond the section replaced after the 2024 leak.\n\nEverything else we need so far is in the file.\n\nTarnfield Commercial Insurance' },
};

let retry = '';
export const seen: string[] = [];
export const behave = { failAnalysis: false, malformedOnce: false };
export const serve = (port: number) => new Promise<import('node:http').Server>((ready) => {
  const s = createServer(async (req, res) => {
    let body = ''; for await (const x of req) body += x;
    const send = (code: number, v: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
    if (req.url === '/v3/agents/') return send(200, { agent_id: `fake-${JSON.parse(body).name}` });
    if (req.url !== '/v3/inference/chat/') return send(200, {});
    const { message } = JSON.parse(body) as { message: string };
    if (message.startsWith('Your last answer')) return send(200, { response: JSON.stringify(answers[retry]) });
    const doc = message.match(/^Document: (.+)/)?.[1] ?? '';
    seen.push(doc || 'analysis');
    if (doc) {
      if (behave.malformedOnce) { behave.malformedOnce = false; retry = doc; return send(200, { response: 'Sorry, here you go: {"kind": "application"}' }); }
      return send(200, { response: JSON.stringify(answers[doc] ?? { kind: 'other', mentions: [], instructions_found: [] }) });
    }
    if (behave.failAnalysis) return send(400, { detail: 'out of credits' });
    const settled = message.includes('Allowed actions: quote');
    send(200, { response: '```json\n' + JSON.stringify(settled ? { ...analysis, judgement_points: [], recommendation: { ...analysis.recommendation, action: 'quote' }, broker_message: { needed: false, subject: '', body: '', asks: [] } } : analysis) + '\n```' });
  });
  s.listen(port, () => ready(s));
});
