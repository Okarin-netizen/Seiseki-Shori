// 使い方Q&A のテスト。検索、答えから画面へ、答えの言葉が実際の画面にあるか
const fs = require('fs'), assert = require('assert'), path = require('path');
const { chromium } = require('playwright');
const { files } = require('./build.js');

(async () => {
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(require('url').pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
  const search = async t => { await page.fill('#qaSearch', t); return page.locator('.qa summary').allInnerTexts(); };
  const status = () => page.locator('#qaList [role=status]').innerText();

  // 名簿がなくても開ける。開いたらすぐ打てる
  await page.click('[data-tab=help]'); await page.waitForTimeout(50);
  assert.strictEqual(await page.evaluate(() => document.activeElement.id), 'qaSearch');
  const list = await page.evaluate(() => QA.flatMap(c => c.list)), total = list.length;
  assert.strictEqual(await page.locator('.qa').count(), total); assert.strictEqual(new Set(list.map(x => x.id)).size, total);

  // 答えの「 」の中のボタンや欄の名前は、実際の画面にある言葉
  const source = [...files.filter(f => f !== 'help.js'), 'template.html'].map(f => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n').split('<details id="history">').map((s, i) => (i ? s.slice(s.indexOf('</details>')) : s)).join('');
  const own = ['0', '欠', '5段階', '79.9%', '確認済み']; /* 値や、画面では一部だけの言葉 */
  for (const x of list) for (const [, word] of [x.q, x.a, x.after || ''].flat().join('\n').replace(/「まとめて「免」にする」/g, '').matchAll(/「([^「」]+)」/g)) assert(own.includes(word) || source.includes(word), `${x.id}: 画面にない言葉「${word}」`);
  assert(source.includes('まとめて「免」にする'));

  // 検索: 漢字、ひらがな、カタカナと全角、2つの言葉、答えの中の言葉。質問の文に合うものが先
  const top = async (text, q) => { const got = await search(text); assert(got[0].includes(q), `${text} → ${got.slice(0, 3)}`); assert(got.length < total); };
  await top('欠席', '欠席'); await top('けっせき', '欠席'); await top('エクセル', 'どんな名簿'); await top('ＰＤＦ', '印刷'); await top('ぱすわーど　わすれた', 'パスワードを忘れ'); await top('内申', '学年末や調査書');
  assert.strictEqual((await search('2倍')).length, 1); assert.strictEqual(await page.locator('.qa[open]').count(), 1); /* 1件だけなら開いておく */
  // 文のままでも、近い質問を出す
  await top('転校してきた生徒を追加したい', '転入生'); assert((await status()).includes('近い質問')); await top('校務に貼ったら行がずれてしまった', '行がずれます'); await top('間違えて得点を消してしまいました', '戻すには'); await top('印刷したい', '印刷');
  // 合うものがないとき。打った字はそのままの字として出す
  assert.deepStrictEqual(await search('<b>ぬぬぬ'), []); assert((await status()).includes('「<b>ぬぬぬ」に合う質問はありません'));
  await page.click('[data-act=helpAll]'); await page.waitForTimeout(50); assert.strictEqual(await page.locator('.qa').count(), total); assert.strictEqual(await page.inputValue('#qaSearch'), '');

  // 変換の途中では探さず、決まったら探す
  await page.evaluate(() => { const e = document.querySelector('#qaSearch'); e.value = 'ほz'; e.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true })); });
  assert.strictEqual(await page.locator('.qa').count(), total);
  await page.evaluate(() => { const e = document.querySelector('#qaSearch'); e.value = '保存'; e.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })); });
  assert((await status()).includes('「保存」に合う質問'));

  // 答えを開いて、その画面へ移る。戻っても、探した言葉は残る
  await page.evaluate(() => { document.querySelector('#qaSearch').blur(); }); await page.click('[data-tab=roster]'); await page.click('[data-act=sample]');
  const before = await page.evaluate(() => JSON.stringify(data));
  await page.click('[data-tab=help]'); await search('印刷'); await page.locator('.qa summary', { hasText: '一覧を印刷' }).click();
  await page.locator('.qa[open] [data-act=helpGo]').click(); assert.deepStrictEqual(await page.evaluate(() => [tab, resultView]), ['result', 'list']);
  await page.click('[data-tab=help]'); assert.strictEqual(await page.inputValue('#qaSearch'), '印刷');
  assert.strictEqual(await page.evaluate(() => JSON.stringify(data)), before); /* 見るだけでは、成績は変わらない */
  for (const x of list.filter(i => i.to)) { await page.evaluate(id => { helpClicks.helpGo({ dataset: { id } }); render(); }, x.id); assert.strictEqual(await page.evaluate(() => tab), x.to); }

  // 125%に大きくした画面でも、見出し札が1行に収まり、横にはみ出さない
  await page.setViewportSize({ width: 1093, height: 614 }); await page.click('[data-tab=help]'); await search('');
  assert.strictEqual(new Set(await page.locator('#tabs button').evaluateAll(l => l.map(e => e.offsetTop))).size, 1);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepStrictEqual(errors, []);
  console.log('使い方Q&A のテスト OK');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
