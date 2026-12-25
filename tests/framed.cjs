// The same page in a sandboxed frame, as inside Claude: it must work, ask for nothing but file saving, and save through it.
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const page = fs.readFileSync(path.resolve(__dirname, '../dist/index.html'), 'utf8');
const stub = `<script>window.asked=[];window.saved=[];window.claude={use:async n=>{asked.push(n);return n==='downloads'?{save:async r=>{saved.push([r.filename,(r.data.length??r.data.byteLength)])}}:null}}</script>`;
let bad = 0; const ok = (n, c, got) => { if (!c) bad++; console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(got)?.slice(0, 700)); };
const srv = http.createServer((q, s) => { s.setHeader('content-type', 'text/html'); s.end(q.url === '/app' ? page.replace('<head>', () => '<head>' + stub) : '<body style="margin:0"><iframe src="/app" sandbox="allow-scripts allow-same-origin" style="border:0;width:100vw;height:100vh"></iframe>'); }).listen(0, async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 390, height: 844 } }), errs = []; p.setDefaultTimeout(6000); p.on('pageerror', e => errs.push(e.message));
  try {
    await p.goto(`http://localhost:${srv.address().port}/`); const f = p.frames()[1], id = x => f.locator(`[id="${x}"]`); await f.waitForSelector('.tabs');
    await id('job-roof:tear-off-shingles-one-layer').click(); for (const [k, v] of [['p-0-qty', '22'], ['q-wage', '25'], ['q-burden', '20'], ['q-margin', '25'], ['q-other', '0']]) await id(`f-${k}`).fill(v);
    ok('priced', /\$800\.00/.test(await id('answer').innerText()), await id('answer').innerText());
    await id('make-quote').click(); ok('no print button where printing is blocked', !(await id('print').count())); await id('save-pdf').click(); await f.waitForFunction(() => saved.length); const s = await f.evaluate(() => [asked, saved]);
    ok('PDF saved through the viewer', /\.pdf$/.test(s[1][0][0]) && s[1][0][1] > 1000, s); ok('asks only to save files, never for AI', s[0].every(x => x === 'downloads'), s[0]);
  } catch (e) { ok('ran through', false, e.message); }
  ok('no script errors', !errs.length, errs); await b.close(); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
});
