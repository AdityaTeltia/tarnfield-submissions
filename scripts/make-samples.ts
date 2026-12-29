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

await Promise.all([delmar(), delmarReply()]);
console.log('Samples written to samples/');
