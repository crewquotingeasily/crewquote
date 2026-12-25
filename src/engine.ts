// CrewQuote calculation engine. No UI code in here: the editor, comparisons, exports and
// tests all call these same functions.
import Decimal from 'decimal.js';
import type { CostKind, Estimate, Role, Task } from './model';

Decimal.set({ precision: 60, rounding: Decimal.ROUND_HALF_UP, toExpNeg: -40, toExpPos: 60 });
export type Num = Decimal;
export const D = (x: Decimal.Value) => new Decimal(x);
const ZERO = D(0), ONE = D(1);
/** Far below a cent, far above 60-digit rounding noise: stops 5.000…01 becoming 6. */
const EPS = D('1e-20');
export const ceilSafe = (x: Num) => Decimal.max(ZERO, x.minus(EPS).ceil());
export const ceilCents = (x: Num) => x.times(100).minus(EPS).ceil().div(100);
export const floorCents = (x: Num) => x.times(100).plus(EPS).floor().div(100);
const sum = (xs: Num[]) => xs.reduce((a, b) => a.plus(b), ZERO);
const max = (...xs: Num[]) => Decimal.max(...xs);

/* ---------- reading what the user typed ---------- */

export type Section = 'job' | 'work' | 'costs' | 'pay' | 'quote';
/** error: value can't be used. missing: needed and blank. block: numbers work but the plan doesn't. warn: worth a look. */
export type Level = 'error' | 'missing' | 'block' | 'warn';
export interface Issue { level: Level; section: Section; field: string; msg: string }

export function parseNum(raw: string): Num | 'blank' | 'bad' {
  const s = raw.trim().replace(/^(-?)\$/, '$1').replace(/%$/, '').trim();
  if (s === '') return 'blank';
  if (/^-?(\d+\.?\d*|\.\d+)$/.test(s)) return D(s.replace(/\.$/, ''));
  if (/^-?\d{1,3}(,\d{3})+(\.\d*)?$/.test(s)) return D(s.replace(/,/g, '').replace(/\.$/, ''));
  return 'bad';
}

interface NumOpts { label: string; def?: Decimal.Value; optional?: boolean; gt0?: boolean; int?: boolean; max?: number; min?: number; maxMsg?: string }
class Reader {
  issues: Issue[] = [];
  add(level: Level, section: Section, field: string, msg: string) { this.issues.push({ level, section, field, msg }); }
  num(raw: string, section: Section, field: string, o: NumOpts): Num | null {
    const v = parseNum(raw);
    if (v === 'blank') {
      if (o.def !== undefined) return D(o.def);
      if (!o.optional) this.add('missing', section, field, `Enter ${o.label}.`);
      return null;
    }
    const cap = o.label[0].toUpperCase() + o.label.slice(1);
    const bad = (m: string) => { this.add('error', section, field, m); return null; };
    if (v === 'bad') return bad(`${cap} must be a number.`);
    if (o.gt0 && v.lte(0)) return bad(`${cap} must be more than 0.`);
    if (v.lt(o.min ?? 0)) return bad(o.min ? `${cap} must be at least ${o.min}.` : `${cap} can't be negative.`);
    if (o.max !== undefined && v.gt(o.max)) return bad(o.maxMsg ?? `${cap} can't be more than ${o.max.toLocaleString('en-US')}.`);
    if (v.gt(1e12)) return bad(`${cap} is too large.`);
    if (o.int && !v.isInteger()) return bad(`${cap} must be a whole number.`);
    return v;
  }
  pct(raw: string, section: Section, field: string, o: NumOpts) { return this.num(raw, section, field, o)?.div(100) ?? null; }
}

/* ---------- work ---------- */

export interface WorkTask { id: string; desc: string; hours: Num; full: Num | null; min: number; max: number | null; trade: string; freshDay: boolean; wage?: Num | null }
const tradeKey = (s: string) => s.trim().toLowerCase();
const taskBlank = (t: Task) => !t.job && !t.desc.trim() && !t.qty.trim() && !t.rate.trim() && !t.hours.trim();

/** Quantity ÷ units per worker-hour. */
export const hoursFromQuantity = (qty: Num, rate: Num) => qty.div(rate);

function readWork(est: Estimate, r: Reader): { H: Num | null; tasks: WorkTask[]; prod: Num | null } {
  if (est.workMode === 'quick') {
    const H = r.num(est.quickHours, 'job', 'quickHours', { label: 'total worker-hours', gt0: true });
    return { H, prod: null, tasks: H ? [{ id: 'quick', desc: 'All work', hours: H, full: null, min: 1, max: null, trade: '', freshDay: false }] : [] };
  }
  const prod = r.pct(est.productivity, 'work', 'productivity', { label: 'productivity', def: 100, gt0: true, max: 1000 });
  const tasks: WorkTask[] = [];
  let whole = true; // false while any task still lacks its hours: a price that leaves work out is worse than none
  est.tasks.forEach((t, i) => {
    if (taskBlank(t)) return;
    const f = (k: string) => `task.${t.id}.${k}`;
    const name = t.desc.trim() || `task ${i + 1}`;
    let full: Num | null = null, hours: Num | null = null;
    if (t.method === 'rate') {
      const q = r.num(t.qty, 'work', f('qty'), { label: `the quantity for ${name}`, gt0: true });
      const rate = r.num(t.rate, 'work', f('rate'), { label: `units per worker-hour for ${name}`, gt0: true });
      if (q && rate) full = hoursFromQuantity(q, rate);
    } else {
      const h = r.num(t.hours, 'work', f('hours'), { label: `worker-hours for ${name}`, gt0: true });
      if (t.method === 'full') full = h; else hours = h; // already adjusted: used as entered
    }
    if (full && prod) hours = full.div(prod);
    const mn = r.num(t.minCrew, 'work', f('minCrew'), { label: 'minimum crew', def: 1, min: 1, int: true, max: 10000 });
    const mx = r.num(t.maxCrew, 'work', f('maxCrew'), { label: 'maximum crew', optional: true, min: 1, int: true, max: 10000 });
    if (mn && mx && mx.lt(mn)) { r.add('error', 'work', f('maxCrew'), `Maximum crew for ${name} is below its minimum.`); whole = false; return; }
    if (!hours || !mn) whole = false;
    else tasks.push({ id: t.id, desc: name, hours, full, min: mn.toNumber(), max: mx ? mx.toNumber() : null, trade: t.trade.trim(), freshDay: t.freshDay, wage: est.payMode === 'single' ? r.num(t.wage, 'work', f('wage'), { label: `hourly pay for ${name}`, optional: true }) : null });
  });
  if (!tasks.length) {
    if (!r.issues.some(i => i.section === 'work')) r.add('missing', 'work', est.tasks[0] ? `task.${est.tasks[0].id}.desc` : 'addTask', 'Add at least one task.');
    return { H: null, tasks, prod };
  }
  return { H: whole ? sum(tasks.map(t => t.hours)) : null, tasks, prod };
}

/* ---------- schedule ---------- */

export interface Schedule { duration: Num; days: number; lastDayHours: Num; missing: string[]; short: string[]; conservative: boolean }

/**
 * How long a crew of n takes, in shift-hours and working days.
 * Any order: T = max(H/n, each trade's hours/its people, each task's hours/its usable crew).
 * One after another: T = sum of task hours / usable crew, part-days carry into the next task
 * unless that task has to start on a fresh day.
 * Where minimum crews and caps stop tasks overlapping cleanly, the one-after-another time is
 * used, because that schedule is always achievable.
 */
export function schedule(tasks: WorkTask[], n: number, perDay: Num, sequential: boolean, avail?: (trade: string) => number): Schedule | null {
  const missing: string[] = [], short: string[] = [];
  const use = tasks.map(t => {
    const a = t.trade && avail ? avail(tradeKey(t.trade)) : n;
    const u = Math.min(a, t.max ?? a);
    if (a < 1) { missing.push(t.trade ? `${t.trade} for ${t.desc}` : t.desc); return 0; }
    if (u < t.min) short.push(`${t.desc} needs at least ${t.min}`);
    return u;
  });
  if (missing.length || n < 1) return missing.length ? { duration: ZERO, days: 0, lastDayHours: ZERO, missing, short, conservative: false } : null;
  const stack = !sequential && tasks.some(t => t.min > 1) && use.some(u => u < n);
  let T = ZERO;
  if (sequential || stack) {
    tasks.forEach((t, i) => {
      if (sequential && t.freshDay && T.gt(0)) T = ceilSafe(T.div(perDay)).times(perDay);
      T = T.plus(t.hours.div(use[i]));
    });
  } else {
    T = sum(tasks.map(t => t.hours)).div(n);
    tasks.forEach((t, i) => { T = max(T, t.hours.div(use[i])); });
    if (avail) for (const k of new Set(tasks.filter(t => t.trade).map(t => tradeKey(t.trade)))) {
      T = max(T, sum(tasks.filter(t => tradeKey(t.trade) === k).map(t => t.hours)).div(avail(k)));
    }
  }
  const days = Math.max(1, ceilSafe(T.div(perDay)).toNumber());
  return { duration: T, days, lastDayHours: T.minus(perDay.times(days - 1)), missing, short, conservative: stack && tasks.length > 1 };
}

export interface Suggestion { workers: number; possible: boolean; bestDays: number }
/** Smallest crew that meets the deadline, checked against the schedule rather than capacity alone. */
export function suggestCrew(tasks: WorkTask[], daysAvailable: number, perDay: Num, sequential: boolean, minStaff: number): Suggestion | null {
  if (!tasks.length) return null;
  const low = Math.max(1, minStaff, ...tasks.map(t => t.min));
  const at = (n: number) => schedule(tasks, n, perDay, sequential)!.days;
  const best = at(1e9);
  const possible = best <= daysAvailable, goal = possible ? daysAvailable : best;
  let hi = low;
  while (at(hi) > goal) hi *= 2;
  let lo = low;
  while (lo < hi) { const mid = Math.floor((lo + hi) / 2); if (at(mid) <= goal) hi = mid; else lo = mid + 1; }
  return { workers: hi, possible, bestDays: best };
}

/* ---------- labor ---------- */

export interface LaborLine {
  id: string; name: string; owner: boolean; count: number; wage: Num; regular: Num; overtime: Num; mult: Num; burden: Num; fixed: Num;
  /** Regular + overtime × multiplier. Pay only, never capacity. */
  weighted: Num; base: Num; premium: Num; extras: Num; total: Num; minRate: Num | null;
}
type LineIn = Pick<LaborLine, 'id' | 'name' | 'owner' | 'count' | 'wage' | 'regular' | 'overtime' | 'mult' | 'burden' | 'fixed' | 'minRate'>;
/** regular and overtime are totals for everyone in the role. */
export function laborLine(l: LineIn): LaborLine {
  const weighted = l.regular.plus(l.overtime.times(l.mult));
  const base = l.wage.times(l.regular.plus(l.overtime));
  const premium = l.wage.times(l.overtime).times(l.mult.minus(1));
  const extras = l.wage.times(weighted).times(l.burden).plus(l.fixed);
  return { ...l, weighted, base, premium, extras, total: base.plus(premium).plus(extras) };
}

const roleBlank = (x: Role) => ![x.name, x.wage, x.regHours, x.otHours, x.burden, x.fixed].some(s => s.trim());

/* ---------- nonlabor ---------- */

export interface NonLabor { quick: boolean; materials: Num; kinds: Partial<Record<CostKind, Num>>; perDay: Num; beforeContingency: Num; contingency: Num; total: Num; lineTotals: Record<string, Num> }
export const materialCost = (qty: Num, price: Num, waste: Num) => qty.times(price).times(ONE.plus(waste));

function readCosts(est: Estimate, r: Reader, days: number | null): NonLabor | null {
  const empty = { kinds: {}, lineTotals: {}, perDay: ZERO, materials: ZERO, contingency: ZERO };
  if (est.costMode === 'quick') {
    const total = r.num(est.quickCost, 'job', 'quickCost', { label: 'total nonlabor cost (0 if none)' });
    return total && { ...empty, quick: true, beforeContingency: total, total };
  }
  const lineTotals: Record<string, Num> = {};
  let materials = ZERO, perDay = ZERO, needDays = false, whole = true; // as with work: no total while a line is unfinished
  est.materials.forEach((m, i) => {
    if (!m.desc.trim() && !m.qty.trim() && !m.price.trim()) return;
    const name = m.desc.trim() || `material ${i + 1}`, f = (k: string) => `mat.${m.id}.${k}`;
    const q = r.num(m.qty, 'costs', f('qty'), { label: `the quantity for ${name}` });
    const p = r.num(m.price, 'costs', f('price'), { label: `the unit price for ${name}` });
    const w = r.pct(m.waste, 'costs', f('waste'), { label: `waste for ${name}`, def: 0, max: 1000 });
    if (q && p && w) { lineTotals[m.id] = materialCost(q, p, w); materials = materials.plus(lineTotals[m.id]); } else whole = false;
  });
  const kinds: NonLabor['kinds'] = {};
  est.costs.forEach((c, i) => {
    if (!c.desc.trim() && !c.amount.trim()) return;
    const a = r.num(c.amount, 'costs', `cost.${c.id}.amount`, { label: `the amount for ${c.desc.trim() || `cost ${i + 1}`}` });
    if (!a) { whole = false; return; }
    let t = a;
    if (c.basis === 'daily') {
      if (days === null) { needDays = needDays || a.gt(0); return; }
      perDay = perDay.plus(a); t = a.times(days);
    }
    lineTotals[c.id] = t; kinds[c.kind] = (kinds[c.kind] ?? ZERO).plus(t);
  });
  const before = sum([materials, ...Object.values(kinds)]);
  const isPct = est.contingencyMode === 'percent';
  const c = r.num(est.contingency, 'costs', 'contingency', { label: 'contingency', def: 0, max: isPct ? 1000 : undefined });
  if (!c || needDays || !whole) return null;
  const contingency = isPct ? before.times(c).div(100) : c;
  return { quick: false, materials, kinds, perDay, beforeContingency: before, contingency, total: before.plus(contingency), lineTotals };
}

/* ---------- the job: hours, crew, days and cost ---------- */

export interface JobCost {
  issues: Issue[]; H: Num | null; tasks: WorkTask[]; productivity: Num | null; perDay: Num | null; daysAvailable: number | null;
  suggestion: Suggestion | null; rough: string | null; workers: number | null; days: number | null; workDays: number | null; duration: Num | null; lastDayHours: Num | null;
  onTime: boolean | null; uncovered: Num; planOk: boolean; conservative: boolean; belowMin: boolean; missingTrades: string[];
  paidHours: Num | null; lines: LaborLine[]; base: Num | null; premium: Num | null; extras: Num | null; ownerLabor: Num; labor: Num | null;
  nonlabor: NonLabor | null; cost: Num | null;
  /** The crew wage is an average, because some tasks have their own pay. */
  averageWage: boolean;
}

export function jobCost(est: Estimate): JobCost {
  const r = new Reader();
  const { H, tasks, prod } = readWork(est, r);
  const daysNum = r.num(est.job.days, 'job', 'days', { label: 'working days available', gt0: true, int: true, max: 10000, optional: est.briefDeadline === 'assumed' && !H }); // worked out by itself once the hours are in
  const perDay = r.num(est.job.hoursPerDay, 'job', 'hoursPerDay', { label: 'hours per shift', gt0: true, max: 24 });
  const daysAvailable = daysNum?.toNumber() ?? null;
  const seq = est.workMode === 'detailed' && est.sequence === 'sequential';
  const trades = [...new Set(tasks.filter(t => t.trade).map(t => t.trade))];
  const out: JobCost = {
    issues: r.issues, H, tasks, productivity: prod, perDay, daysAvailable, suggestion: null, rough: null, workers: null, days: null, workDays: null, duration: null, lastDayHours: null,
    onTime: null, uncovered: ZERO, planOk: false, conservative: false, belowMin: false, missingTrades: [], paidHours: null, lines: [], base: null, premium: null, extras: null,
    ownerLabor: ZERO, labor: null, nonlabor: null, cost: null, averageWage: false,
  };
  let payOk = true;

  if (est.payMode === 'single') {
    const s = est.single;
    const minStaff = r.num(s.minCrew, 'work', 'minCrew', { label: 'minimum crew', def: 1, min: 1, int: true, max: 10000 });
    const chosen = r.num(s.crew, 'work', 'crew', { label: 'crew size', optional: true, min: 1, int: true, max: 100000 });
    if (H && perDay && daysAvailable && minStaff) out.suggestion = suggestCrew(tasks, daysAvailable, perDay, seq, minStaff.toNumber());
    if (trades.length) out.rough = `This assumes everyone on the crew can do ${trades.join(' and ')} work. Switch to a mixed crew and add that role to check it.`;
    const crewBad = r.issues.some(i => i.field === 'crew');
    const n = chosen?.toNumber() ?? (crewBad ? null : out.suggestion?.workers ?? null);
    out.workers = n;
    const common = r.num(s.wage, 'pay', 'wage', { label: 'the hourly wage', optional: tasks.length > 0 && tasks.every(t => t.wage) });
    // Different pay for different work: the crew line uses the average, weighted by hours, so the total is the same.
    const mixed = tasks.some(t => t.wage), known = tasks.every(t => t.wage || common);
    const wage = !mixed ? common : H && known ? sum(tasks.map(t => t.hours.times((t.wage ?? common)!))).div(H) : null;
    out.averageWage = mixed && !!wage;
    const burden = r.pct(s.burden, 'pay', 'burden', { label: 'employer burden (0 if none)', max: 1000 });
    const fixed = r.num(s.fixed, 'pay', 'fixed', { label: 'fixed employer costs', def: 0 });
    const minRate = r.num(s.minRate, 'pay', 'minRate', { label: 'minimum allowable rate', optional: true });
    const thr = r.num(s.otAfter, 'pay', 'otAfter', { label: 'regular hours per day', optional: true, max: 24 });
    const ownRate = s.ownerOn ? r.num(s.ownerRate, 'pay', 'ownerRate', { label: "the owner's hourly rate" }) : null;
    const ownBurden = s.ownerOn ? r.pct(s.ownerBurden, 'pay', 'ownerBurden', { label: "the owner's burden (0 if none)", max: 1000 }) : null;
    if (H && perDay && n) {
      const sch = schedule(tasks, n, perDay, seq)!;
      out.duration = sch.duration; out.days = out.workDays = sch.days; out.lastDayHours = sch.lastDayHours; out.conservative = sch.conservative;
      if (sch.short.length || n < (minStaff?.toNumber() ?? 1)) {
        out.belowMin = true;
        r.add('block', 'work', 'crew', sch.short.length ? `Crew of ${n} is too small: ${sch.short.join('; ')}.` : `Crew of ${n} is below your minimum of ${minStaff}.`);
      }
      const over = (h: Num) => thr ? max(ZERO, h.minus(thr)) : ZERO;
      let paid: Num, ot: Num;
      if (s.payBasis === 'full') {
        paid = perDay.times(n).times(sch.days); ot = over(perDay).times(n).times(sch.days);
      } else {
        paid = H; ot = H.times(over(perDay).times(sch.days - 1).plus(over(sch.lastDayHours))).div(sch.duration);
      }
      out.paidHours = paid;
      const mult = ot.gt(0) ? r.num(s.otMult, 'pay', 'otMult', { label: 'the overtime multiplier', min: 1, max: 10 }) : ONE;
      const crewShare = s.ownerOn ? D(n - 1).div(n) : ONE;
      if (wage && burden && fixed && mult && (!s.ownerOn || (ownRate && ownBurden))) {
        const reg = paid.minus(ot), crewCount = s.ownerOn ? n - 1 : n;
        if (crewCount > 0) out.lines.push(laborLine({ id: 'crew', name: 'Crew', owner: false, count: crewCount, wage, regular: reg.times(crewShare), overtime: ot.times(crewShare), mult, burden, fixed, minRate }));
        if (s.ownerOn) out.lines.push(laborLine({ id: 'owner', name: 'Owner', owner: true, count: 1, wage: ownRate!, regular: reg.div(n), overtime: ot.div(n), mult, burden: ownBurden!, fixed: ZERO, minRate: null }));
      } else payOk = false;
    } else payOk = false;
  } else {
    // Mixed crew: the hours the user schedules per role are the payroll hours.
    const heads: Record<string, number> = {}, cap: Record<string, Num> = {};
    let n = 0, roleDays = 0, used = 0;
    est.roles.forEach((x, i) => {
      if (roleBlank(x)) return;
      used++;
      const name = x.name.trim() || `Role ${i + 1}`, f = (k: string) => `role.${x.id}.${k}`;
      const count = r.num(x.count, 'pay', f('count'), { label: `headcount for ${name}`, int: true, max: 100000 });
      const wage = r.num(x.wage, 'pay', f('wage'), { label: `the hourly wage for ${name}` });
      const reg = r.num(x.regHours, 'pay', f('regHours'), { label: `regular hours per person for ${name}` });
      const ot = r.num(x.otHours, 'pay', f('otHours'), { label: `overtime hours for ${name}`, def: 0 });
      const mult = ot?.gt(0) ? r.num(x.otMult, 'pay', f('otMult'), { label: `the overtime multiplier for ${name}`, min: 1, max: 10 }) : ONE;
      const burden = r.pct(x.burden, 'pay', f('burden'), { label: `burden for ${name} (0 if none)`, max: 1000 });
      const fixed = r.num(x.fixed, 'pay', f('fixed'), { label: `fixed employer costs for ${name}`, def: 0 });
      const minRate = r.num(x.minRate, 'pay', f('minRate'), { label: `minimum rate for ${name}`, optional: true });
      if (!(count && wage && reg && ot && mult && burden && fixed)) { payOk = false; return; }
      const c = count.toNumber(), each = reg.plus(ot), k = tradeKey(name);
      n += c; heads[k] = (heads[k] ?? 0) + c; cap[k] = (cap[k] ?? ZERO).plus(each.times(c));
      if (perDay && c > 0) roleDays = Math.max(roleDays, ceilSafe(each.div(perDay)).toNumber());
      out.lines.push(laborLine({ id: x.id, name, owner: x.owner, count: c, wage, regular: reg.times(c), overtime: ot.times(c), mult, burden, fixed: c > 0 ? fixed : ZERO, minRate }));
    });
    if (!used) { payOk = false; r.add('missing', 'pay', 'addRole', 'Add at least one role.'); }
    out.workers = payOk ? n : null;
    if (payOk) out.paidHours = sum(out.lines.map(l => l.regular.plus(l.overtime)));
    const planned = r.num(est.plannedDays, 'pay', 'plannedDays', { label: 'days on site', optional: true, gt0: true, int: true, max: 10000 });
    if (H && perDay && daysAvailable) {
      const minStaff = Math.max(1, ...tasks.map(t => t.min));
      out.suggestion = suggestCrew(tasks, daysAvailable, perDay, seq, minStaff);
      out.rough = trades.length || est.roles.length > 1 ? 'This counts every worker as interchangeable. The schedule check below uses your actual roles.' : null;
    }
    if (H && perDay && payOk && n > 0) {
      const sch = schedule(tasks, n, perDay, seq, k => heads[k] ?? 0)!;
      out.missingTrades = sch.missing;
      if (sch.missing.length) r.add('block', 'pay', 'addRole', `No one on the crew is a ${sch.missing.join(', or a ')}.`);
      else { out.workDays = sch.days; out.duration = sch.duration; out.conservative = sch.conservative; }
      if (sch.short.length) { out.belowMin = true; r.add('block', 'pay', 'addRole', `Crew is too small: ${sch.short.join('; ')}.`); }
      // Hours nobody is scheduled to work: each trade's shortfall, then general work after spare trade hours.
      let gap = ZERO, spare = ZERO;
      const need: Record<string, Num> = {};
      tasks.forEach(t => { if (t.trade) need[tradeKey(t.trade)] = (need[tradeKey(t.trade)] ?? ZERO).plus(t.hours); });
      for (const k of new Set([...Object.keys(need), ...Object.keys(cap)])) {
        const d = (cap[k] ?? ZERO).minus(need[k] ?? ZERO);
        if (d.lt(0)) gap = gap.minus(d); else spare = spare.plus(d);
      }
      const general = sum(tasks.filter(t => !t.trade).map(t => t.hours));
      gap = gap.plus(max(ZERO, general.minus(spare)));
      if (gap.gt(EPS)) { out.uncovered = gap; r.add('block', 'pay', 'addRole', `${fmtHours(gap)} worker-hours of work aren't scheduled to anyone.`); }
      out.days = planned?.toNumber() ?? Math.max(roleDays, out.workDays ?? 0);
      if (planned && out.workDays && planned.lt(out.workDays)) r.add('block', 'pay', 'plannedDays', `The work needs ${out.workDays} days at this shift length, not ${planned}.`);
      if (planned) for (const l of out.lines) if (l.count > 0 && l.regular.plus(l.overtime).div(l.count).gt(planned.times(24))) r.add('error', 'pay', 'plannedDays', `${l.name} can't work that many hours in ${planned} days.`);
    } else if (payOk && n === 0) { payOk = false; r.add('missing', 'pay', 'addRole', 'Add at least one worker.'); }
  }

  if (payOk) {
    out.base = sum(out.lines.map(l => l.base)); out.premium = sum(out.lines.map(l => l.premium)); out.extras = sum(out.lines.map(l => l.extras));
    out.labor = sum(out.lines.map(l => l.total)); out.ownerLabor = sum(out.lines.filter(l => l.owner).map(l => l.total));
  }
  const planExists = out.days !== null && !out.missingTrades.length;
  const needDays = Math.max(out.days ?? 0, out.workDays ?? 0);
  out.onTime = planExists && daysAvailable !== null ? needDays <= daysAvailable : null;
  if (out.onTime === false) {
    const why = est.payMode === 'single' && out.suggestion && !out.suggestion.possible ? ' No crew size fixes this: crew limits set the pace.' : '';
    r.add('block', 'job', 'days', `This plan takes ${needDays} days and you have ${daysAvailable}.${why}`);
  }
  out.planOk = planExists && out.onTime === true && !out.belowMin && out.uncovered.lte(EPS) && !(est.payMode === 'single' && trades.length > 0);
  if (est.payMode === 'single' && trades.length) r.add('block', 'pay', 'payMode', `Can't confirm who does the ${trades.join(' and ')} work. Add that role in a mixed crew.`);
  out.nonlabor = readCosts(est, r, out.days);
  if (out.labor && out.nonlabor) out.cost = out.labor.plus(out.nonlabor.total);
  return out;
}

/* ---------- pricing ---------- */

/** C ÷ (1 − m), rounded up to the cent so the rounded price still meets the target. */
export const minimumQuote = (cost: Num, margin: Num) => ceilCents(cost.div(ONE.minus(margin)));
export const requiredMarkup = (margin: Num) => margin.div(ONE.minus(margin));
/** null when the price is zero: a margin on nothing is undefined, not 0%. */
export const actualMargin = (price: Num, cost: Num): Num | null => price.gt(0) ? price.minus(cost).div(price) : null;
export const actualMarkup = (price: Num, cost: Num): Num | null => cost.gt(0) ? price.minus(cost).div(cost) : null;
export const laborBudget = (price: Num, margin: Num, nonlabor: Num) => price.times(ONE.minus(margin)).minus(nonlabor);

export type Ceiling =
  | { ok: true; rate: Num; exact: Num; spendAtRate: Num; spendNextCent: Num; others: Num; fixed: Num; denom: Num; belowMin: Num | null }
  | { ok: false; reason: 'none' | 'short'; shortfall: Num };
/** Highest base wage for the target lines with every other line's loaded cost held fixed. */
export function wageCeiling(budget: Num, lines: LaborLine[], targets: string[]): Ceiling {
  const mine = lines.filter(l => targets.includes(l.id));
  const others = sum(lines.filter(l => !targets.includes(l.id)).map(l => l.total));
  const fixed = sum(mine.map(l => l.fixed));
  const denom = sum(mine.map(l => l.weighted.times(ONE.plus(l.burden))));
  if (denom.lte(0)) return { ok: false, reason: 'none', shortfall: ZERO };
  const left = budget.minus(others).minus(fixed);
  const exact = left.div(denom), rate = floorCents(exact);
  if (rate.lte(0)) return { ok: false, reason: 'short', shortfall: max(ZERO, left.neg()) };
  const spend = (w: Num) => others.plus(fixed).plus(w.times(denom));
  const floors = mine.map(l => l.minRate).filter((x): x is Num => !!x);
  const floor = floors.length ? max(...floors) : null;
  return { ok: true, rate, exact, spendAtRate: spend(rate), spendNextCent: spend(rate.plus('0.01')), others, fixed, denom, belowMin: floor && rate.lt(floor) ? floor : null };
}

export interface Option { key: string; label: string; workers: number; days: number | null; onTime: boolean | null; ok: boolean; paidHours: Num | null; labor: Num | null; cost: Num | null; profit: Num | null; margin: Num | null; note: string; lastDayHours: Num | null; current: boolean }
export interface Result extends JobCost {
  target: Num | null; markup: Num | null; minQuote: Num | null; price: Num | null; priceIsCustom: boolean;
  profit: Num | null; margin: Num | null; actualMarkup: Num | null; meetsTarget: boolean | null;
  budget: Num | null; room: Num | null; priceIncrease: Num | null;
  solve: { ids: string[]; name: string; wage: Num | null } | null; ceiling: Ceiling | null; shiftPay: Num | null;
  extraHours: Num | null; extraNote: string | null;
  tax: Num | null; total: Num | null; options: Option[]; optionNote: string | null;
}

export function solveChoices(est: Estimate, lines: LaborLine[]): { id: string; name: string }[] {
  if (est.payMode === 'single') return [];
  const live = lines.filter(l => l.weighted.gt(0));
  const list = live.map(l => ({ id: l.id, name: l.name }));
  if (live.length > 1 && live.every(l => l.wage.eq(live[0].wage))) list.push({ id: 'all', name: 'Everyone (one shared wage)' });
  return list;
}

export function evaluate(est: Estimate): Result {
  const job = jobCost(est);
  const r = new Reader();
  r.issues = job.issues;
  const { cost: C, labor: L, nonlabor } = job, N = nonlabor?.total ?? null;

  let target = r.pct(est.margin, 'pay', 'margin', { label: 'your target margin' });
  if (target?.gte(1)) { r.add('error', 'pay', 'margin', 'Target margin must be below 100%. At 100% no price is high enough.'); target = null; }
  const minQuote = C && target ? minimumQuote(C, target) : null;
  let price: Num | null, priceIsCustom = false;
  if (est.priceMode === 'budget') {
    price = r.num(est.contractPrice, 'pay', 'contractPrice', { label: "the customer's fixed price" })?.toDecimalPlaces(2) ?? null;
  } else {
    const custom = r.num(est.customQuote, 'pay', 'customQuote', { label: 'your quote', optional: true })?.toDecimalPlaces(2) ?? null;
    priceIsCustom = !!custom;
    price = custom ?? (r.issues.some(i => i.field === 'customQuote') ? null : minQuote);
  }
  const profit = price && C ? price.minus(C) : null;
  const margin = price && C ? actualMargin(price, C) : null;
  const budget = price && target && N ? laborBudget(price, target, N) : null;
  const room = budget && L ? budget.minus(L) : null;

  // Which pay rate to solve for.
  const choices = solveChoices(est, job.lines);
  let ids: string[] = [], name = '';
  if (est.payMode === 'single') { ids = ['crew']; name = 'crew'; }
  else if (choices.length) {
    const c = choices.find(x => x.id === est.solveFor) ?? choices[0];
    ids = c.id === 'all' ? job.lines.map(l => l.id) : [c.id]; name = c.name;
  }
  const line = job.lines.find(l => l.id === ids[0]) ?? null;
  const solve = ids.length ? { ids, name, wage: line?.wage ?? null } : null;
  const ceiling = budget && L && solve ? wageCeiling(budget, job.lines, ids) : null;
  const shiftPay = ceiling?.ok && job.perDay ? ceiling.rate.times(job.perDay) : null;
  if (ceiling?.ok && ceiling.belowMin) r.add('block', 'pay', est.payMode === 'single' ? 'minRate' : `role.${ids[0]}.minRate`, `The most this price allows (${money(ceiling.rate, true)}/hour) is below your minimum rate of ${money(ceiling.belowMin, true)}.`);

  let extraHours: Num | null = null, extraNote: string | null = null;
  if (room?.gt(0) && line && line.wage.gt(0) && ids.length === 1) {
    extraHours = room.div(line.wage.times(ONE.plus(line.burden))).times(10).plus(EPS).floor().div(10);
    const bits: string[] = [];
    if (nonlabor?.perDay.gt(0)) bits.push(`${money(nonlabor.perDay)} a day in daily costs`);
    const slack = job.workers && job.daysAvailable && job.perDay && job.paidHours ? D(job.workers).times(job.daysAvailable).times(job.perDay).minus(job.paidHours) : null;
    if (slack && extraHours.gt(slack)) bits.push('overtime or a missed deadline, because the current crew runs out of regular hours');
    if (bits.length) extraNote = `Adding hours could also add ${bits.join(', and ')}. Reprice before you commit.`;
    if (extraHours.lte(0)) extraHours = null;
  }

  const taxRate = r.pct(est.taxRate, 'pay', 'taxRate', { label: 'tax rate', optional: true, max: 100 });
  const tax = price && taxRate ? price.times(taxRate).toDecimalPlaces(2) : null;

  return {
    ...job, target, markup: target ? requiredMarkup(target) : null, minQuote, price, priceIsCustom, profit, margin,
    actualMarkup: price && C ? actualMarkup(price, C) : null,
    meetsTarget: price && minQuote ? price.gte(minQuote) : null,
    budget, room, priceIncrease: price && minQuote ? max(ZERO, minQuote.minus(price)) : null,
    solve, ceiling, shiftPay, extraHours, extraNote, tax, total: price ? price.plus(tax ?? 0) : null,
    ...crewOptions(est, job, price, ids[0]),
  };
}

/** One fewer, suggested, one more, each re-costed in full (including daily costs) at the same price. */
function crewOptions(est: Estimate, job: JobCost, price: Num | null, roleId?: string): { options: Option[]; optionNote: string | null } {
  if (!job.H || !job.perDay) return { options: [], optionNote: null };
  const make = (key: string, label: string, e: Estimate, current: boolean): Option => {
    const j = current ? job : jobCost(e);
    const profit = price && j.cost ? price.minus(j.cost) : null;
    const note = j.belowMin ? 'Below the minimum crew' : j.missingTrades.length ? 'Missing a required trade' : j.uncovered.gt(EPS) ? `${fmtHours(j.uncovered)} hours not covered` : '';
    return { key, label, workers: j.workers ?? 0, days: j.days, onTime: j.onTime, ok: !note && j.onTime === true, paidHours: j.paidHours, labor: j.labor, cost: j.cost, profit, margin: price && j.cost ? actualMargin(price, j.cost) : null, note, lastDayHours: est.payMode === 'single' ? j.lastDayHours : null, current };
  };
  if (est.payMode === 'single') {
    const s = job.suggestion?.workers ?? job.workers;
    if (!s) return { options: [], optionNote: null };
    const sizes: [number, string][] = [[s - 1, 'One fewer'], [s, job.suggestion ? 'Suggested' : 'Your crew'], [s + 1, 'One more']];
    if (job.workers && !sizes.some(([n]) => n === job.workers)) sizes.push([job.workers, 'Your crew']);
    const options = sizes.filter(([n]) => n >= 1).sort((a, b) => a[0] - b[0])
      .map(([n, l]) => make(String(n), l, { ...est, single: { ...est.single, crew: String(n) } }, n === job.workers));
    const a = options.find(o => o.workers === s), b = options.find(o => o.workers === s + 1);
    const note = a?.days && b?.days && b.days >= a.days ? `Going from ${s} to ${s + 1} workers doesn't save a day.` : null;
    return { options, optionNote: note };
  }
  const role = est.roles.find(x => x.id === roleId);
  const c = role ? parseNum(role.count) : 'bad';
  if (!role || typeof c === 'string' || !c.isInteger()) return { options: [], optionNote: null };
  const k = c.toNumber(), nm = role.name.trim() || 'worker';
  const options = [k - 1, k, k + 1].filter(x => x >= 0)
    .map(x => make(String(x), x === k ? 'Your crew' : x < k ? `One fewer ${nm}` : `One more ${nm}`, { ...est, roles: est.roles.map(y => y.id === role.id ? { ...y, count: String(x) } : y) }, x === k));
  const a = options.find(o => o.current), b = options.at(-1)!;
  return { options, optionNote: a?.days && b.days && b.days >= a.days && b !== a ? `Another ${nm} on the same hours adds capacity but doesn't save a day.` : null };
}

/* ---------- formatting (shared by screen, exports and the math drawer) ---------- */

const group = (s: string) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
/** "$16,000" or "$21.92". cents = always show two decimals. */
export function money(x: Num | null | undefined, cents = false): string {
  if (!x) return '—';
  const v = x.toDecimalPlaces(2), a = v.abs();
  const [i, d] = a.toFixed(2).split('.');
  return `${v.lt(0) ? '−' : ''}$${group(i)}${cents || d !== '00' ? '.' + d : ''}`;
}
export function percent(x: Num | null | undefined): string {
  if (!x) return '—';
  const v = x.times(100).toDecimalPlaces(2);
  return `${v.lt(0) ? '−' : ''}${group(v.abs().toString().split('.')[0])}${v.abs().toString().includes('.') ? '.' + v.abs().toString().split('.')[1] : ''}%`;
}
export function fmtHours(x: Num | null | undefined): string {
  if (!x) return '—';
  const [i, d] = x.toDecimalPlaces(2).toString().split('.');
  return group(i) + (d ? '.' + d : '');
}
export const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
