// 使いやすさのテスト(ver 0.18 で直した8件)。学校のパソコンの広さ(1366×768)で確かめる
const fs = require('fs'), assert = require('assert'), path = require('path');
const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'seiseki-'));
const { chromium } = require('playwright');
const runImport = require('./test-import.js');
const openFold = require('./test-open.js');

(async () => {
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  const errors = [], asked = [], answers = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  page.on('dialog', d => { asked.push(d.message()); return answers.shift() === false ? d.dismiss() : d.accept(); });
  await page.goto(require('url').pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
  const shot = name => page.screenshot({ path: path.join(tmp, name + '.png') });
  const tab = name => page.click(`[data-tab=${name}]`);
  const text = s => page.locator(s).innerText();
  /* 画面の中にあり、ほかの物に隠れていない */
  const seen = s => page.locator(s).first().evaluate(e => { const b = e.getBoundingClientRect(), at = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return at === e || e.contains(at); });
  const isOpen = key => page.locator(`[data-fold=${key}]`).evaluate(e => e.open);

  // ver 0.24 どの札を開いても、その札が白い紙の色になり、字が読める(マウスを乗せたままでも)
  const colors = k => page.locator(`[data-tab=${k}]`).evaluate(e => { const s = getComputedStyle(e); return [s.backgroundColor, s.color].join(' '); });
  await tab('scores'); const onTab = await colors('scores');
  for (const k of ['attend', 'settings', 'data']) { await tab(k); assert.strictEqual(await colors(k), onTab, '開いている札が目立たない: ' + k); await page.hover('h1'); assert.strictEqual(await colors(k), onTab); }
  await tab('roster');

  // 1 名簿を読んだ直後に、取り込む学年とボタンが画面の中に見える
  const lines = ['学年\t組\t番号\t氏名'];
  for (const g of [1, 2, 3]) for (let k = 1; k <= 4; k++) for (let n = 1; n <= 35; n++) lines.push(`${g}\t${k}\t${n}\t架空 ${g}の${k}の${n}`);
  lines.push('特別支援\t知的\t1\t架空 支援');
  await page.fill('#paste', lines.join('\n')); await page.click('[data-act=pasteRead]');
  assert(await seen('[data-act=impPick]'), '学年の選択が見えない'); assert(await seen('[data-act=impRun]'), '取り込むボタンが見えない');
  await shot('1_import');
  await page.selectOption('[data-act=impPick]', '2'); await page.waitForTimeout(100);
  assert(await seen('[data-act=impRun]'), '学年を選んだあと、ボタンが見えない');
  await runImport(page);

  // 8 取り込んだあとは読み込みの欄をたたみ、生徒の一覧を見せる。開いた欄は、描き直しても開いたまま
  assert.strictEqual(await isOpen('read'), false); assert(await seen('[data-act=memo]'));
  await shot('8_roster');
  await page.click('[data-fold=read] summary'); await page.locator('[data-act=memo]').first().fill('x'); await page.click('h1'); await page.waitForTimeout(100);
  assert.strictEqual(await isOpen('read'), true);
  await tab('scores'); await tab('roster'); assert.strictEqual(await isOpen('read'), false);

  // 2 項目を足したあと、点のマスを押すと評価項目の欄がたたまれ、押したマスに打てる
  await tab('scores'); await page.selectOption('#classSel', { label: '1組' });
  await page.fill('#testName', '中間'); for (const v of ['v1', 'v2', 'v3']) await page.fill(`#testMax-${v}`, '50');
  await page.click('[data-act=testAdd]');
  const items = () => page.locator('#items').evaluate(e => e.open);
  assert.strictEqual(await items(), false); await page.click('#items summary'); assert.strictEqual(await items(), true); await shot('2_before');
  /* 項目名を直してから、そのまま点のマスを押す。項目名も残り、マスからも外れない */
  await page.locator('[data-act=itemName]').first().fill('中間 直した');
  await page.locator('input.score').nth(3).click({ delay: 60 }); await page.waitForTimeout(150);
  assert.strictEqual(await items(), false); assert.strictEqual(await page.evaluate(() => data.items[0].name), '中間 直した');
  await page.keyboard.type('41'); await page.keyboard.press('Enter');
  assert.strictEqual(await page.evaluate(() => data.classes[0].students[1].scores[data.items[0].id]), 41);
  const top = await page.locator('#grid').evaluate(e => e.getBoundingClientRect().top + scrollY); assert(top < 310, `得点の表が下がりすぎ: ${top}`);
  await shot('2_after');
  await page.click('#items summary'); await page.waitForTimeout(100); assert.strictEqual(await items(), true);
  await page.locator('input.score').first().click(); await page.waitForTimeout(100); assert.strictEqual(await items(), false);

  // 5 全員が空欄のクラスでは、名前を並べずに人数でまとめる
  await page.evaluate(() => { for (const s of data.classes[1].students) s.scores[data.items[0].id] = 30; changed(); });
  await page.selectOption('#classSel', { label: '2組' }); await tab('result');
  assert((await text('.before')).includes('点が未入力の生徒: 全員(35人)')); assert(!(await text('.before')).includes('架空')); await shot('5_result');
  await page.evaluate(() => { for (const s of data.classes[1].students) s.scores = {}; changed(); });

  // 4 貼り付け: 「欠」は「免」にするかを聞き、入れられない値は貼る前にどれかを出す
  const paste = (n, t) => page.locator('input.score').nth(n).evaluate((el, v) => {
    const dt = new DataTransfer(); dt.setData('text', v); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, t);
  const scores = i => page.evaluate(n => { const s = data.classes[0].students[n].scores; return data.items.map(x => s[x.id] ?? ''); }, i);
  await page.selectOption('#classSel', { label: '1組' }); await tab('scores');
  asked.length = 0; await paste(0, '30\t欠\t欠席\n40\tabc\t999');
  assert.strictEqual(asked.length, 2); assert(asked[0].includes('「欠」が2か所') && asked[0].includes('「免」'));
  assert(asked[1].includes('1組') || asked[1].includes('架空 2の1の2')); assert(asked[1].includes('「abc」') && asked[1].includes('999'), asked[1]);
  assert.deepStrictEqual(await scores(0), [30, '免', '免']); assert.deepStrictEqual(await scores(1), [40, '', '']);
  /* 「免」にしないと答えたら「欠」の所は変えない。次の確認でやめたら、何も入らない */
  asked.length = 0; answers.push(false, true); await paste(6, '20\t欠'); assert(asked[1].includes('「欠」')); assert.deepStrictEqual(await scores(2), [20, '', '']);
  answers.push(true, false); await paste(9, '欠\tabc'); assert.deepStrictEqual(await scores(3), ['', '', '']);
  asked.length = 0; await paste(0, Array(12).fill('abc').join('\n')); assert(asked[0].includes('ほか7件'));
  asked.length = 0; await paste(12, '10\t20\t30'); assert.strictEqual(asked.length, 0); // 問題がなければ聞かない

  // 3 点が入っていないクラスは要確認の人数に入れず、クラスの名前で知らせる。印を付けた生徒は出す
  const count = () => page.evaluate(() => checkList().map(x => classOf(x.st).name));
  await page.selectOption('#classSel', 'all'); await tab('check');
  assert.deepStrictEqual([...new Set(await count())], ['1組']); assert((await text('#blankClasses')).includes('2組・3組・4組(105人)'));
  await shot('3_check');
  await page.evaluate(() => { data.classes[1].students[4].flag = true; changed(); render(); });
  assert.strictEqual((await count()).filter(n => n === '2組').length, 1);
  await page.evaluate(() => { data.classes[2].students[0].scores[data.items[0].id] = 10; changed(); render(); });
  assert.strictEqual((await count()).filter(n => n === '3組').length, 0); // 入れ始めたばかりの間は「入力中」として数えない
  const put18 = n => page.evaluate(k => { data.classes[2].students.forEach((s, i) => { if (i < k) s.scores[data.items[0].id] = 33; else delete s.scores[data.items[0].id]; }); changed(); render(); }, n);
  await put18(17); assert.strictEqual((await count()).filter(n => n === '3組').length, 0);
  await put18(18); assert.strictEqual((await count()).filter(n => n === '3組').length, 17); // 半分を超えたら、残りの生徒を知らせる
  assert((await text('#blankClasses')).includes('2組・4組(70人)'));
  await page.selectOption('#classSel', { label: '4組' }); assert(!(await text('#main')).includes('確認が必要な生徒はいません'));
  /* 重み0の項目だけ、または「授業を受けていない」生徒の点だけのクラスは、点が入っていない扱い。「免」は入力に数える */
  assert.deepStrictEqual(await page.evaluate(() => {
    const c = data.classes[3], id = data.items[0].id, out = [];
    data.items.push({ id: 'zero', name: '参考', vp: 'v1', max: 10, weight: 0, term: 1 });
    c.students[0].scores.zero = 5; out.push(isBlankClass(c));
    c.students[0].scores[id] = 5; c.students[0].off = true; out.push(isBlankClass(c));
    c.students[1].scores[id] = '免'; out.push(isBlankClass(c)); return out;
  }), [true, true, false]);

  // 6 「データと控え」: 説明はたたみ、保存の一言と一覧、消すボタンが先に見える
  await tab('data'); for (const k of ['about', 'merge', 'snaps']) assert.strictEqual(await isOpen(k), false, k);
  assert((await text('#main')).includes('ふだんは「ファイルに保存」だけ')); assert(await seen('[data-act=wipe]')); await shot('6_data');
  await openFold(page, 'about'); assert((await text('[data-fold=about]')).includes('前のパスワードのまま残ります')); await shot('6_about');

  // 7 見本: 学籍番号があり、評定が5から1まで出る。採点システム君の練習用の生徒と合う
  await tab('roster'); await openFold(page, 'read'); await page.click('[data-act=sample]');
  assert.strictEqual(await isOpen('read'), false); await shot('7_sample');
  const sample = await page.evaluate(() => ({ sids: allStudents(data).map(s => s.sid), names: data.classes[0].students.slice(0, 2).map(s => s.sid + s.name), h: data.classes.map(c => [5, 4, 3, 2, 1].map(k => c.students.filter(s => ev(s).hyotei === k).length)) }));
  console.log('見本の評定の人数(5から1):', JSON.stringify(sample.h));
  assert.strictEqual(new Set(sample.sids).size, 24); assert.deepStrictEqual(sample.names, ['3101青木 さくら', '3102石井 はると']);
  assert([0, 1, 2, 3, 4].every(k => sample.h[0][k] + sample.h[1][k] > 0), '見本の評定がばらつかない');
  await tab('scores');
  await page.setInputFiles('#scoreFile', { name: '採点結果_練習.csv', mimeType: 'text/csv', buffer: Buffer.from('学籍番号,氏名,知識・技能\n3101,青木 さくら,8\n3102,石井 はると,8.5') });
  await page.waitForSelector('[data-act=scRun]'); assert.strictEqual(await page.evaluate(() => scorePlan().use.length), 2);

  for (const t of ['settings', 'roster', 'check', 'result', 'data']) { await tab(t); assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '横にはみ出す: ' + t); }
  // 字は日本語のフォントで出る(中国語の字形にならない)
  await tab('attend'); await page.selectOption('#classSel', { label: '1組' });
  /* GitHub で、字を調べる道具(CSS.enable)を足したときに「Unsafe attempt to load URL」が1度出た。アプリのエラーは、道具を使う前に確かめる */
  assert.deepStrictEqual(errors, []);
  const cdp = await ctx.newCDPSession(page); await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument');
  for (const s of ['h1', '#tabs button', '#main h2', '#main .note', '#grid .who', '#grid td.who', 'button.att[data-m="欠"]', '#btnSave']) {
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: s });
    const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
    assert(fonts.length && fonts.every(f => /BIZ UD|Meiryo|メイリオ|Hiragino|Yu Gothic|Noto Sans (CJK )?JP|IPA|MS P/.test(f.familyName)), `${s} が日本語のフォントでない: ${fonts.map(f => f.familyName)}`);
  }
  console.log('使いやすさのテスト OK 写真:', tmp);
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
