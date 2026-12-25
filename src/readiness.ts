// What still needs attention before a quote goes out. A confirmation is tied to the values that
// were on screen when it was ticked: change one and it asks again.
import type { Company, Estimate } from './model';
import type { Issue, Result } from './engine';

export interface Confirm { key: string; label: string; field: string; done: boolean; print: string }
export interface Readiness { ready: boolean; fixes: Issue[]; confirms: Confirm[]; left: number }

/** Only what affects the numbers: re-checking a rate that hasn't moved doesn't undo a confirmation. */
const plain = (x: object) => Object.fromEntries(Object.entries(x).filter(([k, v]) => k !== 'id' && k !== 'job' && !(k === 'wage' && v === '') && k !== 'drafted' && !k.startsWith('mkt')));
const bare = (rows: object[]) => rows.map(plain);
export function confirmations(e: Estimate): Confirm[] {
  const list: [string, string, string, unknown][] = [
    ['work', e.workMode === 'quick' ? 'Worker-hours are realistic for this job' : e.workMode === 'detailed' && e.tasks.some(t => t.job) ? "I've checked the sizes, speeds and hours in the task list" : e.briefDeadline ? "I've checked the quantities, pace and hours the AI drafted" : 'Quantities and production rates are realistic for this crew', e.workMode === 'quick' ? 'quickHours' : 'productivity',
      e.workMode === 'quick' ? e.quickHours : [bare(e.tasks), e.productivity]],
    ['costs', [...e.materials, ...e.costs].some(x => x.mkt) ? "I've checked these prices with my own suppliers" : 'Material and other cost prices are current', e.costMode === 'quick' ? 'quickCost' : 'contingency',
      e.costMode === 'quick' ? e.quickCost : [bare(e.materials), bare(e.costs), e.contingency, e.contingencyMode]],
    ['pay', 'Wages, burden and overtime rules match what I pay', e.payMode === 'single' ? 'wage' : 'payMode', e.payMode === 'single' ? { ...plain(e.single), crew: '' } : bare(e.roles)],
  ];
  if (e.taxRate.trim()) list.push(['tax', "Tax rate is right for this job's location", 'taxRate', [e.taxRate, e.taxLabel]]);
  return list.map(([key, label, field, v]) => { const print = JSON.stringify(v); return { key, label, field, print, done: e.confirmed[key] === print }; });
}

export function readiness(e: Estimate, r: Result, company: Company): Readiness {
  const fixes = r.issues.filter(i => i.level !== 'warn');
  const need = (v: string, section: Issue['section'], field: string, msg: string) => { if (!v.trim()) fixes.push({ level: 'missing', section, field, msg }); };
  need(e.job.name, 'job', 'name', 'Add a project name.');
  need(e.job.client, 'job', 'client', 'Add the client.');
  need(e.job.scope, 'job', 'scope', 'Describe the scope of work.');
  need(company.name, 'quote', 'company.name', 'Add your company name on the customer quote.');
  if (r.price && !r.price.gt(0)) fixes.push({ level: 'block', section: 'pay', field: e.priceMode === 'budget' ? 'contractPrice' : 'customQuote', msg: 'The price is $0, so there is nothing to quote.' });
  if (e.isSample) fixes.unshift({ level: 'block', section: 'job', field: 'sample', msg: 'This is the sample job. Start a new estimate, or make this one yours.' });
  const confirms = confirmations(e), left = fixes.length + confirms.filter(c => !c.done).length;
  return { ready: left === 0, fixes, confirms, left };
}
