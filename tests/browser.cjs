// End-to-end check of the built page: node tests/browser.cjs [screenshot folder]
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const out = process.argv[2], url = 'file://' + path.resolve(__dirname, '../dist/index.html');
let bad = 0;
const ok = (n, c, got) => { if (!c) bad++; console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(got)); };
(async () => {
  const b = await chromium.launch();
  const run = async (name, opts, f) => {
    const ctx = await b.newContext(opts), p = await ctx.newPage(), errs = [];
    p.setDefaultTimeout(5000);
    p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
    await p.goto(url); await p.waitForSelector('.quote', { state: 'attached' }); await p.click('#open-library'); await p.click('#load-sample'); await p.waitForSelector('.sample');
    try { await f(p, n => out && p.screenshot({ path: `${out}/${name}-${n}.png` })); } catch (e) { ok(`${name} ran through`, false, e.message.slice(0, 600)); if (out) await p.screenshot({ path: `${out}/${name}-fail.png` }); }
    ok(`${name}: no script errors`, !errs.length, errs); await ctx.close();
  };
  const f = (p, id) => p.locator(`[id="f-${id}"]`), txt = (p, s) => p.locator(s).first().innerText();
  await Promise.all([
    run('desktop', { viewport: { width: 1280, height: 900 }, acceptDownloads: true }, async (p, shot) => {
      ok('sample quote', (await txt(p, 'aside .quote')) === '$16,000');
      ok('sentence', (await txt(p, '.plain')).startsWith('Schedule 3 workers for 5 days. Quote $16,000 to earn $4,000'));
      await shot('1');
      await p.getByText('Check a customer budget').click();
      ok('budget mode', /\$3,750/.test(await txt(p, '.answers')) && /\$25\.00\/hour/.test(await txt(p, '.answers')), await txt(p, '.answers'));
      ok('wage untouched', (await f(p, 'wage').inputValue()) === '30');
      await shot('2-budget');
      await p.click('#compare'); await p.click('#crew-more');
      ok('budget stays locked', (await f(p, 'contractPrice').inputValue()) === '15000' && (await txt(p, 'aside .quote')) === '$15,000');
      ok('compare shows crew change', /Crew\s+3\s+4\s+\+1/.test(await txt(p, '#compare-panel')), await txt(p, '#compare-panel'));
      await f(p, 'wage').fill('35'); await shot('3-compare');
      ok('dollar difference', /Labor\s+\$4,500\s+\$5,250\s+\+\$750/.test(await txt(p, '#compare-panel')), await txt(p, '#compare-panel'));
      await p.click('#restore'); ok('baseline restored', (await f(p, 'wage').inputValue()) === '30' && (await f(p, 'crew').inputValue()) === '');
      await p.click('#end-compare');
      await p.click('#reprice'); ok('reprice button', (await txt(p, 'aside .quote')) === '$16,000'); ok('budget kept', await (async () => { await p.getByText('Check a customer budget').click(); return (await f(p, 'contractPrice').inputValue()) === '15000'; })());
      await p.getByText('Set my price').click();
      await f(p, 'margin').fill('100'); ok('100% blocked', /below 100%/.test(await txt(p, '.controls'))); await shot('4-error');
      await f(p, 'margin').fill('25'); await f(p, 'customQuote').fill('0'); ok('zero price', /undefined/.test(await txt(p, '.answers'))); await f(p, 'customQuote').fill('');
      await p.getByText('Mixed crew', { exact: true }).click(); await p.waitForTimeout(100); ok('mixed crew ceiling', /Helper/.test(await txt(p, '.answers')), await txt(p, '.answers'));
      await p.locator('[data-sec=pay]').scrollIntoViewIfNeeded(); await shot('5-mixed'); await p.getByText('One wage', { exact: true }).click();
      await p.click('#open-math'); ok('math substitutes', /\$12,000\.00 ÷ \(1 − 25%\)/.test(await txt(p, '.dlg-body'))); await shot('6-math'); await p.click('#dlg-close');
      await p.click('#open-quote'); await f(p, 'company.name').fill('Example Builders'); await f(p, 'validUntil').fill('2027-01-31'); await shot('7-quote');
      await p.emulateMedia({ media: 'print' });
      const pr = await p.evaluate(() => document.body.innerText);
      ok('print view has only the quote', /Example Builders/.test(pr) && /\$16,000\.00/.test(pr) && !/margin|markup|wage|burden|profit|contingency|12,000|4,500|break-even/i.test(pr), pr);
      if (out) await p.pdf({ path: `${out}/print.pdf`, format: 'Letter' });
      await p.emulateMedia({ media: 'screen' });
      const [d] = await Promise.all([p.waitForEvent('download'), p.click('#save-pdf')]); ok('PDF download', d.suggestedFilename().endsWith('.pdf')); if (out) await d.saveAs(`${out}/quote.pdf`);
      await p.click('#dlg-close');
      // saved jobs
      await f(p, 'name').fill('Deck <b>rebuild</b>'); await p.waitForTimeout(600); await p.reload(); await p.waitForSelector('.quote', { state: 'attached' });
      ok('reopens after reload', (await f(p, 'name').inputValue()) === 'Deck <b>rebuild</b>' && (await txt(p, 'aside .quote')) === '$16,000');
      ok('saved status', /Saved in this browser/.test(await txt(p, '.now')));
      await p.click('#new-estimate'); await p.click('#more > summary'); ok('blank estimate', (await txt(p, 'aside .quote')) === '—' && !/NaN|Infinity/.test(await p.innerText('body'))); await shot('8-new');
      for (const [k, v] of [['name', 'Quick job'], ['days', '5'], ['quickHours', '120'], ['quickCost', '7500'], ['wage', '30'], ['burden', '25'], ['margin', '25']]) await f(p, k).fill(v);
      ok('quick path', (await txt(p, 'aside .quote')) === '$16,000', await txt(p, 'aside'));
      await p.waitForTimeout(500); await p.click('#open-library'); ok('two saved', (await p.locator('.lib li').count()) === 2); await shot('9-library');
      const [j] = await Promise.all([p.waitForEvent('download'), p.click('#export')]); const file = await j.path(); const json = fs.readFileSync(file, 'utf8');
      await p.locator('.lib li').first().getByText('Duplicate').click(); await p.waitForTimeout(100); ok('duplicate', (await f(p, 'name').inputValue()) === 'Quick job (copy)');
      await p.click('#open-library'); await p.locator('.lib li').first().getByText('Rename').click(); await f(p, 'rename').fill('Renamed'); await p.click('#rename-ok'); ok('rename', /Renamed/.test(await txt(p, '.lib')));
      await p.locator('.lib li').first().getByText('Delete').click(); await p.click('#delete-ok'); await p.waitForTimeout(150); ok('delete', (await p.locator('.lib li').count()) === 2 && !/Renamed/.test(await txt(p, '.lib')));
      await p.click('#undo'); await p.waitForTimeout(150); ok('undo delete', (await f(p, 'name').inputValue()) === 'Renamed');
      await p.click('#open-library'); await p.setInputFiles('#import-file', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"app":"nope"}') }); await p.waitForSelector('[role=alert]'); ok('bad import refused', /isn't a CrewQuote backup/.test(await txt(p, '.dlg [role=alert]')));
      await p.setInputFiles('#import-file', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(json) }); await p.waitForTimeout(300); await p.click('#open-library'); ok('import adds copies', (await p.locator('.lib li').count()) === 5, await p.locator('.lib li').count());
      await p.keyboard.press('Escape'); ok('escape closes', !(await p.locator('dialog').count()));
    }),
    ...[[390, 844, 'phone'], [360, 640, 'small'], [720, 900, 'pane']].map(([w, h, n]) => run(n, { viewport: { width: w, height: h }, hasTouch: true, colorScheme: n === 'small' ? 'dark' : 'light' }, async (p, shot) => {
      await shot('1');
      for (const s of ['work', 'costs', 'pay']) { if ((await p.getAttribute(`#head-${s}`, 'aria-expanded')) === 'false') await p.click(`#head-${s}`); }
      await p.getByText('Mixed crew', { exact: true }).click(); await p.waitForTimeout(50);
      const over = await p.evaluate(() => { const w = document.documentElement.clientWidth; return [document.documentElement.scrollWidth - w, ...[...document.querySelectorAll('main *,.more *,.top *')].filter(e => !e.closest('.sr,.scroll,.tabs') && !e.matches('.sr,datalist *') && e.getBoundingClientRect().right > w + 1).slice(0, 5).map(e => e.tagName + '.' + e.className)]; });
      ok(`${n}: nothing wider than the screen`, over[0] <= 0 && over.length === 1, over);
      ok(`${n}: header fits`, await p.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('.top h1')); return r.getBoundingClientRect().right <= document.querySelector('#open-library').getBoundingClientRect().left; }));
      const small = await p.evaluate(() => [...document.querySelectorAll('main button,main input:not([type=radio]):not([type=checkbox]),main summary,.more button,.more input:not([type=radio]):not([type=checkbox]),.more select,.more summary,.dock button')].filter(e => e.offsetParent && e.getBoundingClientRect().height < 40).map(e => e.id || e.textContent));
      ok(`${n}: touch targets`, !small.length, small);
      if (out) await p.screenshot({ path: `${out}/${n}-full.png`, fullPage: true });
      if (n !== 'pane') { const el = f(p, 'taxRate'); await el.focus(); await p.waitForTimeout(100); const [a, d] = await Promise.all([el.boundingBox(), p.locator('.dock').boundingBox()]); ok(`${n}: dock clear of focused field`, a.y + a.height <= d.y, [a, d]); }
      await p.click('#dock'); await p.waitForTimeout(100); await shot('sheet'); await p.click('dialog #open-quote'); await p.waitForTimeout(100); await shot('quote'); ok(`${n}: quote opens from sheet`, await p.locator('.paper').first().isVisible());
    })),
  ]);
  await b.close(); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
})();
