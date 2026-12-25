import { useContext, type ReactNode } from 'react';
import { COST_KINDS, UNITS, newCost, newMaterial, newRole, newTask, type Estimate, type Role } from './model';
import { fmtHours, money, percent, plural, solveChoices, type Issue, type Result, type Section as Sec } from './engine';
import { NO_MARKET, type Market } from './model';
import { D } from './engine';
import { siteName } from './rates';
import { showDate } from './customer';
import { Check, Field, Goto, Select, Switch } from './ui';

export type Edit = (f: (e: Estimate) => Estimate, undo?: string) => void;
interface P { e: Estimate; r: Result; edit: Edit }
type ListKey = 'tasks' | 'materials' | 'costs' | 'roles';

function useRows(edit: Edit) {
  const set = <K extends ListKey>(k: K, id: string, p: Partial<Estimate[K][number]>) =>
    edit(e => ({ ...e, [k]: (e[k] as { id: string }[]).map(x => (x.id === id ? { ...x, ...p } : x)) }));
  const add = <K extends ListKey>(k: K, row: Estimate[K][number]) => {
    edit(e => ({ ...e, [k]: [...e[k], row] }));
    const pre = { tasks: 'task', materials: 'mat', costs: 'cost', roles: 'role' }[k];
    setTimeout(() => document.getElementById(`f-${pre}.${row.id}.${k === 'roles' ? 'name' : 'desc'}`)?.focus(), 30);
  };
  const del = (k: ListKey, id: string, what: string) => edit(e => ({ ...e, [k]: (e[k] as { id: string }[]).filter(x => x.id !== id) }), `Removed ${what}.`);
  return { set, add, del };
}

const usd = (s: string) => money(D(s), true);
/** The going rate beside a price: its range, its source and when it was checked. */
export function MarketNote({ m, value, unit, id, use }: { m: Market; value: string; unit: string; id: string; use: (v: string) => void }) {
  if (!m.mkt) return null;
  const on = value.trim() === m.mkt, d = new Date(m.mktAt), site = siteName(m.mktSrc);
  const day = showDate(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  return <div className="mkt full">
    <span><b>{on ? 'Follows the going rate' : `Going rate ${usd(m.mkt)} per ${unit}`}</b>{m.mktLow && `, range ${usd(m.mktLow)} to ${usd(m.mktHigh)}`}. {site ? <a href={m.mktSrc} target="_blank" rel="noreferrer noopener">{site}</a> : 'No source given'}{m.mktAsOf && ` (${m.mktAsOf})`}, checked {day}.{!m.mktOk && <em className="warn"> Source not confirmed.</em>}</span>
    {!on && <button className="btn small" id={`mkt-${id}`} onClick={() => use(m.mkt)}>Use {usd(m.mkt)}</button>}
  </div>;
}

export function SectionBox({ id, title, total, open, toggle, issues, children }: { id: Sec; title: string; total: string; open: boolean; toggle: () => void; issues: Issue[]; children: ReactNode }) {
  const n = issues.filter(i => i.section === id && i.level !== 'warn').length;
  return (
    <section className="sec" data-sec={id}>
      <h2><button aria-expanded={open} aria-controls={`sec-${id}`} onClick={toggle} id={`head-${id}`}>
        <span className="t">{title}</span>{n > 0 && <span className="todo">{n} to fix</span>}<span className="sum">{total}</span><span className="chev" aria-hidden="true" />
      </button></h2>
      <div id={`sec-${id}`} hidden={!open} className="sec-body">{children}</div>
    </section>
  );
}

export function JobSection({ e, r, edit }: P) {
  const job = (p: Partial<Estimate['job']>) => edit(x => ({ ...x, job: { ...x.job, ...p } }));
  return <>
    <div className="grid">
      <Field f="name" label="Project name" text v={e.job.name} on={name => job({ name })} cls="w2" />
      <Field f="client" label="Client" text v={e.job.client} on={client => job({ client })} />
      <Field f="address" label="Job address" text v={e.job.address} on={address => job({ address })} cls="full" />
      <Field f="scope" label="Scope of work (the customer sees this)" area v={e.job.scope} on={scope => job({ scope })} cls="full" />
      <Field f="days" label="Working days available" v={e.job.days} on={days => edit(x => ({ ...x, job: { ...x.job, days }, briefDeadline: x.briefDeadline === 'assumed' ? 'stated' : x.briefDeadline }))} />
      <Field f="hoursPerDay" label="Hours per shift" v={e.job.hoursPerDay} on={hoursPerDay => job({ hoursPerDay })} />
    </div>
    <div className="paths">
      <div>
        <Switch id="workMode" label="Work" v={e.workMode} on={workMode => edit(x => ({ ...x, workMode }))} options={[['quick', 'One total'], ['detailed', 'Task list']]} />
        {e.workMode === 'quick'
          ? <Field f="quickHours" label="Total worker-hours" v={e.quickHours} on={quickHours => edit(x => ({ ...x, quickHours }))} hint="One worker-hour is one person working for one hour. Enter it already adjusted for your crew's pace." />
          : <p className="hint">Using {fmtHours(r.H)} worker-hours from the task list.{e.quickHours.trim() && ` The one-total entry (${e.quickHours}) is kept but not counted.`}</p>}
      </div>
      <div>
        <Switch id="costMode" label="Nonlabor costs" v={e.costMode} on={costMode => edit(x => ({ ...x, costMode }))} options={[['quick', 'One total'], ['detailed', 'Itemized']]} />
        {e.costMode === 'quick'
          ? <Field f="quickCost" label="Total nonlabor cost" pre="$" v={e.quickCost} on={quickCost => edit(x => ({ ...x, quickCost }))} hint="Materials, rentals, subs, permits, overhead and contingency, all in. Enter 0 if none." />
          : <p className="hint">Using {money(r.nonlabor?.total)} from the itemized costs.{e.quickCost.trim() && ` The one-total entry ($${e.quickCost.replace('$', '')}) is kept but not counted.`}</p>}
      </div>
    </div>
    <details><summary>Estimate number, date and private notes</summary>
      <div className="grid">
        <Field f="number" label="Estimate number" text v={e.job.number} on={number => job({ number })} />
        <Field f="date" label="Date" type="date" v={e.job.date} on={date => job({ date })} />
        <Field f="notes" label="Private notes (never on the quote)" area v={e.job.notes} on={notes => job({ notes })} cls="full" />
      </div>
    </details>
  </>;
}

export function WorkSection({ e, r, edit }: P) {
  const rows = useRows(edit), go = useContext(Goto);
  const single = (p: Partial<Estimate['single']>) => edit(x => ({ ...x, single: { ...x.single, ...p } }));
  const g = r.suggestion;
  return <>
    {e.workMode === 'quick'
      ? <p className="note">Using one total of {fmtHours(r.H)} worker-hours. <button className="link" id="to-tasks" onClick={() => edit(x => ({ ...x, workMode: 'detailed' }))}>Break it into tasks</button></p>
      : <>
        {e.tasks.map((t, i) => {
          const set = (p: Partial<typeof t>) => rows.set('tasks', t.id, p), w = r.tasks.find(x => x.id === t.id), f = (k: string) => `task.${t.id}.${k}`;
          return (
            <div className="card" key={t.id}>
              <div className="grid g6">
                <Field f={f('desc')} label={`Task ${i + 1}`} text v={t.desc} on={desc => set({ desc })} ph="What gets done" cls="w2" />
                <Select id={f('method')} label="Hours from" v={t.method} on={method => set({ method })} options={[['rate', 'Quantity and rate'], ['full', 'Hours at full pace'], ['adjusted', 'Hours, already adjusted']]} cls="w2" />
                {t.method === 'rate' ? <>
                  <Field f={f('qty')} label="Quantity" v={t.qty} on={qty => set({ qty })} />
                  <Field f={f('unit')} label="Unit" text list="units" v={t.unit} on={unit => set({ unit })} />
                  <Field f={f('rate')} label={`${t.unit || 'Units'} per worker-hour`} v={t.rate} on={rate => set({ rate })} cls="w2" />
                </> : <Field f={f('hours')} label="Worker-hours" v={t.hours} on={hours => set({ hours })} cls="w2" />}
                <p className="line w2"><span>Worker-hours</span><b>{fmtHours(w?.hours)}</b></p>
              </div>
              <details><summary>Crew limits and pay{(t.minCrew || t.maxCrew || t.trade || t.wage) && `: ${[t.minCrew && `at least ${t.minCrew}`, t.maxCrew && `at most ${t.maxCrew}`, t.trade, t.wage && e.payMode === 'single' && `$${t.wage.replace('$', '')}/hour`].filter(Boolean).join(', ')}`}</summary>
                <div className="grid">
                  <Field f={f('minCrew')} label="Minimum crew" v={t.minCrew} on={minCrew => set({ minCrew })} />
                  <Field f={f('maxCrew')} label="Maximum crew" v={t.maxCrew} on={maxCrew => set({ maxCrew })} hint="The most people who can work on it at once." />
                  {e.payMode === 'single' && <Field f={f('wage')} label="Hourly pay, if different" pre="$" v={t.wage} on={wage => set({ wage })} ph={e.single.wage} />}
                  <Field f={f('trade')} label="Required trade" text list="trades" v={t.trade} on={trade => set({ trade })} ph="Anyone" hint="Match a role name in your mixed crew." />
                </div>
                {e.sequence === 'sequential' && <Check id={f('fresh')} label="Has to start on a fresh day" v={t.freshDay} on={freshDay => set({ freshDay })} />}
              </details>
              <button className="btn small" id={`del-${t.id}`} onClick={() => rows.del('tasks', t.id, t.desc || `task ${i + 1}`)}>Remove task</button>
            </div>
          );
        })}
        <datalist id="units">{UNITS.map(u => <option key={u} value={u} />)}</datalist>
        <datalist id="trades">{e.roles.filter(x => x.name).map(x => <option key={x.id} value={x.name} />)}</datalist>
        <button className="btn" id="f-addTask" onClick={() => rows.add('tasks', newTask())}>Add task</button>
        <div className="grid">
          <Field f="productivity" label="Productivity" post="%" v={e.productivity} on={productivity => edit(x => ({ ...x, productivity }))} hint="100% is your normal pace. 80% means the same work takes 1.25 times the hours." />
          <Select id="sequence" label="Task order" v={e.sequence} on={sequence => edit(x => ({ ...x, sequence }))} options={[['any', 'Can overlap'], ['sequential', 'One after another']]} />
        </div>
      </>}

    <h3>Crew size</h3>
    {g && !g.possible && <p className="alert">No crew size can do this in {plural(r.daysAvailable!, 'day')}. Crew limits make {plural(g.bestDays, 'day')} the fastest possible.</p>}
    {r.rough && <p className="note">Rough capacity estimate. {r.rough}</p>}
    {e.payMode === 'single' ? <>
      <div className="stepper">
        <button className="btn" id="crew-less" aria-label="One fewer worker" disabled={!r.workers || r.workers <= 1} onClick={() => single({ crew: String(r.workers! - 1) })}>−</button>
        <Field f="crew" label="Workers on the job" v={e.single.crew} on={crew => single({ crew })} ph={g ? `${g.workers} (suggested)` : ''} />
        <button className="btn" id="crew-more" aria-label="One more worker" disabled={!r.workers} onClick={() => single({ crew: String(r.workers! + 1) })}>+</button>
        {e.single.crew.trim() && g && <button className="btn" id="crew-auto" onClick={() => single({ crew: '' })}>Use suggested ({g.workers})</button>}
      </div>
    </> : <p className="note">Your mixed crew has {r.workers === null ? 'no complete schedule yet' : plural(r.workers, 'worker')}{g ? `. Straight capacity calls for about ${g.workers}` : ''}. <button className="link" id="to-roles" onClick={() => go('payMode')}>Edit roles and hours</button></p>}
    <CrewOptions e={e} r={r} edit={edit} />
    {e.payMode === 'single' && <>
      <Switch id="payBasis" label="Pay the crew for" v={e.single.payBasis} on={payBasis => single({ payBasis })} options={[['actual', 'Actual hours'], ['full', 'Full shifts']]} />
      <p className="hint">{e.single.payBasis === 'actual' ? 'Splitting the work among more people costs the same hours. Nobody is paid to wait.' : 'Everyone is paid for every scheduled day, including a short last day.'}</p>
      <details><summary>Minimum staffing</summary><div className="grid"><Field f="minCrew" label="Never fewer than" v={e.single.minCrew} on={minCrew => single({ minCrew })} post="workers" /></div></details>
    </>}
  </>;
}

function Days({ days, last, per }: { days: number; last: number | null; per: number }) {
  if (days > 12) return null;
  return <span className="days" aria-hidden="true">{Array.from({ length: days }, (_, i) => <i key={i}><b style={{ height: `${i === days - 1 && last !== null ? Math.max(8, (last / per) * 100) : 100}%` }} /></i>)}</span>;
}

function CrewOptions({ e, r, edit }: P) {
  if (!r.options.length || !r.perDay) return null;
  const roleId = r.solve?.ids[0], role = e.roles.find(x => x.id === roleId);
  const use = (key: string) => edit(x => e.payMode === 'single' ? { ...x, single: { ...x.single, crew: key } } : { ...x, roles: x.roles.map(y => y.id === roleId ? { ...y, count: key } : y) }, 'Crew changed.');
  return (
    <div className="scroll"><table className="opts">
      <caption>{e.payMode === 'single' ? 'Crew options' : `Crew options, changing only ${role?.name || 'worker'} headcount`}{r.price ? `, all at ${money(r.price)}` : ''}</caption>
      <thead><tr><td />{r.options.map(o => <th key={o.key} scope="col" className={o.current ? 'cur' : ''}><b>{o.workers}</b><span>{o.label}</span></th>)}</tr></thead>
      <tbody>
        <tr><th scope="row">Days</th>{r.options.map(o => <td key={o.key} className={o.current ? 'cur' : ''}>{o.days ?? '—'}{o.days && <Days days={o.days} last={o.lastDayHours?.toNumber() ?? null} per={r.perDay!.toNumber()} />}{o.lastDayHours?.lt(r.perDay!) && <small>{fmtHours(o.lastDayHours)} h last day</small>}</td>)}</tr>
        <tr><th scope="row">Deadline</th>{r.options.map(o => <td key={o.key} className={`${o.current ? 'cur' : ''} ${o.ok ? 'good' : 'warn'}`}>{o.note || (o.onTime === null ? 'Not known' : o.onTime ? 'On time' : 'Late')}</td>)}</tr>
        <tr><th scope="row">Paid hours</th>{r.options.map(o => <td key={o.key} className={o.current ? 'cur' : ''}>{fmtHours(o.paidHours)}</td>)}</tr>
        <tr><th scope="row">Labor</th>{r.options.map(o => <td key={o.key} className={o.current ? 'cur' : ''}>{money(o.labor)}</td>)}</tr>
        <tr><th scope="row">Margin</th>{r.options.map(o => <td key={o.key} className={o.current ? 'cur' : ''}>{percent(o.margin)}</td>)}</tr>
        <tr><td />{r.options.map(o => <td key={o.key} className={o.current ? 'cur' : ''}>{o.current ? 'In use' : <button className="btn small" id={`use-${o.key}`} onClick={() => use(o.key)} aria-label={`Use ${plural(o.workers, 'worker')}`}>Use</button>}</td>)}</tr>
      </tbody>
    </table>{r.optionNote && <p className="hint">{r.optionNote}</p>}</div>
  );
}

export function CostSection({ e, r, edit }: P) {
  const rows = useRows(edit), n = r.nonlabor;
  if (e.costMode === 'quick') return <p className="note">Using one total of {money(n?.total)}. <button className="link" id="to-items" onClick={() => edit(x => ({ ...x, costMode: 'detailed' }))}>Itemize costs</button></p>;
  return <>
    <h3>Materials</h3>
    {e.materials.map((m, i) => {
      const set = (p: Partial<typeof m>) => rows.set('materials', m.id, p), f = (k: string) => `mat.${m.id}.${k}`;
      return (
        <div className="card row" key={m.id}><div className="grid g6">
          <Field f={f('desc')} label={`Material ${i + 1}`} text v={m.desc} on={desc => set({ desc, ...NO_MARKET })} cls="w2" />
          <Field f={f('qty')} label="Quantity" v={m.qty} on={qty => set({ qty })} />
          <Field f={f('unit')} label="Unit" text list="units" v={m.unit} on={unit => set({ unit, ...NO_MARKET })} />
          <Field f={f('price')} label="Unit price" pre="$" v={m.price} on={price => set({ price })} />
          <Field f={f('waste')} label="Waste" post="%" ph="0" v={m.waste} on={waste => set({ waste })} />
          <p className="line w2"><span>Subtotal</span><b>{money(n?.lineTotals[m.id], true)}</b></p>
          <button className="btn small" id={`del-${m.id}`} onClick={() => rows.del('materials', m.id, m.desc || `material ${i + 1}`)}>Remove</button>
          <MarketNote m={m} value={m.price} unit={m.unit || 'each'} id={m.id} use={price => set({ price })} />
        </div></div>
      );
    })}
    <datalist id="units">{UNITS.map(u => <option key={u} value={u} />)}</datalist>
    <button className="btn" id="add-material" onClick={() => rows.add('materials', newMaterial())}>Add material</button>
    <h3>Other costs</h3>
    {e.costs.map((c, i) => {
      const set = (p: Partial<typeof c>) => rows.set('costs', c.id, p), f = (k: string) => `cost.${c.id}.${k}`;
      return (
        <div className="card row" key={c.id}><div className="grid g6">
          <Select id={f('kind')} label="Type" v={c.kind} on={kind => set({ kind })} options={COST_KINDS} cls="w2" />
          <Field f={f('desc')} label={`Cost ${i + 1}`} text v={c.desc} on={desc => set({ desc, ...NO_MARKET })} cls="w2" />
          <Select id={f('basis')} label="Charged" v={c.basis} on={basis => set({ basis, ...NO_MARKET })} options={[['flat', 'Flat'], ['daily', 'Per day']]} />
          <Field f={f('amount')} label={c.basis === 'daily' ? 'Per day' : 'Amount'} pre="$" v={c.amount} on={amount => set({ amount })} />
          <p className="line w2"><span>{c.basis === 'daily' && r.days ? `Subtotal, ${plural(r.days, 'day')}` : 'Subtotal'}</span><b>{money(n?.lineTotals[c.id], true)}</b></p>
          <button className="btn small" id={`del-${c.id}`} onClick={() => rows.del('costs', c.id, c.desc || `cost ${i + 1}`)}>Remove</button>
          <MarketNote m={c} value={c.amount} unit="day" id={c.id} use={amount => set({ amount })} />
        </div></div>
      );
    })}
    <button className="btn" id="add-cost" onClick={() => rows.add('costs', newCost())}>Add cost</button>
    <h3>Contingency</h3>
    <div className="grid">
      <Select id="contingencyMode" label="Set as" v={e.contingencyMode} on={contingencyMode => edit(x => ({ ...x, contingencyMode }))} options={[['flat', 'Dollar amount'], ['percent', 'Percent of nonlabor costs']]} />
      <Field f="contingency" label="Allowance" pre={e.contingencyMode === 'flat' ? '$' : undefined} post={e.contingencyMode === 'percent' ? '%' : undefined} ph="0" v={e.contingency} on={contingency => edit(x => ({ ...x, contingency }))} hint="Money set aside for surprises. It counts as a cost, not profit." />
    </div>
    {n && <dl className="totals">
      <div><dt>Materials with waste</dt><dd>{money(n.materials, true)}</dd></div>
      {COST_KINDS.filter(([k]) => n.kinds[k]).map(([k, l]) => <div key={k}><dt>{l}</dt><dd>{money(n.kinds[k], true)}</dd></div>)}
      <div><dt>Contingency</dt><dd>{money(n.contingency, true)}</dd></div>
      <div className="grand"><dt>Total nonlabor</dt><dd>{money(n.total, true)}</dd></div>
    </dl>}
  </>;
}

function RoleCard({ x, i, r, edit }: { x: Role; i: number; r: Result; edit: Edit }) {
  const rows = useRows(edit), set = (p: Partial<Role>) => rows.set('roles', x.id, p), f = (k: string) => `role.${x.id}.${k}`;
  const l = r.lines.find(y => y.id === x.id);
  return (
    <div className="card"><div className="grid g6">
      <Field f={f('name')} label={`Role ${i + 1}`} text v={x.name} on={name => set({ name, ...NO_MARKET })} cls="w2" />
      <Field f={f('count')} label="People" v={x.count} on={count => set({ count })} />
      <Field f={f('wage')} label="Hourly wage" pre="$" v={x.wage} on={wage => set({ wage })} />
      <Field f={f('regHours')} label="Regular hours each" v={x.regHours} on={regHours => set({ regHours })} />
      <Field f={f('otHours')} label="Overtime hours each" ph="0" v={x.otHours} on={otHours => set({ otHours })} />
      {x.otHours.trim() && <Field f={f('otMult')} label="Overtime multiplier" post="×" v={x.otMult} on={otMult => set({ otMult })} />}
      <Field f={f('burden')} label="Burden" post="%" v={x.burden} on={burden => set({ burden })} />
      <p className="line w2"><span>Cost of this role</span><b>{money(l?.total, true)}</b></p>
      <MarketNote m={x} value={x.wage} unit="hour" id={x.id} use={wage => set({ wage })} />
    </div>
      <details><summary>Fixed costs, minimum rate, owner</summary>
        <div className="grid">
          <Field f={f('fixed')} label="Fixed employer costs" pre="$" ph="0" v={x.fixed} on={fixed => set({ fixed })} hint="Once for the whole role on this job." />
          <Field f={f('minRate')} label="Lowest rate you'd pay" pre="$" v={x.minRate} on={minRate => set({ minRate })} />
        </div>
        <Check id={f('owner')} label="This is the owner working on site. Their pay is a job cost, separate from profit." v={x.owner} on={owner => set({ owner })} />
      </details>
      <button className="btn small" id={`del-${x.id}`} onClick={() => rows.del('roles', x.id, x.name || `role ${i + 1}`)}>Remove role</button>
    </div>
  );
}

export function PaySection({ e, r, edit }: P) {
  const rows = useRows(edit), s = e.single;
  const single = (p: Partial<Estimate['single']>) => edit(x => ({ ...x, single: { ...x.single, ...p } }));
  const choices = solveChoices(e, r.lines);
  return <>
    <Switch id="payMode" label="Crew pay" v={e.payMode} on={payMode => edit(x => ({ ...x, payMode }))} options={[['single', 'One wage'], ['mixed', 'Mixed crew']]} />
    {e.payMode === 'single' ? <>
      <div className="grid">
        <Field f="wage" label="Hourly wage" pre="$" v={s.wage} on={wage => single({ wage })} />
        <Field f="burden" label="Employer burden" post="%" v={s.burden} on={burden => single({ burden })} hint="Extra employer expenses on top of wages, such as payroll taxes, insurance and benefits." />
        <MarketNote m={s} value={s.wage} unit="hour" id="crew" use={wage => single({ wage })} />
      </div>
      <details><summary>Overtime, fixed costs, minimum rate, owner</summary>
        <div className="grid">
          <Field f="otAfter" label="Overtime after" post="h/day" v={s.otAfter} on={otAfter => single({ otAfter })} hint="Blank means no overtime. Check the rules where you work." />
          <Field f="otMult" label="Overtime multiplier" post="×" v={s.otMult} on={otMult => single({ otMult })} />
          <Field f="fixed" label="Fixed employer costs" pre="$" ph="0" v={s.fixed} on={fixed => single({ fixed })} hint="Once for the whole job." />
          <Field f="minRate" label="Lowest rate you'd pay" pre="$" v={s.minRate} on={minRate => single({ minRate })} />
        </div>
        <Check id="ownerOn" label="The owner is one of the workers. Their pay is a job cost, separate from profit." v={s.ownerOn} on={ownerOn => single({ ownerOn })} />
        {s.ownerOn && <div className="grid">
          <Field f="ownerRate" label="Owner's hourly rate" pre="$" v={s.ownerRate} on={ownerRate => single({ ownerRate })} />
          <Field f="ownerBurden" label="Owner's burden" post="%" v={s.ownerBurden} on={ownerBurden => single({ ownerBurden })} />
        </div>}
      </details>
    </> : <>
      <p className="hint">These scheduled hours are your payroll. Burden is extra employer expense on top of wages, such as payroll taxes, insurance and benefits.</p>
      {e.roles.map((x, i) => <RoleCard key={x.id} x={x} i={i} r={r} edit={edit} />)}
      <button className="btn" id="f-addRole" onClick={() => rows.add('roles', newRole())}>Add role</button>
      <div className="grid">
        <Field f="plannedDays" label="Days on site" v={e.plannedDays} on={plannedDays => edit(x => ({ ...x, plannedDays }))} ph={r.days ? `${r.days} (worked out)` : ''} hint="Set this if shifts run longer or shorter than the job's usual hours." />
        {choices.length > 0 && <Select id="solveFor" label="Find the most I can pay" v={choices.some(c => c.id === e.solveFor) ? e.solveFor : choices[0].id} on={solveFor => edit(x => ({ ...x, solveFor }))} options={choices.map(c => [c.id, c.name])} />}
      </div>
    </>}
    {r.labor && <dl className="totals">
      <div><dt>Base wages, {fmtHours(r.paidHours)} paid hours</dt><dd>{money(r.base, true)}</dd></div>
      <div><dt>Overtime premium</dt><dd>{money(r.premium, true)}</dd></div>
      <div><dt>Employer extras</dt><dd>{money(r.extras, true)}</dd></div>
      <div className="grand"><dt>Total labor</dt><dd>{money(r.labor, true)}</dd></div>
      {r.ownerLabor.gt(0) && <div><dt>Owner's share of that</dt><dd>{money(r.ownerLabor, true)}</dd></div>}
    </dl>}
    <h3>Pricing</h3>
    <div className="grid">
      <Field f="margin" copy label="Target profit margin" post="%" v={e.margin} on={margin => edit(x => ({ ...x, margin }))} hint={r.markup ? `Same as adding ${percent(r.markup)} to your costs.` : 'Profit as a share of the price.'} />
      <Field f="taxRate" label="Customer tax (optional)" post="%" v={e.taxRate} on={taxRate => edit(x => ({ ...x, taxRate }))} hint={r.tax ? `${money(r.tax, true)} added after the price. It never counts toward your margin.` : 'Added after the price. It never counts toward your margin.'} />
      {e.taxRate.trim() && <Field f="taxLabel" label="Tax name on the quote" text v={e.taxLabel} on={taxLabel => edit(x => ({ ...x, taxLabel }))} />}
    </div>
  </>;
}
