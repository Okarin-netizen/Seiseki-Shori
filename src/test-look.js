// 見た目のテスト(ver 0.27.2 で直した所)。印刷の罫、狭い画面、欄とボタンの位置
const assert = require('assert'), path = require('path');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(require('url').pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
  const tab = name => page.click(`[data-tab=${name}]`);
  const boxes = s => page.locator(s).evaluateAll(list => list.map(e => { const b = e.getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top }; }));
  const same = (list, key) => list.every(b => Math.abs(b[key] - list[0][key]) < 1);

  // 名簿の取り込み: 教科の欄は、空のまま進もうとしたときだけ赤くする
  await page.fill('#paste', '組\t番号\t氏名\n1\t1\t架空 い\n1\t2\t架空 ろ'); await page.click('[data-act=pasteRead]');
  const red = () => page.locator('[data-act=impSubject].need, #main .needText').count();
  assert.strictEqual(await page.locator('[data-act=impSubject]').count(), 1); assert.strictEqual(await red(), 0);
  await page.click('[data-act=impRun]'); assert.strictEqual(await red(), 2);
  await page.reload(); await page.click('[data-act=sample]');

  // 名簿: 125%に大きくした画面(幅1093)でも、縦のスクロールバーの分を引いて「直す」「消す」が見える。全クラスでも
  await page.setViewportSize({ width: 1093, height: 614 });
  for (const v of await page.locator('#classSel option').evaluateAll(l => l.map(o => o.value))) {
    await page.selectOption('#classSel', v); await tab('roster');
    const right = Math.max(...(await boxes('.people td.acts')).map(b => b.right)); assert(right <= 1093 - 20 - 17, `名簿の右端 ${right}`);
  }

  // 要確認: 学年末・全クラスでも、1366の幅に収まる。1人の中で欄の上端がそろい、赤い字は言葉の途中で折れない
  await page.setViewportSize({ width: 1366, height: 768 }); await page.selectOption('#classSel', { index: 0 }); await page.selectOption('#periodSel', 'year'); await tab('check');
  assert(await page.locator('.checks').evaluate(e => e.scrollWidth <= e.parentElement.clientWidth), '要確認の表が右にはみ出す');
  for (const row of await page.locator('.checks tr:has(td)').all()) {
    const tops = await row.locator('select').evaluateAll(l => l.map(e => ({ top: e.getBoundingClientRect().top }))); assert(tops.length > 3 && same(tops, 'top'));
  }
  const broken = await page.locator('.checks .needText').evaluateAll(list => list.flatMap(e => ['点がありません', 'レポートが未入力'].filter(word => {
    for (const n of e.childNodes) { const i = (n.data || '').indexOf(word); if (i < 0) continue; const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + word.length); return r.getClientRects().length > 1; }
    return false;
  })));
  assert.deepStrictEqual(broken, []); assert((await page.locator('.checks').innerText()).includes('レポートが未入力'));

  // 結果: 「貼る前に確かめること」のボタンは、右端がそろう
  await page.selectOption('#classSel', { label: '1組' }); await page.selectOption('#periodSel', '1'); await tab('result');
  const right = await boxes('.before li .do'); assert(right.length >= 3 && same(right, 'right'));

  // 印刷: 評価のマスの左右は白いすき間のまま(縦の線にしない)。横の罫は残す
  for (const v of ['成績一覧', '1人分の内訳']) {
    await page.locator('.views button', { hasText: v }).click(); await page.emulateMedia({ media: 'print' });
    const line = await page.locator('.paper td.g').first().evaluate(e => { const s = getComputedStyle(e); return [s.borderLeftColor, s.borderRightColor, s.borderBottomColor]; });
    assert.deepStrictEqual(line, ['rgb(255, 255, 255)', 'rgb(255, 255, 255)', 'rgb(119, 119, 119)']);
    await page.emulateMedia({ media: null });
  }
  assert.deepStrictEqual(errors, []);
  console.log('見た目のテスト OK');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
