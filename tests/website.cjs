// "Describe the job" on the public website, where the visitor connects their own API key. Requests to
// Claude are answered by a stand-in here: node tests/website.cjs [screenshot folder] [--live]
// --live also sends one request with a made-up key to the real API, which must be refused.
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
    const shot = n => out && p.screenshot({ path: `${out}/${name}-${n}.png` });
    try { await p.goto(url); await f(p, sent, mode, shot); } catch (e) { ok(`${name} ran through`, false, e.message); await shot('fail'); }
    ok(`${name}: no script errors`, !errs.length, errs); await c.close();
  };
  const connect = async (p, key) => { if (!(await p.locator('#f-apikey').isVisible())) await p.click('.connect-wrap > summary'); await p.fill('#f-apikey', key); await p.click('#connect'); };
  const main = async (p, sent, mode, shot) => {
    const stored = () => p.evaluate(() => JSON.stringify([localStorage, sessionStorage])), txt = s => p.locator(s).first().innerText();
    await shot('start'); ok('asks to connect, no box yet', !(await p.locator('#f-brief').count()));
    await connect(p, 'sk-ant-wrong'); await p.waitForSelector('.connect .alert'); ok('wrong key is explained and not kept', /didn't accept that key/.test(await txt('.connect .alert')) && !(await stored()).includes('sk-ant'));
    const contrast = await p.locator('.connect .alert').evaluate(e => { const s = getComputedStyle(e), l = c => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; }, a = l(s.color), b = l(s.backgroundColor); return (Math.max(a, b) + .05) / (Math.min(a, b) + .05); }); ok('error text is readable', contrast > 4.5, contrast); await p.locator('.connect .alert').scrollIntoViewIfNeeded(); await shot('connect');
    await connect(p, ' sk-ant-good '); await p.waitForSelector('#f-brief');
    await p.fill('#f-brief', 'Reshingle a 2,600 sq ft roof'); await p.fill('#f-area', 'Tampa, FL'); await p.click('#describe-go');
    await p.waitForSelector('.found .big'); ok('hours and crew', /^About 66 worker-hours: 3 workers for 3 days/.test(await txt('.found .big')), await txt('.found .big'));
    await p.waitForSelector('.rates .tasks'); const t = await txt('.rates'); ok('rates found after a paused search, source confirmed', /Crew wage\s+\$27\.50 per hour/.test(t) && /Shingles\s+\$118\.00 per square/.test(t) && !/left alone/.test(t), t); await shot('result');
    ok('three requests: job, search, resumed search', sent.length === 3 && !sent[0].body.tools && sent[2].body.messages[1].role === 'assistant' && sent[2].body.container === 'cont_1', sent.map(s => s.body));
    await p.waitForTimeout(600); const est = await p.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([k]) => k !== 'crewquote:apikey'))); ok('key is not inside any estimate', !est.includes('sk-ant'));
    const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); ok('nothing wider than the screen', over <= 0, over);
    await p.reload(); ok('stays connected', await p.locator('#f-brief').waitFor().then(() => true));
    await p.click('#disconnect'); ok('key can be removed', !(await stored()).includes('sk-ant') && !(await p.locator('#f-brief').count()) && /66 worker-hours/.test(await txt('.found .big')));
  };
  const fails = async (p, sent, mode, shot) => {
    await p.click('.connect-wrap > summary'); await p.uncheck('#f-remember'); await connect(p, 'sk-ant-good'); await p.waitForSelector('#f-brief'); ok('unticked: not kept after closing', await p.evaluate(() => !JSON.stringify(localStorage).includes('sk-ant')));
    const err = (type, message) => ({ type: 'error', error: { type, message } }), go = async () => { await p.fill('#f-brief', 'Reroof a house ' + Math.random()); await p.click('#describe-go'); await p.waitForSelector('#describe-stop', { state: 'detached' }); return p.locator('.describe > .alert').innerText(); };
    for (const [fail, re] of [[[402, err('billing_error', 'x')], /needs credit/], [[400, err('invalid_request_error', 'Spend limit reached')], /"Spend limit reached"/], [[429, err('rate_limit_error', 'x')], /too many requests/], [[401, err('authentication_error', 'x')], /didn't accept that key/], [[529, err('overloaded_error', 'x')], /couldn't be reached/]]) { mode.fail = fail; const m = await go(); ok(`message for ${fail[0]}`, re.test(m), m); }
    mode.fail = null; mode.refuse = true; ok('message for a refusal', /couldn't help/.test(await go()));
    if (live) { await p.click('#disconnect'); mode.live = true; await connect(p, 'sk-ant-made-up'); await p.waitForSelector('.connect .alert', { timeout: 20000 }); const m = await p.locator('.connect .alert').innerText(); ok('real API answers this page and refuses a made-up key', /didn't accept that key/.test(m), m); }
  };
  await Promise.all([run('desk', { width: 1280, height: 900 }, main), run('phone', { width: 390, height: 844 }, main), run('fails', { width: 800, height: 900 }, fails)]);
  await b.close(); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
});
