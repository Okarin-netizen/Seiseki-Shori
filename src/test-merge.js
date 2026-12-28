// 先生ごとのファイルをまとめるテスト
const fs = require('fs'), assert = require('assert'), path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const C = new Function(read('core.js') + read('merge.js').split('/* ---------- 画面')[0] + ';return {defaultSettings,planMerge,evaluatePeriod,periodState,signature};')();
const index = path.join(__dirname, '..', 'index.html');
const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'seiseki-'));

// ---- 計算 ----
const copy = o => JSON.parse(JSON.stringify(o));
const S = (id, no, name, scores = {}) => ({ id, no, name, sid: '', skip: false, moved: false, off: false, kr: false, flag: false, memo: '', scores, periods: {} });
const base = () => ({ app: 'seiseki', version: 1, id: 'd1', year: '2026', grade: '2年', subject: '技術', settings: C.defaultSettings(), isSample: false,
  items: [{ id: 'i1', name: '中間 知識', vp: 'v1', max: 50, weight: 1, term: 1 }, { id: 'i2', name: 'ノート', vp: 'v3', max: 20, weight: 1, term: 1 }],
  classes: [{ id: 'c1', name: '1組', students: [S('s1', '1', '見本 一郎'), S('s2', '2', '見本 二郎')] }, { id: 'c2', name: '2組', students: [S('s3', '1', '見本 三郎'), S('s4', '2', '見本 四郎')] }] });
const st = (d, id) => d.classes.flatMap(c => c.students).find(s => s.id === id);
const make = f => { const d = base(); f(d); return d; };
const F = (label, f) => ({ label, d: make(f) });

// 担当のクラスが分かれていれば、そのまま足される。元のデータは変わらない
let mine = base(), a = F('A', d => { st(d, 's1').scores = { i1: 40, i2: 0 }; st(d, 's2').scores.i1 = '免'; }), b = F('B', d => { st(d, 's3').scores.i1 = 30; });
let p = C.planMerge(mine, [a, b]);
assert.deepStrictEqual(p.counts, { '1組': { A: 3 }, '2組': { B: 1 } });
assert.deepStrictEqual([p.left, p.changes, p.lost, p.asks, p.settings], [0, 4, [], [], []]);
assert.deepStrictEqual(['s1', 's2', 's3', 's4'].map(i => st(p.data, i).scores), [{ i1: 40, i2: 0 }, { i1: '免' }, { i1: 30 }, {}]);
assert.deepStrictEqual(mine, base());
// 同じファイルをもう一度まとめても、何も変わらない
assert.strictEqual(C.planMerge(p.data, [a, b]).changes, 0);

// 0点と空欄は区別する。食い違いは選ぶまで決めない。選んだ値が今の選択肢になければ、選んでいない扱い
mine = make(d => { st(d, 's1').scores.i1 = 40; });
a = F('A', d => { st(d, 's1').scores.i1 = 0; }); b = F('B', d => { st(d, 's1').scores.i1 = 40; });
p = C.planMerge(mine, [a, b]);
assert.deepStrictEqual([p.left, st(p.data, 's1').scores.i1], [1, 40]);
assert.deepStrictEqual(p.conflicts[0].values, [{ v: 40, from: ['今のデータ', 'B'] }, { v: 0, from: ['A'] }]);
const key = p.conflicts[0].key;
p = C.planMerge(mine, [a, b], { choice: { [key]: '0' } }); assert.deepStrictEqual([p.left, st(p.data, 's1').scores.i1], [0, 0]);
assert.strictEqual(C.planMerge(mine, [a, b], { choice: { [key]: '12' } }).left, 1);
// 今のデータが空欄で、2人の先生の点が違うときも選んでもらう
p = C.planMerge(base(), [a, b]); assert.deepStrictEqual([p.left, st(p.data, 's1').scores], [1, {}]);

// 年度・学年・教科が違うファイルと見本は入れない
for (const [k, v] of [['year', '2025'], ['grade', '1年'], ['subject', '数学'], ['isSample', true]]) {
  p = C.planMerge(base(), [F('X', d => { d[k] = v; st(d, 's1').scores.i1 = 1; })]);
  assert.deepStrictEqual([p.rejected.length, p.changes], [1, 0]);
}

// 別々に足した同じ名前の項目は1つに。満点が違えば入れない
const addItem = (id, max, sid, v) => d => { d.items.push({ id, name: '作品', vp: 'v2', max, weight: 1, term: 1 }); st(d, sid).scores[id] = v; };
p = C.planMerge(base(), [F('A', addItem('ia', 10, 's1', 8)), F('B', addItem('ib', 10, 's3', 9))]);
assert.deepStrictEqual([p.data.items.length, st(p.data, 's1').scores.ia, st(p.data, 's3').scores.ia, p.newItems.length], [3, 8, 9, 1]);
p = C.planMerge(base(), [F('A', addItem('ia', 10, 's1', 8)), F('B', addItem('ib', 20, 's3', 9))]);
assert.strictEqual(p.data.items.length, 3); assert.deepStrictEqual(st(p.data, 's3').scores, {}); assert(p.lost[0].includes('満点は20'));
p = C.planMerge(base(), [F('A', d => { d.items[0].max = 100; st(d, 's1').scores.i1 = 90; })]);
assert.deepStrictEqual([p.changes, p.lost.length], [0, 1]);
// 先生が項目を別のものに変えていたら、認めるまで入れない
b = F('B', d => { d.items[1].name = '作品'; st(d, 's3').scores.i2 = 15; });
p = C.planMerge(base(), [b]); assert.deepStrictEqual([p.asks.length, p.changes], [1, 0]);
p = C.planMerge(base(), [b], { ok: { [p.asks[0].key]: true } }); assert.strictEqual(st(p.data, 's3').scores.i2, 15);
// 今のデータにない観点の項目は入れない。観点の id が違っても名前が同じなら合わせる
p = C.planMerge(base(), [F('A', d => { d.settings.viewpoints[1].name = '技能'; addItem('ia', 10, 's1', 8)(d); })]);
assert.deepStrictEqual([p.changes, p.lost.length, p.settings], [0, 1, ['A']]);
p = C.planMerge(base(), [F('A', d => { d.settings.viewpoints[1].id = 'zz'; addItem('ia', 10, 's1', 8)(d); d.items[2].vp = 'zz'; })]);
assert.strictEqual(p.data.items[2].vp, 'v2');

// 生徒: 別に作った名簿は組・番号・氏名で合わせる。氏名が違えば認めるまで入れない。今いる組の知らない生徒は入れない
p = C.planMerge(base(), [F('A', d => { d.classes[0].students = [S('x1', '１', '見本　一郎', { i1: 5 }), S('x2', '2', '別人', { i1: 6 })]; })]);
assert.strictEqual(st(p.data, 's1').scores.i1, 5); assert.deepStrictEqual(st(p.data, 's2').scores, {}); assert(p.lost[0].includes('別人'));
a = F('A', d => { st(d, 's1').name = '見本 改名'; st(d, 's1').scores.i1 = 5; });
p = C.planMerge(base(), [a]); assert.deepStrictEqual([p.asks.length, p.changes], [1, 0]);
p = C.planMerge(base(), [a], { ok: { [p.asks[0].key]: true } }); assert.strictEqual(st(p.data, 's1').scores.i1, 5);
// 学籍番号が食い違う生徒は、氏名が同じでも結ばない
p = C.planMerge(make(d => { st(d, 's1').sid = '2101'; }), [F('A', d => { d.classes[0].students = [{ ...S('x1', '1', '見本 一郎', { i1: 5 }), sid: '2109' }]; })]);
assert.strictEqual(p.changes, 0);
// 今のデータにない組は組ごと加える。2つのファイルにあれば1つに合わせる
const third = (id, no, v) => d => { d.classes = [{ id: 'c' + id, name: '3組', students: [S('t' + id, '1', '見本 五郎', { i1: v[0] }), S('u' + id, '2', '見本 六郎', v[1] === undefined ? {} : { i1: v[1] })] }]; };
p = C.planMerge(base(), [F('A', third('a', 1, [10])), F('B', third('b', 1, [10, 20]))]);
assert.deepStrictEqual(p.data.classes.map(c => [c.name, c.students.length]), [['1組', 2], ['2組', 2], ['3組', 2]]);
assert.deepStrictEqual(p.data.classes[2].students.map(s => s.scores.i1), [10, 20]);
// 同じ生徒を、違う組の名前で二重に加えない
a = F('A', d => { d.classes = [{ id: 'cx', name: '2年1組', students: [S('x1', '1', '見本 一郎', { i1: 5 })] }]; });
p = C.planMerge(base(), [a]); assert.deepStrictEqual([p.asks.length, p.data.classes.length], [1, 2]);

// 保留・手直し・メモもまとめる。手直しの食い違いは選んでもらう
const over = v => d => { const s = st(d, 's1'); s.memo = 'メモ'; s.flag = true; s.periods[1] = { hold: false, override: { 3: { v1: v, h: 4 } }, reason: '', checked: '' }; };
p = C.planMerge(base(), [F('A', over('A'))]);
assert.deepStrictEqual([st(p.data, 's1').memo, st(p.data, 's1').flag, st(p.data, 's1').periods[1].override[3]], ['メモ', true, { v1: 'A', h: 4 }]);
p = C.planMerge(base(), [F('A', over('A')), F('B', over('B'))]); assert.strictEqual(p.left, 1);
// 確認済みは、中身が確認したときと同じときだけ引き継ぐ
const checked = d => { const s = st(d, 's1'); s.scores = { i1: 40 }; s.periods[1] = { hold: false, override: {}, reason: '', checked: '' }; s.periods[1].checked = C.signature(s, s.periods[1], C.evaluatePeriod(s, d.items, d.settings, '1')); };
assert(st(C.planMerge(base(), [F('A', checked)]).data, 's1').periods[1].checked);
assert(!C.periodState(st(C.planMerge(base(), [F('A', checked), F('B', d => { st(d, 's1').scores.i2 = 3; })]).data, 's1'), '1').checked);

// ---- 画面 ----
const { chromium } = require('playwright');
const runImport = require('./test-import.js');
const openFold = require('./test-open.js');
(async () => {
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const errors = [], url = require('url').pathToFileURL(index).href;
  const open = async () => {
    const page = await (await browser.newContext({ deviceScaleFactor: 2, acceptDownloads: true, viewport: { width: 1366, height: 768 } })).newPage();
    page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
    await page.addInitScript(() => { delete window.showSaveFilePicker; delete window.showOpenFilePicker; });
    await page.goto(url);
    return page;
  };
  const save = async (page, name) => { const [d] = await Promise.all([page.waitForEvent('download'), page.click('#btnSave').then(() => page.evaluate(() => { const b = document.querySelector('#passPlain'); if (b) b.click(); }))]); const to = path.join(tmp, name); await d.saveAs(to); return to; };
  const fill = async (page, name, col, v) => {
    const id = await page.evaluate(n => allStudents(data).find(s => s.name === n).id, name), box = page.locator(`input.score[data-id="${id}"]`).nth(col);
    await box.fill(v); await box.press('Tab'); await page.waitForTimeout(30);
  };
  const scores = page => page.evaluate(() => allStudents(data).map(s => Object.values(s.scores).join('/')));

  // もとのファイルを作って配る
  const main = await open();
  await main.click('[data-tab=data]'); assert(await main.locator('[data-act=mgPick]').isDisabled());
  await main.click('[data-tab=roster]');
  await openFold(main, 'read'); await main.fill('#paste', '学年\t組\t番号\t氏名\n2\t1\t1\t見本 一郎\n2\t1\t2\t見本 二郎\n2\t2\t1\t見本 三郎\n2\t2\t2\t見本 四郎');
  await main.click('[data-act=pasteRead]'); await runImport(main);
  await main.click('[data-act=titleEdit]'); await main.fill('#subject', '技術'); await main.press('#subject', 'Tab'); await main.waitForTimeout(50);
  await main.click('[data-tab=scores]'); await main.fill('#testName', '中間'); await main.fill('#testMax-v1', '50'); await main.click('[data-act=testAdd]');
  const handout = await save(main, 'もと.seiseki');

  // 2人の先生が、別のパソコンで自分のクラスを入れる。1か所だけ食い違わせる
  const teacher = async (name, rows) => {
    const page = await open();
    await page.setInputFiles('#fileOpen', handout); await page.waitForTimeout(200); await page.click('[data-tab=scores]'); await page.selectOption('#classSel', 'all');
    for (const [who, v] of rows) await fill(page, who, 0, v);
    const to = await save(page, name); await page.context().close(); return to;
  };
  const fa = await teacher('1組の先生.seiseki', [['見本 一郎', '40'], ['見本 二郎', '0']]);
  const fb = await teacher('2組の先生.json', [['見本 三郎', '30'], ['見本 四郎', '免'], ['見本 二郎', '12']]);
  const broken = path.join(tmp, 'こわれた.json'); fs.writeFileSync(broken, '{"a":1}');

  await main.click('[data-tab=data]');
  await main.setInputFiles('#mergeFiles', [fa, fb, broken]); await main.waitForSelector('#mgTable');
  assert.deepStrictEqual(await scores(main), ['', '', '', '']); // 見ただけでは入らない
  assert((await main.locator('#merge .alert.bad').innerText()).includes('こわれた'));
  assert(await main.locator('[data-act=mgRun]').isDisabled());
  assert(await main.evaluate(() => $('#merge h2').getBoundingClientRect().top >= $('header').getBoundingClientRect().bottom)); // 見出しが上の帯に隠れない
  await main.screenshot({ path: path.join(tmp, 'merge.png') });
  assert.strictEqual(await main.locator('#mgDiff tr').count(), 2);
  await main.selectOption('[data-act=mgChoice]', '12'); await main.waitForTimeout(50);
  await main.click('[data-act=mgAll][data-from="1組の先生"]');
  assert.strictEqual(await main.inputValue('[data-act=mgChoice]'), '0');
  assert.strictEqual(await main.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await main.click('[data-act=mgRun]');
  assert.deepStrictEqual(await scores(main), ['40', '0', '30', '免']);
  // 元に戻せる。控えにも残る
  await main.click('[data-act=undo]'); assert.deepStrictEqual(await scores(main), ['', '', '', '']);
  await main.click('[data-act=undo]'); assert.deepStrictEqual(await scores(main), ['40', '0', '30', '免']);
  assert(await main.evaluate(() => snapKeys(data.id).some(k => readEntry(k).meta.label === 'ファイルをまとめる操作の前')));
  await main.reload(); assert.deepStrictEqual(await scores(main), ['40', '0', '30', '免']);

  // 選んでいる途中で別のデータに移ったら、そちらには入れない
  await main.click('[data-tab=data]'); await main.setInputFiles('#mergeFiles', [fa]); await main.waitForSelector('#mgTable');
  await main.click('[data-act=bookNew]'); await main.click('[data-tab=data]');
  assert.strictEqual(await main.locator('#mgTable').count(), 0);
  assert.deepStrictEqual(errors, []);
  console.log('ファイルをまとめるテスト OK 写真:', tmp);
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
