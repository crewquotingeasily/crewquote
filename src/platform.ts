// The app runs two ways: as an ordinary web page, and inside a claude.ai artifact, where
// window.print and direct downloads are blocked and files go through the downloads capability.
import { forgetKey, keepKey, ownClaude, savedKey } from './api';
interface Downloads { save(r: { filename: string; data: string | Blob | ArrayBuffer }): Promise<unknown> }
export interface Sample {
  (input: string, o?: { signal?: AbortSignal; webSearch?: boolean; cache?: boolean }): Promise<{ text: string; truncated: boolean; sources?: { url: string; title: string }[] }>;
  json(input: string, o?: { signal?: AbortSignal }): Promise<unknown>;
  limits(): Promise<{ webSearch?: { maxSearches: number } }>;
}
interface ClaudeHost {
  use?(n: 'downloads'): Promise<Downloads | null>;
  use?(n: 'sample'): Promise<Sample | null>;
  hot?: { data?: unknown; snapshot?(f: () => unknown): void; ready?(f: (d: unknown) => void): void };
}
declare global { interface Window { claude?: ClaudeHost } }

export const framed = (() => { try { return window.self !== window.top; } catch { return true; } })();
export const canPrint = !framed;
const downloads: Promise<Downloads | null> = framed && window.claude?.use ? window.claude.use('downloads').catch(() => null) : Promise.resolve(null);
const viewer: Promise<Sample | null> = framed && window.claude?.use ? window.claude.use('sample').catch(() => null) : Promise.resolve(null);
/** On the website the visitor connects their own key; inside a Claude viewer, Claude is already there. */
export const canConnect = !framed;
let own = canConnect ? savedKey() : '';
export const connected = () => !!own;
export function connect(key: string, remember: boolean) { own = key; return keepKey(key, remember); }
export function disconnect() { own = ''; forgetKey(); }
/** Null when Claude can't be asked from here. */
export const askClaude = (): Promise<Sample | null> => (own ? Promise.resolve(ownClaude(own)) : viewer);
export const canSaveFiles: Promise<boolean> = framed ? downloads.then(Boolean) : Promise.resolve(true);

/** Resolves to null on success (or when the person says no), otherwise a message to show. */
export async function saveFile(filename: string, data: string | ArrayBuffer, type: string): Promise<string | null> {
  if (!framed) {
    const url = URL.createObjectURL(new Blob([data], { type }));
    const a = Object.assign(document.createElement('a'), { href: url, download: filename });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return null;
  }
  const d = await downloads;
  if (!d) return "Files can't be saved from this view. Copy the text instead, or open the page in a browser.";
  try { await d.save({ filename, data }); return null; } catch (e) {
    const code = (e as { code?: string })?.code;
    if (code === 'declined') return null;
    if (code === 'rate_limited') return 'A save is already waiting for an answer. Try again in a moment.';
    if (code === 'host_unavailable') return "This app can't save files. Open the page in a browser to save it.";
    return "The file couldn't be saved from this view.";
  }
}
export const fileName = (s: string, ext: string) => `${s.trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'estimate'}.${ext}`;
