// "Describe the job" and current rates, run in a sandboxed frame with stand-ins for Claude's answers:
// node tests/framed.cjs [screenshot folder]
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const page = fs.readFileSync(path.resolve(__dirname, '../dist/index.html'), 'utf8'), out = process.argv[2];
const job = { project: 'Roof replacement', scope: 'Remove the existing shingles and install a new architectural shingle roof.', in_order: true, days: null, crew: null, hours_per_day: null, typical_crew: 4, wait_days: null, location: '',
  tasks: [{ task: 'Tear off shingles and underlayment', quantity: 26, unit: 'square', units_per_worker_hour: 1, min_crew: 2, max_crew: 6, trade: '' }, { task: 'Install underlayment and flashing', quantity: 26, unit: 'square', units_per_worker_hour: 2.5, min_crew: 2, max_crew: 4, trade: '' }, { task: 'Install architectural shingles', quantity: 26, unit: 'square', units_per_worker_hour: 0.65, min_crew: 2, max_crew: 6, trade: '' }, { task: 'Cleanup and magnet sweep', worker_hours: 6, min_crew: 1, max_crew: null, trade: '' }],
  materials: [{ item: 'Architectural shingles', quantity: 26, unit: 'square', waste_percent: 12 }, { item: 'Synthetic underlayment', quantity: 26, unit: 'square', waste_percent: 10 }, { item: '<img src=x onerror=alert(1)> Ridge vent', quantity: 48, unit: 'lin ft', waste_percent: 5 }], rentals: ['Dump trailer'],
  assumptions: ['One layer comes off and the decking underneath is sound.', 'The roof is walkable at 6/12 pitch.'], questions: ['How many layers need to come off?', 'Is the decking in good shape?'] };
const stub = `<script>(()=>{const q=new URLSearchParams(location.search),J=${JSON.stringify(job).replace(/</g, '\\u003c')};window.calls=[];let mult=Number(q.get('m')||1);
const wait=(o,ms)=>new Promise((r,j)=>{const t=setTimeout(r,ms);o?.signal?.addEventListener('abort',()=>{clearTimeout(t);j({code:'cancelled'})})});
const s=async(p,o)=>{calls.push(['rates',p,!!o.webSearch]);await wait(o,700);if(q.get('fail'))throw{code:q.get('fail')};const items=JSON.parse(p.match(/Items:\\n(.*)/)[1]);const P={wage:27.5,rental:145};
return{text:JSON.stringify({rates:items.map(i=>{const v=(P[i.type]??({square:i.name.startsWith('Arch')?118:16}[i.unit]??3.1))*mult;return{id:i.id,price:v,low:v*.85,high:v*1.2,unit:i.unit,source_url:i.name.includes('Ridge')?'https://made-up.example/x':'https://prices.example/'+i.id,as_of:'2026'}})}),truncated:false,sources:[{url:'https://prices.example/a',title:''}]}};
s.json=async(p,o)=>{calls.push(['job',p]);await wait(o,700);if(q.get('fail'))throw{code:q.get('fail')};return J};s.limits=async()=>q.get('nosearch')?{}:{webSearch:{maxSearches:10}};
window.claude={use:async n=>n==='sample'?(q.get('none')?null:s):null}})()</script>`;
let bad = 0; const ok = (n, c, got) => { if (!c) bad++; console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(got)?.slice(0, 700)); };
const srv = http.createServer((q, s) => { s.setHeader('content-type', 'text/html'); s.end(q.url.startsWith('/app') ? page.replace('<head>', () => '<head>' + stub) : `<body style="margin:0"><iframe src="/app${q.url.slice(1)}" sandbox="allow-scripts allow-same-origin" style="border:0;width:100%;height:100vh;display:block"></iframe>`); }).listen(0, async () => {
  const base = `http://localhost:${srv.address().port}/`, b = await chromium.launch();
  const run = async (name, vp, f) => {
    const c = await b.newContext({ viewport: vp }), p = await c.newPage(), errs = []; p.setDefaultTimeout(6000); p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => { errs.push('dialog'); d.dismiss(); });
    const open = async q => { await p.goto(base + q); const fr = p.frames()[1]; await fr.waitForSelector('.plain'); return fr; };
    try { await f(open, n => out && p.screenshot({ path: `${out}/${name}-${n}.png` })); } catch (e) { ok(`${name} ran through`, false, e.message); console.log('     rates panel:', await p.frames()[1]?.locator('.rates').innerText({ timeout: 500 }).catch(() => 'none')); if (out) await p.screenshot({ path: `${out}/${name}-fail.png` }); }
    ok(`${name}: no script errors`, !errs.length, errs); await c.close();
  };
  const main = async (open, shot) => {
    let f = await open(''); const id = x => f.locator(`[id="f-${x}"]`), txt = s => f.locator(s).first().innerText(), top = s => f.locator(s).evaluate(e => { e.scrollIntoView({ block: 'start' }); });
    await shot('start');
    await f.click('#starter-0'); ok('starter fills the box, cursor on the first blank', await id('brief').evaluate(b => document.activeElement === b && /^Roof replacement.*: $/.test(b.value.slice(0, b.selectionStart))));
    await id('brief').fill('Tear off and reshingle a 2,600 sq ft roof'); await id('area').fill('Tampa, FL'); await f.click('#describe-go');
    ok('shows it is working', /Working it out/.test(await txt('#describe-go')));
    await f.waitForSelector('.found .big'); ok('hours and crew', /^About 82 worker-hours: 4 workers for 3 days/.test(await txt('.found .big')), await txt('.found .big'));
    ok('new estimate, not the sample', !(await f.locator('.sample').count()) && (await id('name').inputValue()) === 'Roof replacement');
    ok('hours on the board', /82\.4 worker-hours in total/.test(await txt('.answers')), await txt('.answers'));
    ok('searching follows on its own', /Searching the web/.test(await txt('.rates'))); await shot('result');
    await f.waitForSelector('.rates .tasks'); const t = await txt('.rates');
    ok('rates filled', /Crew wage\s+\$27\.50 per hour/.test(t) && /Architectural shingles\s+\$118\.00 per square/.test(t) && /1 price was left alone/.test(t), t);
    ok('wage filled in', (await id('wage').inputValue()) === '27.50');
    ok('unconfirmed source is not used', /Source not confirmed/.test(await f.locator('.mkt').allTextContents().then(a => a.join(' '))));
    await top('.rates'); await shot('rates');
    const calls = await f.evaluate('calls'); ok('one call each, search on for rates only', calls.length === 2 && calls[1][2] === true && !/Roof replacement|2,600/.test(calls[1][1]), calls.map(c => c[0]));
    await f.locator('#head-pay').evaluate(e => e.getAttribute('aria-expanded') === 'false' && e.click()); await id('wage').fill('30'); await f.waitForTimeout(700);
    const m = await f.evaluate(() => { const k = Object.keys(localStorage).find(k => k.startsWith('crewquote:est:')), e = JSON.parse(localStorage[k]); e.briefAt -= 1e6; e.single.mktAt -= 3e8; e.materials.forEach(x => x.mktAt -= 3e8); e.costs.forEach(x => x.mktAt -= 3e8); window.__put = [k, JSON.stringify(e)]; return window.__put; });
    f = await open('?blank=1'); await f.evaluate(([k, v]) => { localStorage[k] = v; }, m); f = await open('?m=1.1');
    ok('old rates refresh when opened', /Searching the web/.test(await txt('.rates')), await txt('.rates')); await f.waitForSelector('.rates .tasks');
    ok('price moved up with the change shown', /\$118\.00 to \$129\.80 per square, up 10%/.test(await txt('.rates')), await txt('.rates'));
    ok('typed wage untouched', (await id('wage').inputValue()) === '30');
    await f.locator('#head-costs').evaluate(e => e.getAttribute('aria-expanded') === 'false' && e.click()); await top('[data-sec=costs]'); await shot('costs');
    const over = await f.evaluate(() => { const d = document.documentElement, w = d.clientWidth; if (d.scrollWidth <= w) return []; const bad = [], t = document.createTreeWalker(document.body, NodeFilter.SHOW_ALL); while (t.nextNode()) { const n = t.currentNode, r = document.createRange(); r.selectNode(n); const e = n.nodeType === 1 ? n : n.parentElement, x = Math.max(r.getBoundingClientRect().right, n.nodeType === 1 ? n.getBoundingClientRect().left + n.scrollWidth : 0); if (x > w + 1) bad.push(`${n.nodeName} in ${e.tagName}.${e.className}#${e.id} ${Math.round(x)} ${(n.textContent || '').slice(0, 40)}`); } return [`page is ${d.scrollWidth} in ${w}`, ...bad.slice(-10)]; }); ok('nothing wider than the screen', !over.length, over);
    await f.click('#ask-0'); ok('question goes into the box', /How many layers need to come off\? $/.test(await id('brief').inputValue()));
    await f.click('#describe-go'); await f.click('#describe-stop'); await f.waitForTimeout(900); ok('stop works', !(await f.locator('#describe-stop').count()) && !(await f.locator('.describe > .alert').count()));
  };
  const fail = async open => {
    for (const [q, re] of [['?fail=rate_limited', /too many requests/], ['?fail=not_granted', /isn't allowed/], ['?fail=zzz', /couldn't be reached/]]) { const f = await open(q); await f.locator('#f-brief').fill('Reroof a house'); await f.click('#describe-go'); await f.waitForSelector('.describe > .alert'); ok(`message for ${q}`, re.test(await f.locator('.describe > .alert').innerText())); }
    let f = await open('?nosearch=1'); await f.locator('#f-brief').fill('Reroof a house'); await f.locator('#f-area').fill('Tampa, FL'); await f.click('#describe-go'); await f.waitForSelector('.rates .alert'); ok('no web search: hours still work', /isn't available/.test(await f.locator('.rates .alert').innerText()) && /82/.test(await f.locator('.found .big').innerText()));
    f = await open('?none=1'); await f.waitForTimeout(100); ok('without Claude the box is hidden', !(await f.locator('#f-brief').count()) && /Open CrewQuote in Claude/.test(await f.locator('.band').innerText()));
  };
  await Promise.all([run('desk', { width: 1280, height: 900 }, main), run('phone', { width: 390, height: 844 }, main), run('fail', { width: 800, height: 900 }, fail)]);
  await b.close(); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
});
