import { useContext, useEffect, useRef, useState } from 'react';
import type { Company, Estimate } from './model';
import { evaluate, fmtHours, money, percent, plural, type Num, type Result } from './engine';
import { mathSteps, summary } from './explain';
import type { Readiness } from './readiness';
import { exportJson, parseBackup, type Library } from './storage';
import { customerQuote, type CustomerQuote } from './customer';
import { hasUnsupported, quotePdf } from './pdf';
import { canPrint, canSaveFiles, fileName, saveFile } from './platform';
import { Check, Dialog, Field, Goto, Switch } from './ui';
import type { Edit } from './sections';

const ceilingText = (r: Result) => r.ceiling?.ok ? `${money(r.ceiling.rate, true)}/hour` : r.ceiling ? (r.ceiling.reason === 'none' ? 'No paid hours to solve' : 'Not possible') : '—';
const who = (e: Estimate, r: Result) => e.payMode === 'single' ? 'base pay per worker' : `base pay, ${r.solve?.name ?? 'role'}, others fixed`;

export function Board({ e, r, edit }: { e: Estimate; r: Result; edit: Edit }) {
  const set = (p: Partial<Estimate>) => edit(x => ({ ...x, ...p }));
  const g = r.suggestion, budget = e.priceMode === 'budget', short = r.ceiling && !r.ceiling.ok && r.ceiling.reason === 'short';
  return (
    <div className="board">
      <div className="controls">
        <Switch id="priceMode" big label="What are you working out?" v={e.priceMode} on={priceMode => set({ priceMode })} options={[['price', 'Set my price'], ['budget', 'Check a customer budget']]} />
        <Field f="margin" label="Target margin" post="%" v={e.margin} on={margin => set({ margin })} />
        {budget
          ? <Field key="b" f="contractPrice" label="Customer's fixed price" pre="$" v={e.contractPrice} on={contractPrice => set({ contractPrice })} />
          : <Field key="c" f="customQuote" label="My own quote (optional)" pre="$" v={e.customQuote} on={customQuote => set({ customQuote })} ph={r.minQuote ? money(r.minQuote).slice(1) : ''} />}
      </div>
      <div className="answers">
        <div>
          <h2>How many workers do I need?</h2>
          {e.payMode === 'single' || !r.workers ? <strong>{g ? (g.possible ? plural(g.workers, 'worker') : 'No crew fits') : '—'}</strong> : <strong>{plural(r.workers, 'worker')} set</strong>}
          {r.H && <p>{fmtHours(r.H.toDecimalPlaces(1))} worker-hours in total</p>}
          <p>{!r.days ? 'Needs work hours, days and shift length' : e.payMode === 'mixed'
            ? (r.planOk ? `Covers the work in ${plural(r.days, 'day')}` : r.missingTrades.length ? 'A required trade is missing' : r.uncovered.gt('1e-20') ? `${fmtHours(r.uncovered)} worker-hours not covered` : r.onTime ? 'Crew plan needs checking' : `Late: ${plural(r.days, 'day')} needed`)
            : g && !g.possible ? `Fastest is ${plural(g.bestDays, 'day')}, you have ${r.daysAvailable}` : g && r.workers !== g.workers ? `You chose ${r.workers}: ${plural(r.days, 'day')}, ${r.onTime ? 'on time' : 'late'}` : `${plural(r.days, 'day')}, on time${r.rough ? '. Rough estimate' : ''}`}</p>
        </div>
        <div>
          <h2>What should I charge?</h2>
          <strong>{money(r.minQuote)}</strong>
          <p>{r.markup ? `Add ${percent(r.markup)} to cost for a ${percent(r.target)} margin` : 'Needs a target margin'}</p>
        </div>
        <div className={short || (r.room?.lt(0)) ? 'low' : ''}>
          <h2>What can I spend on labor?</h2>
          <strong>{r.budget?.lt(0) ? 'Nothing left' : money(r.budget)}</strong>
          <p>{!r.budget ? (budget ? "Needs the customer's price" : 'Needs costs and a margin') : short ? `Costs run ${money(r.ceiling && !r.ceiling.ok ? r.ceiling.shortfall : null)} past this price before pay` : `Up to ${ceilingText(r)} ${who(e, r)}`}</p>
        </div>
        <div className={r.profit?.lt(0) ? 'low' : ''}>
          <h2>What profit is left?</h2>
          <strong>{r.profit?.lt(0) ? `${money(r.profit.neg())} loss` : money(r.profit)}</strong>
          <p>{!r.profit ? 'Needs costs and a price' : r.margin ? `${percent(r.margin)} margin at the rates you pay` : 'Margin is undefined at a $0 price'}</p>
        </div>
      </div>
      <p className="plain" aria-live="polite">{summary(e, r)}</p>
    </div>
  );
}

function Bar({ r }: { r: Result }) {
  if (!r.cost || !r.nonlabor || !r.labor) return null;
  const n = r.nonlabor, loss = r.profit?.lt(0);
  const parts: [string, Num, string][] = ([
    ['Labor', r.labor, 'labor'], [n.quick ? 'Nonlabor' : 'Materials', n.quick ? n.total : n.materials, 'mat'],
    ...(n.quick ? [] : [['Other costs', n.beforeContingency.minus(n.materials), 'other'], ['Contingency', n.contingency, 'cont']]),
    ...(r.profit && !loss ? [['Profit', r.profit, 'profit']] : []),
  ] as [string, Num, string][]).filter(p => p[1].gt(0));
  const all = parts.reduce((a, p) => a + p[1].toNumber(), 0) || 1;
  return <div className="bar">
    <div aria-hidden="true">{parts.map(([l, v, c]) => <i key={l} className={c} style={{ flexGrow: v.toNumber() / all }} />)}</div>
    <ul>{parts.map(([l, v, c]) => <li key={l}><i className={c} aria-hidden="true" />{l}<b>{money(v)}</b></li>)}{loss && <li className="warn">Loss at this price<b>{money(r.profit)}</b></li>}</ul>
  </div>;
}

export interface Actions { math: () => void; quote: () => void; compare: () => void; repriced: () => void }
export function Summary({ e, r, ready, act }: { e: Estimate; r: Result; ready: Readiness; act: Actions }) {
  const budget = e.priceMode === 'budget';
  return <>
    <p className="qlabel">{budget ? "Customer's fixed price" : r.priceIsCustom ? 'Your quote' : 'Minimum quote'}</p>
    <p className="quote">{money(r.price)}</p>
    <p className={`status ${ready.ready ? 'good' : 'warn'}`}>{ready.ready ? 'Ready to send' : `Draft: ${plural(ready.left, 'thing')} to check`}</p>
    <dl className="totals">
      <div><dt>Crew</dt><dd>{r.workers ? plural(r.workers, 'worker') : '—'}</dd></div>
      <div><dt>Days</dt><dd>{r.days ?? '—'}{r.onTime === false && <em className="warn"> late</em>}</dd></div>
      <div><dt>{r.profit?.lt(0) ? 'Projected loss' : 'Projected profit'}</dt><dd className={r.profit?.lt(0) ? 'warn' : ''}>{money(r.profit)}{r.margin && <small> {percent(r.margin)}</small>}</dd></div>
      <div><dt>Break-even price</dt><dd>{money(r.cost)}</dd></div>
      {(budget || r.priceIsCustom) && <div><dt>Minimum for target</dt><dd>{money(r.minQuote)}</dd></div>}
      {r.budget && <div><dt>Labor budget</dt><dd>{money(r.budget)}</dd></div>}
      {r.room && !r.room.toDecimalPlaces(2).isZero() && <div><dt>{r.room.lt(0) ? 'Over labor budget' : 'Labor room left'}</dt><dd className={r.room.lt(0) ? 'warn' : ''}>{money(r.room.abs())}</dd></div>}
      <div><dt>Most you can pay{e.payMode === 'mixed' && r.solve ? `, ${r.solve.name}` : ''}</dt><dd>{ceilingText(r)}</dd></div>
      {r.shiftPay && <div><dt>Per {fmtHours(r.perDay)}-hour shift, straight time</dt><dd>{money(r.shiftPay, true)}</dd></div>}
      {r.solve?.wage && <div><dt>You pay now</dt><dd>{money(r.solve.wage, true)}/hour</dd></div>}
    </dl>
    {e.payMode === 'mixed' && r.ceiling?.ok && <p className="hint">That ceiling is for {r.solve?.name} only, with every other role at its current rate.</p>}
    {r.extraHours && <p className="hint">The room left buys about {fmtHours(r.extraHours)} more regular hours{e.payMode === 'mixed' ? ` from ${r.solve?.name}` : ''}. {r.extraNote}</p>}
    {r.meetsTarget === false && <div className="alert"><p>{r.price?.lt(r.cost!) ? "This price doesn't cover your costs." : `This price is ${money(r.priceIncrease)} short of your target.`} Your rates stay as you agreed them.</p>
      <button className="btn" id="reprice" onClick={act.repriced}>Use {money(r.minQuote)} instead</button></div>}
    <Bar r={r} />
    <div className="acts">
      <button className="btn dark" id="open-quote" onClick={act.quote}>Preview customer quote</button>
      <button className="btn" id="open-math" onClick={act.math}>Show the math</button>
      <button className="btn" id="compare" onClick={act.compare}>{e.baseline ? 'Reset comparison to now' : 'Compare options'}</button>
    </div>
    <Checklist ready={ready} />
  </>;
}

export const ConfirmCtx = { set: (_k: string, _p: string | null) => {} };
function Checklist({ ready, pre = '' }: { ready: Readiness; pre?: string }) {
  const go = useContext(Goto);
  return <div className="checks"><h3>Before you send it</h3>
    {ready.fixes.length > 0 && <ul>{ready.fixes.map((f, i) => <li key={f.field + i}><button className="link" id={`${pre}fix-${i}`} onClick={() => go(f.field)}>{f.msg}</button></li>)}</ul>}
    {ready.confirms.map(c => <Check key={c.key} id={`${pre}confirm-${c.key}`} label={c.label} v={c.done} on={v => ConfirmCtx.set(c.key, v ? c.print : null)} />)}
  </div>;
}

export function Compare({ e, r, restore, clear }: { e: Estimate; r: Result; restore: () => void; clear: () => void }) {
  if (!e.baseline) return null;
  const b = evaluate(e.baseline);
  const diff = (x: Num | null, y: Num | null) => { if (!x || !y) return '—'; const d = y.minus(x).toDecimalPlaces(2); return d.isZero() ? 'Same' : `${d.gt(0) ? '+' : ''}${money(d)}`; };
  const count = (x: number | null, y: number | null) => x === null || y === null ? '—' : x === y ? 'Same' : `${y > x ? '+' : '−'}${Math.abs(y - x)}`;
  const pts = b.margin && r.margin ? r.margin.minus(b.margin).times(100).toDecimalPlaces(2) : null;
  const rows: [string, string, string, string][] = [
    ['Crew', String(b.workers ?? '—'), String(r.workers ?? '—'), count(b.workers, r.workers)],
    ['Days', String(b.days ?? '—'), String(r.days ?? '—'), count(b.days, r.days)],
    ['Labor', money(b.labor), money(r.labor), diff(b.labor, r.labor)],
    ['Total cost', money(b.cost), money(r.cost), diff(b.cost, r.cost)],
    ['Quote', money(b.price), money(r.price), diff(b.price, r.price)],
    ['Profit', money(b.profit), money(r.profit), diff(b.profit, r.profit)],
    ['Margin', percent(b.margin), percent(r.margin), pts ? (pts.isZero() ? 'Same' : `${pts.gt(0) ? '+' : '−'}${pts.abs()} pts`) : '—'],
  ];
  return <section className="compare" id="compare-panel" tabIndex={-1} aria-label="Compare options">
    <h2>Compare options</h2><p>Change anything below. Your baseline stays put until you reset or restore it.</p>
    <table><thead><tr><td /><th scope="col">Baseline</th><th scope="col">Now</th><th scope="col">Difference</th></tr></thead>
      <tbody>{rows.map(([l, x, y, d]) => <tr key={l} className={d === 'Same' || d === '—' ? '' : 'moved'}><th scope="row">{l}</th><td>{x}</td><td>{y}</td><td>{d}</td></tr>)}</tbody></table>
    <div className="acts"><button className="btn" id="restore" onClick={restore}>Restore baseline</button><button className="btn" id="end-compare" onClick={clear}>Stop comparing</button></div>
  </section>;
}

export function MathDialog({ e, r, onClose }: { e: Estimate; r: Result; onClose: () => void }) {
  const steps = mathSteps(e, r);
  return <Dialog title="Show the math" onClose={onClose}>
    <p className="hint">Internal worksheet. None of this appears on the customer quote.</p>
    {!steps.length && <p>Enter your hours, pay and costs to see each formula filled in.</p>}
    {steps.map(s => <div className="step" key={s.title}><h3>{s.title}<b>{s.result}</b></h3><p className="hint">{s.rule}</p>{s.sums.map((x, i) => <p className="sum" key={i}>{x}</p>)}</div>)}
  </Dialog>;
}

export function QuoteDoc({ q }: { q: CustomerQuote }) {
  const c = q.company;
  const Block = ({ h, t }: { h: string; t: string }) => t.trim() ? <section><h3>{h}</h3><p>{t}</p></section> : null;
  return <article className="paper">
    <header>
      <div><h1>{c.name || 'Your company name'}</h1><p>{[c.contact, c.address, c.phone, c.email, c.license && `License ${c.license}`].filter(Boolean).join('\n')}</p></div>
      <div className="r"><h2>{q.draft ? 'Quote (draft)' : 'Quote'}</h2><p>{[q.number && `No. ${q.number}`, q.date, q.validUntil && `Valid until ${q.validUntil}`].filter(Boolean).join('\n')}</p></div>
    </header>
    <Block h="Prepared for" t={[q.client.name, q.client.contact, q.client.address].filter(Boolean).join('\n')} />
    <Block h="Project" t={q.project} /><Block h="Scope of work" t={q.scope} /><Block h="Not included" t={q.exclusions} />
    <dl>{q.tax && <><div><dt>Price before tax</dt><dd>{q.price}</dd></div><div><dt>{q.tax.label}</dt><dd>{q.tax.amount}</dd></div></>}<div className="tot"><dt>Total</dt><dd>{q.total}</dd></div></dl>
    <Block h="Terms" t={q.terms} />
    <section className="sign"><h3>Accepted by</h3><div><span>Customer signature and printed name</span><span>Date</span></div></section>
  </article>;
}

export function QuoteDialog({ e, r, ready, company, setCompany, edit, onClose, toast }: { e: Estimate; r: Result; ready: Readiness; company: Company; setCompany: (c: Company) => void; edit: Edit; onClose: () => void; toast: (m: string) => void }) {
  const q = customerQuote(e, r, company, ready.ready);
  const [save, setSave] = useState(true);
  useEffect(() => { canSaveFiles.then(setSave); }, []);
  const co = (k: keyof Company) => ({ v: company[k], on: (v: string) => setCompany({ ...company, [k]: v }), text: true, f: `company.${k}` });
  const qt = (p: Partial<Estimate['quote']>) => edit(x => ({ ...x, quote: { ...x.quote, ...p } }));
  const pdf = async () => { try { const m = await saveFile(fileName(`Quote ${e.job.number} ${e.job.client}`, 'pdf'), quotePdf(q), 'application/pdf'); if (m) toast(m); } catch { toast("The PDF couldn't be made. Check the text fields for unusual characters."); } };
  return <Dialog wide title="Customer quote" onClose={onClose} actions={<>
    {save && <button className="btn dark" id="save-pdf" onClick={pdf} disabled={!r.price}>Save PDF</button>}
    {canPrint && <button className="btn" id="print" onClick={() => window.print()} disabled={!r.price}>Print</button>}
    {!canPrint && <span className="hint">{save ? 'To print, save the PDF and print it from your phone or computer.' : "This view can't save files. Open the page in your own browser to save the PDF."}</span>}
  </>}>
    <div className="qv">
      <div>
        <div className="todo-box"><p className={ready.ready ? 'good' : ''} role="status"><b>{ready.ready ? 'Ready to send' : `This is a draft until ${plural(ready.left, 'more thing')} ${ready.left === 1 ? 'is' : 'are'} done.`}</b></p><Checklist ready={ready} pre="q-" /></div>
        {hasUnsupported(q) && <p className="alert">Some characters can't be drawn in the PDF and will show as “?”.{canPrint && ' Print keeps them.'}</p>}
        <h3>Your company</h3><p className="hint">Saved in this browser and used on every quote.</p>
        <div className="grid"><Field label="Company name" {...co('name')} cls="full" /><Field label="Contact person" {...co('contact')} /><Field label="Phone" {...co('phone')} /><Field label="Email" {...co('email')} /><Field label="License number" {...co('license')} /><Field label="Address" {...co('address')} cls="full" /></div>
        <h3>On this quote</h3>
        <div className="grid">
          <Field f="clientContact" label="Client phone or email" text v={e.quote.clientContact} on={clientContact => qt({ clientContact })} />
          <Field f="validUntil" label="Valid until" type="date" v={e.quote.validUntil} on={validUntil => qt({ validUntil })} />
          <Field f="exclusions" label="Not included" area v={e.quote.exclusions} on={exclusions => qt({ exclusions })} cls="full" />
          <Field f="terms" label="Terms" area v={e.quote.terms} on={terms => qt({ terms })} cls="full" />
        </div>
      </div>
      <QuoteDoc q={q} />
    </div>
  </Dialog>;
}

export interface LibActions { open: (id: string) => void; rename: (id: string, name: string) => void; duplicate: (id: string) => void; remove: (id: string) => void; importAll: (es: Estimate[], c: Company | null) => void; sample: () => void }
export function LibraryDialog({ lib, currentId, act, onClose, toast }: { lib: Library; currentId: string; act: LibActions; onClose: () => void; toast: (m: string) => void }) {
  const [row, setRow] = useState<{ id: string; mode: 'rename' | 'delete' } | null>(null);
  const [name, setName] = useState(''), [q, setQ] = useState(''), [text, setText] = useState(''), [err, setErr] = useState('');
  const [save, setSave] = useState(true);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { canSaveFiles.then(setSave); }, []);
  const all = lib.list(), list = all.filter(e => `${e.job.name} ${e.job.client} ${e.job.number}`.toLowerCase().includes(q.toLowerCase()));
  const load = (t: string) => { const x = parseBackup(t); if (!x.ok) { setErr(x.error); return; } setErr(''); setText(''); act.importAll(x.estimates, x.company); };
  const json = () => exportJson(lib.list(), lib.company);
  return <Dialog title="Your estimates" onClose={onClose}>
    <p className="hint">Estimates are stored in this browser on this device only. Clearing site data removes them, and other phones or computers won't see them. Save a backup to keep or move them.</p>
    {all.length > 4 && <Field f="search" label="Search" text v={q} on={setQ} />}
    <ul className="lib">{list.map(e => {
      const r = evaluate(e), nm = e.job.name || 'Untitled estimate';
      return <li key={e.id}>
        <div className="lib-t"><b>{nm}</b>{e.id === currentId && <span className="tag">Open now</span>}{e.isSample && <span className="tag">Sample</span>}
          <small>{[e.job.client, e.job.number, money(r.price), new Date(e.updatedAt).toLocaleDateString()].filter(Boolean).join(', ')}</small></div>
        {row?.id === e.id && row.mode === 'rename' ? <form onSubmit={ev => { ev.preventDefault(); act.rename(e.id, name); setRow(null); }}><Field f="rename" label="New name" text v={name} on={setName} /><div className="acts"><button className="btn dark" id="rename-ok">Rename</button><button type="button" className="btn" id="rename-no" onClick={() => setRow(null)}>Cancel</button></div></form>
          : row?.id === e.id ? <div className="alert"><p>Delete “{nm}”? It will be removed from this browser.</p><div className="acts"><button className="btn dark" id="delete-ok" onClick={() => { act.remove(e.id); setRow(null); }}>Delete estimate</button><button className="btn" id="delete-no" onClick={() => setRow(null)}>Keep it</button></div></div>
            : <div className="acts">
              {e.id !== currentId && <button className="btn small" id={`open-${e.id}`} onClick={() => act.open(e.id)}>Open</button>}
              <button className="btn small" id={`rename-${e.id}`} onClick={() => { setName(e.job.name); setRow({ id: e.id, mode: 'rename' }); }}>Rename</button>
              <button className="btn small" id={`dup-${e.id}`} onClick={() => act.duplicate(e.id)}>Duplicate</button>
              <button className="btn small" id={`del-${e.id}`} onClick={() => setRow({ id: e.id, mode: 'delete' })}>Delete</button>
            </div>}
      </li>;
    })}{!list.length && <li>{all.length ? 'Nothing matches that search.' : 'No saved estimates yet. Edit the one on screen and it will be saved here.'}</li>}</ul>
    <h3>Backup</h3>
    <div className="acts">
      {save && <button className="btn" id="export" disabled={!all.length} onClick={async () => { const m = await saveFile(fileName(`crewquote-backup-${new Date().toLocaleDateString('en-CA')}`, 'json'), json(), 'application/json'); if (m) toast(m); }}>Save backup file</button>}
      <button className="btn" id="copy-backup" disabled={!all.length} onClick={() => navigator.clipboard.writeText(json()).then(() => toast('Backup text copied.'), () => toast("Copying isn't allowed here."))}>Copy backup text</button>
      <button className="btn" id="import" onClick={() => file.current?.click()}>Import a file</button>
      <button className="btn" id="load-sample" onClick={act.sample}>Open the sample job</button>
    </div>
    <input ref={file} type="file" id="import-file" accept=".json,application/json" hidden onChange={async ev => { const f = ev.target.files?.[0]; ev.target.value = ''; if (f) load(await f.text().catch(() => '')); }} />
    <details><summary>Paste backup text instead</summary><Field f="paste" label="Backup text" area v={text} on={setText} /><button className="btn" id="import-text" disabled={!text.trim()} onClick={() => load(text)}>Import text</button></details>
    {err && <p className="alert" role="alert">Nothing was imported. {err}</p>}
  </Dialog>;
}
