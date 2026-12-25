import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import './style.css';
import { blankEstimate, localDate, sampleEstimate, uid, type Company, type Estimate } from './model';
import { evaluate, fmtHours, money, plural, type Issue, type Section } from './engine';
import { Library, browserStore, cleanEstimate, forgetOldKeys, type SaveResult } from './storage';
import { readiness } from './readiness';
import { customerQuote } from './customer';
import { Goto, Issues } from './ui';
import { CostSection, JobSection, PaySection, SectionBox, WorkSection, type Edit } from './sections';
import { Picker } from './picker';
import { picked } from './picks';
import { Board, Compare, ConfirmCtx, LibraryDialog, MathDialog, QuoteDialog, QuoteDoc, Summary, type Actions, type LibActions } from './panels';

type View = null | 'library' | 'math' | 'quote';
interface Toast { msg: string; undo?: () => void }
interface Boot { est: Estimate; view: View }
/** Estimates that use something only the detailed part shows open with it unfolded. */
const detailed = (e: Estimate) => e.isSample || e.payMode === 'mixed' || e.priceMode === 'budget' || !!e.baseline || (e.workMode === 'quick' && !!e.quickHours.trim());
/** The simple field for a detailed one, so "fix this" lands where people are already working. */
const SIMPLE: Record<string, string> = { name: 'q-name', client: 'q-client', scope: 'q-scope', wage: 'q-wage', burden: 'q-burden', margin: 'q-margin', days: 'q-days', crew: 'q-crew', 'cost.other-costs.amount': 'q-other', quickHours: 'find-job' };
function simple(e: Estimate, field: string) {
  const t = /^(?:task\.(.+)\.(\w+)|mat\.m-(.+)\.price)$/.exec(field), i = t ? picked(e).findIndex(x => x.id === (t[1] ?? t[3])) : -1;
  return document.getElementById(`f-${t ? `p-${i}-${t[3] ? 'mat' : t[2]}` : SIMPLE[field]}`);
}

function App({ lib, boot }: { lib: Library; boot: Boot }) {
  const [est, setEst] = useState(boot.est);
  const [company, setCompanyState] = useState(lib.company);
  const [view, setView] = useState<View>(boot.view);
  const [toast, setToast] = useState<Toast | null>(null);
  const [saved, setSaved] = useState<SaveResult | 'pending' | null>(lib.get(boot.est.id) ? { ok: true, at: boot.est.updatedAt } : null);
  const [open, setOpen] = useState<Record<string, boolean>>(() => { const wide = window.innerWidth >= 900; return { job: true, work: wide, costs: wide, pay: wide }; });
  const [sheet, setSheet] = useState(false), [more, setMore] = useState(() => detailed(boot.est));
  const live = useRef({ est, view, dirty: false }); live.current.est = est; live.current.view = view;

  /* Saving: shortly after typing stops, and at once if the page is hidden or closed. */
  const flush = useCallback(() => {
    if (!live.current.dirty) return;
    live.current.dirty = false;
    const res = lib.save(live.current.est); lib.open(live.current.est.id); setSaved(res);
  }, [lib]);
  useEffect(() => { if (!live.current.dirty) return; setSaved('pending'); const t = setTimeout(flush, 400); return () => clearTimeout(t); }, [est, flush]);
  useEffect(() => {
    const hide = () => flush(); const vis = () => { if (document.hidden) flush(); };
    window.addEventListener('pagehide', hide); document.addEventListener('visibilitychange', vis);
    return () => { window.removeEventListener('pagehide', hide); document.removeEventListener('visibilitychange', vis); };
  }, [flush]);
  useEffect(() => { window.claude?.hot?.snapshot?.(() => ({ est: live.current.est, view: live.current.view })); }, []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 7000); return () => clearTimeout(t); }, [toast]);

  const edit: Edit = useCallback((f, undo) => {
    const before = live.current.est;
    live.current.dirty = true;
    setEst(x => ({ ...f(x), updatedAt: Date.now() }));
    if (undo) setToast({ msg: undo, undo: () => { live.current.dirty = true; setEst(x => x.id === before.id ? { ...before, updatedAt: Date.now() } : x); } });
  }, []);
  const show = (e: Estimate, save = true, stay = false) => { flush(); if (save) { setSaved(lib.save(e)); lib.open(e.id); } else setSaved(null); setEst(e); setMore(detailed(e)); setView(null); setSheet(false); setOpen(o => ({ ...o, job: true })); if (!stay) window.scrollTo(0, 0); };
  ConfirmCtx.set = (k, print) => edit(e => { const c = { ...e.confirmed }; if (print === null) delete c[k]; else c[k] = print; return { ...e, confirmed: c }; });

  const r = useMemo(() => evaluate(est), [est]);
  const ready = useMemo(() => readiness(est, r, company), [est, r, company]);
  const issueMap = useMemo(() => { const m = new Map<string, Issue>(); for (const i of [...ready.fixes].reverse()) m.set(i.field, i); return m; }, [ready]);
  const setCompany = (c: Company) => { setCompanyState(c); const x = lib.saveCompany(c); if (!x.ok) setToast({ msg: `Company details weren't saved. ${x.reason}` }); };

  const goto = useCallback((field: string) => {
    setSheet(false);
    setView(field.startsWith('company.') ? 'quote' : null);
    setTimeout(() => {
      const el = simple(live.current.est, field) ?? document.getElementById(`f-${field}`), sec = el?.closest<HTMLElement>('[data-sec]')?.dataset.sec;
      if (sec) setOpen(o => ({ ...o, [sec]: true }));
      for (let d = el?.closest('details'); d; d = d.parentElement?.closest('details')) d.open = true;
      setTimeout(() => { el?.scrollIntoView({ block: 'center' }); (el?.matches('fieldset') ? el.querySelector<HTMLElement>('input:checked') : el)?.focus({ preventScroll: true }); }, 30);
    }, 30);
  }, []);

  const newEstimate = () => show(blankEstimate(lib.nextNumber()));
  const act: Actions = {
    math: () => { setSheet(false); setView('math'); }, quote: () => { setSheet(false); setView('quote'); },
    compare: () => { setSheet(false); setMore(true); edit(e => ({ ...e, baseline: { ...e, baseline: null } }), 'Baseline saved. Now change anything.'); setTimeout(() => { const p = document.getElementById('compare-panel'); p?.scrollIntoView({ block: 'center' }); p?.focus({ preventScroll: true }); }, 60); },
    repriced: () => edit(e => ({ ...e, priceMode: 'price', customQuote: '' }), 'Now quoting the minimum for your target.'),
  };
  const libAct: LibActions = {
    open: id => { const e = lib.get(id); if (e) show(e); },
    rename: (id, name) => { if (id === est.id) { const e = { ...live.current.est, job: { ...live.current.est.job, name } }; live.current.dirty = false; setSaved(lib.save(e)); setEst(e); } else { const e = lib.get(id)!; const s = lib.save({ ...e, job: { ...e.job, name } }); setToast({ msg: s.ok ? 'Renamed.' : `Not saved. ${s.reason}` }); } },
    duplicate: id => { flush(); const e = structuredClone(id === est.id ? live.current.est : lib.get(id)!); show({ ...e, id: uid(), updatedAt: Date.now(), baseline: null, confirmed: {}, job: { ...e.job, name: `${e.job.name || 'Untitled estimate'} (copy)`, number: lib.nextNumber(), date: localDate() } }); setToast({ msg: 'Copy opened. The original is unchanged.' }); },
    remove: id => {
      const gone = id === est.id ? live.current.est : lib.get(id)!;
      if (id === est.id) live.current.dirty = false;
      const ok = lib.remove(id);
      if (id === est.id) { const next = lib.list()[0]; if (next) { setEst(next); lib.open(next.id); setSaved({ ok: true, at: next.updatedAt }); } else { setEst(blankEstimate(lib.nextNumber())); lib.open(null); setSaved(null); } }
      setToast(ok ? { msg: `Deleted “${gone.job.name || 'Untitled estimate'}”.`, undo: () => show(gone) } : { msg: "This browser wouldn't delete it." });
      setView('library');
    },
    importAll: (es, c) => {
      let failed = 0, first: Estimate | null = null;
      for (const x of es) { const e = lib.get(x.id) ? { ...x, id: uid() } : x; first ??= e; if (!lib.save(e).ok) failed++; }
      const took = !company.name.trim() && c?.name.trim(); if (took) setCompany(c!);
      if (first) show(first);
      setToast({ msg: failed ? `Imported, but ${plural(failed, 'estimate')} couldn't be saved in this browser.` : `Imported ${plural(es.length, 'estimate')}. Nothing you had was replaced.` });
    },
    sample: () => show(sampleEstimate(), false),
  };

  const secs: [Section, string, string, typeof JobSection][] = [
    ['job', 'Job', r.daysAvailable ? `${plural(r.daysAvailable, 'day')} available` : '', JobSection],
    ['work', 'Work and crew', r.H ? `${fmtHours(r.H)} worker-hours` : '', WorkSection],
    ['costs', 'Costs', r.nonlabor ? money(r.nonlabor.total) : '', CostSection],
    ['pay', 'Pay and pricing', r.labor ? `${money(r.labor)} labor` : '', PaySection],
  ];
  const status = saved === null ? 'Not saved yet. It saves when you change something.' : saved === 'pending' ? 'Saving…' : saved.ok ? `Saved in this browser at ${new Date(saved.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : '';
  const sum = <Summary e={est} r={r} ready={ready} act={act} />;

  return <Issues.Provider value={issueMap}><Goto.Provider value={goto}>
    <p className="internal">Internal worksheet. Not for the customer.</p>
    <header className="top"><div className="in">
      <h1>CrewQuote</h1>
      <div className="now"><b>{est.job.name || 'Untitled estimate'}</b><small role="status">{status}</small></div>
      <button className="btn ghost" id="open-library" onClick={() => { flush(); setView('library'); }}>Estimates</button>
      <button className="btn ghost" id="new-estimate" onClick={newEstimate}>New estimate</button>
    </div></header>
    <main className="in start">
        {saved && saved !== 'pending' && !saved.ok && <p className="alert" role="alert">Not saved. {saved.reason} Your work stays on screen until you close this page, so copy a backup from Estimates.</p>}
        {est.isSample && <p className="sample" id="f-sample" tabIndex={-1}><span><b>Sample job.</b> Every number here is an example, not a local rate or rule.</span><button className="btn small" id="make-mine" onClick={() => edit(e => ({ ...e, isSample: false }), 'This is now your estimate.')}>Make it mine</button></p>}
      <Picker key={est.id} e={est} r={r} edit={edit} past={() => lib.list()} startNew={(f, stay) => show(f(blankEstimate(lib.nextNumber())), true, stay)} quote={act.quote} />
    </main>
    <details className="more" id="more" open={more} onToggle={x => setMore(x.currentTarget.open)}>
    <summary><span className="in"><b>More detail</b> <span>Crew options, a price the customer already set, itemized costs, overtime and mixed pay. You don't need this for a normal quote.</span></span></summary>
    <div className="band"><div className="in"><Board e={est} r={r} edit={edit} /></div></div>
    <div className="in work">
      <div className="left">
        <Compare e={est} r={r} restore={() => edit(e => ({ ...e.baseline!, id: e.id, confirmed: e.confirmed, baseline: e.baseline }), 'Baseline restored.')} clear={() => edit(e => ({ ...e, baseline: null }), 'Comparison closed.')} />
        {secs.map(([id, title, total, Body]) => <SectionBox key={id} id={id} title={title} total={total} open={open[id]} toggle={() => setOpen(o => ({ ...o, [id]: !o[id] }))} issues={ready.fixes}><Body e={est} r={r} edit={edit} /></SectionBox>)}
      </div>
      <aside className="side" aria-label="Job summary"><h2>Job summary</h2>{sum}</aside>
    </div></details>
    <div className="dock">
      <button id="dock" aria-expanded={sheet} onClick={() => setSheet(true)}>
        <span><small>{est.priceMode === 'budget' ? 'Fixed price' : r.priceIsCustom ? 'Your quote' : 'Quote'}</small><b>{money(r.price)}</b></span>
        <span><small>Crew</small><b>{r.workers ?? '—'}</b></span><span><small>Days</small><b>{r.days ?? '—'}{r.onTime === false && ' late'}</b></span>
        <span><small>{r.profit?.lt(0) ? 'Loss' : 'Profit'}</small><b>{money(r.profit?.abs())}</b></span><i className="chev" aria-hidden="true" /><span className="sr">Open job summary</span>
      </button>
    </div>
    {sheet && <Sheet onClose={() => setSheet(false)}>{sum}</Sheet>}
    {view === 'math' && <MathDialog e={est} r={r} onClose={() => setView(null)} />}
    {view === 'quote' && <QuoteDialog e={est} r={r} ready={ready} company={company} setCompany={setCompany} edit={edit} onClose={() => setView(null)} toast={msg => setToast({ msg })} />}
    {view === 'library' && <LibraryDialog lib={lib} currentId={est.id} act={libAct} onClose={() => setView(null)} toast={msg => setToast({ msg })} />}
    {view === 'quote' && createPortal(<div id="print-doc"><QuoteDoc q={customerQuote(est, r, company, ready.ready)} /></div>, document.body)}
    {toast && <ToastBar key={toast.msg + view + sheet} t={toast} done={() => setToast(null)} />}
  </Goto.Provider></Issues.Provider>;
}

function Sheet({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return <dialog ref={ref} className="sheet" aria-label="Job summary" onCancel={e => { e.preventDefault(); onClose(); }} onClick={e => { if (e.target === ref.current) onClose(); }}>
    <div className="dlg"><header><h2>Job summary</h2><button className="btn" id="sheet-close" onClick={onClose}>Close</button></header><div className="dlg-body side">{children}</div></div>
  </dialog>;
}

/** A popover sits above any open dialog, so Undo is always reachable. */
function ToastBar({ t, done }: { t: Toast; done: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [host, setHost] = useState<Element | null>(null);
  useEffect(() => { setHost(document.querySelector('dialog[open]') ?? document.body); }, []);
  useEffect(() => { try { ref.current?.showPopover?.(); } catch { /* older browser: shown in place */ } }, [host]);
  return host && createPortal(<div ref={ref} {...{ popover: 'manual' }} className="toast" role="status"><span>{t.msg}</span>{t.undo && <button id="undo" onClick={() => { t.undo!(); done(); }}>Undo</button>}</div>, host);
}

const root = createRoot(document.getElementById('root')!);
function start(data: unknown) {
  forgetOldKeys();
  const lib = new Library(browserStore());
  let est: Estimate | null = null, view: View = null;
  try { const d = data as { est?: unknown; view?: View } | null; if (d?.est) { est = cleanEstimate(d.est); view = d.view ?? null; } } catch { /* fall back to what was saved */ }
  est ??= lib.get(lib.currentId) ?? lib.list()[0] ?? blankEstimate(lib.nextNumber());
  root.render(<App lib={lib} boot={{ est, view }} />);
}
const hot = window.claude?.hot;
if (hot?.ready) hot.ready(start); else start(hot?.data);
