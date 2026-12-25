// Saving in this browser, plus JSON backup. A working copy is kept in memory so a blocked
// or full browser store never loses the open session.
import { blankEstimate, newCost, newMaterial, newRole, newTask, uid, type Company, type Estimate } from './model';

const EST = 'crewquote:est:', CURRENT = 'crewquote:current', COMPANY = 'crewquote:company';
export const blankCompany = (): Company => ({ name: '', contact: '', address: '', phone: '', email: '', license: '' });

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;
export type SaveResult = { ok: true; at: number } | { ok: false; reason: string };

export class Library {
  private mem = new Map<string, Estimate>();
  company = blankCompany();
  currentId: string | null = null;
  constructor(private store: Store | null) {
    try {
      if (!store) return;
      for (let i = 0; i < store.length; i++) {
        const k = store.key(i);
        if (!k?.startsWith(EST)) continue;
        try { const e = cleanEstimate(JSON.parse(store.getItem(k)!)); this.mem.set(e.id, e); } catch { /* unreadable entry is left untouched */ }
      }
      this.currentId = store.getItem(CURRENT);
      const c = store.getItem(COMPANY);
      if (c) this.company = cleanCompany(JSON.parse(c));
    } catch { this.store = null; }
  }
  list() { return [...this.mem.values()].sort((a, b) => b.updatedAt - a.updatedAt); }
  get(id: string | null) { return id ? this.mem.get(id) ?? null : null; }
  private write(k: string, v: string): SaveResult {
    if (!this.store) return { ok: false, reason: 'This browser is blocking saved data.' };
    try {
      this.store.setItem(k, v);
      if (this.store.getItem(k) !== v) throw new Error('mismatch');
      return { ok: true, at: Date.now() };
    } catch (e) {
      const full = e instanceof Error && /quota/i.test(e.name + e.message);
      return { ok: false, reason: full ? "This browser's storage is full." : 'This browser refused to save.' };
    }
  }
  save(e: Estimate): SaveResult { this.mem.set(e.id, e); return this.write(EST + e.id, JSON.stringify(e)); }
  open(id: string | null) { this.currentId = id; if (id) this.write(CURRENT, id); }
  remove(id: string): boolean {
    this.mem.delete(id);
    try { this.store?.removeItem(EST + id); return true; } catch { return false; }
  }
  saveCompany(c: Company): SaveResult { this.company = c; return this.write(COMPANY, JSON.stringify(c)); }
  nextNumber(now = new Date()): string {
    const y = now.getFullYear();
    const used = this.list().map(e => new RegExp(`^${y}-(\\d+)$`).exec(e.job.number)?.[1]).filter(Boolean).map(Number);
    return `${y}-${String(Math.max(0, ...used) + 1).padStart(3, '0')}`;
  }
}
/** Older versions let people save AI keys here. Nothing uses them now, so they don't stay behind. */
export function forgetOldKeys() {
  for (const s of ['localStorage', 'sessionStorage'] as const) for (const k of ['crewquote:geminikey', 'crewquote:apikey']) try { window[s].removeItem(k); } catch { /* storage is off */ }
}
export function browserStore(): Store | null { try { return window.localStorage; } catch { return null; } }

/* ---------- backup ---------- */

export const exportJson = (estimates: Estimate[], company: Company) =>
  JSON.stringify({ app: 'crewquote', version: 1, exportedAt: new Date().toISOString(), company, estimates }, null, 2);

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
class ImportError extends Error {}
const fail = (m: string): never => { throw new ImportError(m); };

/** Copies only the fields in the template, checking each one's type. Anything else is dropped. */
function shape<T extends object>(tpl: T, x: unknown, at: string): T {
  if (!isObj(x)) return fail(`${at} is missing or not an object.`);
  const out: Record<string, unknown> = {};
  for (const [k, d] of Object.entries(tpl)) {
    const v = Object.hasOwn(x, k) ? x[k] : undefined;
    if (v === undefined) { out[k] = d; continue; }
    if (typeof v !== typeof d) fail(`${at}.${k} should be a ${typeof d}.`);
    if (typeof v === 'string' && v.length > 20000) fail(`${at}.${k} is too long.`);
    if (typeof v === 'number' && !Number.isFinite(v)) fail(`${at}.${k} is not a valid number.`);
    out[k] = v;
  }
  return out as T;
}
const oneOf = (v: string, allowed: string[], at: string) => { if (!allowed.includes(v)) fail(`${at} has an unknown value.`); };

export const cleanCompany = (x: unknown): Company => shape(blankCompany(), x, 'company');

export function cleanEstimate(x: unknown, at = 'estimate', nested = false): Estimate {
  if (!isObj(x)) return fail(`${at} is not an object.`);
  if (x.schema !== 1) fail(`${at} was made by a version this app doesn't recognise.`);
  const b = blankEstimate();
  const flat = Object.fromEntries(Object.entries(b).filter(([, v]) => typeof v !== 'object')) as Partial<Estimate>;
  const rows = <T extends { id: string }>(k: 'tasks' | 'materials' | 'costs' | 'roles', tpl: () => T): T[] => {
    const v = x[k];
    if (!Array.isArray(v)) return fail(`${at}.${k} should be a list.`);
    if (v.length > 2000) fail(`${at}.${k} has too many rows.`);
    const seen = new Set<string>();
    return v.map((row, i) => {
      const r = shape(tpl(), row, `${at}.${k}[${i}]`);
      if (!r.id || seen.has(r.id)) r.id = uid();
      seen.add(r.id);
      return r;
    });
  };
  const e = {
    ...b, ...shape(flat as Estimate, x, at),
    job: shape(b.job, x.job, `${at}.job`), single: shape(b.single, x.single, `${at}.single`), quote: shape(b.quote, x.quote, `${at}.quote`),
    tasks: rows('tasks', newTask), materials: rows('materials', newMaterial), costs: rows('costs', newCost), roles: rows('roles', newRole),
    confirmed: isObj(x.confirmed) ? Object.fromEntries(Object.entries(x.confirmed).filter((p): p is [string, string] => typeof p[1] === 'string')) : {},
    baseline: !nested && x.baseline ? cleanEstimate(x.baseline, `${at}.baseline`, true) : null,
  } as Estimate;
  oneOf(e.workMode, ['quick', 'detailed'], `${at}.workMode`); oneOf(e.costMode, ['quick', 'detailed'], `${at}.costMode`);
  oneOf(e.payMode, ['single', 'mixed'], `${at}.payMode`); oneOf(e.priceMode, ['price', 'budget'], `${at}.priceMode`);
  oneOf(e.briefDeadline, ['', 'stated', 'kept', 'assumed'], `${at}.briefDeadline`); oneOf(e.sequence, ['any', 'sequential'], `${at}.sequence`); oneOf(e.contingencyMode, ['flat', 'percent'], `${at}.contingencyMode`);
  oneOf(e.single.payBasis, ['actual', 'full'], `${at}.single.payBasis`);
  e.tasks.forEach((t, i) => oneOf(t.method, ['rate', 'full', 'adjusted'], `${at}.tasks[${i}].method`));
  e.costs.forEach((c, i) => {
    oneOf(c.basis, ['flat', 'daily'], `${at}.costs[${i}].basis`);
    oneOf(c.kind, ['equipment', 'rental', 'subcontractor', 'hauling', 'permit', 'other', 'overhead'], `${at}.costs[${i}].kind`);
  });
  if (!e.id) e.id = uid();
  // Older versions had a written job description. Keep those words in the private notes.
  const old = ([['Job description', x.brief], ['Assumed', x.briefNotes]] as [string, unknown][]).filter((p): p is [string, string] => typeof p[1] === 'string' && !!p[1].trim());
  if (old.length) e.job.notes = [e.job.notes, ...old.map(([k, v]) => `${k}: ${v.trim()}`)].filter(s => s.trim()).join('\n\n').slice(0, 20000);
  return e;
}

/** Reads a backup. Nothing is saved unless every estimate in it checks out. */
export function parseBackup(text: string): { ok: true; estimates: Estimate[]; company: Company | null } | { ok: false; error: string } {
  try {
    if (text.length > 20_000_000) fail('That file is too large to be a CrewQuote backup.');
    let x: unknown;
    try { x = JSON.parse(text); } catch { return fail("That isn't valid JSON."); }
    if (!isObj(x) || x.app !== 'crewquote') return fail("That file isn't a CrewQuote backup.");
    if (x.version !== 1) fail("That backup is from a version this app doesn't recognise.");
    if (!Array.isArray(x.estimates) || !x.estimates.length) return fail('That backup has no estimates in it.');
    return { ok: true, estimates: x.estimates.map((e, i) => cleanEstimate(e, `Estimate ${i + 1}`)), company: x.company === undefined ? null : cleanCompany(x.company) };
  } catch (e) {
    return { ok: false, error: e instanceof ImportError ? e.message : "That file couldn't be read." };
  }
}
