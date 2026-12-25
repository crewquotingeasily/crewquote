import { useState } from 'react';
import type { Estimate, Task } from './model';
import { D, money, fmtHours, percent, plural, type Result } from './engine';
import { CATALOG, catalogJob, findJobs, tabOf, type CatalogJob } from './catalog';
import { addJob, canSplit, dropJob, lastMaterials, materialsFor, otherCosts, overlaps, ownSpeed, picked, plan, setJob, setMaterials, setOther, tradeName } from './picks';
import { Field } from './ui';
import type { Edit } from './sections';
import type { StartNew } from './panels';

let lastTab = CATALOG[0].id; // kept while the page is open, so starting a new estimate doesn't jump back to the first tab

/** Trade tabs to pick jobs from, the project they add up to, and what the customer has to pay. No AI and no network. */
export function Picker({ e, r, edit, startNew, past, busy }: { e: Estimate; r: Result; edit: Edit; startNew: StartNew; past: () => Estimate[]; busy: boolean }) {
  const [tab, setTabState] = useState(lastTab), [q, setQ] = useState(''), [others] = useState(() => past().filter(x => x.id !== e.id));
  const setTab = (id: string) => { lastTab = id; setTabState(id); setQ(''); };
  const mine = e.isSample ? [] : picked(e), now = CATALOG.find(t => t.id === tab)!, found = q.trim() ? findJobs(q) : null, shown = found ?? now.jobs;
  const count = (id: string) => mine.filter(t => t.job.split(':')[0] === id).length;
  const add = (job: CatalogJob | string) => (e.isSample ? startNew(b => addJob(b, job, others), true) : edit(x => addJob(x, job, others)));
  const toggle = (j: CatalogJob) => { const t = mine.find(x => x.job === j.id); if (t) edit(x => dropJob(x, t.id), `Removed ${j.name}.`); else add(j); };
  const arrows = (ev: React.KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[ev.key]; if (!step) return;
    ev.preventDefault(); const next = CATALOG[(CATALOG.indexOf(now) + step + CATALOG.length) % CATALOG.length]; setTab(next.id); document.getElementById(`tab-${next.id}`)?.focus();
  };
  return <div className="picker">
    <p className="hint">Pick as many jobs as you need, from any tab. They all add up in one project.</p>
    <Field f="find-job" label="Find a job" text v={q} on={setQ} ph="Try tile, gutters or conveyor belt" cls="area" />
    <div className="tabs" role="tablist" aria-label="Trades" onKeyDown={arrows}>{CATALOG.map(t => { const n = count(t.id), on = !found && t.id === tab; return <button key={t.id} type="button" role="tab" id={`tab-${t.id}`} aria-selected={on} aria-controls="jobs" tabIndex={t.id === tab ? 0 : -1} onClick={() => setTab(t.id)}>{t.name}{n > 0 && <b> {n}<span className="sr"> picked</span></b>}</button>; })}</div>
    <div className="jobs" id="jobs" role={found ? 'group' : 'tabpanel'} aria-label={found ? 'Matching jobs' : now.name}>
      {found && !found.length && <p>No job matches that. Pick a tab and use “Something else”.</p>}
      {([['Whole jobs', shown.filter(j => j.whole)], [shown.some(j => j.whole) ? 'Single tasks' : '', shown.filter(j => !j.whole)]] as [string, CatalogJob[]][]).map(([title, list], i) => (list.length > 0 || (i === 1 && !found)) && <div key={i}>
        {title && <h3>{title}</h3>}
        <div className="acts">{list.map(j => { const on = mine.some(t => t.job === j.id); return <button key={j.id} type="button" className={`btn small pick ${on ? 'on' : ''}`} id={`job-${j.id}`} aria-pressed={on} disabled={busy} onClick={() => toggle(j)}><span aria-hidden="true">{on ? '✓' : '+'}</span> {j.name}{found && <small> {tabOf(j.id)!.name}</small>}</button>; })}
          {i === 1 && !found && <button type="button" className="btn small pick" id="job-other" disabled={busy} onClick={() => add(`${tab}:other`)}><span aria-hidden="true">+</span> Something else</button>}</div>
      </div>)}
    </div>
    {mine.length > 0 ? <Project e={e} r={r} edit={edit} tasks={mine} others={others} /> : <p>Nothing picked yet. Tap a job to start{e.isSample ? ' a new estimate' : ''}.</p>}
  </div>;
}

function Project({ e, r, edit, tasks, others }: { e: Estimate; r: Result; edit: Edit; tasks: Task[]; others: Estimate[] }) {
  const single = e.payMode === 'single', split = canSplit(e), twice = overlaps(e);
  const pay = (p: Partial<Estimate['single']>) => edit(x => ({ ...x, single: { ...x.single, ...p } }));
  return <>
    <h3>Your project: {plural(tasks.length, 'job')}</h3>
    {twice.length > 0 && <p className="note">{twice.join(' and ')} already {twice.length > 1 ? 'cover' : 'covers'} the usual parts. Remove any single task that repeats them, so you don't charge for the same work twice.</p>}
    <ul className="picks">{tasks.map((t, i) => {
      const set = (p: Partial<Task>) => edit(x => setJob(x, t.id, p)), w = r.tasks.find(x => x.id === t.id), f = (k: string) => `p-${i}-${k}`, j = catalogJob(t.job), before = split ? lastMaterials(t, others) : null, mat = materialsFor(e, t.id), each = t.unit || 'units';
      return <li key={t.id}>
        <div className="pick-t">{j ? <b>{t.desc}</b> : <Field f={f('name')} label="What is the job?" text v={t.desc} on={desc => set({ desc })} />}<span>{[tradeName(t), w && `${fmtHours(w.hours.toDecimalPlaces(1))} worker-hours`].filter(Boolean).join(', ')}</span></div>
        <div className="quick">
          {t.method === 'rate' ? <>
            <Field f={f('qty')} label={t.unit === 'each' ? 'How many' : t.unit === 'hours' ? 'Hours' : 'Size'} post={t.unit === 'each' ? undefined : t.unit === 'square' ? 'squares' : t.unit} v={t.qty} on={qty => set({ qty })} />
            {t.unit !== 'hours' && <Field f={f('rate')} label="Speed per worker" post={`${t.unit === 'square' ? 'squares' : each}/hour`} v={t.rate} on={rate => set({ rate })} />}
          </> : <Field f={f('hours')} label="Worker-hours" v={t.hours} on={hours => set({ hours })} />}
          {split && <Field f={f('mat')} label="Materials cost" pre="$" v={mat} on={v => edit(x => setMaterials(x, t, v))} />}
          {single && <Field f={f('wage')} label="Hourly pay, if different" pre="$" v={t.wage} on={wage => set({ wage })} ph={e.single.wage} />}
        </div>
        {t.unit === 'square' && <p className="hint">1 square is 100 sq ft of roof.</p>}
        <div className="acts">{before && !mat.trim() && <button type="button" className="btn small" id={`p-${i}-before`} onClick={() => edit(x => setMaterials(x, t, before))}>Use {money(D(before))}, scaled from last time</button>}
          <button type="button" className="btn small" id={`p-${i}-drop`} onClick={() => edit(x => dropJob(x, t.id), `Removed ${t.desc || 'the job'}.`)}>Remove</button></div>
      </li>;
    })}</ul>
    <h3>What you pay and what you keep</h3>
    <div className="quick">
      {single ? <>
        <Field f="q-wage" label="Worker pay per hour" pre="$" v={e.single.wage} on={wage => pay({ wage })} />
        <Field f="q-burden" label="Payroll taxes and insurance" post="%" v={e.single.burden} on={burden => pay({ burden })} />
        <Field f="q-crew" label="Workers (optional)" v={e.single.crew} on={crew => edit(x => plan({ ...x, single: { ...x.single, crew } }))} ph={r.workers ? String(r.workers) : ''} />
      </> : <p className="hint">Pay comes from your mixed crew in “Pay and pricing” below.</p>}
      <Field f="q-days" label="Days you have (optional)" v={e.briefDeadline === 'assumed' ? '' : e.job.days} on={days => edit(x => plan({ ...x, job: { ...x.job, days }, briefDeadline: days.trim() ? 'stated' : 'assumed' }))} ph={e.job.days} />
      <Field f="q-other" label={split ? 'Other costs' : 'All materials and other costs'} pre="$" v={otherCosts(e)} on={v => edit(x => setOther(x, v))} />
      <Field f="q-margin" label="My cut of the price" post="%" v={e.margin} on={margin => edit(x => ({ ...x, margin }))} />
    </div>
    <p className="hint">Other costs are things like rentals, dump fees, permits and subs. If payroll taxes and insurance don't apply, enter 0.</p>
    <Answer e={e} r={r} />
    <p className="hint">{tasks.some(ownSpeed) ? 'Speeds you changed are used again the next time you pick that job.' : 'Speeds are rough starting points, not measured from your crew. Change any that are wrong, and your number is used the next time you pick that job.'} Some work, such as electrical, plumbing or gas, may need a license where you are.</p>
  </>;
}

/** The whole price, split into who gets what. */
function Answer({ e, r }: { e: Estimate; r: Result }) {
  if (!r.price || !r.labor || !r.nonlabor || !r.profit || !r.base || !r.premium || !r.extras) {
    const need = r.issues.filter(i => i.level === 'missing' || i.level === 'error');
    return <div className="answer" id="answer" role="status"><b>Almost there</b><ul className="dots">{need.length ? need.map(i => <li key={i.field}>{i.msg}</li>) : <li>Check the numbers marked below.</li>}</ul></div>;
  }
  const wages = r.base.plus(r.premium), one = e.payMode === 'single' && !e.single.ownerOn && r.workers ? wages.div(r.workers) : null, loss = r.profit.lt(0), blocked = r.issues.filter(i => i.level === 'block');
  return <div className="answer" id="answer" role="status">
    <p>{e.priceMode === 'budget' ? 'The customer is paying you' : r.priceIsCustom ? 'You are charging the customer' : 'The customer needs to pay you'}</p>
    <p className="big">{money(r.price, true)}</p>
    <ul className="tasks">
      <li><span>Pay your workers{one && ` (${plural(r.workers!, 'worker')}, about ${money(one)} each for ${plural(r.days!, 'day')})`}</span><b>{money(wages, true)}</b></li>
      <li><span>Payroll taxes and insurance</span><b>{money(r.extras, true)}</b></li>
      <li><span>Materials and other costs</span><b>{money(r.nonlabor.total, true)}</b></li>
      <li className="cut"><span>{loss ? 'You lose' : 'You keep'}{r.margin && !loss && ` (${percent(r.margin)} of the price)`}</span><b>{money(r.profit.abs(), true)}</b></li>
    </ul>
    {r.nonlabor.total.isZero() && <p className="note">No materials or other costs are entered, so anything you buy would come out of your cut.</p>}
    {blocked.map((i, n) => <p className="alert" key={n}>{i.msg}</p>)}
  </div>;
}
