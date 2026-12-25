import { describe, expect, it } from 'vitest';
import { blankEstimate, sampleEstimate, type Estimate } from '../src/model';
import { evaluate } from '../src/engine';
import { Library, blankCompany, exportJson, parseBackup } from '../src/storage';
import { customerQuote } from '../src/customer';
import { quotePdf } from '../src/pdf';
import { mathSteps, summary } from '../src/explain';
import { readiness } from '../src/readiness';

const fakeStore = (limit = Infinity) => {
  const m = new Map<string, string>();
  return { get length() { return m.size; }, key: (i: number) => [...m.keys()][i] ?? null, getItem: (k: string) => m.get(k) ?? null, removeItem: (k: string) => { m.delete(k); },
    setItem: (k: string, v: string) => { if (v.length > limit) { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; } m.set(k, v); } };
};
const company = { ...blankCompany(), name: 'Example Builders', phone: '555-0100' };

describe('saving', () => {
  it('a saved job reopens identically, with the same numbers', () => {
    const store = fakeStore(), a = new Library(store);
    const e: Estimate = { ...sampleEstimate(), priceMode: 'budget' };
    e.baseline = { ...sampleEstimate(), margin: '30' };
    expect(a.save(e).ok).toBe(true); a.open(e.id); a.saveCompany(company);
    const b = new Library(store);
    expect(b.get(b.currentId)).toEqual(e); expect(b.company).toEqual(company);
    expect(evaluate(b.get(e.id)!).profit!.toString()).toBe('3000');
  });
  it('reports a failed save and keeps the work in memory', () => {
    const l = new Library(fakeStore(10)), e = sampleEstimate();
    expect(l.save(e)).toEqual({ ok: false, reason: "This browser's storage is full." });
    expect(l.get(e.id)).toEqual(e);
    expect(new Library(null).save(e).ok).toBe(false);
  });
  it('deletes, and numbers new estimates in order', () => {
    const store = fakeStore(), l = new Library(store), y = new Date().getFullYear();
    expect(l.nextNumber()).toBe(`${y}-001`);
    const e = blankEstimate(`${y}-007`); l.save(e);
    expect(l.nextNumber()).toBe(`${y}-008`);
    l.remove(e.id); expect(new Library(store).list()).toHaveLength(0);
  });
});

describe('backup', () => {
  it('round-trips', () => {
    const e = sampleEstimate(), r = parseBackup(exportJson([e], company));
    expect(r).toEqual({ ok: true, estimates: [e], company });
  });
  it('rejects bad files with a reason', () => {
    const good = JSON.parse(exportJson([sampleEstimate()], company));
    const bad = (f: (x: any) => void) => { const c = structuredClone(good); f(c); const r = parseBackup(JSON.stringify(c)); return r.ok ? 'accepted' : r.error; };
    expect(parseBackup('{oops').ok).toBe(false);
    expect(bad(x => { x.app = 'other'; })).toContain("isn't a CrewQuote backup");
    expect(bad(x => { x.version = 9; })).toContain('version');
    expect(bad(x => { x.estimates = []; })).toContain('no estimates');
    expect(bad(x => { x.estimates[0].tasks = 'no'; })).toContain('tasks should be a list');
    expect(bad(x => { x.estimates[0].single.wage = 30; })).toContain('wage should be a string');
    expect(bad(x => { x.estimates[0].payMode = 'x'; })).toContain('unknown value');
    expect(bad(x => { x.estimates[0].surprise = 1; })).toBe('accepted');
  });
});

describe('customer quote', () => {
  const secret: Estimate = {
    ...sampleEstimate(), taxRate: '10', contingency: '777', customQuote: '18000',
    job: { ...sampleEstimate().job, notes: 'PRIVATE-NOTE' }, single: { ...sampleEstimate().single, wage: '31.37', burden: '26.5' },
  };
  const r = evaluate(secret);
  const internal = ['PRIVATE-NOTE', '31.37', '26.5', '777', '2.10', 'burden', 'margin', 'markup', 'contingency', 'profit', 'wage', 'break-even', r.cost!.toFixed(2), r.labor!.toFixed(2), r.profit!.toFixed(2)];
  it('carries only allow-listed fields', () => {
    const q = customerQuote(secret, r, company, true);
    expect(Object.keys(q).sort()).toEqual(['client', 'company', 'date', 'draft', 'exclusions', 'number', 'price', 'project', 'scope', 'tax', 'terms', 'total', 'validUntil']);
    expect([q.price, q.tax?.amount, q.total]).toEqual(['$18,000.00', '$1,800.00', '$19,800.00']);
    const s = JSON.stringify(q).toLowerCase().replace(/,/g, '');
    for (const x of internal) expect(s).not.toContain(x.toLowerCase());
  });
  it('makes a real PDF without internal figures', () => {
    const bytes = new Uint8Array(quotePdf(customerQuote(secret, r, company, false)));
    const s = new TextDecoder('latin1').decode(bytes);
    expect(s.startsWith('%PDF-')).toBe(true); expect(s).toContain('$19,800.00');
    const words = s.replace(/,/g, '').match(/\(([^()]*)\) Tj/g)!.join(' ').toLowerCase();
    for (const x of internal) expect(words).not.toContain(x.toLowerCase());
  });
});

describe('words', () => {
  const s = sampleEstimate();
  it('matches the requested sentence', () => {
    expect(summary(s, evaluate(s))).toBe('Schedule 3 workers for 5 days. Quote $16,000 to earn $4,000 at a 25% margin. That means adding 33.33% to your costs.');
    const b: Estimate = { ...s, priceMode: 'budget' };
    expect(summary(b, evaluate(b))).toBe("At the customer's fixed $15,000, 3 workers for 5 days means you'd keep $3,000, a 20% margin. To reach 25%, raise the price $1,000 or cut $750 of cost.");
  });
  it('explains every step, in every mode, without broken numbers', () => {
    for (const e of [s, { ...s, payMode: 'mixed' as const }, { ...s, workMode: 'quick' as const, costMode: 'quick' as const }, { ...s, priceMode: 'budget' as const, contractPrice: '100' }, blankEstimate()])
      expect(JSON.stringify(mathSteps(e, evaluate(e))) + summary(e, evaluate(e))).not.toMatch(/NaN|Infinity|undefined[^ .]|null/);
  });
});

describe('readiness', () => {
  it('a confirmation lapses when its values change', () => {
    let e: Estimate = { ...sampleEstimate(), isSample: false };
    const get = () => readiness(e, evaluate(e), company);
    expect(get().ready).toBe(false);
    e = { ...e, confirmed: Object.fromEntries(get().confirms.map(c => [c.key, c.print])) };
    expect(get().ready).toBe(true);
    e = { ...e, single: { ...e.single, wage: '31' } };
    expect(get().confirms.filter(c => !c.done).map(c => c.key)).toEqual(['pay']);
  });
  it('the sample, a late plan and an understaffed plan are never ready', () => {
    const e = sampleEstimate();
    expect(readiness(e, evaluate(e), company).fixes[0].field).toBe('sample');
    const late: Estimate = { ...e, isSample: false, single: { ...e.single, crew: '2' } };
    expect(readiness(late, evaluate(late), company).fixes.map(f => f.field)).toEqual(['days']);
  });
});
