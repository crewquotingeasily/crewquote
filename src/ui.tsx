import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import type { Issue } from './engine';

export const Issues = createContext<Map<string, Issue>>(new Map());

/** Opens whatever hides a field, scrolls to it and focuses it. */
export const Goto = createContext<(field: string) => void>(() => {});

interface FieldProps {
  f: string; label: string; v: string; on: (v: string) => void; pre?: string; post?: string; hint?: ReactNode; ph?: string;
  text?: boolean; area?: boolean; type?: string; list?: string; copy?: boolean; cls?: string;
  /** The field whose problem to show, when this is a second way to fill it in. */
  is?: string;
}
export function Field({ f, label, v, on, pre, post, hint, ph, text, area, type, list, copy, cls, is }: FieldProps) {
  const issue = useContext(Issues).get(is ?? f);
  const id = `f-${f}${copy ? '-copy' : ''}`;
  const bad = issue && issue.level !== 'missing' ? issue.msg : null;
  const props = {
    id, value: v, placeholder: ph, 'aria-invalid': bad ? true : undefined, 'aria-describedby': bad ? `${id}-e` : hint ? `${id}-h` : undefined,
    onChange: (e: { target: { value: string } }) => on(e.target.value),
  };
  return (
    <div className={`field ${cls ?? ''} ${bad ? 'bad' : issue ? 'need' : ''}`}>
      <label htmlFor={id}>{label}{issue?.level === 'missing' && <em> needed</em>}</label>
      {area ? <textarea rows={3} {...props} /> : (
        <div className="box">
          {pre && <span aria-hidden="true">{pre}</span>}
          <input {...props} type={type ?? 'text'} inputMode={text || type ? undefined : 'decimal'} autoComplete="off" list={list}
            onFocus={text || type ? undefined : e => e.target.select()} />
          {post && <span aria-hidden="true">{post}</span>}
        </div>
      )}
      {bad ? <p className="err" id={`${id}-e`}>{bad}</p> : hint ? <p className="hint" id={`${id}-h`}>{hint}</p> : null}
    </div>
  );
}

export function Select<T extends string>({ id, label, v, on, options, cls }: { id: string; label: string; v: T; on: (v: T) => void; options: [T, string][]; cls?: string }) {
  return (
    <div className={`field ${cls ?? ''}`}>
      <label htmlFor={`f-${id}`}>{label}</label>
      <div className="box"><select id={`f-${id}`} value={v} onChange={e => on(e.target.value as T)}>{options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
    </div>
  );
}

export function Switch<T extends string>({ id, label, v, on, options, big }: { id: string; label: string; v: T; on: (v: T) => void; options: [T, string][]; big?: boolean }) {
  return (
    <fieldset className={`switch ${big ? 'big' : ''}`} id={`f-${id}`} tabIndex={-1}>
      <legend className={big ? 'sr' : ''}>{label}</legend>
      <div>{options.map(([k, l]) => (
        <label key={k} className={v === k ? 'on' : ''}><input type="radio" name={id} checked={v === k} onChange={() => on(k)} />{l}</label>
      ))}</div>
    </fieldset>
  );
}

export function Check({ id, label, v, on }: { id: string; label: ReactNode; v: boolean; on: (v: boolean) => void }) {
  return <label className="check" htmlFor={`f-${id}`}><input id={`f-${id}`} type="checkbox" checked={v} onChange={e => on(e.target.checked)} /><span>{label}</span></label>;
}

export function Dialog({ title, onClose, wide, children, actions }: { title: string; onClose: () => void; wide?: boolean; children: ReactNode; actions?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!, back = document.activeElement as HTMLElement | null;
    if (!d.open) d.showModal();
    return () => { d.close(); back?.focus?.(); };
  }, []);
  return (
    <dialog ref={ref} className={wide ? 'wide' : ''} aria-labelledby="dlg-title" onCancel={e => { e.preventDefault(); onClose(); }} onClick={e => { if (e.target === ref.current) onClose(); }}>
      <div className="dlg">
        <header><h2 id="dlg-title">{title}</h2><button className="btn" id="dlg-close" onClick={onClose}>Close</button></header>
        <div className="dlg-body">{children}</div>
        {actions && <footer>{actions}</footer>}
      </div>
    </dialog>
  );
}
