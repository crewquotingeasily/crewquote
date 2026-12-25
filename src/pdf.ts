// Draws the customer quote as a letter-size PDF. Its only input is the allow-listed CustomerQuote.
import { jsPDF } from 'jspdf';
import type { CustomerQuote } from './customer';

const EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
/** The built-in PDF font covers Western European characters only. */
export const pdfSafe = (s: string) => [...s.replace(/\t/g, '  ')].map(c => (c === '\n' || (c >= ' ' && c <= '~') || (c >= '\u00a0' && c <= 'ÿ') || EXTRA.includes(c)) ? c : '?').join('');
export const hasUnsupported = (q: CustomerQuote) => { const s = JSON.stringify(q); return pdfSafe(s) !== s; };

export function quotePdf(q: CustomerQuote): ArrayBuffer {
  const doc = new jsPDF({ unit: 'pt', format: 'letter' });
  const L = 54, R = 558, W = R - L, BOTTOM = 738;
  let y = 60;
  const room = (h: number) => { if (y + h > BOTTOM) { doc.addPage(); y = 60; } };
  const text = (s: string, x: number, w: number, size: number, o: { bold?: boolean; color?: string; align?: 'right' } = {}) => {
    doc.setFont('helvetica', o.bold ? 'bold' : 'normal').setFontSize(size).setTextColor(o.color ?? '#26221d');
    for (const line of doc.splitTextToSize(pdfSafe(s), w) as string[]) {
      room(size * 1.4);
      doc.text(line, o.align === 'right' ? x + w : x, y, { align: o.align ?? 'left' });
      doc.setFont('helvetica', o.bold ? 'bold' : 'normal').setFontSize(size).setTextColor(o.color ?? '#26221d');
      y += size * 1.4;
    }
  };
  const rule = (w = 0.75) => { doc.setDrawColor('#26221d').setLineWidth(w).line(L, y, R, y); };
  const top = y;
  text(q.company.name || 'Your company name', L, W * 0.58, 18, { bold: true });
  text([q.company.contact, q.company.address, q.company.phone, q.company.email, q.company.license && `License ${q.company.license}`].filter(Boolean).join('\n'), L, W * 0.58, 10);
  const leftEnd = y; y = top;
  text(q.draft ? 'Quote (draft)' : 'Quote', L + W * 0.6, W * 0.4, 18, { bold: true, align: 'right' });
  text([q.number && `No. ${q.number}`, q.date, q.validUntil && `Valid until ${q.validUntil}`].filter(Boolean).join('\n'), L + W * 0.6, W * 0.4, 10, { align: 'right' });
  y = Math.max(y, leftEnd) + 6; rule(1.5); y += 24;
  const block = (h: string, body: string) => { if (!body.trim()) return; room(46); text(h, L, W, 11, { bold: true }); y += 1; text(body, L, W, 10.5); y += 12; };
  block('Prepared for', [q.client.name, q.client.contact, q.client.address].filter(Boolean).join('\n'));
  block('Project', q.project);
  block('Scope of work', q.scope);
  block('Not included', q.exclusions);
  room(100); rule(); y += 20;
  const row = (a: string, b: string, big = false) => { const s = big ? 15 : 11, at = y; text(a, L, W * 0.6, s, { bold: big }); const end = y; y = at; text(b, L + W * 0.6, W * 0.4, s, { bold: big, align: 'right' }); y = Math.max(y, end) + 4; };
  if (q.tax) { row('Price before tax', q.price); row(q.tax.label, q.tax.amount); }
  row('Total', q.total, true); rule(); y += 24;
  block('Terms', q.terms);
  room(84); text('Accepted by', L, W, 11, { bold: true }); y += 34;
  doc.setLineWidth(0.75).line(L, y, L + 290, y).line(L + 320, y, R, y); y += 13;
  const at = y; text('Customer signature and printed name', L, 290, 9); y = at; text('Date', L + 320, 100, 9);
  if (q.draft) for (let p = 1; p <= doc.getNumberOfPages(); p++) { doc.setPage(p); doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor('#9a3b00').text('Draft. Details still to be confirmed.', L, 768); }
  return doc.output('arraybuffer');
}
