/** Draws the sample broker files. The form layouts are our own; they do not copy any industry form. */
import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import { createWriteStream, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

type Pdf = InstanceType<typeof PDFDocument>;
const root = join(import.meta.dirname, '..', 'samples');

function pdf(path: string, draw: (d: Pdf) => void) {
  return new Promise<void>((done, fail) => {
    const d = new PDFDocument({ size: 'LETTER', margin: 48, info: { CreationDate: new Date('2026-12-28T14:00:00Z') } });
    const out = createWriteStream(path);
    out.on('finish', () => done()).on('error', fail);
    d.pipe(out);
    draw(d);
    d.end();
  });
}

const L = 48, R = 564;
function section(d: Pdf, y: number, title: string) {
  d.rect(L, y, R - L, 17).fill('#dfe4e8');
  d.fillColor('#111').font('Helvetica-Bold').fontSize(9).text(title, L + 6, y + 4.5, { lineBreak: false });
  return y + 17;
}
function box(d: Pdf, x: number, y: number, w: number, label: string, value: string, h = 31) {
  d.lineWidth(0.6).strokeColor('#7b8790').rect(x, y, w, h).stroke();
  d.fillColor('#4b5760').font('Helvetica').fontSize(6.5).text(label, x + 5, y + 4, { lineBreak: false });
  d.fillColor('#111').font('Courier').fontSize(9.5).text(value, x + 5, y + 15, { lineBreak: false });
}
function grid(d: Pdf, y: number, cols: [string, number, ('l' | 'r')?][], rows: string[][], size = 8) {
  const line = (cells: string[], top: number, font: string, fill?: string) => {
    if (fill) d.rect(L, top, R - L, 18).fill(fill);
    let x = L;
    cells.forEach((c, i) => {
      const [, w, a] = cols[i];
      d.lineWidth(0.5).strokeColor('#9aa5ad').rect(x, top, w, 18).stroke();
      d.fillColor('#111').font(font).fontSize(size);
      const tw = d.widthOfString(c);
      d.text(c, a === 'r' ? x + w - tw - 5 : x + 5, top + 5.5, { lineBreak: false });
      x += w;
    });
  };
  line(cols.map((c) => c[0]), y, 'Helvetica-Bold', '#eef1f3');
  rows.forEach((r, i) => line(r, y + 18 * (i + 1), 'Helvetica'));
  return y + 18 * (rows.length + 1);
}

async function delmar() {
  const dir = join(root, 'delmar');
  mkdirSync(dir, { recursive: true });

  writeFileSync(join(dir, 'email.json'), JSON.stringify({
    from: 'Karen Voss', address: 'kvoss@haldenbrokerage.example', broker: 'Halden Brokerage',
    subject: 'New submission: Delmar Print Works', receivedAt: '2026-12-28T15:12:00Z',
    body: [
      'Good morning,',
      '',
      'Please find attached our submission for Delmar Print Works, a commercial printer with three locations in Ohio. They print packaging, catalogues and labels for regional food companies.',
      '',
      'We are looking for property and general liability with cover from March 1, 2027. The current insurer is Corvane Mutual and they have offered renewal, but the client wants to see the market this year.',
      '',
      'There is one claim in the last five years, water damage at Toledo in 2024. The section of roof over the bindery was replaced that summer.',
      '',
      'Total insured value is $18.4m. Application, schedule and claims history are attached.',
      '',
      'We are hoping to show the client options by the end of next week.',
      '',
      'Kind regards,',
      'Karen Voss',
      'Halden Brokerage',
    ].join('\n'),
    attachments: ['Delmar application.pdf', 'Delmar schedule of values.xlsx', 'Corvane loss history.pdf'],
  }, null, 2));

  await pdf(join(dir, 'Delmar application.pdf'), (d) => {
    d.fillColor('#111').font('Helvetica-Bold').fontSize(15).text('Commercial insurance application', L, 46, { lineBreak: false });
    d.font('Helvetica').fontSize(8).fillColor('#4b5760').text('Property and general liability', L, 65, { lineBreak: false });
    d.text('Halden Brokerage, form HB-20', 440, 65, { lineBreak: false });
    let y = section(d, 84, '1. Applicant');
    box(d, L, y, 316, 'Name of applicant', 'Delmar Print Works, Inc.'); box(d, L + 316, y, 200, 'Business structure', 'Corporation'); y += 31;
    box(d, L, y, 316, 'Mailing address', '2210 Kettering Mill Road, Dayton, OH 45439'); box(d, L + 316, y, 200, 'Year business started', '1987'); y += 31;
    box(d, L, y, 316, 'Nature of business', 'Commercial printing: packaging, catalogues, labels'); box(d, L + 316, y, 100, 'Annual revenue', '$26,300,000'); box(d, L + 416, y, 100, 'Employees', '142'); y += 41;
    y = section(d, y, '2. Cover requested');
    box(d, L, y, 172, 'Proposed start date', '03/01/2027'); box(d, L + 172, y, 172, 'Proposed end date', '03/01/2028'); box(d, L + 344, y, 172, 'Total insured value', '$18,400,000'); y += 31;
    box(d, L, y, 172, 'Liability, each occurrence', '$1,000,000'); box(d, L + 172, y, 172, 'Liability, general aggregate', '$2,000,000'); box(d, L + 344, y, 172, 'Property deductible', '$25,000'); y += 41;
    y = section(d, y, '3. Premises');
    y = grid(d, y, [['No.', 32], ['Address', 214], ['Year built', 60, 'r'], ['Construction', 130], ['Sprinklers', 80]], [
      ['1', '2210 Kettering Mill Road, Dayton, OH 45439', '1988', 'Masonry non-combustible', 'Yes'],
      ['2', '845 Front Street, Toledo, OH 43605', '', 'Joisted masonry', 'Yes'],
      ['3', '1390 Triplett Blvd, Akron, OH 44306', '2004', 'Non-combustible', 'No'],
    ]) + 10;
    y = section(d, y, '4. Operations');
    const qa: [string, string][] = [
      ['Are flammable solvents or inks stored on site?', 'Yes. Water-based inks at Akron. Solvent inks at Dayton only, in a rated cabinet.'],
      ['Is any work done at customer premises?', 'No'],
      ['Are any products sold for direct food contact?', 'No. Outer packaging only.'],
      ['Has any insurer declined or cancelled cover in the last five years?', 'No'],
    ];
    for (const [q, a] of qa) {
      d.lineWidth(0.5).strokeColor('#9aa5ad').rect(L, y, R - L, 30).stroke();
      d.fillColor('#4b5760').font('Helvetica').fontSize(8).text(q, L + 5, y + 5, { lineBreak: false });
      d.fillColor('#111').font('Courier').fontSize(8.5).text(a, L + 5, y + 17, { lineBreak: false });
      y += 30;
    }
    d.addPage();
    y = section(d, 48, '5. Claims in the last five years');
    box(d, L, y, 172, 'Number of claims', '1'); box(d, L + 172, y, 344, 'Details', 'Water damage, Toledo, March 2024'); y += 41;
    y = section(d, y, '6. Declaration');
    d.fillColor('#111').font('Helvetica').fontSize(8.5).text('The applicant states that the answers given in this application are true to the best of their knowledge and that no material fact has been left out.', L + 5, y + 10, { width: 500 });
    y += 48;
    box(d, L, y, 258, 'Signed for the applicant', 'Philip Delmar, President'); box(d, L + 258, y, 258, 'Date', '12/22/2026');
    d.fillColor('#4b5760').font('Helvetica').fontSize(7).text('Page 2 of 2', 520, 740, { lineBreak: false });
  });

  const wb = new ExcelJS.Workbook();
  wb.created = wb.modified = new Date('2026-12-28T14:00:00Z');
  const ws = wb.addWorksheet('Schedule');
  ws.getCell('A1').value = 'Delmar Print Works, schedule of locations and values';
  ws.getCell('A1').font = { bold: true, size: 13 };
  ws.getCell('A2').value = 'Values as of December 2026, US dollars';
  const head = ['Loc', 'City', 'Address', 'Building', 'Contents', 'Business income', 'Total', 'Year built', 'Construction', 'Sprinklers', 'Area sq ft'];
  ws.getRow(4).values = head;
  ws.getRow(4).font = { bold: true };
  const rows: (string | number | null)[][] = [
    [1, 'Dayton', '2210 Kettering Mill Road', 3900000, 2500000, 800000, 7200000, 1988, 'Masonry non-combustible', 'Yes', 64000],
    [2, 'Toledo', '845 Front Street', 3200000, 2200000, 700000, 6100000, null, 'Joisted masonry', 'Yes', 58000],
    [3, 'Akron', '1390 Triplett Blvd', 2700000, 1800000, 600000, 5100000, 2004, 'Non-combustible', 'No', 41000],
  ];
  rows.forEach((r, i) => { ws.getRow(5 + i).values = r; ws.getCell(5 + i, 7).value = { formula: `SUM(D${5 + i}:F${5 + i})`, result: r[6] as number }; });
  ws.getRow(8).values = ['', 'Total', '', 9800000, 6500000, 2100000, 18400000];
  ws.getCell('G8').value = { formula: 'SUM(G5:G7)', result: 18400000 };
  ws.getRow(8).font = { bold: true };
  for (let r = 5; r <= 8; r++) for (const c of [4, 5, 6, 7, 11]) ws.getCell(r, c).numFmt = '#,##0';
  [6, 12, 28, 14, 14, 16, 14, 11, 26, 12, 12].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  await wb.xlsx.writeFile(join(dir, 'Delmar schedule of values.xlsx'));

  await pdf(join(dir, 'Corvane loss history.pdf'), (d) => {
    d.fillColor('#111').font('Times-Bold').fontSize(16).text('Corvane Mutual Insurance Company', L, 50, { lineBreak: false });
    d.font('Times-Roman').fontSize(11).text('Loss history report', L, 71, { lineBreak: false });
    d.fontSize(9.5);
    d.text('Insured: DELMAR PRINT WORKS INC', L, 100, { lineBreak: false });
    d.text('Policy number: CPP 4471902', L, 114, { lineBreak: false });
    d.text('Losses valued as of: December 14, 2026', 340, 100, { lineBreak: false });
    d.text('Lines: Property, General Liability', 340, 114, { lineBreak: false });
    let y = grid(d, 146, [['Policy period', 150], ['Line', 96], ['Claims', 60, 'r'], ['Paid', 105, 'r'], ['Total incurred', 105, 'r']], [
      ['03/01/2022 to 03/01/2023', 'Property, GL', '0', '$0', '$0'],
      ['03/01/2023 to 03/01/2024', 'Property, GL', '0', '$0', '$0'],
      ['03/01/2024 to 03/01/2025', 'Property, GL', '1', '$41,300', '$41,300'],
      ['03/01/2025 to 03/01/2026', 'Property, GL', '0', '$0', '$0'],
      ['03/01/2026 to 12/14/2026', 'Property, GL', '0', '$0', '$0'],
    ]);
    d.fillColor('#111').font('Times-Bold').fontSize(11).text('Claim detail', L, y + 24, { lineBreak: false });
    y = grid(d, y + 42, [['Claim no.', 76], ['Date of loss', 70], ['Location', 70], ['Cause', 140], ['Status', 55], ['Total incurred', 105, 'r']], [
      ['P-24-11873', '03/19/2024', 'Toledo', 'Water damage, roof leak', 'Closed', '$41,300'],
    ]);
    d.fillColor('#111').font('Times-Roman').fontSize(9).text('Adjuster note: rain entered through a failed roof seam above the bindery. Paper stock and one folding machine damaged.', L, y + 14, { width: 500 });
    d.fontSize(8).fillColor('#555').text('This report covers policies issued by Corvane Mutual only.', L, 730, { lineBreak: false });
  });
}

/** What Karen sends back when she is asked. */
async function delmarReply() {
  const dir = join(root, 'delmar', 'reply');
  mkdirSync(dir, { recursive: true });
  const invoice = 'Maumee Valley Roofing invoice.pdf';
  writeFileSync(join(dir, 'email.json'), JSON.stringify({
    from: 'Karen Voss', address: 'kvoss@haldenbrokerage.example', subject: 'Re: Delmar Print Works',
    body: 'Hello,\n\nThe Toledo building at 845 Front Street was built in 1974. The client found it on the original occupancy certificate. Sorry it was left off.\n\nThe roofing invoice is attached. The contractor looked over the rest of the roof while they were there and noted its condition.\n\nLet me know if you need anything else.\n\nKaren Voss\nHalden Brokerage',
    attachments: [invoice],
  }, null, 2));
  await pdf(join(dir, invoice), (d) => {
    d.fillColor('#111').font('Helvetica-Bold').fontSize(15).text('Maumee Valley Roofing', L, 50, { lineBreak: false });
    d.font('Helvetica').fontSize(9).text('Invoice 2024-0618', 440, 54, { lineBreak: false });
    d.text('Date: 06/28/2024', 440, 67, { lineBreak: false });
    d.text('Bill to: Delmar Print Works, 845 Front Street, Toledo, OH 43605', L, 96, { lineBreak: false });
    const y = grid(d, 126, [['Work done', 380], ['Amount', 136, 'r']], [
      ['Remove and replace roof section over bindery, 4,200 sq ft, new membrane and flashing', '$38,600'],
      ['Replace two roof drains', '$2,150'],
      ['Total, paid in full', '$40,750'],
    ]);
    d.fillColor('#111').font('Helvetica-Bold').fontSize(9).text('Site notes', L, y + 22, { lineBreak: false });
    d.font('Helvetica').text('Rest of roof inspected the same day. Membrane from 2011, sound, no open seams found. Suggest inspection again in 2027.', L, y + 36, { width: 500 });
  });
}

type Mail = { from: string; address: string; broker?: string; subject: string; receivedAt?: string; body: string[]; attachments: string[] };
function mail(dir: string, m: Mail) { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'email.json'), JSON.stringify({ ...m, body: m.body.join('\n') }, null, 2)); }

/** A plainer form than Delmar's: labels on the left, answers on the right. */
function pairs(d: Pdf, y: number, rows: [string, string][], font = 'Helvetica') {
  for (const [k, v] of rows) {
    d.fillColor('#444').font(font).fontSize(9).text(k, L, y, { lineBreak: false });
    d.fillColor('#111').font(`${font}${font === 'Times-Roman' ? '' : '-Bold'}`).fontSize(9.5).text(v, 230, y, { width: 330 });
    y = Math.max(y + 17, d.y + 5);
  }
  return y;
}
const title = (d: Pdf, y: number, t: string, size = 11, font = 'Helvetica-Bold') => { d.fillColor('#111').font(font).fontSize(size).text(t, L, y, { lineBreak: false }); return y + size + 9; };

/** Documents that contradict each other: the application was copied from last year's. */
async function benning() {
  const dir = join(root, 'benning');
  mail(dir, {
    from: 'Luis Ferrante', address: 'lferrante@carrowpartners.example', broker: 'Carrow Partners', subject: 'Fwd: Benning Hotels', receivedAt: '2026-12-28T19:40:00Z',
    body: ['Hi team, passing this one on from our Harrisburg office. Please see below and attached.', '', 'Luis Ferrante', 'Carrow Partners', '', '---------- Forwarded message ----------', 'From: Dee Aldous', 'Date: Mon, Dec 28, 2026', 'Subject: Benning Hotels', '',
      'Luis, here is the Benning Hotels renewal to market. Three hotels in Pennsylvania, all four storeys. Total insured value is about $31.5m.', '', 'They want property and general liability from March 1, 2027. They tell me it has been a clean five years.', '', 'Dee'],
    attachments: ['Benning application.pdf', 'Benning statement of values.xlsx', 'Ridgeline claims report.pdf'],
  });
  await pdf(join(dir, 'Benning application.pdf'), (d) => {
    let y = title(d, 50, 'Commercial property and liability application', 15);
    y = pairs(d, y + 6, [['Applicant', 'Benning Hotels LLC'], ['Nature of business', 'Owns and runs three limited-service hotels'], ['Annual revenue', '$14,800,000'], ['Requested start date', '03/01/2027'], ['Total insured value', '$31,500,000'], ['General liability, each occurrence', '$1,000,000'], ['Claims in the last five years', 'None']]);
    y = title(d, y + 16, 'Locations');
    y = grid(d, y, [['City', 66], ['Address', 130], ['Storeys', 46], ['Year built', 56], ['Construction', 108], ['Sprinklers', 50], ['Insured value', 60, 'r']], [
      ['Harrisburg', '410 Paxton Street', '6', '2001', 'Masonry non-combustible', 'Yes', '$14,200,000'], ['Allentown', '88 Airport Road', '4', '1996', 'Masonry non-combustible', 'Yes', '$10,900,000'], ['Scranton', '1200 Moosic Street', '4', '1989', 'Masonry non-combustible', 'Yes', '$6,400,000']], 7.5);
    d.fillColor('#111').font('Helvetica').fontSize(9).text('Signed for the applicant: Ruth Benning, Managing Member, 12/18/2026', L, y + 26, { lineBreak: false });
  });
  const wb = new ExcelJS.Workbook(); wb.created = wb.modified = new Date('2026-12-28T14:00:00Z');
  const ws = wb.addWorksheet('Values 2027');
  ws.addRows([['Benning Hotels LLC'], ['Statement of values, updated December 2026'], [], ['City', 'Building', 'Contents', 'Business income', 'Total', 'Year built', 'Sprinklers', 'Note'],
    ['Harrisburg', 10400000, 1900000, 1900000, 14200000, 2001, 'Yes', ''], ['Allentown', 7900000, 1500000, 1500000, 10900000, 1996, 'Yes', ''], ['Scranton', 6500000, 1200000, 1100000, 8800000, 1989, 'Yes', 'Reappraised after 2025 renovation'], ['All locations', 24800000, 4600000, 4500000, 33900000]]);
  ws.getRow(4).font = { bold: true }; [16, 13, 12, 16, 13, 11, 11, 34].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  await wb.xlsx.writeFile(join(dir, 'Benning statement of values.xlsx'));
  await pdf(join(dir, 'Ridgeline claims report.pdf'), (d) => {
    let y = title(d, 50, 'Ridgeline Casualty Company', 14, 'Times-Bold');
    y = pairs(d, y, [['Claims experience report', 'Policy RC-20981'], ['Named insured', 'Benning Hotels LLC'], ['Report valued as of', '12/12/2026'], ['Experience period', '03/01/2022 to 12/12/2026'], ['Total number of claims', '1']], 'Times-Roman');
    grid(d, y + 12, [['Claim', 80], ['Loss date', 70], ['Location', 80], ['Description', 146], ['Status', 60], ['Incurred', 80, 'r']], [['RC-55107', '01/22/2025', 'Allentown', 'Water damage, burst pipe', 'Closed', '$62,400']]);
  });
  mail(join(dir, 'reply'), { from: 'Luis Ferrante', address: 'lferrante@carrowpartners.example', subject: 'Re: Benning Hotels', attachments: [],
    body: ['Hello,', '', 'Apologies. The application was copied from last year. The statement of values is right: Scranton is $8,800,000 after the renovation, and the total insured value is $33,900,000.', '', 'There was one claim. A pipe burst at Allentown in January 2025. All the third-floor supply piping was replaced that spring.', '', 'Harrisburg has six storeys, as the application says. The other two have four.', '', 'Luis Ferrante', 'Carrow Partners'] });
}

/** Complete, tidy, and outside the guide. Everything arrives as one PDF. */
async function tolland() {
  const dir = join(root, 'tolland');
  mail(dir, {
    from: 'Grace Pike', address: 'grace@pikeandlowe.example', broker: 'Pike and Lowe', subject: 'New business: Tolland Furniture', receivedAt: '2026-12-28T21:05:00Z',
    body: ['Hello,', '', 'A nice family-owned furniture maker for you in High Point, North Carolina. One building, sprinklered, no claims. Everything is in the attached PDF.', '', 'Cover is needed from February 15, 2027.', '', 'Grace Pike', 'Pike and Lowe'], attachments: ['Tolland Furniture submission.pdf'],
  });
  await pdf(join(dir, 'Tolland Furniture submission.pdf'), (d) => {
    let y = title(d, 50, 'Tolland Furniture Company', 16, 'Times-Bold'); y = title(d, y, 'Submission for property and general liability', 11, 'Times-Roman');
    y = pairs(d, y + 8, [['Insured', 'Tolland Furniture Company'], ['Established', '1978'], ['Annual sales', '$12,100,000'], ['Cover from', '02/15/2027'], ['Total insured value', '$7,900,000'], ['Liability limit, each occurrence', '$1,000,000'], ['Number of claims, five years', '0']], 'Times-Roman');
    y = title(d, y + 12, 'Operations', 11, 'Times-Bold');
    d.font('Times-Roman').fontSize(10).text('Makes upholstered sofas and chairs for retail stores. Polyurethane foam is cut and glued to frames on site. About 30 tonnes of foam is held in the main building at any time.', L, y, { width: 500 });
    d.addPage(); y = title(d, 50, 'Property schedule', 13, 'Times-Bold');
    y = pairs(d, y, [['Location', 'High Point, NC'], ['Address', '700 Kivett Drive'], ['Building', '$3,400,000'], ['Contents and stock', '$3,600,000'], ['Business income', '$900,000'], ['Location total', '$7,900,000'], ['Year built', '1996'], ['Construction', 'Joisted masonry'], ['Sprinklers', 'Yes']], 'Times-Roman');
    d.addPage(); y = title(d, 50, 'Piedmont Mutual, loss history', 13, 'Times-Bold');
    pairs(d, y, [['Insured', 'Tolland Furniture Company'], ['Policy periods covered', '02/15/2022 to 12/09/2026'], ['Losses valued as of', '12/09/2026'], ['Number of claims', '0'], ['Total incurred', '$0']], 'Times-Roman');
  });
}

/** Everything the guide asks for is here. The thing that matters is one line the guide says nothing about. */
async function lakefront() {
  const dir = join(root, 'lakefront');
  mail(dir, {
    from: 'Nadia Brandt', address: 'nbrandt@westmereins.example', broker: 'Westmere Insurance', subject: 'Submission: Lakefront Self Storage', receivedAt: '2026-12-29T01:20:00Z',
    body: ['Good evening,', '', 'Please quote Lakefront Self Storage, two sites on Lake Erie, from March 15, 2027. Straightforward account with no claims.', '', 'Total insured value is $8.6m.', '', 'Nadia Brandt', 'Westmere Insurance'], attachments: ['Lakefront application.pdf', 'Great Lakes Indemnity loss run.pdf'],
  });
  await pdf(join(dir, 'Lakefront application.pdf'), (d) => {
    d.rect(0, 0, 612, 40).fill('#e3e8e1'); let y = title(d, 14, 'Westmere Insurance: client information sheet', 13);
    y = pairs(d, y + 24, [['Business name', 'Lakefront Self Storage LLC'], ['What they do', 'Self storage units rented to households and small firms'], ['Annual revenue', '$2,350,000'], ['Start date', '03/15/2027'], ['Total insured value', '$8,600,000'], ['Liability per occurrence', '$1,000,000'], ['Claims, last five years', '0']]);
    y = title(d, y + 14, 'Sites');
    y = grid(d, y, [['City', 60], ['Address', 92], ['Building', 66, 'r'], ['Contents', 56, 'r'], ['Income', 52, 'r'], ['Total', 62, 'r'], ['Built', 32], ['Construction', 56], ['Sprinklers', 40]].map((c) => c as [string, number, ('l' | 'r')?]), [
      ['Erie', '2300 West 12th Street', '$4,300,000', '$200,000', '$700,000', '$5,200,000', '1998', 'Metal', 'No'], ['Sandusky', '615 Cleveland Road', '$2,800,000', '$150,000', '$450,000', '$3,400,000', '2006', 'Metal', 'No']], 7);
    y = title(d, y + 24, 'Anything else we should know');
    d.fillColor('#111').font('Helvetica').fontSize(9.5).text('Gates and cameras at both sites. Tenants sign a no-hazardous-goods agreement.', L, y, { width: 500 });
    d.text('Block C at Erie is rented to Skoot Mobility, which charges about 400 lithium-ion scooter batteries there overnight.', L, y + 16, { width: 516 });
  });
  await pdf(join(dir, 'Great Lakes Indemnity loss run.pdf'), (d) => {
    const y = title(d, 50, 'Great Lakes Indemnity', 14);
    pairs(d, y, [['Loss run for', 'Lakefront Self Storage LLC'], ['Policy periods', '03/15/2022 to 12/20/2026'], ['Valued', '12/20/2026'], ['Total claims', '0'], ['Total incurred', '$0']]);
  });
}

await Promise.all([delmar(), delmarReply(), benning(), tolland(), lakefront()]);
console.log('Samples written to samples/');
