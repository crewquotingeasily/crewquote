// The customer quote. This is the only bridge between an estimate and anything a customer sees.
// Each field is named here on purpose: adding data to an estimate never adds it to a quote.
import type { Company, Estimate } from './model';
import { money, percent, D, parseNum, type Result } from './engine';

export interface CustomerQuote {
  company: { name: string; contact: string; address: string; phone: string; email: string; license: string };
  client: { name: string; contact: string; address: string };
  project: string; scope: string; exclusions: string; terms: string;
  number: string; date: string; validUntil: string;
  price: string; tax: { label: string; amount: string } | null; total: string;
  draft: boolean;
}
export function showDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}
export function customerQuote(est: Estimate, r: Pick<Result, 'price' | 'tax' | 'total'>, company: Company, ready: boolean): CustomerQuote {
  const rate = parseNum(est.taxRate);
  return {
    company: { name: company.name, contact: company.contact, address: company.address, phone: company.phone, email: company.email, license: company.license },
    client: { name: est.job.client, contact: est.quote.clientContact, address: est.job.address },
    project: est.job.name, scope: est.job.scope, exclusions: est.quote.exclusions, terms: est.quote.terms,
    number: est.job.number, date: showDate(est.job.date), validUntil: est.quote.validUntil ? showDate(est.quote.validUntil) : '',
    price: money(r.price, true),
    tax: r.tax && typeof rate !== 'string' ? { label: `${est.taxLabel.trim() || 'Tax'} (${percent(D(rate).div(100))})`, amount: money(r.tax, true) } : null,
    total: money(r.total, true),
    draft: !ready,
  };
}
