import { describe, expect, it } from 'vitest';
import { applyDraft, describePrompt, readDraft } from '../src/describe';
import { blankEstimate, sampleEstimate } from '../src/model';
import { evaluate, jobCost } from '../src/engine';
import { cleanEstimate } from '../src/storage';
import { customerQuote } from '../src/customer';
import { blankCompany } from '../src/storage';

const t = (p: object) => ({ task: 'Work', quantity: null, unit: '', units_per_worker_hour: null, worker_hours: null, min_crew: 1, max_crew: null, trade: '', ...p });
const answer = (p: object = {}) => ({ project: 'Deck', scope: 'Replace the deck.', in_order: true, days: null, crew: null, hours_per_day: null, typical_crew: 3, assumptions: ['Footings are sound.'], questions: ['Is there power on site?'],
  tasks: [t({ task: 'Remove old deck', worker_hours: 12 }), t({ task: 'Lay boards', quantity: 192, unit: 'sq ft', units_per_worker_hour: 8, max_crew: 3 }), t({ task: 'Frame', quantity: '192', units_per_worker_hour: '6', min_crew: 2 })], ...p });
const run = (p: object = {}, e = blankEstimate()) => applyDraft(e, readDraft(answer(p))!, 'deck');

describe('describe the job', () => {
  it('gives hours, crew and days from the task list', () => {
    const e = run({ days: 2 }), j = jobCost(e);
    expect(Number(j.H)).toBe(68); // 12 + 24 + 32
    expect([j.workers, j.days, j.onTime, e.briefDeadline]).toEqual([6, 2, true, 'stated']); // boards are capped at 3 people
  });
  it('plans around a common crew when no deadline is given, and says so', () => {
    const e = run(), j = jobCost(e);
    expect([e.briefDeadline, e.job.days, j.workers, j.days]).toEqual(['assumed', '3', 3, 3]);
    expect(run({ typical_crew: 2 }, e).job.days).toBe('5'); // an assumed deadline is worked out afresh
  });
  it('uses the crew and shift they said they have', () => {
    const e = run({ crew: 2, hours_per_day: 10 }), j = jobCost(e);
    expect([e.single.crew, e.job.hoursPerDay, j.workers, j.days]).toEqual(['2', '10', 2, 4]);
  });
  it('keeps a typed deadline, pay, costs and wording', () => {
    const b = blankEstimate(); b.job.days = '9'; b.job.name = 'Mine'; b.single.wage = '30'; b.quickCost = '500'; b.margin = '20';
    const e = run({}, b);
    expect([e.job.days, e.briefDeadline, e.job.name, e.single.wage, e.quickCost, e.margin, e.job.scope]).toEqual(['9', 'kept', 'Mine', '30', '500', '20', 'Replace the deck.']);
  });
  it('names a needed trade instead of claiming the crew can do it', () => {
    const r = evaluate(run({ tasks: [t({ task: 'Wire', worker_hours: 6, trade: 'Electrician' })] }));
    expect(r.rough).toContain('Electrician'); expect(r.planOk).toBe(false);
  });
  it('drops anything malformed or impossible', () => {
    for (const bad of [null, 'x', [], {}, { tasks: 'no' }]) expect(readDraft(bad)).toBeNull();
    const d = readDraft(answer({ days: -3, crew: 'lots', hours_per_day: 90, assumptions: 'none', questions: [1, 'Ok?'],
      tasks: [null, t({ quantity: -5, units_per_worker_hour: 3 }), t({ worker_hours: 1e99 }), t({ task: '', worker_hours: 3 }), t({ quantity: 10, units_per_worker_hour: 0.00001 }), t({ worker_hours: 5, min_crew: 4, max_crew: 2 })] }))!;
    expect([d.days, d.crew, d.shift, d.notes, d.questions]).toEqual([null, null, null, [], ['Ok?']]);
    expect(d.tasks).toHaveLength(1); expect([d.tasks[0].minCrew, d.tasks[0].maxCrew]).toEqual(['4', '']);
    expect(evaluate(applyDraft(blankEstimate(), d, '')).issues.filter(i => i.level === 'error')).toEqual([]);
  });
  it('estimates saved before this feature still open', () => {
    const old = JSON.parse(JSON.stringify(sampleEstimate())); for (const k of ['brief', 'briefNotes', 'briefQuestions', 'briefDeadline']) delete old[k];
    expect(cleanEstimate(old).brief).toBe('');
  });
  it('sends only the description, and keeps it off the customer quote', () => {
    expect(describePrompt('Deck job', '8')).toContain('Deck job');
    const e = { ...run(), brief: 'SECRET-BRIEF', briefNotes: 'SECRET-NOTE' };
    expect(JSON.stringify(customerQuote(e, evaluate(e), blankCompany(), false))).not.toContain('SECRET');
  });
});

import { applyRates, extractJson, isStale, rateItems, ratesPrompt, readRates, DAY } from '../src/rates';
import { confirmations } from '../src/readiness';
describe('current rates', () => {
  const NOW = 1_800_000_000_000, S = [{ url: 'https://www.supplier.example/shingles' }];
  const draft = { materials: [{ item: 'Shingles', quantity: 24, unit: 'square', waste_percent: 10 }], rentals: ['Dump trailer'], location: 'Tampa, FL', wait_days: 7 };
  const e0 = run(draft);
  const look = (e: typeof e0, prices: (number | null)[], over: object = {}, now = NOW, src = S) => { const items = rateItems(e); return applyRates(e, items, readRates({ rates: prices.map((price, i) => ({ id: i + 1, price, low: (price ?? 1) * 0.8, high: (price ?? 1) * 1.2, unit: items[i]?.unit, source_url: S[0].url, as_of: '2026', ...over })) }, items, src), now); };
  it('drafts materials and rentals with prices left blank', () => {
    expect([e0.costMode, e0.materials.map(m => [m.desc, m.qty, m.unit, m.waste, m.price]), e0.costs.map(c => [c.desc, c.basis, c.amount]), e0.job.area, e0.briefWait]).toEqual(['detailed', [['Shingles', '24', 'square', '10', '']], [['Dump trailer', 'daily', '']], 'Tampa, FL', '7']);
    expect(rateItems(e0).map(i => [i.kind, i.unit])).toEqual([['wage', 'hour'], ['material', 'square'], ['rental', 'day']]);
  });
  it('fills blanks, then follows the market up and down', () => {
    const a = look(e0, [26, 110, 95]);
    expect([a.est.single.wage, a.est.materials[0].price, a.est.costs[0].amount, a.changes.length]).toEqual(['26.00', '110.00', '95.00', 3]);
    expect(isStale(rateItems(a.est), NOW + DAY / 2)).toBe(false); expect(isStale(rateItems(a.est), NOW + DAY + 1)).toBe(true);
    const b = look(a.est, [27, 104.5, 95], {}, NOW + 2 * DAY);
    expect(b.changes.map(c => [c.name, c.from, c.to])).toEqual([['Crew wage', '26.00', '27.00'], ['Shingles', '110.00', '104.50']]);
    expect(b.est.job.days).toBe(e0.job.days);
  });
  it('never overwrites a typed price, but shows the going rate', () => {
    const e = { ...e0, single: { ...e0.single, wage: '31' } }, a = look(e, [26, 110, 95]);
    expect([a.est.single.wage, a.est.single.mkt, a.held]).toEqual(['31', '26.00', 1]);
  });
  it('holds back unconfirmed sources, big jumps, wrong units and junk', () => {
    expect(look(e0, [26, 110, 95], {}, NOW, []).est.materials[0]).toMatchObject({ price: '', mkt: '110.00', mktOk: false });
    expect(look(e0, [26, 110, 95], { source_url: 'javascript:alert(1)' }).est.materials[0]).toMatchObject({ price: '', mktSrc: '' });
    const a = look(e0, [26, 110, 95]).est;
    expect(look(a, [26, 400, 95]).est.materials[0].price).toBe('110.00');
    expect(look(e0, [26, 110, 95], { unit: 'bundle' }).est.materials[0].mkt).toBe('');
    expect(look(e0, [null, -4, NaN]).missing).toEqual(['Crew wage', 'Shingles', 'Dump trailer']);
  });
  it('skips a line renamed while the search ran', () => {
    const items = rateItems(e0), f = readRates({ rates: [{ id: 2, price: 110, unit: 'square', source_url: S[0].url }] }, items, S);
    expect(applyRates({ ...e0, materials: [{ ...e0.materials[0], desc: 'Metal roofing' }] }, items, f, NOW).est.materials[0].price).toBe('');
  });
  it('a re-check at the same price keeps confirmations; a move clears them', () => {
    const a = look(e0, [26, 110, 95]).est, c = { ...a, confirmed: Object.fromEntries(confirmations(a).map(x => [x.key, x.print])) };
    expect(confirmations(look(c, [26, 110, 95], {}, NOW + DAY).est).every(x => x.done)).toBe(true);
    expect(confirmations(look(c, [26, 112, 95], {}, NOW + DAY).est).filter(x => !x.done).map(x => x.key)).toEqual(['costs']);
  });
  it('re-describing keeps your own lines and carries prices over', () => {
    const a = look(e0, [26, 110, 95]).est; a.materials.push({ ...a.materials[0], id: 'mine', desc: 'My flashing', drafted: false, price: '40' });
    const b = run(draft, a);
    expect(b.materials.map(m => [m.desc, m.price])).toEqual([['My flashing', '40'], ['Shingles', '110.00']]);
    const q = blankEstimate(); q.quickCost = '900'; expect(run(draft, q).costMode).toBe('quick');
  });
  it('searches by area and item only, never the client or street', () => {
    const e = { ...e0, job: { ...e0.job, client: 'Pat Doe', address: '9 Elm Street', name: 'Doe house' } }, p = ratesPrompt(rateItems(e), e.job.area, '2026-12-25');
    expect(p).toContain('Tampa, FL'); expect(p).not.toMatch(/Doe|Elm/);
  });
  it('reads the answer with or without wrapping', () => {
    for (const s of ['{"rates":[]}', 'Here:\n```json\n{"rates":[]}\n```', 'I searched {a}. {"rates":[]}']) expect(extractJson(s)).toEqual({ rates: [] });
    expect(extractJson('sorry')).toBeNull();
  });
});
