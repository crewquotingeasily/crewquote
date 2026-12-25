// Google's Gemini on the public website, with the visitor's own free key. It only drafts tasks:
// Gemini's free plan has no web search on current models, so it is never asked for prices.
import { extractJson } from './rates';
import type { Sample } from './platform';

const API = 'https://generativelanguage.googleapis.com/v1beta/models/';
/** All on the free plan, best first. Each has its own daily limit, so a used-up one passes to the next. */
export const MODELS = ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'];

interface Reply {
  error?: { message?: string; details?: { reason?: string }[] };
  promptFeedback?: { blockReason?: string };
  candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[];
}
const fail = (code: string, detail?: string) => ({ code, detail, ai: 'Gemini' });

async function call(path: string, key: string, body?: unknown, signal?: AbortSignal): Promise<{ status: number; data: Reply }> {
  try {
    const r = await fetch(API + path, { method: body ? 'POST' : 'GET', headers: { 'x-goog-api-key': key, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal });
    return { status: r.status, data: (await r.json().catch(() => ({}))) as Reply };
  } catch { throw fail(signal?.aborted ? 'cancelled' : 'upstream_error'); }
}
function refusal(status: number, d: Reply) {
  if (status === 401 || d.error?.details?.some(x => x.reason === 'API_KEY_INVALID')) return fail('bad_key');
  if (status === 429) return fail('free_limit');
  return status < 500 ? fail('not_accepted', d.error?.message?.slice(0, 300)) : fail('upstream_error');
}

/** Free check that a key works: reads a model's details without asking it anything. */
export async function checkGemini(key: string): Promise<{ code: string; detail?: string; ai?: string } | null> {
  try { const { status, data } = await call(MODELS[0], key); return [200, 404, 429].includes(status) ? null : refusal(status, data); } catch (e) { return e as { code: string }; }
}

export async function askGemini(key: string, input: string, signal?: AbortSignal): Promise<string> {
  const body = { contents: [{ role: 'user', parts: [{ text: input }] }], generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 65_536, thinkingConfig: { thinkingLevel: 'MEDIUM' } } };
  let last: ReturnType<typeof fail> | null = null;
  for (const model of MODELS) {
    const { status, data } = await call(`${model}:generateContent`, key, body, signal);
    if (status !== 200) {
      const e = refusal(status, data);
      if (e.code === 'bad_key') throw e;
      if (!last || (e.code === 'free_limit' && last.code !== 'free_limit')) last = e; // a used-up limit explains more than a busy or missing model
      continue;
    }
    const c = data.candidates?.[0];
    if (!c || data.promptFeedback?.blockReason) throw fail('refused');
    if (c.finishReason && c.finishReason !== 'STOP') throw fail(c.finishReason === 'MAX_TOKENS' ? 'invalid_json' : 'refused');
    return (c.content?.parts ?? []).filter(p => !p.thought).map(p => p.text ?? '').join('');
  }
  throw last ?? fail('upstream_error');
}

export function gemini(key: string): Sample {
  const sample = async (input: string, o?: { signal?: AbortSignal }) => ({ text: await askGemini(key, input, o?.signal), truncated: false });
  return Object.assign(sample, {
    json: async (input: string, o?: { signal?: AbortSignal }) => { const x = extractJson(await askGemini(key, input, o?.signal)); if (x === null) throw fail('invalid_json'); return x; },
    limits: async () => ({}),
  });
}
