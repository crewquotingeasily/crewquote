// Words and worked formulas, built from the live result.
import type { Estimate } from './model';
import { D, fmtHours as h, money, percent, plural, type Result } from './engine';

const $ = (x: Parameters<typeof money>[0]) => money(x);
const $$ = (x: Parameters<typeof money>[0]) => money(x, true);

export function summary(e: Estimate, r: Result): string {
  if (!r.cost || !r.workers || !r.days) return 'Fill in the highlighted fields and the plan will appear here.';
  const plan = `${plural(r.workers, 'worker')} for ${plural(r.days, 'day')}`;
  const late = r.planOk ? '' : r.onTime === false && r.daysAvailable ? ` That misses your ${r.daysAvailable}-day deadline.` : r.uncovered.gt('1e-20') ? ` ${h(r.uncovered)} worker-hours still aren't scheduled.` : ' The crew plan still needs checking.';
  if (!r.price) return `${plan} costs ${$(r.cost)}. ${e.priceMode === 'budget' ? "Enter the customer's price to see what's left." : 'Enter a target margin to see what to charge.'}${late}`;
  if (r.price.isZero()) return `${plan} costs ${$(r.cost)}. At a price of $0 you'd lose all of it, and the margin is undefined.${late}`;
  const lose = r.profit!.lt(0);
  if (e.priceMode === 'price' && !r.priceIsCustom) {
    return `Schedule ${plan}. Quote ${$(r.price)} to earn ${$(r.profit)} at a ${percent(r.margin)} margin. That means adding ${percent(r.markup)} to your costs.${late}`;
  }
  const at = e.priceMode === 'budget' ? `At the customer's fixed ${$(r.price)}` : `At your quote of ${$(r.price)}`;
  const out = lose ? `you'd lose ${$(r.profit!.neg())}` : `you'd keep ${$(r.profit)}, a ${percent(r.margin)} margin`;
  let goal = '';
  if (r.target && r.room) goal = r.meetsTarget
    ? ` That meets your ${percent(r.target)} target${r.room.gte('0.01') ? ` with ${$(r.room)} of labor room left` : ''}.`
    : ` To reach ${percent(r.target)}, raise the price ${$(r.priceIncrease)} or cut ${$(r.room.neg())} of cost.`;
  return `${at}, ${plan} means ${out}.${goal}${late}`;
}

export interface Step { title: string; rule: string; sums: string[]; result: string }
export function mathSteps(e: Estimate, r: Result): Step[] {
  const s: Step[] = [];
  if (r.H) {
    const p = r.productivity;
    s.push({
      title: 'Worker-hours', rule: 'Quantity ÷ units per worker-hour ÷ productivity, added up. Hours entered as already adjusted are used as they are.',
      sums: r.tasks.map(t => {
        const src = e.tasks.find(x => x.id === t.id);
        if (!src) return `Entered total = ${h(t.hours)}`;
        if (src.method === 'adjusted') return `${t.desc}: ${h(t.hours)} entered as already adjusted`;
        const base = src.method === 'rate' ? `${src.qty.trim()} ${src.unit} ÷ ${src.rate.trim()}` : h(t.full);
        return `${t.desc}: ${base} ÷ ${percent(p)} = ${h(t.hours)}`;
      }), result: `${h(r.H)} worker-hours`,
    });
  }
  if (r.H && r.suggestion && r.perDay && r.daysAvailable) {
    const g = r.suggestion;
    s.push({
      title: 'Crew needed', rule: 'Worker-hours ÷ (days available × hours per shift), rounded up, then checked against minimum crews, caps and task order.',
      sums: [`${h(r.H)} ÷ (${r.daysAvailable} × ${h(r.perDay)}) = ${h(r.H.div(r.perDay.times(r.daysAvailable)))}`, ...(g.possible ? [] : [`Crew limits mean the fastest possible is ${plural(g.bestDays, 'day')}`]), ...(r.rough ? [r.rough] : [])],
      result: g.possible ? plural(g.workers, 'worker') : `No crew size meets ${plural(r.daysAvailable, 'day')}`,
    });
  }
  if (r.days && r.workers && r.perDay && r.duration) s.push({
    title: 'Working days', rule: 'Schedule length in hours ÷ hours per shift, rounded up.',
    sums: [`${h(r.duration)} hours with ${plural(r.workers, 'worker')} ÷ ${h(r.perDay)} = ${h(r.duration.div(r.perDay))}`, ...(r.conservative ? ['Minimum crews and caps stop these tasks overlapping cleanly, so they are timed one after another.'] : []), ...(e.payMode === 'mixed' && r.days !== r.workDays ? [`Days on site used for costs: ${r.days}`] : [])],
    result: `${plural(r.workDays ?? r.days, 'day')}${r.lastDayHours && e.payMode === 'single' ? `, ${h(r.lastDayHours)} hours on the last` : ''}`,
  });
  if (r.labor) s.push({
    title: 'Loaded labor', rule: 'Base wage × (regular + overtime × multiplier) × (1 + burden) + fixed employer costs.',
    sums: r.lines.map(l => `${l.name}: ${$$(l.wage)} × ${l.overtime.gt(0) ? `(${h(l.regular)} + ${h(l.overtime)} × ${h(l.mult)})` : h(l.regular)} × (1 + ${percent(l.burden)})${l.fixed.gt(0) ? ` + ${$$(l.fixed)}` : ''} = ${$$(l.total)}`)
      .concat(e.payMode === 'single' ? [e.single.payBasis === 'full' ? `Paid hours are full shifts: ${h(r.paidHours)}` : `Paid hours are actual hours: ${h(r.paidHours)}`] : []),
    result: $$(r.labor),
  });
  if (r.nonlabor) {
    const n = r.nonlabor;
    s.push({
      title: 'Nonlabor costs', rule: n.quick ? 'One total, as entered. The itemized lists are not counted.' : 'Materials with waste, plus other costs (daily rates × scheduled days), plus contingency.',
      sums: n.quick ? [`Entered total = ${$$(n.total)}`] : [
        ...e.materials.filter(m => n.lineTotals[m.id]).map(m => `${m.desc || 'Material'}: ${m.qty.trim()} × ${$$(D(m.price.replace(/[$,\s]/g, '')))} × (1 + ${m.waste.trim().replace('%', '') || 0}%) = ${$$(n.lineTotals[m.id])}`),
        ...e.costs.filter(c => n.lineTotals[c.id]).map(c => `${c.desc || c.kind}: ${c.basis === 'daily' ? `${$$(n.lineTotals[c.id].div(r.days!))} × ${r.days} days = ` : ''}${$$(n.lineTotals[c.id])}`),
        `Contingency${e.contingencyMode === 'percent' ? ` (${e.contingency.trim() || 0}% of the ${$$(n.beforeContingency)} above)` : ''}: ${$$(n.contingency)}`],
      result: $$(n.total),
    });
  }
  if (r.cost) s.push({ title: 'Total cost and break-even', rule: 'Nonlabor + loaded labor. Charging this much earns nothing.', sums: [`${$$(r.nonlabor!.total)} + ${$$(r.labor)}`], result: $$(r.cost) });
  if (r.minQuote && r.target) s.push(
    { title: 'Minimum quote', rule: 'Cost ÷ (1 − target margin), rounded up to the cent.', sums: [`${$$(r.cost)} ÷ (1 − ${percent(r.target)})`], result: $$(r.minQuote) },
    { title: 'Markup to add', rule: 'Margin ÷ (1 − margin). Margin is profit as a share of price; markup is profit as a share of cost.', sums: [`${percent(r.target)} ÷ (1 − ${percent(r.target)})`], result: percent(r.markup) });
  if (r.price && r.cost) s.push({
    title: 'Profit at the current price', rule: 'Price − cost. An estimate, after the costs entered here and before income tax.',
    sums: [`${$$(r.price)} − ${$$(r.cost)} = ${$$(r.profit)}`, r.margin ? `Margin: ${$$(r.profit)} ÷ ${$$(r.price)} = ${percent(r.margin)}` : 'Margin is undefined at a $0 price', ...(r.actualMarkup ? [`Markup: ${$$(r.profit)} ÷ ${$$(r.cost)} = ${percent(r.actualMarkup)}`] : [])],
    result: $$(r.profit),
  });
  if (r.budget && r.target) s.push({
    title: 'Labor budget', rule: 'Price × (1 − target margin) − nonlabor. Includes burden and employer costs.',
    sums: [`${$$(r.price)} × (1 − ${percent(r.target)}) − ${$$(r.nonlabor!.total)} = ${$$(r.budget)}`, ...(r.room ? [`Room left: ${$$(r.budget)} − ${$$(r.labor)} = ${$$(r.room)}`] : []), ...(r.minQuote ? [`Price increase needed: ${$$(r.priceIncrease)}`] : [])],
    result: $$(r.budget),
  });
  const c = r.ceiling;
  if (c && r.solve) s.push({
    title: `Most you can pay: ${r.solve.name}`, rule: '(Labor budget − other roles − fixed costs) ÷ [weighted hours × (1 + burden)], rounded down to the cent. Other roles stay at their current rates.',
    sums: c.ok ? [`(${$$(r.budget)} − ${$$(c.others)} − ${$$(c.fixed)}) ÷ ${h(c.denom)} = ${$$(c.rate)}`, `Check: labor at ${$$(c.rate)} is ${$$(c.spendAtRate)}; one cent more is ${$$(c.spendNextCent)}`]
      : [c.reason === 'none' ? 'This role has no paid hours to solve for.' : `The budget is ${$$(c.shortfall)} short before this pay is counted.`],
    result: c.ok ? `${$$(c.rate)} an hour` : 'Not possible',
  });
  return s;
}
