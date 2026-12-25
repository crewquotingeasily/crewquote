import { describe, expect, it } from 'vitest';
import { blankEstimate, newCost, newMaterial, newRole, newTask, sampleEstimate, type Estimate } from '../src/model';
import { D, evaluate, laborLine, minimumQuote, money, parseNum, percent, requiredMarkup, wageCeiling, type Result } from '../src/engine';

const job1 = (): Estimate => {
  const e = blankEstimate();
  return {
    ...e, job: { ...e.job, days: '5', hoursPerDay: '8' }, workMode: 'detailed', productivity: '100',
    tasks: [newTask({ desc: 'Floor', qty: '2,400', rate: '20' })], costMode: 'quick', quickCost: '7500',
    single: { ...e.single, wage: '30', burden: '25' }, margin: '25',
  };
};
const n = (x: { toString(): string } | null | undefined) => (x == null ? null : Number(x.toString()));
const crew = (e: Estimate, c: string, payBasis: 'actual' | 'full' = 'actual'): Estimate => ({ ...e, single: { ...e.single, crew: c, payBasis } });
const levels = (r: Result, field: string) => r.issues.filter(i => i.field === field).map(i => i.level);

describe('acceptance 1: set my price', () => {
  const r = evaluate(job1());
  it('matches every expected figure', () => {
    expect([n(r.H), r.workers, r.days, n(r.base), n(r.extras), n(r.labor), n(r.cost), n(r.minQuote), n(r.profit)]).toEqual([120, 3, 5, 3600, 900, 4500, 12000, 16000, 4000]);
    expect(percent(r.markup)).toBe('33.33%');
    expect(percent(r.margin)).toBe('25%');
    expect(r.onTime).toBe(true);
  });
  it('gives the same answer for the sample job', () => {
    const s = evaluate(sampleEstimate());
    expect([n(s.H), s.workers, s.days, n(s.nonlabor!.total), n(s.cost), n(s.price), n(s.profit)]).toEqual([120, 3, 5, 7500, 12000, 16000, 4000]);
  });
});

describe('acceptance 2: fixed customer budget', () => {
  const e: Estimate = { ...job1(), priceMode: 'budget', contractPrice: '15000' };
  const r = evaluate(e);
  it('matches every expected figure', () => {
    expect([n(r.budget), n(r.room), n(r.profit), n(r.priceIncrease)]).toEqual([3750, -750, 3000, 1000]);
    expect(r.ceiling?.ok && n(r.ceiling.rate)).toBe(25);
    expect(n(r.shiftPay)).toBe(200);
    expect(percent(r.margin)).toBe('20%');
  });
  it('never changes the wage or the price', () => {
    expect(e.single.wage).toBe('30'); expect(n(r.solve!.wage)).toBe(30); expect(n(r.price)).toBe(15000);
    expect(n(evaluate(crew(e, '6')).price)).toBe(15000);
  });
});

describe('acceptance 3: crew size', () => {
  it('4 workers on actual hours', () => {
    const r = evaluate(crew(job1(), '4'));
    expect([r.days, n(r.lastDayHours), n(r.labor), n(r.paidHours)]).toEqual([4, 6, 4500, 120]);
  });
  it('4 workers on full shifts', () => {
    const r = evaluate(crew(job1(), '4', 'full'));
    expect([r.days, n(r.paidHours), n(r.labor)]).toEqual([4, 128, 4800]);
  });
  it('2 workers miss the deadline', () => {
    const r = evaluate(crew(job1(), '2'));
    expect([r.days, r.onTime, r.planOk]).toEqual([8, false, false]);
  });
  it('compares one fewer, suggested and one more at the same quote', () => {
    const o = evaluate(job1()).options;
    expect(o.map(x => [x.workers, x.days, x.onTime])).toEqual([[2, 8, false], [3, 5, true], [4, 4, true]]);
    expect(o.every(x => n(x.margin) === 0.25)).toBe(true);
  });
});

describe('acceptance 4: mixed crew ceiling', () => {
  const lead = laborLine({ id: 'l', name: 'Lead', owner: false, count: 1, wage: D(40), regular: D(40), overtime: D(0), mult: D(1), burden: D('.25'), fixed: D(0), minRate: null });
  const help = laborLine({ id: 'h', name: 'Helper', owner: false, count: 2, wage: D(20), regular: D(64), overtime: D(8), mult: D('1.5'), burden: D('.2'), fixed: D(0), minRate: null });
  it('solves for the helper only', () => {
    expect(n(lead.total)).toBe(2000);
    const c = wageCeiling(D(4000), [lead, help], ['h']);
    if (!c.ok) throw new Error('expected a ceiling');
    expect(n(c.rate)).toBe(21.92);
    expect(c.spendAtRate.lte(4000)).toBe(true);
    expect(c.spendNextCent.gt(4000)).toBe(true);
  });
  it('gives the same ceiling through the whole estimate', () => {
    const h = newRole({ name: 'Helper', count: '2', wage: '20', regHours: '32', otHours: '4', otMult: '1.5', burden: '20' });
    const e: Estimate = { ...job1(), payMode: 'mixed', workMode: 'quick', quickHours: '112', quickCost: '2000', margin: '25', priceMode: 'budget', contractPrice: '8000',
      roles: [newRole({ name: 'Lead', count: '1', wage: '40', regHours: '40', burden: '25' }), h], solveFor: h.id };
    const r = evaluate(e);
    expect(n(r.budget)).toBe(4000);
    expect(r.ceiling?.ok && n(r.ceiling.rate)).toBe(21.92);
    expect([n(r.paidHours), r.workers, r.days, r.planOk]).toEqual([112, 3, 5, true]);
  });
});

describe('acceptance 5: edges', () => {
  it('zero price has an undefined margin', () => {
    const r = evaluate({ ...job1(), priceMode: 'budget', contractPrice: '0' });
    expect(r.margin).toBeNull(); expect(n(r.profit)).toBe(-12000);
  });
  it('blocks a 100% target and anything outside 0 to 100', () => {
    for (const m of ['100', '150', '-5']) {
      const r = evaluate({ ...job1(), margin: m });
      expect(r.minQuote).toBeNull(); expect(levels(r, 'margin')).toEqual(['error']);
    }
    expect(n(evaluate({ ...job1(), margin: '0' }).minQuote)).toBe(12000);
  });
  it('a negative labor budget is infeasible, never a negative wage', () => {
    const r = evaluate({ ...job1(), priceMode: 'budget', contractPrice: '9000' });
    expect(n(r.budget)).toBe(-750);
    expect(r.ceiling).toMatchObject({ ok: false, reason: 'short' });
    expect(r.ceiling && !r.ceiling.ok && n(r.ceiling.shortfall)).toBe(750);
    expect(r.shiftPay).toBeNull();
  });
  it('never renders NaN or Infinity, whatever is typed', () => {
    const junk = ['', '0', '-1', 'abc', '1e9', '.', '100', '1,5', '999999999999'];
    for (const a of junk) for (const b of junk) {
      for (const e of [{ ...job1(), margin: a, quickCost: b }, crew({ ...job1(), productivity: b }, a),
        { ...job1(), job: { ...job1().job, days: a, hoursPerDay: b } }, { ...job1(), priceMode: 'budget' as const, contractPrice: a, single: { ...job1().single, wage: b } }]) {
        const r = evaluate(e);
        const shown = [r.minQuote, r.profit, r.cost, r.budget, r.room].map(x => money(x)).concat([r.margin, r.markup, r.actualMarkup].map(x => percent(x))).join(' ');
        expect(shown).not.toMatch(/NaN|Infinity/);
      }
    }
  });
});

describe('pricing details', () => {
  it('rounds the minimum quote up and still meets the target', () => {
    const q = minimumQuote(D('100.01'), D('0.3'));
    expect(n(q)).toBe(142.88);
    expect(q.minus('100.01').div(q).gte('0.3')).toBe(true);
    expect(minimumQuote(D(12000), D('.25')).toString()).toBe('16000');
  });
  it('25% margin needs 33.33% markup; adding 25% gives a 20% margin', () => {
    expect(percent(requiredMarkup(D('.25')))).toBe('33.33%');
    const r = evaluate({ ...job1(), customQuote: '15000' });
    expect([percent(r.actualMarkup), percent(r.margin), n(r.minQuote), r.priceIsCustom]).toEqual(['25%', '20%', 16000, true]);
  });
  it('shows losses honestly', () => {
    const r = evaluate({ ...job1(), customQuote: '10000' });
    expect([money(r.profit), percent(r.margin)]).toEqual(['−$2,000', '−20%']);
  });
  it('keeps tax out of the margin', () => {
    const r = evaluate({ ...job1(), taxRate: '8.25' });
    expect([n(r.tax), n(r.total), percent(r.margin)]).toEqual([1320, 17320, '25%']);
  });
  it('flags a ceiling under the minimum allowable rate', () => {
    const e = job1();
    const r = evaluate({ ...e, priceMode: 'budget', contractPrice: '15000', single: { ...e.single, minRate: '28' } });
    expect(levels(r, 'minRate')).toEqual(['block']);
  });
  it('spends exactly the remaining room on extra hours', () => {
    const r = evaluate({ ...job1(), customQuote: '17000' }); // budget 5,250, room 750, 37.50 an hour
    expect([n(r.room), n(r.extraHours)]).toEqual([750, 20]);
    expect(r.extraNote).toContain('overtime or a missed deadline');
  });
});

describe('work and schedule', () => {
  const tasks = (...t: Parameters<typeof newTask>[0][]) => t.map(x => newTask({ method: 'adjusted', ...x }));
  it('applies productivity once, and never to adjusted hours', () => {
    const e = { ...job1(), productivity: '80' };
    expect(n(evaluate(e).H)).toBe(150);
    expect(n(evaluate({ ...e, tasks: tasks({ desc: 'a', hours: '100' }) }).H)).toBe(100);
    expect(n(evaluate({ ...e, tasks: [newTask({ desc: 'a', method: 'full', hours: '100' })] }).H)).toBe(125);
  });
  it('quick and detailed values never add together', () => {
    const e = { ...job1(), quickHours: '999', materials: [newMaterial({ desc: 'x', qty: '1', price: '5000' })] };
    expect([n(evaluate(e).H), n(evaluate(e).nonlabor!.total)]).toEqual([120, 7500]);
    const d = evaluate({ ...e, costMode: 'detailed' });
    expect(n(d.nonlabor!.total)).toBe(5000);
  });
  it('respects a crew cap and says when no crew is enough', () => {
    const e = { ...job1(), tasks: tasks({ desc: 'Tile', hours: '120', maxCrew: '2' }) }; // 60 hours at best = 8 days
    const r = evaluate(e);
    expect(r.suggestion).toEqual({ workers: 2, possible: false, bestDays: 8 });
    expect([r.days, r.onTime]).toEqual([8, false]);
    expect(evaluate(crew(e, '9')).days).toBe(8);
    expect(r.optionNote).toContain("doesn't save a day");
  });
  it('sequential tasks carry part-days, unless a task needs a fresh day', () => {
    const t = tasks({ desc: 'A', hours: '12', maxCrew: '1' }, { desc: 'B', hours: '24' });
    const e: Estimate = { ...crew(job1(), '2'), sequence: 'sequential', tasks: t };
    expect([evaluate(e).days, n(evaluate(e).lastDayHours)]).toEqual([3, 8]); // 12 + 12
    expect(evaluate({ ...e, tasks: [t[0], { ...t[1], freshDay: true }] }).days).toBe(4); // 16 + 12
  });
  it('raises the crew to the minimum staffing', () => {
    expect(evaluate({ ...job1(), tasks: tasks({ desc: 'Lift', hours: '8', minCrew: '4' }) }).workers).toBe(4);
  });
  it('a named trade is only a rough estimate for a single crew', () => {
    const r = evaluate({ ...job1(), tasks: tasks({ desc: 'Wire', hours: '20', trade: 'Electrician' }) });
    expect(r.rough).toContain('Electrician'); expect(r.planOk).toBe(false);
  });
  it('a missing trade blocks a mixed crew, and uncovered work is flagged', () => {
    const e: Estimate = { ...job1(), payMode: 'mixed', roles: [newRole({ name: 'Helper', count: '2', wage: '20', regHours: '40', burden: '10' })] };
    const miss = evaluate({ ...e, tasks: tasks({ desc: 'Wire', hours: '20', trade: 'Electrician' }) });
    expect(miss.missingTrades).toHaveLength(1); expect(miss.onTime).toBeNull(); expect(miss.planOk).toBe(false);
    const short = evaluate(e); // 80 scheduled hours for 120 hours of work
    expect(n(short.uncovered)).toBe(40); expect(short.planOk).toBe(false);
  });
  it('trade hours are not hidden by spare hours in another trade', () => {
    const r = evaluate({ ...job1(), payMode: 'mixed', tasks: tasks({ desc: 'Wire', hours: '20', trade: 'electrician' }, { desc: 'Paint', hours: '10' }),
      roles: [newRole({ name: 'Electrician', wage: '50', regHours: '15', burden: '0' }), newRole({ name: 'Helper', wage: '20', regHours: '40', burden: '0' })] });
    expect(n(r.uncovered)).toBe(5);
  });
});

describe('costs and pay', () => {
  it('daily costs follow scheduled days in every crew option', () => {
    const e: Estimate = { ...job1(), costMode: 'detailed', materials: [newMaterial({ desc: 'm', qty: '10', price: '100', waste: '10' })],
      costs: [newCost({ desc: 'Lift', kind: 'rental', basis: 'daily', amount: '100' }), newCost({ desc: 'Permit', kind: 'permit', amount: '200' })], contingencyMode: 'percent', contingency: '10' };
    const r = evaluate(e);
    expect([n(r.nonlabor!.materials), n(r.nonlabor!.beforeContingency), n(r.nonlabor!.contingency), n(r.nonlabor!.total)]).toEqual([1100, 1800, 180, 1980]);
    expect(r.options.map(o => n(o.cost))).toEqual([4500 + 2310, 4500 + 1980, 4500 + 1870]);
  });
  it('overtime counts each hour once and changes pay only', () => {
    const e = job1();
    const r = evaluate({ ...e, job: { ...e.job, hoursPerDay: '10' }, single: { ...e.single, otAfter: '8', otMult: '1.5' } });
    expect([r.workers, r.days, n(r.paidHours)]).toEqual([3, 4, 120]);
    expect([n(r.lines[0].regular), n(r.lines[0].overtime), n(r.base), n(r.premium)]).toEqual([96, 24, 3600, 360]);
    expect(n(r.labor)).toBe((3600 + 360) * 1.25);
  });
  it('owner labor is a cost inside the crew, held fixed when solving the wage', () => {
    const e = job1();
    const r = evaluate({ ...e, single: { ...e.single, ownerOn: true, ownerRate: '50', ownerBurden: '10' } });
    expect([r.workers, n(r.ownerLabor), n(r.labor)]).toEqual([3, 2200, 3000 + 2200]);
    expect(r.ceiling?.ok && n(r.ceiling.rate)).toBe(30);
  });
  it('fixed employer costs come off before the ceiling', () => {
    const e = job1();
    const r = evaluate({ ...e, priceMode: 'budget', contractPrice: '15000', single: { ...e.single, fixed: '150' } });
    expect(r.ceiling?.ok && n(r.ceiling.rate)).toBe(24); // (3,750 − 150) ÷ 150
  });
  it('needs a multiplier before pricing overtime', () => {
    const e = job1();
    const r = evaluate({ ...e, job: { ...e.job, hoursPerDay: '10' }, single: { ...e.single, otAfter: '8' } });
    expect(r.labor).toBeNull(); expect(levels(r, 'otMult')).toEqual(['missing']);
  });
});

it('reads typed numbers strictly', () => {
  expect(parseNum(' $2,400.50 ').toString()).toBe('2400.5');
  for (const x of ['1,5', '1.2.3', 'ten', '--1', '1e5']) expect(parseNum(x)).toBe('bad');
});
