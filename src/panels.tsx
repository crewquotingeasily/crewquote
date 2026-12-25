import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Company, Estimate } from './model';
import { D, evaluate, fmtHours, money, percent, plural, type Num, type Result } from './engine';
import { mathSteps, summary } from './explain';
import type { Readiness } from './readiness';
import { exportJson, parseBackup, type Library } from './storage';
import { customerQuote, type CustomerQuote } from './customer';
import { hasUnsupported, quotePdf } from './pdf';
import { checkKey } from './api';
import { checkGemini } from './gemini';
import type { Ai } from './keys';
import { askAi, askSearch, canConnect, canPrint, canSaveFiles, connect, connected, disconnect, drafter, fileName, framed, saveFile } from './platform';
import { STARTERS, applyDraft, describeError, describePrompt, readDraft } from './describe';
import { Picker } from './picker';
import { DAY, MAX_ITEMS, applyRates, change, extractJson, isStale, pickItems, rateItems, ratesPrompt, readRates } from './rates';
import { Check, Dialog, Field, Goto, Switch } from './ui';
import type { Edit } from './sections';

const ceilingText = (r: Result) => r.ceiling?.ok ? `${money(r.ceiling.rate, true)}/hour` : r.ceiling ? (r.ceiling.reason === 'none' ? 'No paid hours to solve' : 'Not possible') : '—';
const who = (e: Estimate, r: Result) => e.payMode === 'single' ? 'base pay per worker' : `base pay, ${r.solve?.name ?? 'role'}, others fixed`;

export type StartNew = (f: (blank: Estimate) => Estimate, stay?: boolean) => void;
/** Plain words in; tasks, worker-hours, a crew and materials out. Mounted per estimate, so leaving one cancels its request. */
export function Describe({ e, r, edit, startNew, past, ready, live }: { e: Estimate; r: Result; edit: Edit; startNew: StartNew; past: () => Estimate[]; ready: boolean; live: () => Estimate }) {
  const [text, setText] = useState(e.isSample ? '' : e.brief), [area, setArea] = useState(e.job.area), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const [can, setCan] = useState(framed || connected('gemini')), [search, setSearch] = useState(framed || connected('claude')), [joined, setJoined] = useState(false), [ask, setAsk] = useState<string[] | null>(null);
  const ctl = useRef<AbortController | null>(null), box = useRef<HTMLTextAreaElement>(null), go = useContext(Goto);
  const [noAi, setNoAi] = useState(!can || (!e.isSample && e.tasks.some(t => t.job)));
  useEffect(() => { askAi().then(s => { setCan(!!s); if (!s) setNoAi(true); }); return () => ctl.current?.abort(); }, []);
  const type = (v: string) => { setText(v); if (!e.isSample) edit(x => ({ ...x, brief: v })); };
  const place = (v: string) => { setArea(v); if (!e.isSample) edit(x => ({ ...x, job: { ...x.job, area: v } })); };
  const run = async () => {
    const c = new AbortController(); ctl.current = c;
    setBusy(true); setErr(''); setAsk(null);
    try {
      const s = await askAi();
      if (!s) { setCan(false); return; }
      const d = readDraft(await s.json(describePrompt(text, e.isSample ? '8' : e.job.hoursPerDay), { signal: c.signal }));
      if (c.signal.aborted) return;
      if (!d) { setErr(describeError('invalid_json', false)); return; }
      if (!d.tasks.length) { setAsk(d.questions); setErr("There isn't enough here to work out hours yet. Add what you know and try again."); return; }
      if (e.isSample) startNew(b => ({ ...applyDraft({ ...b, job: { ...b.job, area } }, d, text), briefAt: Date.now() }));
      else { if (!area.trim()) setArea(d.area); edit(x => ({ ...applyDraft(x, d, text), briefAt: Date.now() }), 'Tasks and materials updated from your description.'); }
    } catch (x) {
      const f = x as { code?: string; reason?: string; detail?: string; ai?: string };
      if (f?.code !== 'cancelled') { setErr(describeError(f?.code, f?.reason === 'usage_limit', f?.detail, f?.ai)); setNoAi(true); }
    } finally { if (ctl.current === c) setBusy(false); }
  };
  const lines = (s: string) => s.split('\n').filter(Boolean);
  const done = !e.isSample && e.briefDeadline !== '' && (e.briefAt > 0 || !e.tasks.some(t => t.job)) && e.tasks.some(t => !t.job && t.desc.trim()) && e.workMode === 'detailed' && !!r.H;
  const questions = ask ?? (done ? lines(e.briefQuestions) : []), others = r.options.filter(o => !o.current && o.days && !o.note);
  // Focus during the tap itself (phones only open the keyboard then); place the cursor once the new text is in.
  const cursor = useRef<number | null>(null);
  useLayoutEffect(() => { if (cursor.current !== null) box.current?.setSelectionRange(cursor.current, cursor.current); cursor.current = null; }, [text]);
  const put = (v: string, at = v.length) => { cursor.current = at; box.current?.focus(); type(v); };
  const answer = (q: string) => put(`${text.trim()}\n${q} `);
  const away = canConnect ? <><p>Say what the job is, and get the tasks, hours, crew and materials. Or pick the jobs yourself below, with no AI.</p><Connect ai="gemini" onDone={() => setCan(true)} /></> : <p className="hint">Open CrewQuote in Claude to describe a job in your own words, get the hours and crew worked out, and look up current rates. Here, pick the jobs below.</p>;
  return <section className="describe" aria-labelledby="describe-h">
    <h2 id="describe-h">Describe the job</h2>
    {can && <>
      {!text.trim() && <div className="acts">{STARTERS.map(([l, s], i) => <button key={l} className="btn small" id={`starter-${i}`} onClick={() => put(s, s.indexOf('\n'))}>{l}</button>)}</div>}
      <textarea id="f-brief" ref={box} rows={text.includes('\n') ? 6 : 3} aria-labelledby="describe-h" value={text} disabled={busy} onChange={x => type(x.target.value)}
        placeholder="Tear off one layer and reshingle a 2,400 sq ft roof, 6/12 pitch, two stories. Needs to be done in 4 days." />
      <Field f="area" label="City and state, for local rates" text v={area} on={place} ph="City, state or ZIP" cls="area" />
      <div className="acts">
        <button className="btn go" id="describe-go" disabled={busy || text.trim().length < 8} onClick={run}>{busy ? 'Working it out…' : done ? 'Work it out again' : 'Work out crew and hours'}</button>
        {busy && <button className="btn" id="describe-stop" onClick={() => { ctl.current?.abort(); setBusy(false); }}>Stop</button>}
        <p className="hint" role="status">{busy ? 'Breaking the job into tasks. This can take a minute.' : `Sizes, condition and deadline help most. This text goes to ${drafter}, so leave out customer names${e.isSample ? '. It opens a new estimate.' : '.'}`}</p>
      </div>
    </>}
    {!can && away}
    {err && <p className="alert" role="alert">{err}</p>}
    <details className="no-ai" id="no-ai" open={noAi} onToggle={x => setNoAi(x.currentTarget.open)}><summary>Pick the jobs yourself (no AI, no limit)</summary><Picker e={e} r={r} edit={edit} startNew={startNew} past={past} busy={busy} /></details>
    {done && !busy && <div className="found">
      <p className="big">About {fmtHours(r.H!.toDecimalPlaces(r.H!.lt(20) ? 1 : 0))} worker-hours{r.workers && r.days ? `: ${plural(r.workers, 'worker')} for ${plural(r.days, 'day')}` : ''}</p>
      {others.length > 0 && <p>{others.map(o => `${plural(o.workers, 'worker')}: ${plural(o.days!, 'day')}`).join('. ')}.</p>}
      {e.briefWait && <p>Allow about {plural(Number(e.briefWait), 'more day')} for curing or drying. Those days aren't in the count above.</p>}
      {e.briefDeadline === 'assumed' && <p>You didn't give a deadline, so this plans around {plural(r.daysAvailable ?? 0, 'day')} with a common crew size. Change the working days to fit yours.</p>}
      <ul className="tasks">{r.tasks.map(t => <li key={t.id}><span>{t.desc}{t.trade && ` (${t.trade})`}</span><b>{fmtHours(t.hours.toDecimalPlaces(1))} h</b></li>)}</ul>
      {e.briefNotes && <details open><summary>What was assumed</summary><ul className="dots">{lines(e.briefNotes).map((n, i) => <li key={i}>{n}</li>)}</ul></details>}
      <p className="hint">These are AI estimates, not your crew's records. <button className="link" id="check-tasks" onClick={() => go('productivity')}>Check the tasks and pace</button></p>
    </div>}
    {questions.length > 0 && !busy && <div className="found"><p><b>Answering these would sharpen it</b></p>{questions.map((q, i) => can ? <button key={i} className="btn small ask" id={`ask-${i}`} onClick={() => answer(q)}>{q}</button> : <p key={i}>{q}</p>)}</div>}
    {(can || search) && !e.isSample && <Rates key={String(search)} search={search} joined={joined} onSearch={() => { setJoined(true); setSearch(true); }} e={e} edit={edit} ready={ready} live={live} hold={busy} />}
    {canConnect && (can || search) && <p className="hint">{([['gemini', 'Gemini'], ['claude', 'Claude']] as [Ai, string][]).filter(([a]) => connected(a)).map(([a, n]) => <span key={a}>{n} is connected with your own key. <button className="link" id={`disconnect-${a}`} onClick={() => { disconnect(a); if (a === 'claude') setSearch(false); else { ctl.current?.abort(); setCan(false); setAsk(null); setErr(''); } }}>Remove it from this browser</button> </span>)}</p>}
  </section>;
}

const HOW = {
  gemini: { name: 'Gemini', open: 'Connect Gemini to use this (free)', ph: 'Paste your key', check: checkGemini,
    steps: <><li><a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer noopener">Open Google AI Studio</a> and sign in with a Google account.</li><li>Create an API key. Stay on the free plan: with billing turned on, Google can charge you.</li><li>Copy the key and paste it here.</li></>,
    note: "It's free, with a daily limit set by Google. On the free plan Google may use what you type to improve its products, so leave out customer names and addresses. The key stays in this browser and goes only to Google. Don't connect on a shared computer." },
  claude: { name: 'Claude', open: 'Connect Claude for current rates (paid)', ph: 'sk-ant-…', check: checkKey,
    steps: <><li><a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer noopener">Open the Claude Console</a>, sign in and add a few dollars of credit.</li><li>Set a monthly spend limit there, so you decide the most it can use.</li><li>Create a key, copy it and paste it here.</li></>,
    note: "Each rate search is charged to your Claude account, including the automatic updates. This is separate from a Claude app subscription. The key stays in this browser and goes only to Claude. Don't connect on a shared computer." },
};
/** Website only: the visitor's own key, checked with a free request before it is kept. */
function Connect({ ai, onDone }: { ai: Ai; onDone: () => void }) {
  const how = HOW[ai], [key, setKey] = useState(''), [remember, setRemember] = useState(true), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const go = async () => {
    const k = key.trim(); setBusy(true); setErr('');
    const bad = await how.check(k);
    setBusy(false);
    if (bad) { setErr(describeError(bad.code, false, bad.detail, how.name)); return; }
    connect(ai, k, remember); setKey(''); onDone();
  };
  return <details className="connect-wrap" id={`with-${ai}`}><summary>{how.open}</summary><form className="found connect" onSubmit={x => { x.preventDefault(); if (key.trim() && !busy) void go(); }}>
    <ol className="dots steps">{how.steps}</ol>
    <label htmlFor={`f-${ai}key`}>{how.name} API key</label>
    <div className="box key"><input id={`f-${ai}key`} type="password" autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder={how.ph} value={key} disabled={busy} onChange={x => setKey(x.target.value)} /></div>
    <Check id={`remember-${ai}`} label="Remember it in this browser" v={remember} on={setRemember} />
    <div className="acts"><button className="btn go" id={`connect-${ai}`} type="submit" disabled={busy || !key.trim()}>{busy ? 'Checking the key…' : 'Connect'}</button></div>
    {err && <p className="alert" role="alert">{err}</p>}
    <p className="hint">{how.note}</p>
  </form></details>;
}

/** Looks up current rates: right after a job is described, when an estimate with old rates is opened, or on request. */
function Rates({ search, joined, onSearch, e, edit, ready, live, hold }: { search: boolean; joined: boolean; onSearch: () => void; e: Estimate; edit: Edit; ready: boolean; live: () => Estimate; hold: boolean }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [done, setDone] = useState<Omit<ReturnType<typeof applyRates>, 'est'> | null>(null);
  const ctl = useRef<AbortController | null>(null), go = useContext(Goto);
  const items = rateItems(e), checked = items.filter(i => i.at), old = checked.length ? Math.min(...checked.map(i => i.at)) : 0, area = e.job.area.trim();
  const run = async () => {
    const c = new AbortController(); ctl.current?.abort(); ctl.current = c;
    const now = live(), list = pickItems(rateItems(now)); // what is on screen at this moment
    setBusy(true); setErr(''); setDone(null);
    try {
      const s = await askSearch();
      if (!s || !(await s.limits().catch(() => null))?.webSearch) { setErr("Web search isn't available in this view, so rates can't be looked up here."); return; }
      const res = await s(ratesPrompt(list, now.job.area, new Date().toLocaleDateString('en-CA')), { signal: c.signal, webSearch: true });
      if (c.signal.aborted) return;
      const found = readRates(extractJson(res.text), list, res.sources ?? []);
      if (!found.size) { setErr('No usable rates came back. Nothing was changed. Try again, or make the item names more specific.'); return; }
      const at = Date.now(), out = applyRates(live(), list, found, at);
      edit(x => applyRates(x, list, found, at).est, out.changes.length ? 'Rates updated.' : undefined);
      setDone(out);
    } catch (x) {
      const f = x as { code?: string; reason?: string; detail?: string; ai?: string };
      if (f?.code !== 'cancelled') setErr(`${f?.code === 'web_search_unavailable' ? "Web search isn't available in this view." : describeError(f?.code, f?.reason === 'usage_limit', f?.detail)} No rates were changed.`);
    } finally { if (ctl.current === c) setBusy(false); }
  };
  // Automatic runs: once per description, and once when an estimate with day-old rates is opened. Never on a timer,
  // and never on an estimate that is ready to send, so a price already given to a customer doesn't move.
  // Connecting a paid key doesn't start a search by itself either (`joined`).
  const seen = useRef<number | null>(joined ? e.briefAt : null);
  useEffect(() => {
    const first = seen.current === null, fresh = e.briefAt > 0 && Date.now() - e.briefAt < 15_000 && e.briefAt !== seen.current;
    seen.current = e.briefAt;
    if (search && area && e.keepRates && !ready && (fresh || (first && isStale(items, Date.now())))) void run();
  }, [e.briefAt]);
  useEffect(() => () => ctl.current?.abort(), []);
  const days = old ? Math.floor((Date.now() - old) / DAY) : 0;
  if (!search) return <div className="found rates">
    <h3>Current rates</h3>
    <p>Type your own wage and prices below. Looking them up needs a web search, which Gemini's free plan doesn't include.</p>
    <Connect ai="claude" onDone={onSearch} />
  </div>;
  return <div className="found rates">
    <h3>Current rates</h3>
    <p role="status">{busy ? `Searching the web for ${plural(Math.min(items.length, MAX_ITEMS), 'rate')} near ${area}. This can take a couple of minutes.`
      : !area ? 'Add the city and state above to look up local wages and material prices.'
        : !old ? 'Not looked up yet.' : `Oldest rate checked ${days === 0 ? 'today' : `${plural(days, 'day')} ago`}, for ${area}.${ready && days > 0 ? ' This estimate is ready to send, so its rates stay put until you update them.' : ''}`}</p>
    {err && <p className="alert" role="alert">{err}</p>}
    {done && !busy && <>
      {done.changes.length > 0 ? <ul className="tasks">{done.changes.map((c, i) => { const p = change(c); return <li key={i}><span>{c.name}</span><b>{c.from ? `${money(D(c.from), true)} to ` : ''}{money(D(c.to), true)} per {c.unit}{p && !p.isZero() ? `, ${p.gt(0) ? 'up' : 'down'} ${percent(p.abs())}` : ''}</b></li>; })}</ul> : <p>No price needed changing.</p>}
      {done.held > 0 && <p>{plural(done.held, 'price was', 'prices were')} left alone, because you typed it, the source wasn't confirmed or the jump looked too big. The going rate is shown beside each one. <button className="link" id="see-rates" onClick={() => go(e.costMode === 'detailed' ? 'contingency' : 'wage')}>See them</button></p>}
      {done.missing.length > 0 && <p>Nothing found for: {done.missing.join(', ')}.</p>}
    </>}
    <div className="acts">
      <button className="btn" id="rates-go" disabled={busy || hold || !area || !items.length} onClick={run}>{busy ? 'Searching…' : 'Update rates now'}</button>
      {busy && <button className="btn" id="rates-stop" onClick={() => { ctl.current?.abort(); setBusy(false); }}>Stop</button>}
    </div>
    <Check id="keepRates" label="Update looked-up rates when I open this estimate" v={e.keepRates} on={keepRates => edit(x => ({ ...x, keepRates }))} />
    <p className="hint">These are published prices and averages, not a quote from your supplier. Prices you type yourself are never changed.{items.length > MAX_ITEMS && ` ${MAX_ITEMS} are checked at a time, oldest first.`}</p>
  </div>;
}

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
function Checklist({ ready }: { ready: Readiness }) {
  const go = useContext(Goto);
  return <div className="checks"><h3>Before you send it</h3>
    {ready.fixes.length > 0 && <ul>{ready.fixes.map((f, i) => <li key={f.field + i}><button className="link" id={`fix-${i}`} onClick={() => go(f.field)}>{f.msg}</button></li>)}</ul>}
    {ready.confirms.map(c => <Check key={c.key} id={`confirm-${c.key}`} label={c.label} v={c.done} on={v => ConfirmCtx.set(c.key, v ? c.print : null)} />)}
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
        {!ready.ready && <p className="alert">Marked as a draft: {plural(ready.left, 'thing')} still to check. Close this to see the list.</p>}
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
