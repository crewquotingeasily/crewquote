// Picked jobs are ordinary tasks and their materials are ordinary material lines, so the same
// engine prices them and nothing is counted twice. Runs entirely in the page: no limit and no network.
import { D, jobCost, parseNum } from './engine';
import { catalogJob, tabOf, type CatalogJob } from './catalog';
import { newCost, newMaterial, newTask, type Estimate, type Task } from './model';

const num = (raw: string) => { const n = parseNum(raw); return n === 'blank' || n === 'bad' || n.lte(0) ? null : n; };
const used = (t: Task) => !!(t.desc.trim() || t.qty.trim() || t.rate.trim() || t.hours.trim() || t.job);
/** Everything in the project, including tasks typed in. */
export const picked = (e: Estimate) => (e.workMode === 'detailed' ? e.tasks.filter(used) : []);
const matId = (task: string) => `m-${task}`, OTHER = 'other-costs';
const priced = (e: Estimate) => e.materials.some(m => m.price.trim()) || e.costs.some(c => c.amount.trim());
/** False when one typed total is in use on top of itemized lines it replaced: those must not start counting again. */
export const canSplit = (e: Estimate) => e.costMode === 'detailed' || !e.quickCost.trim() || !priced(e);

/** With no deadline typed, plan around the crew they entered, or a common crew of three. */
export function plan(e: Estimate): Estimate {
  if (e.job.days.trim() && e.briefDeadline !== 'assumed') return e;
  const crew = Math.max(num(e.single.crew)?.toNumber() ?? 3, ...e.tasks.map(t => Number(t.minCrew) || 1));
  const days = jobCost({ ...e, payMode: 'single', single: { ...e.single, crew: String(crew) } }).days;
  return { ...e, briefDeadline: 'assumed', job: { ...e.job, days: days ? String(days) : '' } };
}
/** A typed total of hours or costs becomes a line of its own, so adding jobs adds to it. */
function open(e: Estimate): Estimate {
  let x = e;
  if (x.workMode === 'quick') {
    const had = x.tasks.filter(used);
    x = { ...x, workMode: 'detailed', ...(had.length || !x.quickHours.trim() ? { tasks: had } : { tasks: [newTask({ desc: 'Other work', method: 'adjusted', hours: x.quickHours })], quickHours: '' }) };
  }
  if (x.costMode === 'quick' && canSplit(x)) x = { ...x, costMode: 'detailed', ...(x.quickCost.trim() ? { costs: [...x.costs, newCost({ id: OTHER, kind: 'other', desc: 'Other costs', amount: x.quickCost })], quickCost: '' } : {}) };
  return { ...x, tasks: x.tasks.filter(used) };
}

/** The newest time this job was used: its speed and pay are the contractor's own if they changed them. */
export function lastUse(job: string, past: Estimate[]): { task: Task; cost: string } | null {
  for (const e of past) if (!e.isSample && e.workMode === 'detailed') { const task = e.tasks.find(t => t.job === job); if (task) return { task, cost: e.costMode === 'detailed' ? e.materials.find(m => m.id === matId(task.id))?.price ?? '' : '' }; }
  return null;
}
/** What materials came to last time, scaled to this size. */
export function lastMaterials(t: Task, past: Estimate[]): string | null {
  const was = t.job && !t.job.endsWith(':other') ? lastUse(t.job, past) : null, now = num(t.qty), then = was && num(was.task.qty), cost = was && num(was.cost);
  return now && then && cost ? cost.times(now).div(then).toDecimalPlaces(0).toString() : null;
}
/** Pay and cut from the newest estimate that has them, used only to fill blanks. */
export function lastPay(past: Estimate[]) {
  const w = past.find(e => !e.isSample && e.payMode === 'single' && e.single.wage.trim()), m = past.find(e => !e.isSample && e.margin.trim());
  return { wage: w?.single.wage ?? '', burden: w?.single.burden ?? '', margin: m?.margin ?? '' };
}

export function addJob(e: Estimate, job: CatalogJob | string, past: Estimate[]): Estimate {
  const x = open(e), was = typeof job === 'string' ? null : lastUse(job.id, past)?.task, pay = lastPay(past), blank = (a: string, b: string) => (a.trim() ? a : b);
  const task = typeof job === 'string' ? newTask({ job, method: 'full', unit: '' })
    : newTask({ job: job.id, desc: job.name, unit: job.unit, rate: was && was.method === 'rate' && was.unit === job.unit && num(was.rate) ? was.rate : job.rate, minCrew: job.min, wage: was?.wage ?? '' });
  const tasks = [...x.tasks, task];
  return plan({
    ...x, tasks, sequence: x.tasks.length === 0 ? 'sequential' : x.sequence, margin: blank(x.margin, pay.margin),
    single: x.payMode === 'single' ? { ...x.single, wage: blank(x.single.wage, pay.wage), burden: blank(x.single.burden, pay.burden) } : x.single,
  });
}
const lines = (e: Estimate, task: Task) => e.materials.filter(m => m.id !== matId(task.id));
export const dropJob = (e: Estimate, id: string): Estimate => plan({ ...e, tasks: e.tasks.filter(t => t.id !== id), materials: e.materials.filter(m => m.id !== matId(id)) });
export const setJob = (e: Estimate, id: string, p: Partial<Task>): Estimate => plan({
  ...e, tasks: e.tasks.map(t => (t.id === id ? { ...t, ...p } : t)), materials: p.desc === undefined ? e.materials : e.materials.map(m => (m.id === matId(id) ? { ...m, desc: matName(p.desc!) } : m)),
});
const matName = (desc: string) => `Materials for ${desc.trim() || 'other work'}`;
export const materialsFor = (e: Estimate, id: string) => e.materials.find(m => m.id === matId(id))?.price ?? '';
export function setMaterials(e: Estimate, task: Task, price: string): Estimate {
  const x = open(e), old = x.materials.find(m => m.id === matId(task.id));
  if (!price.trim()) return { ...x, materials: lines(x, task) };
  return { ...x, materials: old ? x.materials.map(m => (m === old ? { ...m, price } : m)) : [...x.materials, newMaterial({ id: matId(task.id), desc: matName(task.desc), qty: '1', unit: 'lot', price })] };
}
export const otherCosts = (e: Estimate) => (e.costMode === 'quick' ? e.quickCost : e.costs.find(c => c.id === OTHER)?.amount ?? '');
export function setOther(e: Estimate, amount: string): Estimate {
  if (!canSplit(e)) return { ...e, quickCost: amount };
  const x = open(e), rest = x.costs.filter(c => c.id !== OTHER);
  return { ...x, costs: amount.trim() ? [...rest, newCost({ id: OTHER, kind: 'other', desc: 'Other costs', amount })] : rest };
}
/** A whole job and separate parts from the same tab may cover the same work twice. */
export function overlaps(e: Estimate): string[] {
  const jobs = picked(e).flatMap(t => catalogJob(t.job) ?? []);
  return jobs.filter(j => j.whole && jobs.some(o => o !== j && o.tab === j.tab)).map(j => j.name);
}
export const tradeName = (t: Task) => tabOf(t.job)?.name ?? '';
/** The speed or pay has been changed from the starting value. */
export const ownSpeed = (t: Task) => { const j = catalogJob(t.job), a = num(t.rate); return !!j && !!a && !a.eq(D(j.rate)); };

export const unitName = (u: string) => (u === 'square' ? 'squares' : u === 'each' ? '' : u);
/** The picked jobs as plain lines for the customer: what and how much, never speeds, hours or costs. */
export const scopeText = (e: Estimate) => picked(e).filter(t => t.desc.trim()).map(t => (t.method === 'rate' && t.unit !== 'hours' && num(t.qty) ? `${t.desc.trim()}: ${t.qty.trim()} ${unitName(t.unit)}`.trim() : t.desc.trim())).join('\n');
/** Size from feet, and inches of depth for volumes. Null until everything it needs is a number. */
export function sizeFrom(unit: string, length: string, width: string, depth = ''): string | null {
  const l = num(length), w = num(width), d = unit === 'cu yd' ? num(depth) : D(1);
  if (!l || !w || !d) return null;
  const area = l.times(w);
  return (unit === 'square' ? area.div(100) : unit === 'cu yd' ? area.times(d).div(324) : area).toDecimalPlaces(1).toString();
}
