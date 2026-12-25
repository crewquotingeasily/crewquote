// "Describe the job" on the public website, where the visitor connects a free Gemini key (jobs) and
// optionally a Claude key (current rates). Requests to both are answered by a stand-in here: node tests/website.cjs [screenshot folder] [--live]
// --live also sends one made-up key to the real Gemini API, which must be refused.
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const page = fs.readFileSync(path.resolve(__dirname, '../dist/index.html')), out = process.argv.slice(2).find(a => !a.startsWith('--')), live = process.argv.includes('--live');
const job = { project: 'Roof replacement', scope: 'New shingle roof.', in_order: true, days: null, crew: null, hours_per_day: null, typical_crew: 4, wait_days: null, location: '', tasks: [{ task: 'Tear off', quantity: 26, unit: 'square', units_per_worker_hour: 1, min_crew: 2, max_crew: 6 }, { task: 'Shingle', quantity: 26, unit: 'square', units_per_worker_hour: 0.65, min_crew: 2, max_crew: 6 }], materials: [{ item: 'Shingles', quantity: 26, unit: 'square', waste_percent: 10 }], rentals: [], assumptions: ['One layer.'], questions: ['How many layers?'] };
const sse = (content, stop, extra = {}) => { const e = (type, d) => `event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`; return e('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 5, output_tokens: 1 }, ...extra } })
  + content.map((b, index) => b.type === 'text' ? e('content_block_start', { index, content_block: { type: 'text', text: '' } }) + b.text.match(/[\s\S]{1,90}/g).map(t => e('content_block_delta', { index, delta: { type: 'text_delta', text: t } })).join('') + e('content_block_stop', { index }) : e('content_block_start', { index, content_block: b }) + e('content_block_stop', { index })).join('')
  + e('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 9 } }) + e('message_stop', {}); };
let bad = 0; const ok = (n, c, got) => { if (!c) bad++; console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(got)?.slice(0, 600)); };
const srv = http.createServer((q, s) => { s.setHeader('content-type', 'text/html'); s.end(page); }).listen(0, async () => {
  const url = `http://localhost:${srv.address().port}/`, b = await chromium.launch(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: 'localhost' } } : {});
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization', 'access-control-allow-methods': '*' };
  const run = async (name, viewport, f) => {
    const c = await b.newContext({ viewport }), p = await c.newPage(), errs = [], sent = [], mode = { fail: null }; p.setDefaultTimeout(6000); p.on('pageerror', e => errs.push(e.message));
    await p.route('https://api.anthropic.com/**', async r => {
      const q = r.request(); if (mode.live) return r.continue();
      if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-headers': q.headers()['access-control-request-headers'] || '*' } });
      const h = q.headers(), key = h.authorization?.replace('Bearer ', '') || h['x-api-key'], json = (status, x) => r.fulfill({ status, headers: { ...cors, 'content-type': 'application/json', 'x-should-retry': 'false' }, body: JSON.stringify(x) });
      if (key !== 'sk-ant-good') return json(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid' } });
      if (q.method() === 'GET') return json(200, { id: 'claude-opus-5-6', type: 'model', display_name: 'x', created_at: '2026-01-01T00:00:00Z' });
      const body = q.postDataJSON(); sent.push({ h, body });
      if (mode.fail) return json(...mode.fail);
      const reply = x => r.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: x });
      if (mode.refuse) return reply(sse([], 'refusal'));
      if (!body.tools) return reply(sse([{ type: 'text', text: JSON.stringify(job) }], 'end_turn'));
      if (body.messages.length === 1) return reply(sse([{ type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: {} }, { type: 'web_search_tool_result', tool_use_id: 'srvtoolu_1', content: [{ type: 'web_search_result', url: 'https://prices.example/a', title: 'A', encrypted_content: 'x' }] }], 'pause_turn', { container: { id: 'cont_1', expires_at: '2027-01-01T00:00:00Z' } }));
      const items = JSON.parse(body.messages[0].content.match(/Items:\n(.*)/)[1]);
      return reply(sse([{ type: 'text', text: 'Found them.\n' + JSON.stringify({ rates: items.map(i => ({ id: i.id, price: i.type === 'wage' ? 27.5 : 118, low: 20, high: 200, unit: i.unit, source_url: 'https://prices.example/' + i.id, as_of: '2026' })) }) }], 'end_turn'));
    });
    await p.route('https://generativelanguage.googleapis.com/**', async r => {
      const q = r.request(); if (mode.live) return r.continue();
      const h = q.headers(), json = (status, x) => r.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(x) });
      if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-headers': h['access-control-request-headers'] || '*' } });
      if (h['x-goog-api-key'] !== 'gem-good') return json(400, { error: { code: 400, message: 'API key not valid.', status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } });
      const model = q.url().match(/models\/([^:?]+)/)[1];
      if (q.method() === 'GET') return json(200, { name: 'models/' + model });
      const body = q.postDataJSON(); sent.push({ ai: 'gemini', model, url: q.url(), h, body });
      const f = mode.gem?.[model] ?? mode.gem?.all; if (f) return json(...f);
      return json(200, { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'Let me think {', thought: true }, { text: JSON.stringify(job).slice(0, 50) }, { text: JSON.stringify(job).slice(50) }] } }] });
    });
    const shot = n => out && p.screenshot({ path: `${out}/${name}-${n}.png` });
    try { await p.goto(url); await f(p, sent, mode, shot); } catch (e) { ok(`${name} ran through`, false, e.message); await shot('fail'); }
    ok(`${name}: no script errors`, !errs.length, errs); await c.close();
  };
  const connect = async (p, ai, key) => { if (!(await p.locator(`#f-${ai}key`).isVisible())) await p.click(`#with-${ai} > summary`); await p.fill(`#f-${ai}key`, key); await p.click(`#connect-${ai}`); };
  const main = async (p, sent, mode, shot) => {
    const stored = () => p.evaluate(() => JSON.stringify([localStorage, sessionStorage])), txt = s => p.locator(s).first().innerText();
    const has = async k => (await stored()).includes(k);
    await shot('start'); ok('asks to connect Gemini, no box yet', !(await p.locator('#f-brief').count()) && await p.locator('#with-gemini').isVisible() && !(await p.locator('#with-claude').count()));
    await connect(p, 'gemini', 'gem-wrong'); await p.waitForSelector('.connect .alert'); ok('wrong key is explained and not kept', /^Gemini didn't accept that key/.test(await txt('.connect .alert')) && !(await has('gem-wrong')));
    const contrast = await p.locator('.connect .alert').evaluate(e => { const s = getComputedStyle(e), l = c => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; }, a = l(s.color), b = l(s.backgroundColor); return (Math.max(a, b) + .05) / (Math.min(a, b) + .05); }); ok('error text is readable', contrast > 4.5, contrast); await p.locator('.connect .alert').scrollIntoViewIfNeeded(); await shot('connect');
    await connect(p, 'gemini', ' gem-good '); await p.waitForSelector('#f-brief');
    await p.fill('#f-brief', 'Reshingle a 2,600 sq ft roof'); await p.fill('#f-area', 'Tampa, FL'); ok('says who gets the text', /goes to Google's Gemini/.test(await txt('.describe .acts .hint'))); await p.click('#describe-go');
    await p.waitForSelector('.found .big'); ok('hours and crew from Gemini', /^About 66 worker-hours: 3 workers for 3 days/.test(await txt('.found .big')), await txt('.found .big'));
    ok('one request, key in the header only, no search asked for', sent.length === 1 && sent[0].model === 'gemini-helium' && !/gem-good/.test(sent[0].url + JSON.stringify(sent[0].body)) && !sent[0].body.tools, sent.map(x => x.body));
    ok('rates say why they need something else', /Gemini's free plan doesn't include/.test(await txt('.rates')) && !(await p.locator('#rates-go').count()), await txt('.rates')); await shot('result');
    await p.click('#with-claude > summary'); await p.locator('#with-claude').scrollIntoViewIfNeeded(); await shot('claude');
    await connect(p, 'claude', 'sk-ant-wrong'); await p.waitForSelector('.connect .alert'); ok('wrong Claude key is explained', /^Claude didn't accept that key/.test(await txt('.connect .alert')));
    await connect(p, 'claude', 'sk-ant-good'); await p.waitForSelector('#rates-go'); await p.waitForTimeout(300); ok('connecting a paid key starts nothing by itself', sent.length === 1, sent.length); await p.click('#rates-go');
    await p.waitForSelector('.rates .tasks'); const t = await txt('.rates'); ok('rates found after a paused search, source confirmed', /Crew wage\s+\$27\.50 per hour/.test(t) && /Shingles\s+\$118\.00 per square/.test(t) && !/left alone/.test(t), t); await shot('rates');
    const cl = sent.filter(x => x.ai !== 'gemini'); ok('Claude only got the search', cl.length === 2 && cl.every(x => x.body.tools) && cl[1].body.messages[1].role === 'assistant' && cl[1].body.container === 'cont_1', cl.map(x => x.body));
    await p.waitForTimeout(600); const est = await p.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([k]) => !/^crewquote:(api|gemini)key$/.test(k)))); ok('no key inside any estimate', !/sk-ant|gem-good/.test(est));
    const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); ok('nothing wider than the screen', over <= 0, over);
    await p.reload(); ok('both stay connected', await p.locator('#f-brief').waitFor().then(() => p.locator('#rates-go').isVisible()));
    await p.click('#disconnect-claude'); ok('Claude key removed, Gemini still works', !(await has('sk-ant')) && await has('gem-good') && await p.locator('#f-brief').isVisible() && await p.locator('#with-claude').isVisible() && !(await p.locator('#rates-go').count()));
    await p.click('#disconnect-gemini'); ok('Gemini key removed, the answer stays', !(await has('gem-good')) && !(await p.locator('#f-brief').count()) && await p.locator('#with-gemini').isVisible() && /66 worker-hours/.test(await txt('.found .big')));
  };
  const fails = async (p, sent, mode, shot) => {
    await p.click('#with-gemini > summary'); await p.uncheck('#f-remember-gemini'); await connect(p, 'gemini', 'gem-good'); await p.waitForSelector('#f-brief'); ok('unticked: not kept after closing', await p.evaluate(() => !JSON.stringify(localStorage).includes('gem-good')));
    const e = (code, status, message = 'x', details) => [code, { error: { code, message, status, details } }], used = e(429, 'RESOURCE_EXHAUSTED'), done = finishReason => [200, { candidates: [{ finishReason, content: { parts: [{ text: '{"tasks":' }] } }] }];
    const go = async () => { sent.length = 0; await p.fill('#f-brief', 'Reroof a house ' + Math.random()); await p.click('#describe-go'); await p.waitForSelector('#describe-stop', { state: 'detached' }); const a = p.locator('.describe > .alert'); return (await a.count()) ? a.innerText() : 'worked'; };
    for (const [n, gem, re, asked] of [
      ['every limit used up', { all: used }, /free use is used up.*midnight Pacific/, 4],
      ['limits used up, last model missing', { all: used, 'gemini-3.5-flash-lite': e(400, 'INVALID_ARGUMENT', 'no such option') }, /free use is used up/, 4],
      ['turned down everywhere', { all: e(403, 'PERMISSION_DENIED', 'Not allowed here') }, /Gemini turned the request down: "Not allowed here"/, 4],
      ['key turned off', { all: e(400, 'INVALID_ARGUMENT', 'x', [{ reason: 'API_KEY_INVALID' }]) }, /Gemini didn't accept that key/, 1],
      ['Google down', { all: e(503, 'UNAVAILABLE') }, /Gemini couldn't be reached/, 4],
      ['answer cut off', { all: done('MAX_TOKENS') }, /Gemini's answer couldn't be read/, 1],
      ['answer blocked', { all: done('SAFETY') }, /Gemini couldn't help/, 1],
      ['question blocked', { all: [200, { promptFeedback: { blockReason: 'OTHER' } }] }, /Gemini couldn't help/, 1],
    ]) { mode.gem = gem; const m = await go(); ok(`message: ${n}`, re.test(m) && sent.length === asked, [m, sent.length]); }
    mode.gem = { 'gemini-helium': used, 'gemini-4-hydrogen': e(404, 'NOT_FOUND') }; const m = await go(); ok('one limit used up: the next free model answers', m === 'worked' && sent.map(x => x.model).join() === 'gemini-helium,gemini-4-hydrogen,gemini-3.8-flash', [m, sent.map(x => x.model)]);
    await p.fill('#f-area', 'Tampa, FL'); await connect(p, 'claude', 'sk-ant-good'); await p.waitForSelector('#rates-go');
    const err = (type, message) => ({ type: 'error', error: { type, message } }), look = async () => { await p.click('#rates-go'); await p.waitForSelector('#rates-stop', { state: 'detached' }); return p.locator('.rates .alert').innerText(); };
    for (const [fail, re] of [[[402, err('billing_error', 'x')], /needs credit/], [[400, err('invalid_request_error', 'Spend limit reached')], /"Spend limit reached"/], [[429, err('rate_limit_error', 'x')], /too many requests/], [[401, err('authentication_error', 'x')], /didn't accept that key/], [[529, err('overloaded_error', 'x')], /couldn't be reached/]]) { mode.fail = fail; const x = await look(); ok(`rates message for ${fail[0]}`, re.test(x) && /No rates were changed/.test(x), x); }
    mode.fail = null; mode.refuse = true; ok('rates message for a refusal', /couldn't help/.test(await look()));
    if (live) { await p.click('#disconnect-claude'); await p.click('#disconnect-gemini'); mode.live = true; { const ai = 'gemini'; await connect(p, ai, 'made-up-key'); await p.waitForSelector('.connect .alert', { timeout: 20000 }); const x = await p.locator('.connect .alert').innerText(); ok(`real ${ai} API answers this page and refuses a made-up key`, /didn't accept that key/.test(x), x); } }
  };
  await Promise.all([run('desk', { width: 1280, height: 900 }, main), run('phone', { width: 390, height: 844 }, main), run('fails', { width: 800, height: 900 }, fails)]);
  await b.close(); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
});
