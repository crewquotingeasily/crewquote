import { useContext, useState } from 'react';
import type { Estimate, Task } from './model';
import { D, money, fmtHours, parseNum, percent, plural, type Result } from './engine';
import { CATALOG, catalogJob, findJobs, tabOf, type CatalogJob } from './catalog';
import { addJob, canSplit, dropJob, lastMaterials, materialsFor, otherCosts, overlaps, ownSpeed, picked, plan, scopeText, setJob, setMaterials, setOther, sizeFrom, tradeName, unitName } from './picks';
import { Field, Goto } from './ui';
import type { Edit } from './sections';

type StartNew = (f: (blank: Estimate) => Estimate, stay?: boolean) => void;
let lastTab = CATALOG[0].id; // kept while the page is open, so starting a new estimate doesn't jump back to the first tab
const FEW = 12;

/** The whole job in four steps, with the price beside them: pick jobs, sizes, pay and cut, quote. */
export function Picker({ e, r, edit, startNew, past, quote }: { e: Estimate; r: Result; edit: Edit; startNew: StartNew; past: () => Estimate[]; quote: () => void }) {
  const [tab, setTabState] = useState(lastTab), [all, setAll] = useState(false), [q, setQ] = useState(''), [others] = useState(() => past().filter(x => x.id !== e.id));
  const setTab = (id: string) => { lastTab = id; setTabState(id); setQ(''); setAll(false); };
  const mine = e.isSample ? [] : picked(e), now = CATALOG.find(t => t.id === tab)!, found = q.trim() ? findJobs(q) : null, shown = found ?? now.jobs;
  const has = (j: CatalogJob) => mine.some(t => t.job === j.id), count = (id: string) => mine.filter(t => t.job.split(':')[0] === id).length;
  const add = (job: CatalogJob | string) => (e.isSample ? startNew(b => addJob(b, job, others), true) : edit(x => addJob(x, job, others)));
  const toggle = (j: CatalogJob) => { const t = mine.find(x => x.job === j.id); if (t) edit(x => dropJob(x, t.id), `Removed ${j.name}.`); else add(j); };
  const arrows = (ev: React.KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[ev.key]; if (!step) return;
    ev.preventDefault(); const next = CATALOG[(CATALOG.indexOf(now) + step + CATALOG.length) % CATALOG.length]; setTab(next.id); document.getElementById(`tab-${next.id}`)?.focus();
  };
  const whole = shown.filter(j => j.whole), parts = shown.filter(j => !j.whole), some = all || parts.length <= FEW + 2 ? parts : parts.filter((j, i) => i < FEW || has(j));
  const button = (j: CatalogJob) => <button key={j.id} type="button" className={`btn small pick ${has(j) ? 'on' : ''}`} id={`job-${j.id}`} aria-pressed={has(j)} onClick={() => toggle(j)}><span aria-hidden="true">{has(j) ? '✓' : '+'}</span> {j.name}{found && <small> {tabOf(j.id)!.name}</small>}</button>;
  return <div className="picker">
    <div className="steps">
      <section className="step-n" aria-labelledby="s1"><h2 id="s1"><i>1</i> Pick the jobs</h2>
        <p className="hint">Tap everything you're doing, from as many tabs as you need. It all goes into one price.</p>
        <Field f="find-job" label="Find a job" text v={q} on={v => { setQ(v); setAll(false); }} ph="Try tile, gutters or conveyor belt" cls="area" />
        <div className="tabs" role="tablist" aria-label="Trades" onKeyDown={arrows}>{CATALOG.map(t => { const n = count(t.id), on = !found && t.id === tab; return <button key={t.id} type="button" role="tab" id={`tab-${t.id}`} aria-selected={on} aria-controls="jobs" tabIndex={t.id === tab ? 0 : -1} onClick={() => setTab(t.id)}>{t.name}{n > 0 && <b> {n}<span className="sr"> picked</span></b>}</button>; })}</div>
        <div className="jobs" id="jobs" role={found ? 'group' : 'tabpanel'} aria-label={found ? 'Matching jobs' : now.name}>
          {found && !found.length && <p>No job matches that. Pick a tab and use “Something else”.</p>}
          {whole.length > 0 && <div><h3>Whole jobs</h3><div className="acts">{whole.map(button)}</div></div>}
          {(parts.length > 0 || !found) && <div>{whole.length > 0 && <h3>Single tasks</h3>}<div className="acts">{some.map(button)}
            {some.length < parts.length && <button type="button" className="btn small pick" id="jobs-all" onClick={() => setAll(true)}>Show all {parts.length}</button>}
            {!found && <button type="button" className="btn small pick" id="job-other" onClick={() => add(`${tab}:other`)}><span aria-hidden="true">+</span> Something else</button>}</div></div>}
        </div>
        {mine.length > 0 && <div className="acts"><button type="button" className="btn dark" id="to-sizes" onClick={() => document.getElementById('s2')?.scrollIntoView({ block: 'start' })}>Next: sizes for {plural(mine.length, 'job')}</button></div>}
      </section>
      {mine.length > 0 && <Sizes e={e} r={r} edit={edit} tasks={mine} others={others} />}
      {mine.length > 0 && <Pay e={e} r={r} edit={edit} />}
    </div>
    <Answer e={e} r={r} empty={!mine.length} quote={quote} />
    {mine.length > 0 && <Customer e={e} edit={edit} />}
  </div>;
}

/** Feet in, size out. Fills in the size as they type. */
function Measure({ unit, id, on }: { unit: string; id: string; on: (v: string) => void }) {
  const [v, setV] = useState({ l: '', w: '', d: '' });
  const set = (p: Partial<typeof v>) => { const n = { ...v, ...p }; setV(n); const s = sizeFrom(unit, n.l, n.w, n.d); if (s) on(s); };
  return <details><summary>Work out the size from length and width</summary><div className="quick">
    <Field f={`${id}-l`} label="Length" post="ft" v={v.l} on={l => set({ l })} /><Field f={`${id}-w`} label={unit === 'square' || unit === 'cu yd' ? 'Width' : 'Width or height'} post="ft" v={v.w} on={w => set({ w })} />
    {unit === 'cu yd' && <Field f={`${id}-d`} label="Depth" post="inches" v={v.d} on={d => set({ d })} />}
  </div>{unit === 'square' && <p className="hint">Measure along the slope of the roof, not along the ground.</p>}</details>;
}

function Sizes({ e, r, edit, tasks, others }: { e: Estimate; r: Result; edit: Edit; tasks: Task[]; others: Estimate[] }) {
  const single = e.payMode === 'single', split = canSplit(e), twice = overlaps(e);
  return <section className="step-n" aria-labelledby="s2"><h2 id="s2"><i>2</i> How big is each job?</h2>
    {twice.length > 0 && <p className="note">{twice.join(' and ')} already {twice.length > 1 ? 'cover' : 'covers'} the usual parts. Remove any single task that repeats them, so you don't charge for the same work twice.</p>}
    <ul className="picks">{tasks.map((t, i) => {
      const set = (p: Partial<Task>) => edit(x => setJob(x, t.id, p)), w = r.tasks.find(x => x.id === t.id), f = (k: string) => `p-${i}-${k}`, is = (k: string) => `task.${t.id}.${k}`, unit = unitName(t.unit);
      const j = catalogJob(t.job), before = split ? lastMaterials(t, others) : null, mat = materialsFor(e, t.id), n = parseNum(t.rate), rate = typeof n === 'object' && n.gt(0) ? n : null, byRate = t.method === 'rate' && t.unit !== 'hours';
      const speed = byRate && rate && (rate.lt(1) ? `${fmtHours(D(1).div(rate).toDecimalPlaces(1))} hours ${t.unit === 'each' ? 'each' : `per ${t.unit}`}` : `${t.rate.trim()} ${unit || 'done'} an hour`);
      return <li key={t.id}>
        <div className="pick-t">{j ? <b>{t.desc}</b> : <Field f={f('desc')} is={is('desc')} label="What is the job?" text v={t.desc} on={desc => set({ desc })} />}<span>{[tradeName(t), w && `about ${fmtHours(w.hours.toDecimalPlaces(1))} hours of work`].filter(Boolean).join(', ')}</span></div>
        <div className="quick">
          {t.method === 'rate' ? <Field f={f('qty')} is={is('qty')} label={t.unit === 'each' ? 'How many' : t.unit === 'hours' ? 'Hours' : 'Size'} post={unit || undefined} v={t.qty} on={qty => set({ qty })} />
            : <Field f={f('hours')} is={is('hours')} label="Hours of work, all workers added up" v={t.hours} on={hours => set({ hours })} />}
          {split && <Field f={f('mat')} is={`mat.m-${t.id}.price`} label="Materials cost" pre="$" v={mat} on={v => edit(x => setMaterials(x, t, v))} />}
        </div>
        {t.unit === 'square' && <p className="hint">1 square is 100 sq ft of roof.</p>}
        {t.method === 'rate' && ['sq ft', 'square', 'cu yd'].includes(t.unit) && <Measure unit={t.unit} id={f('m')} on={qty => set({ qty })} />}
        {(byRate || single) && <details><summary>{[byRate && 'Speed', single && 'pay'].filter(Boolean).join(' and ').replace(/^p/, 'P')}{(speed || t.wage.trim()) && `: ${[speed, t.wage.trim() && `$${t.wage.replace('$', '')} an hour`].filter(Boolean).join(', ')}`}</summary><div className="quick">
          {byRate && <Field f={f('rate')} is={is('rate')} label="One worker does" post={`${unit || 'done'}/hour`} v={t.rate} on={x => set({ rate: x })} />}
          {single && <Field f={f('wage')} is={is('wage')} label="Hourly pay for this job, if different" pre="$" v={t.wage} on={wage => set({ wage })} ph={e.single.wage} />}
        </div></details>}
        <div className="acts">{before && !mat.trim() && <button type="button" className="btn small" id={`p-${i}-before`} onClick={() => edit(x => setMaterials(x, t, before))}>Use {money(D(before))}, scaled from last time</button>}
          <button type="button" className="btn small" id={`p-${i}-drop`} onClick={() => edit(x => dropJob(x, t.id), `Removed ${t.desc || 'the job'}.`)}>Remove</button></div>
      </li>;
    })}</ul>
    <p className="hint">{tasks.some(ownSpeed) ? 'Speeds you changed are used again the next time you pick that job.' : 'The hours come from rough starting speeds, not from your crew. If they look wrong, change the speed, and yours is used the next time you pick that job.'} Some work, such as electrical, plumbing or gas, may need a license where you are.</p>
  </section>;
}

function Pay({ e, r, edit }: { e: Estimate; r: Result; edit: Edit }) {
  const go = useContext(Goto), split = canSplit(e), typed = e.briefDeadline !== 'assumed';
  const pay = (p: Partial<Estimate['single']>) => edit(x => ({ ...x, single: { ...x.single, ...p } }));
  return <section className="step-n" aria-labelledby="s3"><h2 id="s3"><i>3</i> What do you pay, and what do you keep?</h2>
    {e.payMode === 'mixed' && <p className="note">Pay comes from your mixed crew. <button type="button" className="link" id="to-mixed" onClick={() => go('payMode')}>Change roles and pay</button></p>}
    <div className="quick">
      {e.payMode === 'single' && <>
        <Field f="q-wage" is="wage" label="Pay per worker, per hour" pre="$" v={e.single.wage} on={wage => pay({ wage })} />
        <Field f="q-burden" is="burden" label="Payroll taxes and insurance" post="%" v={e.single.burden} on={burden => pay({ burden })} />
      </>}
      <Field f="q-other" is={split ? 'cost.other-costs.amount' : 'quickCost'} label={split ? 'Other costs' : 'All materials and other costs'} pre="$" v={otherCosts(e)} on={v => edit(x => setOther(x, v))} />
      <Field f="q-margin" is="margin" label="My cut of the price" post="%" v={e.margin} on={margin => edit(x => ({ ...x, margin }))} />
    </div>
    <p className="hint">Other costs are things like rentals, dump fees, permits and subs. If payroll taxes and insurance don't apply, enter 0.</p>
    <details><summary>Deadline and crew size (optional){(typed && e.job.days.trim()) || e.single.crew.trim() ? `: ${[typed && e.job.days.trim() && `${e.job.days.trim()} days`, e.single.crew.trim() && `${e.single.crew.trim()} workers`].filter(Boolean).join(', ')}` : ''}</summary><div className="quick">
      <Field f="q-days" is="days" label="Days you have" v={typed ? e.job.days : ''} on={days => edit(x => plan({ ...x, job: { ...x.job, days }, briefDeadline: days.trim() ? 'stated' : 'assumed' }))} ph={e.job.days} />
      {e.payMode === 'single' && <Field f="q-crew" is="crew" label="Workers" v={e.single.crew} on={crew => edit(x => plan({ ...x, single: { ...x.single, crew } }))} ph={r.workers ? String(r.workers) : ''} />}
    </div></details>
  </section>;
}

function Customer({ e, edit }: { e: Estimate; edit: Edit }) {
  const job = (p: Partial<Estimate['job']>) => edit(x => ({ ...x, job: { ...x.job, ...p } })), text = scopeText(e);
  return <section className="step-n" aria-labelledby="s4"><h2 id="s4"><i>4</i> Who is the quote for?</h2>
    <div className="quick"><Field f="q-client" label="Customer" text v={e.job.client} on={client => job({ client })} /><Field f="q-name" label="Project name" text v={e.job.name} on={name => job({ name })} /></div>
    <Field f="q-scope" label="What you'll do (the customer sees this)" area v={e.job.scope} on={scope => job({ scope })} />
    {!e.job.scope.trim() && text && <div className="acts"><button type="button" className="btn" id="fill-scope" onClick={() => job({ scope: text })}>Fill in from my jobs</button></div>}
  </section>;
}

/** The whole price, split into who gets what. */
function Answer({ e, r, empty, quote }: { e: Estimate; r: Result; empty: boolean; quote: () => void }) {
  const go = useContext(Goto);
  if (!r.price || !r.labor || !r.nonlabor || !r.profit || !r.base || !r.premium || !r.extras) {
    const need = r.issues.filter(i => i.level === 'missing' || i.level === 'error');
    return <section className="answer" id="answer" aria-label="Your price"><p>The customer needs to pay you</p><p className="big">—</p>
      {empty && !e.quickHours.trim() ? <p>Pick a job to start. Your price shows up here.</p> : <div role="status"><b>Still needed</b><ul>{need.length ? need.map((i, n) => <li key={i.field + n}><button type="button" className="link" id={`need-${n}`} onClick={() => go(i.field)}>{i.msg}</button></li>) : <li>Check the numbers marked in red.</li>}</ul></div>}
    </section>;
  }
  const wages = r.base.plus(r.premium), one = e.payMode === 'single' && !e.single.ownerOn && r.workers ? wages.div(r.workers) : null, loss = r.profit.lt(0), blocked = r.issues.filter(i => i.level === 'block');
  return <section className="answer" id="answer" aria-label="Your price">
    <div role="status"><p>{e.priceMode === 'budget' ? 'The customer is paying you' : r.priceIsCustom ? 'You are charging the customer' : 'The customer needs to pay you'}</p>
      <p className="big">{money(r.price, true)}</p></div>
    <ul className="tasks">
      <li><span>Pay your workers{one && ` (${plural(r.workers!, 'worker')}, about ${money(one)} each for ${plural(r.days!, 'day')})`}</span><b>{money(wages, true)}</b></li>
      <li><span>Payroll taxes and insurance</span><b>{money(r.extras, true)}</b></li>
      <li><span>Materials and other costs</span><b>{money(r.nonlabor.total, true)}</b></li>
      <li className="cut"><span>{loss ? 'You lose' : 'You keep'}{r.margin && !loss && ` (${percent(r.margin)} of the price)`}</span><b>{money(r.profit.abs(), true)}</b></li>
    </ul>
    {r.nonlabor.total.isZero() && <p className="note">No materials or other costs are entered, so anything you buy would come out of your cut.</p>}
    {blocked.map((i, n) => <p className="alert" key={n}>{i.msg}</p>)}
    <button type="button" className="btn go" id="make-quote" onClick={quote}>Make the customer quote</button>
  </section>;
}
