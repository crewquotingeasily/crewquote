// The visitor's own AI keys, on the public website only. Kept in this browser, never in an estimate or backup.
export type Ai = 'gemini' | 'claude';
const KEY = { gemini: 'crewquote:geminikey', claude: 'crewquote:apikey' };
const store = (k: 'localStorage' | 'sessionStorage') => { try { return window[k]; } catch { return null; } };
export const savedKey = (ai: Ai): string => { try { return store('sessionStorage')?.getItem(KEY[ai]) ?? store('localStorage')?.getItem(KEY[ai]) ?? ''; } catch { return ''; } };
export function forgetKey(ai: Ai) { for (const s of [store('localStorage'), store('sessionStorage')]) try { s?.removeItem(KEY[ai]); } catch { /* storage is off */ } }
/** If the browser won't store it, the key simply lasts until the page closes. */
export function keepKey(ai: Ai, key: string, remember: boolean) { forgetKey(ai); try { store(remember ? 'localStorage' : 'sessionStorage')?.setItem(KEY[ai], key); } catch { /* storage is off */ } }
