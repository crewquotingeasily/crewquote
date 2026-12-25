// Picking jobs without AI, with every network request blocked: node tests/picker.cjs [screenshot folder]
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const page = fs.readFileSync(path.resolve(__dirname, '../dist/index.html')), out = process.argv[2];
let bad = 0; const ok = (n, c, got) => { if (!c) bad++; console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(got)?.slice(0, 700)); };
const srv = http.createServer((q, s) => { s.setHeader('content-type', 'text/html'); s.end(page); }).listen(0, async () => {
  const url = `http://localhost:${srv.address().port}/`, b = await chromium.launch();
  const run = async (name, viewport) => {
    const c = await b.newContext({ viewport, hasTouch: name !== 'desk', reducedMotion: 'reduce' }), p = await c.newPage(), errs = [], tried = []; p.setDefaultTimeout(6000); p.on('pageerror', e => errs.push(e.message));
    await p.route(u => !u.href.startsWith(url), r => { if (!r.request().url().startsWith('data:') && !r.request().url().startsWith('blob:')) tried.push(r.request().url()); return r.abort(); });
    const txt = s => p.locator(s).first().innerText(), id = x => p.locator(`[id="${x}"]`), shot = async (n, s) => { if (!out) return; if (s) await p.locator(s).first().evaluate(e => e.scrollIntoView({ block: 'start' })); await p.screenshot({ path: `${out}/pick-${name}-${n}.png` }); };
    const wide = () => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    try {
      await p.goto(url); ok('open without a key', await p.locator('.tabs').isVisible()); await shot('start', '#no-ai');
      await id('tab-pool').click(); ok('pool tab', await id('tab-pool').getAttribute('aria-selected') === 'true' && await id('job-pool:pool-steel').isVisible() && !(await id('job-roof:flashing').count()));
      const at = () => id('job-pool:pool-steel').evaluate(e => Math.round(e.getBoundingClientRect().top)); await id('job-pool:pool-steel').scrollIntoViewIfNeeded(); const y = await at(); await id('job-pool:pool-steel').click(); await p.waitForSelector('.picks'); const y2 = await at();
      ok('first pick starts a new estimate and stays on the tab', !(await p.locator('.sample').count()) && await id('tab-pool').getAttribute('aria-selected') === 'true' && Math.abs(y2 - y) < 60, [y, y2]);
      await id('tab-roof').click(); await id('job-roof:tear-off-shingles-one-layer').click(); ok('both jobs are in one project', /2 jobs/.test(await txt('.picker > h3')) && /Pools and spas 1/.test(await txt('#tab-pool')) && /Roofing 1/.test(await txt('#tab-roof')), await txt('.picker > h3'));
      const lap = await p.locator('.tabs button').evaluateAll(bs => bs.filter((x, i) => { const a = x.getBoundingClientRect(), n = bs[i + 1]?.getBoundingClientRect(); return x.scrollWidth > x.clientWidth + 1 || (n && n.top < a.bottom && n.left < a.right - 1); }).map(x => x.innerText)); ok('tabs do not overlap', !lap.length, lap);
      const dim = await p.evaluate(() => { const lum = c => { const [r, g, b] = c.map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; }, rgba = s => s.match(/[\d.]+/g).map(Number), bg = e => { for (; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if ((c[3] ?? 1) > .9) return c.slice(0, 3); } return [255, 255, 255]; }; return [...document.querySelectorAll('.picker button,.picker label,.picker p,.picker h3,.picker b')].filter(e => e.offsetParent && !e.disabled).flatMap(e => { const a = lum(rgba(getComputedStyle(e).color).slice(0, 3)), b = lum(bg(e)), k = (Math.max(a, b) + .05) / (Math.min(a, b) + .05); return k < 4.5 ? [[e.innerText.slice(0, 30), +k.toFixed(2)]] : []; }); }); ok('all text is readable, picked or not', !dim.length, dim);
      await shot('jobs', '#no-ai'); ok('says what is missing instead of a price', /Almost there/.test(await txt('#answer')) && /quantity for Pool steel/.test(await txt('#answer')) && !/NaN|Infinity/.test(await txt('body')), await txt('#answer'));
      for (const [k, v] of [['p-0-qty', '650'], ['p-1-qty', '22'], ['p-0-mat', '2000'], ['p-1-mat', '500'], ['q-other', '500'], ['q-wage', '25'], ['q-burden', '20'], ['q-margin', '25']]) await id(`f-${k}`).fill(v);
      const a = await txt('#answer'); ok('what the customer pays, and who gets it', /needs to pay you\s+\$8,800\.00/.test(a) && /3 workers, about \$1,000 each[\s\S]*\$3,000\.00/.test(a) && /\$600\.00/.test(a) && /You keep \(25% of the price\)\s+\$2,200\.00/.test(a), a);
      const poke = await p.locator('#answer').evaluate(x => { const w = x.getBoundingClientRect().right; return [...x.querySelectorAll('*')].filter(e => { const g = document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect().right > w - 1; }).map(e => e.innerText); }); ok('amounts stay inside the box', !poke.length, poke);
      await shot('project', '.picks'); await shot('answer', '#answer');
      await id('f-p-0-wage').fill('40'); ok('pool crew paid more', /\$4,500\.00/.test(await txt('#answer')) && /\$11,200\.00/.test(await txt('#answer')), await txt('#answer')); await id('f-p-0-wage').fill('');
      await id('f-q-margin').fill('40'); ok('a bigger cut raises the price', /\$11,000\.00/.test(await txt('#answer')) && /\$4,400\.00/.test(await txt('#answer')), await txt('#answer'));
      await id('f-q-days').fill('2'); ok('a deadline changes the crew', /for 2 days/.test(await txt('#answer')), await txt('#answer')); await id('f-q-days').fill('');
      ok('same price as the rest of the page', (await txt('body')).includes('$11,000'));
      await id('f-find-job').fill('conveyor belt'); const n = await p.locator('.pick').count(); ok('search looks in every tab', n > 2 && await id('job-conveyor:install-or-replace-a-belt').isVisible(), n); await shot('search', '#no-ai'); await id('job-conveyor:install-or-replace-a-belt').click();
      ok('added from search', /3 jobs/.test(await txt('.picker > h3'))); await id('job-conveyor:install-or-replace-a-belt').click(); ok('tapping again takes it off', /2 jobs/.test(await txt('.picker > h3')) && /11,000/.test(await txt('#answer')));
      await id('undo').click(); ok('undo brings it back', /3 jobs/.test(await txt('.picker > h3'))); await id('f-p-2-qty').fill('40');
      await id('tab-pave').click(); await id('job-other').click(); await id('f-p-3-name').fill('Bollard repair'); await id('f-p-3-hours').fill('6'); ok('a job of their own', /Bollard repair/.test(await p.locator('.picks').evaluate(e => [...e.querySelectorAll('input')].map(i => i.value).join())) && /needs to pay you/.test(await txt('#answer')), await txt('#answer'));
      await p.focus('#tab-pave'); await p.keyboard.press('ArrowRight'); ok('arrow keys move between tabs', await id('tab-conveyor').getAttribute('aria-selected') === 'true');
      await id('f-p-1-rate').fill('2'); await p.waitForTimeout(600); const before = await txt('#answer'); await p.reload(); ok('saved and reopened the same', (await txt('#answer')) === before, [before, await txt('#answer')]);
      const w = []; for (const t of await p.locator('.tabs button').all()) { await t.click(); const o = await wide(); if (o > 0) w.push([await t.innerText(), o]); } ok('no tab is wider than the screen', !w.length, w);
      const small = await p.locator('.picker button').evaluateAll(bs => bs.filter(x => x.getBoundingClientRect().height < 40).map(x => x.id)); ok('buttons are big enough to tap', !small.length, small);
      await p.click('#new-estimate'); await id('tab-roof').click(); await id('job-roof:tear-off-shingles-one-layer').click(); ok('next job starts from their own numbers', await id('f-p-0-rate').inputValue() === '2' && await id('f-q-wage').inputValue() === '25' && await id('f-q-margin').inputValue() === '40');
      await id('f-p-0-qty').fill('44'); ok('offers last time’s materials, scaled', /Use \$1,000/.test(await txt('#p-0-before')), await p.locator('#p-0-before').innerText().catch(() => 'none')); await id('p-0-before').click(); ok('and uses it', await id('f-p-0-mat').inputValue() === '1000');
    } catch (e) { ok(`${name} ran through`, false, e.message); await shot('fail'); }
    ok(`${name}: no script errors, no network used`, !errs.length && !tried.length, [errs, tried]); await c.close();
  };
  await Promise.all([run('desk', { width: 1280, height: 900 }), run('phone', { width: 390, height: 844 }), run('small', { width: 320, height: 640 })]);
  await b.close(); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
});
