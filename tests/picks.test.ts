import { describe, expect, it } from 'vitest';
import { ALL_JOBS, CATALOG, catalogJob, findJobs } from '../src/catalog';
import { addJob, canSplit, dropJob, lastMaterials, materialsFor, otherCosts, overlaps, plan, scopeText, setJob, setMaterials, setOther, sizeFrom } from '../src/picks';
import { blankEstimate, newMaterial, sampleEstimate, type Estimate } from '../src/model';
import { evaluate, parseNum } from '../src/engine';
import { cleanEstimate, blankCompany } from '../src/storage';
import { customerQuote } from '../src/customer';
import { confirmations } from '../src/readiness';

const job = (id: string) => catalogJob(id)!;
const pick = (e: Estimate, id: string, size: string, past: Estimate[] = []) => { const x = addJob(e, job(id), past); return setJob(x, x.tasks.at(-1)!.id, { qty: size }); };
const pay = (e: Estimate, wage = '25', burden = '20', margin = '25'): Estimate => ({ ...e, margin, single: { ...e.single, wage, burden } });
const two = () => pay(pick(pick(blankEstimate(), 'pool:pool-steel', '650'), 'roof:tear-off-shingles-one-layer', '22')); // 100 h + 20 h

describe('the job list', () => {
  it('is complete and usable: unique ids, real speeds, sensible crews', () => {
    expect(new Set(ALL_JOBS.map(j => j.id)).size).toBe(ALL_JOBS.length);
    expect(CATALOG.length).toBeGreaterThan(25); expect(ALL_JOBS.length).toBeGreaterThan(400);
    for (const j of ALL_JOBS) { const n = parseNum(j.rate); expect(typeof n === 'object' && n.gt(0) && !!j.unit && /^\d*$/.test(j.min), j.id).toBe(true); }
  });
  it('covers the trades they named', () => { for (const w of ['roof', 'renovation', 'remodel', 'building', 'conveyor', 'pool']) expect(findJobs(w).length, w).toBeGreaterThan(0); });
  it('finds jobs by any words, in any order', () => {
    expect(findJobs('tile floors').map(j => j.id)).toContain('floor:floor-tile'); expect(findJobs('gutters').length).toBeGreaterThan(2);
    expect(findJobs('  ')).toEqual([]); expect(findJobs('zzzz')).toEqual([]);
  });
  it('whole jobs land inside the published ranges they were checked against', () => {
    const hours = (id: string, size: number) => size / Number(job(id).rate);
    for (const [id, size, lo, hi] of [['roof:full-shingle-roof-replacement', 20, 60, 90], ['bath:full-bathroom-remodel', 50, 60, 100], ['kitchen:full-kitchen-remodel', 130, 140, 240], ['pool:full-gunite-pool-no-deck', 450, 300, 600], ['drywall:hang-and-finish-drywall', 1000, 18, 60], ['conveyor:belt-conveyor-complete', 100, 20, 100]] as [string, number, number, number][]) { expect(hours(id, size), id).toBeGreaterThanOrEqual(lo); expect(hours(id, size), id).toBeLessThanOrEqual(hi); }
  });
});

describe('picking jobs', () => {
  it('adds jobs from different trades into one price: pay, taxes, materials, cut', () => {
    let e = two(); e = setMaterials(e, e.tasks[0], '2000'); e = setMaterials(e, e.tasks[1], '500'); e = setOther(e, '500');
    const r = evaluate(e);
    expect([Number(r.H), Number(r.base), Number(r.extras), Number(r.nonlabor!.total), Number(r.price), Number(r.profit)]).toEqual([120, 3000, 600, 3000, 8800, 2200]);
    expect(Number(r.base!.plus(r.extras!).plus(r.nonlabor!.total).plus(r.profit!))).toBe(Number(r.price)); // the split adds up to the price
    expect(r.issues.filter(i => i.level === 'block' || i.level === 'error')).toEqual([]);
  });
  it('pays each job its own rate, and the total is exact', () => {
    let e = two(); e = setOther(setJob(e, e.tasks[0].id, { wage: '40' }), '0'); // 100 h at 40, 20 h at 25
    const r = evaluate(e); expect([r.averageWage, Number(r.base), Number(r.extras)]).toEqual([true, 4500, 900]);
    e = setJob({ ...e, single: { ...e.single, wage: '' } }, e.tasks[1].id, { wage: '25' });
    expect([Number(evaluate(e).base), evaluate(e).issues.some(i => i.field === 'wage')]).toEqual([4500, false]); // no crew wage needed once every job has one
    expect(evaluate(setJob(e, e.tasks[1].id, { wage: 'abc' })).price).toBeNull();
  });
  it('plans days by itself until a deadline or crew is typed', () => {
    const e = two(); expect([e.briefDeadline, evaluate(e).workers, evaluate(e).onTime]).toEqual(['assumed', 3, true]);
    const more = pick(e, 'paint:paint-walls-two-coats', '9000'); expect(Number(more.job.days)).toBeGreaterThan(Number(e.job.days));
    const typed = { ...e, briefDeadline: 'stated' as const, job: { ...e.job, days: '4' } }; expect(pick(typed, 'paint:paint-walls-two-coats', '9000').job.days).toBe('4');
    expect(evaluate(plan({ ...e, single: { ...e.single, crew: '6' } })).workers).toBe(6);
  });
  it('removing a job takes its materials with it and nothing else', () => {
    let e = two(); e = setMaterials(setMaterials(e, e.tasks[0], '2000'), e.tasks[1], '500'); const id = e.tasks[0].id; e = dropJob(e, id);
    expect([e.tasks.length, materialsFor(e, id), Number(evaluate(e).nonlabor!.total)]).toEqual([1, '', 500]);
    expect(setMaterials(e, e.tasks[0], '').materials.filter(m => m.price)).toEqual([]);
  });
  it('turns typed totals into lines, so adding a job adds to them', () => {
    const b = { ...blankEstimate(), quickHours: '30', quickCost: '700' }, e = pay(pick(b, 'roof:tear-off-shingles-one-layer', '22')), r = evaluate(e);
    expect([Number(r.H), Number(r.nonlabor!.total), otherCosts(e)]).toEqual([50, 700, '700']);
  });
  it('never brings back itemized prices that a typed total had replaced', () => {
    const b = { ...blankEstimate(), quickCost: '700', materials: [newMaterial({ desc: 'Old', qty: '1', price: '999' })] }; expect(canSplit(b)).toBe(false);
    const e = setOther(pay(pick(b, 'roof:tear-off-shingles-one-layer', '22')), '800'); expect(Number(evaluate(e).nonlabor!.total)).toBe(800);
  });
  it('remembers changed speeds, pay and material costs for next time, but fills only blanks', () => {
    let a = two(); a = setMaterials(setJob(a, a.tasks[1].id, { rate: '2', wage: '31' }), a.tasks[1], '440');
    const b = addJob(blankEstimate(), job('roof:tear-off-shingles-one-layer'), [a]); expect([b.tasks[0].rate, b.tasks[0].wage, b.single.wage, b.margin, b.tasks[0].qty]).toEqual(['2', '31', '25', '25', '']);
    expect(lastMaterials({ ...b.tasks[0], qty: '44' }, [a])).toBe('880'); expect(materialsFor(b, b.tasks[0].id)).toBe('');
    expect(addJob(pay(blankEstimate(), '50'), job('roof:tear-off-shingles-one-layer'), [a]).single.wage).toBe('50');
    expect(addJob(blankEstimate(), job('roof:tear-off-shingles-one-layer'), [sampleEstimate()]).single.wage).toBe('');
  });
  it('a job not on the list takes a name and hours', () => {
    let e = addJob(blankEstimate(), 'pool:other', []); expect(evaluate(e).H).toBeNull();
    e = setJob(e, e.tasks[0].id, { desc: 'Slide', hours: '9' }); expect(Number(evaluate(e).H)).toBe(9);
  });
  it('warns when a whole job and its parts are both picked', () => {
    const e = pick(pick(blankEstimate(), 'bath:full-bathroom-remodel', '50'), 'bath:toilet', '1'); expect(overlaps(e)).toEqual(['Full bathroom remodel']);
    expect(overlaps(pick(pick(blankEstimate(), 'bath:full-bathroom-remodel', '50'), 'roof:flashing', '10'))).toEqual([]);
  });
  it('survives saving, and hides pay and costs from the customer', () => {
    let e = two(); e = setMaterials(setJob(e, e.tasks[0].id, { wage: '41.37' }), e.tasks[0], '2345.67'); e = cleanEstimate(JSON.parse(JSON.stringify(e)));
    expect([e.tasks[0].job, e.tasks[0].wage]).toEqual(['pool:pool-steel', '41.37']);
    const q = JSON.stringify(customerQuote(e, evaluate(e), blankCompany(), false)); for (const s of ['41.37', '2345', '2,345', 'Materials for']) expect(q).not.toContain(s);
  });
  it('estimates saved before this feature open unchanged and keep their confirmations', () => {
    const now = sampleEstimate(), before = JSON.parse(JSON.stringify(now)); before.tasks.forEach((t: Record<string, unknown>) => { delete t.job; delete t.wage; });
    expect(String(evaluate(cleanEstimate(before)).price)).toBe(String(evaluate(now).price));
    expect(confirmations(cleanEstimate(before))[0].print).not.toMatch(/"job"|"wage":""/);
  });
  it('shows no price while any job still needs its size or hours', () => {
    const full = setOther(two(), '0'); expect(evaluate(full).price).not.toBeNull();
    for (const x of [addJob(full, job('roof:flashing'), []), addJob(full, 'roof:other', []), setJob(full, full.tasks[1].id, { qty: 'abc' }), setJob(full, full.tasks[1].id, { rate: '' }), setMaterials(full, full.tasks[0], 'abc'), setOther(full, '5x')]) {
      const r = evaluate(x); expect([r.price, r.minQuote, r.profit]).toEqual([null, null, null]); expect(r.issues.some(i => i.level === 'missing' || i.level === 'error')).toBe(true);
    }
  });
  it('turns the picked jobs into a scope with sizes only', () => {
    let e = two(); e = setJob(setMaterials(e, e.tasks[0], '2345'), e.tasks[0].id, { wage: '41' }); e = pick(e, 'bath:toilet', '2');
    expect(scopeText(e)).toBe('Pool steel: 650 sq ft\nTear off shingles, one layer: 22 squares\nToilet: 2'); expect(scopeText(blankEstimate())).toBe('');
  });
  it('works out a size from feet and inches', () => {
    expect([sizeFrom('sq ft', '20', '12.5'), sizeFrom('square', '40', '55'), sizeFrom('cu yd', '27', '12', '4'), sizeFrom('cu yd', '27', '12'), sizeFrom('sq ft', '20', ''), sizeFrom('sq ft', 'x', '3'), sizeFrom('sq ft', '-2', '3')]).toEqual(['250', '22', '4', null, null, null, null]);
  });
  it('estimates from the AI version open with the same price, and keep the written description', () => {
    const now = two(), was = JSON.parse(JSON.stringify(now)), mkt = { mkt: '25.00', mktLow: '20', mktHigh: '30', mktAt: 5, mktSrc: 'https://x.example', mktAsOf: '2026', mktOk: true };
    Object.assign(was, { brief: 'Reroof the garage', briefNotes: 'One layer', briefQuestions: 'Pitch?', briefWait: '', briefAt: 9, keepRates: true }); Object.assign(was.single, mkt); was.materials.forEach((m: object) => Object.assign(m, mkt, { drafted: true })); was.job.notes = 'Call first';
    const e = cleanEstimate(was); expect(String(evaluate(e).price)).toBe(String(evaluate(now).price)); expect(e.job.notes).toBe('Call first\n\nJob description: Reroof the garage\n\nAssumed: One layer');
    expect(cleanEstimate(JSON.parse(JSON.stringify(e)))).toEqual(e); expect(JSON.stringify(e)).not.toMatch(/mkt|briefAt|drafted/);
    expect(JSON.stringify(customerQuote(e, evaluate(e), blankCompany(), false))).not.toContain('garage');
  });
});
