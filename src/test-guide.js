// 説明書なしで使うための直し(ver 0.27)のテスト。要確認の赤い字、コピーした組の覚え、貼り方を聞く、教科、失敗の知らせ、小さい組
const fs = require('fs'), assert = require('assert'), path = require('path');
const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'seiseki-'));
const { chromium } = require('playwright');
const openFold = require('./test-open.js');

(async () => {
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage(), errors = [], dialogs = [];
  page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
  await page.goto(require('url').pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
  const shot = name => page.screenshot({ path: path.join(tmp, name + '.png') });
  const wait = (ms = 80) => page.waitForTimeout(ms), tab = k => page.click(`[data-tab=${k}]`), text = async s => (await page.locator(s).innerText()).replace(/\s+/g, ' ');
  const now = () => text('#now'), pickClass = label => page.selectOption('#classSel', { label });
  const copy = async sel => { await page.locator(sel).click(); await wait(200); return (await page.evaluate(() => navigator.clipboard.readText())).split('\r\n').length; };
  const cell = (name, n) => page.locator('#main table tr', { hasText: name }).locator('td.why2').nth(n);

  // 失敗の知らせは、その場所に残る。次の操作で消える
  await page.click('[data-act=pasteRead]'); assert((await text('#pasteFailed')).includes('読み取れる行がありません'));
  await page.setInputFiles('#fileOpen', { name: 'x.seiseki', mimeType: 'text/plain', buffer: Buffer.from('abc') }); await wait();
  assert.strictEqual(await now(), 'いまここ 「x.seiseki」を開けませんでした。このアプリの保存ファイルではありません。'); assert.strictEqual(await page.locator('#now.bad').count(), 1);
  await wait(5500); assert((await now()).includes('開けませんでした')); await shot('failed');
  await page.click('[data-act=sample]'); await wait(); assert(!(await now()).includes('開けませんでした')); assert.deepStrictEqual(dialogs, []);

  // 要確認: 足りない点と近い境を、その観点の下に書く
  await tab('check'); assert.strictEqual(await now(), 'いまここ 1組は、あと5人を確かめます。評価を見て、よければ左の□に✓を付けます');
  assert((await cell('月岡 そら', 0).innerText()).includes('点がありません(0/2項目)')); assert.strictEqual(await cell('月岡 そら', 1).locator('.pen').count(), 0);
  const late = await cell('星野原 かえで', 2).innerText(); assert(late.includes('レポートが未入力') && late.includes('BとCの境(50%)ちょうど'), late); assert.strictEqual(await cell('星野原 かえで', 2).locator('.keep').count(), 1);
  /* 絞り込みの言葉は、表の赤い字とそろえる */
  const words = await text('[data-act=checkFilter]'); assert(!/材料が少ない|未入力あり|境界に近い/.test(words) && words.includes('点が少ない(') && words.includes('境に近い('), words); await shot('check');
  await cell('星野原 かえで', 2).locator('[data-act=scoreGo]').click(); await wait();
  assert.deepStrictEqual(await page.evaluate(() => [tab, findStudent(document.activeElement.dataset.id).name, itemById(document.activeElement.dataset.item).name]), ['scores', '星野原 かえで', 'レポート']);
  assert.deepStrictEqual(await page.evaluate(() => [nearText(49.96, [80, 50]), nearText(49.55, [80, 50]), nearText(50.04, [80, 50]), nearText(80.4, [80, 50]), nearText(70, [80, 50])]),
    [['BとCの境(50%)まであと0.1%'], ['BとCの境(50%)まであと0.5%'], ['BとCの境(50%)よりわずかに上'], ['AとBの境(80%)より0.4%上'], []]);
  /* 理由のある生徒には、必ずどこかに赤い字が出る(期間・決め方・段階を変えても) */
  const silent = () => page.evaluate(() => {
    const own = ['保留', '校務に入力しない', '気になる'], out = [], keep = JSON.stringify(data), at = period;
    for (const scale of [3, 5]) for (const basis of ['rate', 'points']) for (const method of ['scores', 'average']) for (const p of ['1', '2', '3', 'year', 'report']) {
      Object.assign(data.settings, { scale, basis, yearMethod: method }); data.settings.report.method = method; period = p;
      data.classes[0].students[0].periods = { 1: { hold: false, override: { 3: { v1: 'C' }, 5: { h: 1 } }, reason: '', checked: '' } };
      data.classes[0].students[1].scores.i1 = '免'; data.classes[0].students[3].scores = { i1: 25 };
      for (const x of checkList()) for (const m of x.marks.filter(k => !own.includes(k))) {
        const n = data.settings.viewpoints.reduce((a, v) => a + vpReasons({ ...x, marks: [m] }, v).texts.length, 0) + hyoteiReasons({ ...x, marks: [m] }).length;
        if (!n) out.push([scale, basis, method, p, x.st.name, m].join(' '));
      }
    }
    data = normalize(JSON.parse(keep)); period = at; render(); return out;
  });
  assert.deepStrictEqual(await silent(), []);

  // 校務に入力しない生徒がいるときは、行があるかを聞く。答えは組ごとに覚える
  await tab('result'); assert((await text('.ask')).includes('校務の入力画面に「5 大野 みお」の行はありますか')); assert.strictEqual(await page.locator('.ask .primary').count(), 0); assert.strictEqual(await page.locator('[data-act=copyBlock]').count(), 0);
  assert((await text('.ask')).includes('6番からあとが1行ずれます'));
  await page.click('[data-act=rowsYes]'); assert.strictEqual(await page.locator('[data-act=copyBlock]').count(), 2); assert.strictEqual(await page.locator('[data-act=rowsYes].primary').count(), 1);
  // コピーした組を覚える。区切りの残りがあれば、残りを言う
  assert.strictEqual(await copy('[data-act=copyBlock] >> nth=0'), 4); assert((await now()).includes('貼ったら、残りの7人(6 加藤 れんから)もコピーします') && !(await now()).includes('ファイルに保存')); await shot('copied1'); await tab('result'); assert((await now()).includes('1組は、あと7人をコピーしていません(6 加藤 れん'));
  assert.strictEqual(await copy('[data-act=copyBlock] >> nth=1'), 7); assert((await now()).includes('終わったら「ファイルに保存」') && (await now()).includes('次のクラス(2組)へ')); await shot('copied');
  const day = await page.evaluate(() => dayText(today()));
  const done = `いまここ 1組はコピー済みです(${day})。2組がまだです 次のクラス(2組)へ`;
  await tab('result'); assert.strictEqual(await now(), done); await page.reload(); assert.strictEqual(await now(), done);
  assert.deepStrictEqual(await page.evaluate(() => { const c = normalize(JSON.parse(JSON.stringify(data))).classes[0]; return [JSON.stringify(c.copied) === JSON.stringify(data.classes[0].copied), c.skipRow]; }), [true, 'yes']);
  await page.click('#now button'); assert.deepStrictEqual(await page.evaluate(() => [tab, cls().name]), ['result', '2組']);
  assert.strictEqual(await copy('[data-act=copyAll]'), 12); await tab('result'); assert.strictEqual(await now(), `いまここ 2クラスともコピー済みです(${day})`);
  // あとで評価が変わったら、その生徒を言う。戻せば消える。評価が同じなら言わない
  const put = v => page.evaluate(x => { data.classes[0].students[0].scores.i1 = x; changed(); render(); }, v), old = await page.evaluate(() => data.classes[0].students[0].scores.i1);
  await put(old - 1); assert(!(await now()).includes('変わりました')); await put(1);
  assert((await now()).includes('1組は、コピーのあとで変わりました')); await pickClass('1組'); assert((await now()).includes('1組は、コピーのあとで評価が変わりました(1 青木 さくら)。もう一度コピーして貼ります')); await shot('changed');
  await put(old); assert((await now()).includes('2クラスともコピー済み'));
  // ほかの期間は別に数える。印を付けて貼らなくなった生徒と、転出の生徒を区別する
  await page.selectOption('#periodSel', '2'); assert(!(await now()).includes('コピー')); await page.selectOption('#periodSel', '1');
  await page.evaluate(() => { data.classes[0].students[0].skip = true; changed(); render(); }); assert((await now()).includes('貼る生徒が変わりました(1 青木 さくら)')); assert((await text('.ask')).includes('「1 青木 さくら」「5 大野 みお」の行はありますか'));
  await page.evaluate(() => { Object.assign(data.classes[0].students[0], { skip: false, moved: true }); changed(); render(); }); assert((await now()).includes('2クラスともコピー済み'));
  // 新しい年度には、コピーの覚えを写さない
  await tab('data'); await page.click('[data-act=newYear]'); assert(await page.evaluate(() => data.classes.length === 2 && data.classes.every(c => !c.copied)));

  // 名簿の取り込み: 小さい組は特別支援学級かを聞き、教科が空なら欄で止まる
  await tab('data'); await page.click('[data-act=bookNew]'); await page.evaluate(() => { data.subject = ''; changed(); render(); }); dialogs.length = 0;
  const lines = ['学年\t組\t番号\t氏名']; for (const k of [1, 2]) for (let n = 1; n <= 10; n++) lines.push(`2\t${k}\t${n}\t架空 ${k}の${n}`);
  for (let n = 1; n <= 3; n++) lines.push(`2\tひまわり\t${n}\t架空 花${n}`);
  const read = async list => { await tab('roster'); await openFold(page, 'read'); await page.fill('#paste', list.join('\n')); await page.click('[data-act=pasteRead]'); };
  await read(lines); assert((await text('#smallClass')).includes('ひまわり(3人)は特別支援学級ですか')); assert.strictEqual(await page.locator('#smallClass p').count(), 1);
  await page.locator('#smallClass .chip', { hasText: 'はい' }).click(); await wait(); await page.locator('[data-act=impSupport]').first().selectOption({ label: '1組に入れる' });
  await page.click('[data-act=impRun]'); await wait(); assert.strictEqual(await page.evaluate(() => document.activeElement.dataset.act), 'impSubject'); assert.strictEqual(await page.evaluate(() => data.classes.length), 0); await shot('import');
  await page.click('[data-act=impLater]'); await wait();
  assert.deepStrictEqual(await page.evaluate(() => data.classes.map(c => [c.name, isSupport(c), c.students.length])), [['1組', false, 11], ['2組', false, 10], ['ひまわり', true, 2]]);
  assert.strictEqual(await page.locator('#titleText .needText').count(), 1); assert.deepStrictEqual(dialogs, []);
  /* 全部が小さい学校では、「1組」のような組は聞かない */
  await page.evaluate(() => startImport('組\t番号\t氏名\n5\t1\t架空 い\n6\t1\t架空 ろ')); assert.strictEqual(await page.locator('#smallClass').count(), 0);

  assert.deepStrictEqual(errors, []);
  console.log('説明書なしの案内のテスト OK 写真:', tmp);
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
