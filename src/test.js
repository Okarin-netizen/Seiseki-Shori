const fs = require('fs'), assert = require('assert'), path = require('path');
const index = path.join(__dirname, '..', 'index.html');
const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'seiseki-'));
const { chromium } = require('playwright');
const core = fs.readFileSync(__dirname + '/core.js', 'utf8');
const C = new Function(core + ';return {defaultSettings,findHeaderRow,reasonsOf,evaluatePeriod,periodList,parseScore,evaluate,parseTable,decodeBytes,matchRoster,transferBlocks,splitClass,classLabel,makeSid,noFromSid,csvCell,needsCheck};')();

// 計算
const items = [['a', 'v1', 100], ['b', 'v2', 100], ['c', 'v3', 100]].map(([id, vp, max]) => ({ id, vp, max, weight: 1 }));
const st = scores => ({ scores, override: {}, hold: false });
const S = C.defaultSettings();
const g = (r) => ['v1', 'v2', 'v3'].map(v => r.vp[v].grade);
let r = C.evaluate(st({ a: 80, b: 50, c: 49 }), items, S);
assert.deepStrictEqual(g(r), ['A', 'B', 'C']); assert.strictEqual(r.hyotei, 3); assert(r.marks.includes('境界に近い'));
assert.strictEqual(C.evaluate(st({ a: 90, b: 90, c: 90 }), items, S).hyotei, 5);
assert.strictEqual(C.evaluate(st({ a: 90, b: 90, c: 60 }), items, S).hyotei, 4);
assert.strictEqual(C.evaluate(st({ a: 10, b: 10, c: 10 }), items, S).hyotei, 1);
const S5 = Object.assign(C.defaultSettings(), { scale: 5 });
assert.deepStrictEqual(g(C.evaluate(st({ a: 90, b: 30, c: 29 }), items, S5)), ['A○', 'C○', 'C']);
// 全部空欄 / 免だけ
for (const scores of [{}, { a: '免', b: '免', c: '免' }]) {
  r = C.evaluate(st(scores), items, S);
  assert.deepStrictEqual(g(r), [null, null, null]); assert.strictEqual(r.hyotei, null); assert(r.marks.includes('材料が少ない'));
}
// 保留は自動判定なし。直接入力はできる
r = C.evaluate({ scores: { a: 90 }, override: { 3: { v1: 'B', h: 2 } }, hold: true }, items, S);
assert.deepStrictEqual(g(r), ['B', null, null]); assert.strictEqual(r.hyotei, 2); assert.strictEqual(r.marks.length, 0); assert.strictEqual(r.missing, 0);
// 0 と 免 と 空欄
const two = [{ id: 'a', vp: 'v1', max: 100, weight: 1 }, { id: 'b', vp: 'v1', max: 50, weight: 1 }];
const rate = sc => C.evaluate(st(sc), two, S).vp.v1.stats.rate;
assert.strictEqual(rate({ a: 90, b: '免' }), 90); assert.strictEqual(rate({ a: 90, b: 0 }), 60); assert.strictEqual(rate({ a: 90 }), 90);
const ref = [two[0], { id: 'b', vp: 'v1', max: 50, weight: 0 }];
r = C.evaluate(st({ a: 90 }), ref, S);
assert.strictEqual(r.vp.v1.stats.total, 1); assert.strictEqual(r.missing, 0); assert(!r.vp.v1.stats.exempt);
// 合計点で判定。免は比率で換算
const SP = Object.assign(C.defaultSettings(), { basis: 'points', pointCuts: { 1: { v1: { 3: [120, 75] } } } });
assert.strictEqual(C.evaluate(st({ a: 80, b: 40 }), two, SP).vp.v1.grade, 'A');
assert.strictEqual(C.evaluate(st({ a: 80, b: 39 }), two, SP).vp.v1.grade, 'B');
r = C.evaluate(st({ a: 80, b: '免' }), two, SP);
assert.strictEqual(r.vp.v1.grade, 'A'); assert(r.marks.includes('合計点を換算'));
assert.strictEqual(r.vp.v2.grade, null);
// 手直し
r = C.evaluate({ scores: { a: 90, b: 90, c: 90 }, override: { 3: { v1: 'B' } }, hold: false }, items, S);
assert(r.marks.includes('手で直した')); assert.strictEqual(r.hyotei, 4);
// 観点の数が違うと評定は出ない
const S4 = C.defaultSettings(); S4.viewpoints.push({ id: 'v4', name: 'x' });
assert.strictEqual(C.evaluate(st({ a: 90 }), items, S4).hyotei, null);
assert.strictEqual(C.parseScore('８５'), 85); assert.strictEqual(C.parseScore('EX'), '免'); assert.strictEqual(C.parseScore('-1'), null);
assert.deepStrictEqual(C.parseTable('番号,氏名\r\n1,"山, ""A"""\n\n'), [['番号', '氏名'], ['1', '山, "A"']]);
assert.strictEqual(C.decodeBytes(new Uint8Array([0x94, 0xd4, 0x8d, 0x86])), '番号');
const m = C.matchRoster([{ no: '1', name: 'あ い' }, { no: '2', name: 'う' }], [{ no: '1', name: 'う' }, { no: '2', name: 'あい' }]);
assert.deepStrictEqual(m.rows.map(x => x.old.no), ['2', '1']);
assert.deepStrictEqual(C.transferBlocks([{}, {}, { skip: true }, {}]).map(b => b.skip || b.list.length), [2, true, 1]);
assert.strictEqual(C.csvCell('=1+1'), "'=1+1");
// 学期・学年・調査書
const ti = [1, 2, 3].flatMap(t => ['v1', 'v2', 'v3'].map(vp => ({ id: vp + t, vp, term: t, max: 100, weight: 1 })));
const byTerm = (a, b, c) => Object.fromEntries([a, b, c].flatMap((v, i) => (v == null ? [] : ['v1', 'v2', 'v3'].map(vp => [vp + (i + 1), v]))));
const P = C.defaultSettings();
const stu = scores => ({ scores, periods: {} });
let y = C.evaluatePeriod(stu(byTerm(90, 90, 30)), ti, P, 'year');
assert.strictEqual(y.vp.v1.stats.rate, 70); assert.strictEqual(y.hyotei, 3);
assert.strictEqual(C.evaluatePeriod(stu(byTerm(90, 90, 30)), ti, P, 'report').hyotei, 5);
assert.strictEqual(C.evaluatePeriod(stu(byTerm(90, 60, null)), ti, P, '1').hyotei, 5);
const PA = Object.assign(C.defaultSettings(), { yearMethod: 'average' });
y = C.evaluatePeriod(stu(byTerm(90, 90, 30)), ti, PA, 'year');
assert.strictEqual(y.hyotei, 4); assert.strictEqual(y.vp.v1.grade, 'B');
y = C.evaluatePeriod(stu(byTerm(90, 90, null)), ti, PA, 'year');
assert.strictEqual(y.hyotei, null); assert(y.marks.includes('学期の評価がそろわない'));
PA.termWeights[3] = 0;
assert.strictEqual(C.evaluatePeriod(stu(byTerm(90, 90, null)), ti, PA, 'year').hyotei, 5);
y = C.evaluatePeriod(stu(byTerm(90, 60, null)), ti, PA, 'year');
assert.strictEqual(y.hyotei, 4); assert(!y.marks.includes('学期の評価がそろわない'));
assert.strictEqual(C.evaluatePeriod({ scores: byTerm(90, 90, 90), periods: { year: { hold: true, override: { 3: { h: 2 } } } } }, ti, P, 'year').hyotei, 2);
for (const settings of [P, PA]) {
  const h = C.evaluatePeriod({ scores: byTerm(90, 90, 90), periods: { 1: { hold: true } } }, ti, settings, 'year');
  assert.strictEqual(h.hyotei, null); assert.strictEqual(h.vp.v1.grade, null); assert(h.marks.includes('保留の学期あり'));
}
assert(C.evaluatePeriod({ scores: byTerm(90, 90, 90), periods: { 1: { override: { 3: { h: 2 } } } } }, ti, P, 'year').marks.includes('学期の手直しは反映なし'));
assert(C.evaluatePeriod(stu(byTerm(90, null, null)), ti, P, 'year').marks.includes('未入力あり'));
// 合計方式の基準点は期間ごと。入力がなければその期間の満点の割合
const PP = Object.assign(C.defaultSettings(), { basis: 'points', pointCuts: { 1: { v1: { 3: [95, 50] } } } });
assert.strictEqual(C.evaluatePeriod(stu(byTerm(90, 90, 90)), ti, PP, '1').vp.v1.grade, 'B');
assert.strictEqual(C.evaluatePeriod(stu(byTerm(90, 90, 90)), ti, PP, 'year').vp.v1.grade, 'A');
assert.strictEqual(C.findHeaderRow([['2年 生徒名簿', '', ''], [''], ['学年', '組', '出席番号', '氏名']]), 2);
assert.strictEqual(C.findHeaderRow([['1', '見本']]), -1);
assert.strictEqual(C.periodList(Object.assign(C.defaultSettings(), { terms: 2 })).length, 4);
const label = (g, k, multi) => C.classLabel(C.splitClass(g, k), multi);
assert.strictEqual(label('2', '１'), '1組');
assert.strictEqual(label('', '2年3組'), '3組');
assert.strictEqual(label('2', '1', true), '2年1組');
assert.strictEqual(label('特別支援', '知的'), '特別支援知的');
assert.strictEqual(C.decodeBytes(new Uint8Array([0xff, 0xfe, 0x6a, 0x75])), '番');
assert.strictEqual(C.needsCheck({ moved: true, flag: true }, { hold: true }, { marks: ['未入力あり'] }), false);
assert.deepStrictEqual(C.transferBlocks([{}, { moved: true }]).map(b => b.skip || b.list.length), [1, true]);
assert.strictEqual(C.makeSid('2', '1組', '５'), '2105');
assert.strictEqual(C.makeSid('2', '1', '5', true), '20105');
assert.strictEqual(C.makeSid('特別支援', '知的', '1'), '');
assert.strictEqual(C.noFromSid('2105', '2', '1'), '5');
assert.strictEqual(C.noFromSid('2105', '2', '2'), '');
console.log('計算のテスト OK');

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'], viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  page.on('dialog', d => d.accept());
  await page.addInitScript(() => { if (!sessionStorage.getItem('picker')) { delete window.showSaveFilePicker; delete window.showOpenFilePicker; } });
  await page.goto(require('url').pathToFileURL(index).href);
  // 名簿の貼り付け
  await page.fill('#paste', '出席番号\t姓\t名\n1\t見本\t一郎\n2\t見本\t二郎\n3\t<img src=x onerror=alert(1)>\t三郎');
  await page.click('[data-act=pasteRead]');
  await page.click('[data-act=impRun]');
  assert.strictEqual(await page.locator('[data-act=flagSel][data-key=skip]').count(), 3);
  await page.click('[data-tab=scores]');
  for (let i = 0; i < 3; i++) await page.click('[data-act=itemAdd]');
  const vps = await page.locator('[data-act=itemVp]').first().locator('option').evaluateAll(o => o.map(x => x.value));
  for (let i = 1; i < 3; i++) { await page.locator('[data-act=itemVp]').nth(i).selectOption(vps[i]); await page.waitForTimeout(50); }
  // 表の貼り付け
  await page.locator('input.score').first().evaluate(el => {
    const dt = new DataTransfer(); dt.setData('text', '90\t60\t30\n80\t免\t101\n0\t０\t\n');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  const row = i => page.locator('#grid tr[data-row]').nth(i).locator('td.calc').evaluateAll(t => t.map(x => x.firstChild.textContent));
  assert.deepStrictEqual(await row(0), ['A', 'B', 'C', '3']);
  assert.deepStrictEqual(await row(1), ['A', '—', '—', '—']);
  // 入力と Enter 移動
  const cell = page.locator('input.score').nth(5);
  await cell.fill('90'); await cell.press('Enter');
  assert.deepStrictEqual(await row(1), ['A', '—', 'A', '—']);
  assert.strictEqual(await page.evaluate(() => document.activeElement.dataset.r), '2');
  // 見本データ
  await page.click('[data-tab=roster]'); await page.click('[data-act=sample]');
  await page.click('[data-tab=scores]'); await page.screenshot({ path: path.join(tmp, 'scores.png') });
  await page.click('[data-tab=check]'); await page.screenshot({ path: path.join(tmp, 'check.png') });
  const first = page.locator('[data-act=checked]').first();
  await first.check(); await page.waitForTimeout(100);
  assert(await page.locator('[data-act=checked]').first().isChecked());
  await page.locator('[data-act=override]').first().selectOption('A'); await page.waitForTimeout(100);
  assert.strictEqual(await page.locator('[data-act=override]').first().inputValue(), 'A');
  await page.click('[data-tab=result]'); await page.screenshot({ path: path.join(tmp, 'result.png'), fullPage: true });
  await page.click('[data-act=copyAll]'); await page.waitForTimeout(200);
  let clip = await page.evaluate(() => navigator.clipboard.readText());
  assert.strictEqual(clip.split(/\r?\n/).length, 11); assert.strictEqual(clip.split(/\r?\n/)[0].split('\t').length, 4);
  await page.locator('[data-act=copyBlock]').first().click(); await page.waitForTimeout(200);
  clip = await page.evaluate(() => navigator.clipboard.readText());
  assert.strictEqual(clip.split(/\r?\n/).length, 4);
  await page.click('[data-tab=check]'); assert((await page.textContent('#main')).includes('材料が少ない')); await page.click('[data-tab=result]');
  let [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=csv]')]);
  const csv = fs.readFileSync(await dl.path(), 'utf8');
  assert.strictEqual(csv.trim().split('\r\n').length, 25); assert(!csv.includes('メモ'));
  [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btnSave')]);
  const saved = path.join(tmp, 'saved.json'); await dl.saveAs(saved);
  await page.reload();
  assert.strictEqual(await page.locator('#classSel option').count(), 3);
  await page.click('[data-tab=roster]'); await page.click('[data-act=wipe]');
  assert.strictEqual(await page.locator('#classSel option').first().textContent(), '(名簿なし)');
  await page.setInputFiles('#fileOpen', saved); await page.waitForTimeout(200);
  assert.strictEqual(await page.locator('#classSel option').count(), 3);
  // 設定: 5段階、合計点、観点の追加
  await page.click('[data-tab=settings]');
  await page.check('[data-act=scale][value="5"]'); await page.waitForTimeout(50);
  await page.check('[data-act=basis][value=points]'); await page.waitForTimeout(50);
  await page.fill('[data-act=pointCut]', '999'); await page.click('h1'); await page.waitForTimeout(100);
  assert((await page.textContent('#main')).includes('満点を超えています'));
  await page.click('[data-act=resetPoints]');
  await page.click('[data-act=vpAdd]');
  await page.click('[data-act=hScale]');
  await page.screenshot({ path: path.join(tmp, 'settings.png'), fullPage: true });
  await page.click('[data-tab=scores]');
  assert((await row(0))[0] !== '—');
  // 入力欄から直接タブを押してもクリックが効く
  await page.click('[data-tab=roster]');
  await page.locator('[data-act=memo]').first().fill('直接クリック');
  await page.click('[data-tab=check]', { delay: 200 }); await page.waitForTimeout(100);
  assert((await page.textContent('#main')).includes('の要確認'));
  await page.screenshot({ path: path.join(tmp, 'check.png') });
  // 学年全体
  await page.click('[data-tab=roster]'); await page.click('[data-act=sample]'); await page.waitForTimeout(100);
  await page.selectOption('#classSel', 'all');
  await page.click('[data-tab=scores]');
  assert.strictEqual(await page.locator('#grid tr[data-row]').count(), 24);
  await page.locator('#grid tr[data-row]').nth(13).locator('input.score').first().fill('50');
  await page.locator('#grid tr[data-row]').nth(13).locator('input.score').first().press('Tab');
  await page.screenshot({ path: path.join(tmp, 'all-scores.png') });
  await page.click('[data-tab=check]');
  assert((await page.textContent('#main')).includes('学年全体 の要確認'));
  await page.click('[data-tab=result]');
  assert.strictEqual(await page.locator('[data-act=copyAll]').count(), 2);
  await page.locator('[data-act=copyAll]').nth(1).click(); await page.waitForTimeout(200);
  assert.strictEqual((await page.evaluate(() => navigator.clipboard.readText())).split(/\r?\n/).length, 12);
  await page.screenshot({ path: path.join(tmp, 'all-result.png') });
  // 組の列がある学年の名簿を一度に読み込む
  await page.click('[data-tab=roster]'); await page.click('[data-act=wipe]'); await page.waitForTimeout(100);
  await page.fill('#paste', '組\t番号\t氏名\n２\t1\t見本 二\n1\t1\t見本 一\n10\t1\t見本 十');
  await page.click('[data-act=pasteRead]'); await page.click('[data-act=impRun]'); await page.waitForTimeout(100);
  assert.deepStrictEqual(await page.locator('#classSel option').allTextContents(), ['学年全体', '1組', '2組', '10組']);
  assert.strictEqual(await page.locator('#classSel').inputValue(), 'all');
  assert.strictEqual(await page.locator('[data-act=memo]').count(), 3);
  // 期間の切り替え、ver 0.3 の保存ファイル、上書き保存
  await page.click('[data-act=wipe]');
  fs.writeFileSync(path.join(tmp, 'old.json'), JSON.stringify({ app: 'seiseki', version: 1, subject: '数学', settings: {},
    items: [{ id: 'a', name: 'テスト', vp: 'v1', max: 100, weight: 1 }],
    classes: [{ id: 'c1', name: '1組', students: [{ id: 's1', no: '1', name: '見本', hold: true, override: { 3: { v1: 'B' } }, reason: '旧データ', scores: { a: 90 } }] }] }));
  await page.setInputFiles('#fileOpen', path.join(tmp, 'old.json')); await page.waitForTimeout(200);
  await page.click('[data-tab=check]');
  assert.strictEqual(await page.locator('[data-act=override]').first().inputValue(), 'B');
  assert.strictEqual(await page.locator('[data-act=reason]').inputValue(), '旧データ');
  await page.selectOption('#periodSel', '2');
  assert(!(await page.textContent('#main')).includes('旧データ'));
  await page.click('[data-tab=roster]'); await page.click('[data-act=sample]'); await page.waitForTimeout(100);
  await page.selectOption('#periodSel', 'year'); await page.click('[data-tab=scores]');
  assert.strictEqual(await page.locator('#grid tr[data-row]').first().locator('input.score').count(), 12);
  await page.click('[data-tab=result]');
  assert((await page.textContent('#main')).includes('参考 2学期評定'));
  await page.screenshot({ path: path.join(tmp, 'year.png') });
  [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=csvAll]')]);
  assert(fs.readFileSync(await dl.path(), 'utf8').includes('調査書 評定'));
  await page.evaluate(() => {
    window.writes = []; window.picks = 0;
    window.showSaveFilePicker = async () => { window.picks++; return { name: 'x.json', createWritable: async () => ({ write: async t => window.writes.push(t), close: async () => {} }) }; };
  });
  await page.click('#btnSave'); await page.click('#btnSave'); await page.waitForTimeout(100);
  assert.deepStrictEqual(await page.evaluate(() => [window.picks, window.writes.length]), [1, 2]);
  assert((await page.textContent('#saveState')).includes('x.json'));
  await page.click('#btnSaveAs'); await page.waitForTimeout(100);
  assert.strictEqual(await page.evaluate(() => window.picks), 2);
  await page.click('[data-tab=settings]'); await page.screenshot({ path: path.join(tmp, 'settings.png'), fullPage: true });
  await page.click('[data-tab=roster]');
  // 貼り付けの確認、一覧、取り消し
  await page.click('[data-act=sample]'); await page.waitForTimeout(100);
  await page.selectOption('#periodSel', '1'); await page.selectOption('#classSel', { index: 1 });
  await page.click('[data-tab=scores]');
  const val = () => page.locator('input.score').first().inputValue();
  const before = await val();
  await page.locator('input.score').first().evaluate(el => {
    const dt = new DataTransfer(); dt.setData('text', '1\t欠\n2\t999');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  assert.strictEqual(await val(), '1');
  let text = await page.textContent('#main');
  assert(text.includes('入れられなかった値 2件') && text.includes('欠席は「免」'));
  await page.click('[data-act=pasteUndo]');
  assert.strictEqual(await val(), before);
  // 見出しの前に表題がある名簿、Excel ファイル
  await page.click('[data-tab=roster]');
  await page.fill('#paste', '2年 生徒名簿\n学年\t組\t出席番号\t氏名\n2\t1\t1\t見本 一');
  await page.click('[data-act=pasteRead]');
  assert.deepStrictEqual(await page.locator('[data-act=impNo], [data-act=impName], [data-act=impClass]').evaluateAll(e => e.map(x => x.value)), ['2', '3', '1']);
  assert((await page.textContent('#main')).includes('1組: 1人'));
  await page.click('[data-act=impCancel]');
  let said = ''; page.once('dialog', d => { said = d.message(); });
  fs.writeFileSync(path.join(tmp, 'a.xlsx'), 'PK\u0003\u0004xxxx');
  await page.setInputFiles('#rosterFile', path.join(tmp, 'a.xlsx')); await page.waitForTimeout(200);
  assert(said.includes('Excel'));
  // 要確認の絞り込みと、1366 の幅
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.selectOption('#classSel', 'all'); await page.click('[data-tab=check]');
  assert((await page.locator('td.why').first().textContent()).includes('保留'));
  assert(await page.locator('#main .scroll').evaluate(e => e.scrollWidth <= e.clientWidth), '要確認の表が横にはみ出す');
  await page.screenshot({ path: path.join(tmp, 'check.png') });
  await page.selectOption('[data-act=checkFilter]', '飛ばす'); await page.waitForTimeout(100);
  assert.strictEqual(await page.locator('td.why').count(), 1);
  await page.selectOption('#periodSel', 'year'); await page.click('[data-tab=result]');
  assert((await page.textContent('#main')).includes('途中の結果'));
  await page.selectOption('#periodSel', '1'); await page.click('[data-tab=scores]');
  await page.screenshot({ path: path.join(tmp, 'scores.png') });
  // 保留の切り替え、タブの未確認人数、評価項目の開閉
  await page.click('[data-tab=roster]');
  const chip = page.locator('[data-act=flagSel][data-key=hold]').nth(1);
  await chip.check(); await page.waitForTimeout(100); assert(await chip.isChecked());
  await page.click('[data-tab=scores]');
  assert((await page.locator('#grid td.who').nth(1).textContent()).includes('保留'));
  assert(Number(await page.locator('#tabs .badge').textContent()) > 0);
  await page.evaluate(() => { document.querySelector('#items').open = true; }); await page.waitForTimeout(100);
  const n = await page.locator('[data-act=itemName]').count();
  await page.click('[data-act=itemAdd]'); await page.waitForTimeout(100);
  assert(await page.locator('#items').evaluate(e => e.open));
  assert.strictEqual(await page.locator('[data-act=itemName]').count(), n + 1);
  await page.locator('#grid').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(tmp, 'grid.png') });
  await page.selectOption('#periodSel', 'year'); await page.click('[data-tab=result]');
  await page.screenshot({ path: path.join(tmp, 'res1366.png') });
  await page.selectOption('#periodSel', '1');
  for (const key of ['1', '2', 'year', 'report']) {
    await page.selectOption('#periodSel', key); await page.click('[data-tab=check]');
    assert(await page.locator('#main .scroll').evaluate(e => e.scrollWidth <= e.clientWidth), '要確認がはみ出す: ' + key);
  }
  await page.selectOption('#periodSel', '1');
  // Shift_JIS の CSV
  fs.writeFileSync(path.join(tmp, 'sjis.csv'), Buffer.from([0x94,0xd4,0x8d,0x86,0x2c,0x8e,0x81,0x96,0xbc,0x0a,0x31,0x2c,0x82,0xa0,0x0a]));
  await page.click('[data-tab=roster]'); await page.setInputFiles('#rosterFile', path.join(tmp, 'sjis.csv')); await page.waitForTimeout(200);
  assert((await page.textContent('#main')).includes('番号'));
  // 名簿: ひな形、Excel の読み込み、足す・直す・移す・転出・消す・保存
  await page.click('[data-act=impCancel]');
  await page.click('[data-act=wipe]');
  let got = page.waitForEvent('download'); await page.click('[data-act=template]');
  const tpl = path.join(tmp, 'tpl.xlsx'); await (await got).saveAs(tpl);
  await page.setInputFiles('#rosterFile', tpl); await page.waitForTimeout(300);
  assert((await page.textContent('#main')).includes('取り込む列を選ぶ'));
  const filled = await page.evaluate(async () => {
    const cell = (v, i, n) => `<c r="${'ABCD'[i]}${n}" t="inlineStr"><is><t>${v}</t></is></c>`;
    const rows = [['学年', '組', '番号', '氏名'], ['2', '1', '1', '見本 一郎'], ['2', '1', '3', '見本 三郎'], ['2', '2', '1', '見本 四郎'], ['特別支援', '知的', '1', '見本 五郎']];
    const xml = `<worksheet><sheetData>${rows.map((r, n) => `<row r="${n + 1}">${r.map((v, i) => cell(v, i, n + 1)).join('')}</row>`).join('')}</sheetData></worksheet>`;
    return Array.from(new Uint8Array(await zipStore([['xl/worksheets/sheet1.xml', xml]]).arrayBuffer()));
  });
  const xlsx = path.join(tmp, 'ros.xlsx'); fs.writeFileSync(xlsx, Buffer.from(filled));
  const classes = () => page.evaluate(() => data.classes.map(c => [c.name, c.students.map(s => s.no + s.name + (s.moved ? '(転出)' : ''))]));
  const load = async () => { await page.setInputFiles('#rosterFile', xlsx); await page.waitForTimeout(300); await page.click('[data-act=impRun]'); };
  await load();
  assert.deepStrictEqual(await classes(), [['1組', ['1見本 一郎', '3見本 三郎']], ['2組', ['1見本 四郎']], ['特別支援知的', ['1見本 五郎']]]);
  const sids = () => page.evaluate(() => data.classes.flatMap(c => c.students.map(s => s.sid)));
  assert.deepStrictEqual(await sids(), ['2101', '2103', '2201', '']);
  await page.selectOption('#classSel', { label: '1組' });
  await page.fill('#addNo', '２'); await page.fill('#addName', '見本 二郎'); await page.click('[data-act=stAdd]');
  assert.deepStrictEqual((await classes())[0][1], ['1見本 一郎', '2見本 二郎', '3見本 三郎']);
  await page.selectOption('#classSel', { label: '特別支援知的' });
  await page.click('[data-act=stEdit]'); await page.fill('#edClass', '1'); await page.fill('#edNo', '4'); await page.click('[data-act=stSave]');
  await load(); // 同じ名簿を入れ直しても、移した生徒は移した先のまま。足した生徒は名簿にないので確認が出る
  assert((await page.textContent('#main')).includes('消えてよい'));
  assert(!(await page.textContent('#main')).includes('見本 五郎、'));
  await page.check('#impOk'); await page.click('[data-act=impRun]');
  assert.deepStrictEqual((await classes())[0][1], ['1見本 一郎', '3見本 三郎', '4見本 五郎']);
  assert.strictEqual((await classes()).length, 2);
  await page.selectOption('#classSel', { label: '1組' });
  await page.locator('[data-act=flagSel][data-key=moved]').nth(1).check(); await page.waitForTimeout(100);
  await page.click('[data-tab=result]');
  assert((await page.locator('#main section[data-class]').textContent()).includes('(転出)'));
  await page.click('[data-tab=roster]');
  got = page.waitForEvent('download'); await page.click('[data-act=rosterSave]');
  const meibo = path.join(tmp, 'meibo.csv'); await (await got).saveAs(meibo);
  assert(fs.readFileSync(meibo, 'utf8').includes('2103,1組,3,見本 三郎,転出'));
  await page.locator('[data-act=stDel]').nth(2).click();
  assert.deepStrictEqual((await classes())[0][1], ['1見本 一郎', '3見本 三郎(転出)']);
  await page.screenshot({ path: path.join(tmp, 'roster.png') });
  console.log('名簿の画面の写真:', path.join(tmp, 'roster.png'));
  // 保存した名簿を入れ直すと学籍番号が残る。出席番号の列がない名簿は学籍番号から番号を出す
  await page.setInputFiles('#rosterFile', meibo); await page.waitForTimeout(300); await page.check('#impOk').catch(() => {}); await page.click('[data-act=impRun]');
  assert((await sids()).includes('2103'));
  await page.click('[data-act=wipe]');
  await page.fill('#paste', '学籍番号\t氏名\t所属学級\n2105\t見本 六郎\t2年1組'); await page.click('[data-act=pasteRead]'); await page.click('[data-act=impRun]');
  assert.deepStrictEqual(await classes(), [['1組', ['5見本 六郎']]]); assert.deepStrictEqual(await sids(), ['2105']);
  // 保存した名簿を空の状態に入れても、転出の印と学籍番号が残る
  await page.click('[data-act=wipe]');
  await page.setInputFiles('#rosterFile', meibo); await page.waitForTimeout(300); await page.click('[data-act=impRun]');
  assert((await classes()).flatMap(c => c[1]).includes('3見本 三郎(転出)')); assert((await sids()).includes('2103'));
  assert.deepStrictEqual(errors, []);
  console.log('画面のテスト OK');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
const html = fs.readFileSync(index, 'utf8');
const vers = [...html.matchAll(/ver (\d+\.\d+\.\d+)/g)].map(m => m[1]);
assert.deepStrictEqual(vers.slice(0, 3), ['0.8.0', '0.8.0', '0.8.0']); assert(html.includes('MIT License'));
console.log('版の表記 OK');
