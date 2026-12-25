// Asking Claude from the public website, with the visitor's own Claude API key. The key is kept in
// this browser and sent only to api.anthropic.com. It is never part of an estimate, quote or backup.
import Anthropic from '@anthropic-ai/sdk';
import { extractJson } from './rates';
import type { Sample } from './platform';

const MODEL = 'claude-opus-5-6', KEY = 'crewquote:apikey', MAX_SEARCHES = 12, MAX_RESUMES = 4;
type Message = Anthropic.Beta.Messages.BetaMessage;

const store = (k: 'localStorage' | 'sessionStorage') => { try { return window[k]; } catch { return null; } };
export const savedKey = (): string => { try { return store('sessionStorage')?.getItem(KEY) ?? store('localStorage')?.getItem(KEY) ?? ''; } catch { return ''; } };
export function forgetKey() { for (const s of [store('localStorage'), store('sessionStorage')]) try { s?.removeItem(KEY); } catch { /* storage is off */ } }
/** False when the browser won't store it; the key then lasts until the page closes. */
export function keepKey(key: string, remember: boolean): boolean { forgetKey(); try { store(remember ? 'localStorage' : 'sessionStorage')!.setItem(KEY, key); return true; } catch { return false; } }

const client = (apiKey: string) => new Anthropic({ apiKey, dangerouslyAllowBrowser: true }); // the visitor's own key, typed in by them

/** The same error shape the Claude viewer uses, so the page has one set of messages. */
export function toError(e: unknown): { code: string; detail?: string } {
  if (typeof e === 'object' && e !== null && 'code' in e && !(e instanceof Error)) return e as { code: string };
  if (e instanceof Anthropic.APIUserAbortError) return { code: 'cancelled' };
  if (e instanceof Anthropic.APIConnectionError) return { code: 'upstream_error' };
  if (e instanceof Anthropic.AuthenticationError) return { code: 'bad_key' };
  if (e instanceof Anthropic.RateLimitError) return { code: 'rate_limited' };
  if (e instanceof Anthropic.APIError && e.status && e.status < 500) {
    const said = (e.error as { error?: { message?: unknown } } | undefined)?.error?.message;
    return { code: e.type === 'billing_error' ? 'billing' : 'not_accepted', detail: typeof said === 'string' ? said.slice(0, 300) : undefined };
  }
  return { code: 'upstream_error' };
}

/** Free check that a key works: reads the model's details without asking it anything. */
export async function checkKey(key: string): Promise<{ code: string; detail?: string } | null> {
  try { await client(key).models.retrieve(MODEL); return null; } catch (e) { return toError(e); }
}

async function ask(key: string, input: string, o: { signal?: AbortSignal; webSearch?: boolean } = {}): Promise<Message[]> {
  const c = client(key), messages: Anthropic.Beta.Messages.BetaMessageParam[] = [{ role: 'user', content: input }], out: Message[] = [];
  let container: string | undefined;
  for (let i = 0; i <= MAX_RESUMES; i++) {
    const m = await c.beta.messages.stream({
      model: MODEL, max_tokens: 32_000, messages, output_config: { effort: 'medium' },
      betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default', // another Claude model answers if this one declines
      ...(o.webSearch ? { tools: [{ type: 'web_search_20260318' as const, name: 'web_search' as const, max_uses: MAX_SEARCHES }] } : {}),
      ...(container ? { container } : {}),
    }, { signal: o.signal }).finalMessage();
    out.push(m);
    if (m.stop_reason !== 'pause_turn') {
      if (m.stop_reason === 'refusal') throw { code: 'refused' };
      if (m.stop_reason === 'max_tokens') throw { code: 'invalid_json' };
      return out;
    }
    container = m.container?.id ?? container; // a long search pauses; sending it back continues it
    messages.push({ role: 'assistant', content: m.content });
  }
  throw { code: 'upstream_error' };
}
const text = (m: Message) => m.content.flatMap(b => (b.type === 'text' ? [b.text] : [])).join('');

export function ownClaude(key: string): Sample {
  const run = async <T>(f: () => Promise<T>) => { try { return await f(); } catch (e) { throw toError(e); } };
  const sample = (input: string, o?: { signal?: AbortSignal; webSearch?: boolean }) => run(async () => {
    const all = await ask(key, input, o);
    const sources = all.flatMap(m => m.content).flatMap(b => (b.type === 'web_search_tool_result' && Array.isArray(b.content) ? b.content.map(r => ({ url: r.url, title: r.title })) : []));
    return { text: all.map(text).join('\n'), truncated: false, sources };
  });
  return Object.assign(sample, {
    json: (input: string, o?: { signal?: AbortSignal }) => run(async () => { const x = extractJson((await ask(key, input, o)).map(text).join('\n')); if (x === null) throw { code: 'invalid_json' }; return x; }),
    limits: async () => ({ webSearch: { maxSearches: MAX_SEARCHES } }),
  });
}
