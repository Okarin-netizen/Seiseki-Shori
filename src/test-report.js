// 分布と平均、1人分の内訳、成績一覧、校務との照らし合わせのテスト
const fs = require('fs'), assert = require('assert'), path = require('path');
const index = path.join(__dirname, '..', 'index.html');
const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'seiseki-'));
const { chromium } = require('playwright');
const openFold = require('./test-open.js');
const C = new Function(fs.readFileSync(__dirname + '/core.js', 'utf8') + ';return {defaultSettings,distribution,itemMean,readSchoolTable,compareSchool,evaluatePeriod,parseTable,splitTable};')();

// 分布: 転出は数えない。評価の出ない生徒は空欄に入る
const S = C.defaultSettings();
const items = ['v1', 'v2', 'v3'].map(vp => ({ id: vp, vp, term: 1, max: 100, weight: 1 }));
const pupil = (no, score, more = {}) => ({ id: 's' + no, no: String(no), name: `見本 ${'一二三四五六七八九十'[no - 1]}郎`, scores: score === null ? {} : { v1: score, v2: score, v3: score }, periods: {}, ...more });
const four = [pupil(1, 90), pupil(2, 60), pupil(3, 90, { moved: true }), pupil(4, null), pupil(5, 90, { skip: true })];
let d = C.distribution(four, items, S, '1');
assert.deepStrictEqual(d, { n: 4, h: { 5: 2, 4: 0, 3: 1, 2: 0, 1: 0, '': 1 }, ...Object.fromEntries(['v1', 'v2', 'v3'].map(v => [v, { A: 2, B: 1, C: 0, '': 1 }])) });
// 平均: 0点は入れ、免・空欄・転出は除く
const m = [{ scores: { a: 0 } }, { scores: { a: 45 } }, { scores: { a: '免' } }, { scores: {} }, { scores: { a: 50 }, moved: true }];
assert.deepStrictEqual(C.itemMean(m, 'a'), { n: 2, mean: 22.5 }); assert.strictEqual(C.itemMean([], 'a').mean, null);
// 内訳に使う途中の値
let r = C.evaluatePeriod(four[1], items, S, '1');
assert.strictEqual(r.sum, 6); assert.deepStrictEqual(r.vp.v1.cuts, [80, 50]);
const two = [1, 2].flatMap(t => ['v1', 'v2', 'v3'].map(vp => ({ id: vp + t, vp, term: t, max: 100, weight: 1 })));
const SA = Object.assign(C.defaultSettings(), { terms: 2, yearMethod: 'average' });
r = C.evaluatePeriod({ scores: Object.fromEntries(two.map(i => [i.id, i.term === 1 ? 90 : 60])), periods: {} }, two, SA, 'year');
assert.strictEqual(r.vp.v1.mean, 2.5); assert.strictEqual(r.hyoteiMean, 4); assert.deepStrictEqual(r.parts.map(p => p.term), [1, 2]);

// 照らし合わせ。空の行を残して読む
assert.strictEqual(C.splitTable('A\t5\n\t\nB\t3\n').length, 3); assert.strictEqual(C.parseTable('A\t5\n\t\nB\t3\n').length, 2);
const cols = [{ key: 'v1', label: '知識・技能' }, { key: 'v2', label: '思考・判断・表現' }, { key: 'v3', label: '主体的に学習に取り組む態度' }, { key: 'h', label: '評定' }];
const g = [['A', 'A', 'A', 5], ['B', 'A', 'B', 3], ['', '', '', ''], ['C', 'C', 'C', 1], ['A', 'B', 'A', 4], ['B', 'B', 'B', 3], ['B', 'C', 'B', 3], ['A', 'A', 'B', 4]];
const list = g.map((_, i) => pupil(i + 1, 0)), want = (s, k) => g[list.indexOf(s)][cols.findIndex(c => c.key === k)];
const check = (text, students = list, picked) => { const t = C.readSchoolTable(text, students, S.viewpoints, cols, picked); return { t, ...(t.count ? {} : C.compareSchool(t, want)) }; };
const tsv = rows => rows.map(x => x.join('\t')).join('\r\n') + '\r\n';
const clean = x => { assert(!x.t.count); assert.deepStrictEqual([x.diffs, x.shift, x.t.missing, x.t.unknown, x.t.nameDiff, x.outFilled], [[], null, [], [], [], []]); assert.strictEqual(x.keys.length, 4); };
// 評価の列だけ。全角や、後ろの余分な空行も同じとみなす
let x = check(tsv(g)); clean(x); assert(x.t.byRow); assert.strictEqual(x.n, 8);
clean(check(tsv(g).replace(/A/g, 'Ａ').replace(/5/g, '５') + '\t\t\t\r\n\r\n'));
// 番号・氏名・見出し付き。並びが違っても生徒ごとに比べる。学年と組の列は評価とみなさない
const full = g.map((y, i) => ['2', '1', list[i].no, list[i].name, ...y]);
clean(check(tsv(full))); clean(check(tsv([...full].reverse())));
clean(check(tsv([['学年', '組', '番号', '氏名', '主体的に学習に取り組む態度', '思考・判断・表現', '知識・技能', '評定'], ...full.map(f => [f[0], f[1], f[2], f[3], f[6], f[5], f[4], f[7]])])));
clean(check(tsv(full.map(f => [f[2], ...f[3].split(' '), ...f.slice(4)])))); // 姓と名が別の列
clean(check(tsv(full.map(f => [f[2], ...f.slice(4)])))); // 番号だけ
// 1マス違い
const one = g.map(y => [...y]); one[4][1] = 'C';
x = check(tsv(one)); assert.deepStrictEqual(x.diffs, [{ student: list[4], key: 'v2', app: 'B', school: 'C' }]); assert.strictEqual(x.shift, null);
// 1行ずれ(4番から下へ、2番から上へ)
const blank = ['', '', '', ''];
x = check(tsv([...g.slice(0, 3), blank, ...g.slice(3, 7)])); assert.deepStrictEqual(x.shift, { student: list[3], step: 1 });
x = check(tsv([...g.slice(0, 1), ...g.slice(2), blank])); assert.deepStrictEqual(x.shift, { student: list[1], step: -1 });
// 行の数が合わなければ比べない
x = check(tsv(g.slice(0, 7))); assert.deepStrictEqual(x.t.count, { got: 7, want: 8 });
// 校務に入力しない生徒: 行があってもなくても比べられ、値が入っていれば知らせる
const skip = list.map((s, i) => (i === 4 ? Object.assign(s, { skip: true }) : s));
clean(check(tsv(g.filter((_, i) => i !== 4)), skip)); clean(check(tsv(g.map((y, i) => (i === 4 ? blank : y))), skip));
x = check(tsv(g), skip); assert.deepStrictEqual([x.diffs, x.outFilled], [[], [list[4]]]);
delete list[4].skip;
// いない生徒、知らない行、氏名の違い、列を選べないとき
x = check(tsv(full.slice(1))); assert.deepStrictEqual(x.t.missing, [list[0]]);
x = check(tsv([...full, ['2', '1', '40', '知らない 人', 'A', 'A', 'A', 5]])); assert.deepStrictEqual(x.t.unknown, ['40 知らない人']);
x = check(tsv(full.map((f, i) => (i ? f : ['2', '1', '1', '見木 一郎', ...f.slice(4)])))); assert.deepStrictEqual(x.t.nameDiff.map(n => n.student), [list[0]]); assert.deepStrictEqual(x.diffs, []);
x = check(tsv(full.map(f => f.slice(2, 6)))); assert.deepStrictEqual(x.t.map, { v1: -1, v2: -1, v3: -1, h: -1 });
x = check(tsv(full.map(f => f.slice(2, 6))), list, { v1: 2, v2: 3 }); assert.deepStrictEqual([x.keys, x.diffs], [['v1', 'v2'], []]);
console.log('分布と照らし合わせの計算 OK');

(async () => {
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const ctx = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'], viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', e => e.type() === 'error' && errors.push(e.text()));
  page.on('dialog', e => e.accept());
  await page.goto(require('url').pathToFileURL(index).href);
  const shot = name => page.screenshot({ path: path.join(tmp, name + '.png'), fullPage: true });
  const view = v => page.click(`[data-act=resView][data-v=${v}]`);
  const text = s => page.locator(s).innerText();
  const fits = async name => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.scroll,.cards>div')].every(e => e.scrollWidth <= e.clientWidth)), '横にはみ出す: ' + name);
  await openFold(page, 'read'); await page.click('[data-act=sample]'); await page.click('[data-tab=result]');

  // 分布: 画面の人数が、得点の表の評価を数えた人数と同じ
  await view('stats'); await fits('分布'); await shot('stats');
  const shown = await page.locator('[data-dist=h] tr').nth(1).locator('td').allInnerTexts();
  const counted = await page.evaluate(() => [5, 4, 3, 2, 1].map(k => data.classes[0].students.filter(s => ev(s).hyotei === k).length));
  assert.deepStrictEqual(shown.slice(1, 6).map(t => parseInt(t, 10)), counted); assert.strictEqual(await page.locator('[data-dist=h] tr').count(), 4);
  assert.strictEqual(await page.locator('[data-means] tr').count(), 7);
  // 基準を試す: 試している間は評価が変わらず、「この基準に変える」で変わり、元に戻せる
  const cuts = () => page.evaluate(() => [data.settings.rateCuts[3][0], distribution(allStudents(data), data.items, data.settings, period).v1.A]);
  const before = await cuts();
  await page.click('#trial summary'); await page.fill('[data-act=trial][data-key=rate][data-i="0"]', '60'); await page.press('[data-act=trial][data-key=rate][data-i="0"]', 'Tab'); await page.waitForTimeout(100);
  assert.deepStrictEqual(await cuts(), before); assert((await text('#trialResult')).includes('→')); await fits('試す'); await shot('trial');
  await page.click('[data-act=trialApply]');
  const after = await cuts(); assert.strictEqual(after[0], 60); assert(after[1] > before[1]);
  await page.click('[data-act=undo]'); assert.deepStrictEqual(await cuts(), before);
  await page.click('#trial summary'); await page.fill('[data-act=trial][data-key=rate][data-i="0"]', '40'); await page.press('[data-act=trial][data-key=rate][data-i="0"]', 'Tab'); await page.waitForTimeout(100);
  assert.strictEqual(await page.locator('[data-act=trialApply]').count(), 0); await page.click('[data-act=trialReset]');
  // 設定の画面で基準を変えたあとに、古い数字が「試している基準」として残らない
  await page.click('[data-tab=settings]'); await page.fill('[data-act=rateCut][data-i="0"]', '75'); await page.click('h1'); await page.waitForTimeout(100);
  await page.click('[data-tab=result]'); assert.strictEqual(await page.inputValue('[data-act=trial][data-key=rate][data-i="0"]'), '75'); assert.strictEqual(await page.locator('#trialResult').count(), 0);

  // 1人分の内訳: 要確認の氏名から開く。手直しと理由が載り、メモは載らない
  await page.click('[data-tab=check]'); await page.locator('[data-act=sheetOpen]', { hasText: '木村' }).first().click();
  assert((await text('#sheet')).includes('木村')); assert(!(await text('#sheet')).includes('出席の状況'));
  await page.evaluate(() => { const s = findStudent(sheetId); s.scores = { i1: 40, i2: '免', i3: 30.5, i4: 20, i5: 18 }; data.items[0].weight = 2; Object.assign(editState(s), { override: { 3: { v2: 'A' } }, reason: '作品がよい' }); changed(); render(); });
  let body = await text('#sheet');
  for (const t of ['80 / 100', '80.0%', '50.5 / 100', '50.5%', '免', '未入力', 'A: 75%以上', '自動では B', '思考・判断・表現: B → A', '理由: 作品がよい', 'A(3) + A(3) + A(3) = 9']) assert(body.includes(t), t + '\n' + body);
  await fits('内訳'); await shot('sheet');
  await page.click('[data-act=sheetMove][data-d="1"]'); assert(!(await text('#sheet')).includes('木村'));
  await page.selectOption('[data-act=sheetPick]', { index: 2 }); await page.waitForTimeout(100); assert((await text('#sheet')).includes('保留のため'));
  await page.selectOption('[data-act=sheetPick]', { index: 0 }); await page.selectOption('#periodSel', 'year'); await page.click('[data-tab=settings]'); await page.selectOption('[data-act=yearMethod]', 'average'); await page.waitForTimeout(100);
  await page.fill('[data-act=termWeight][data-t="3"]', '0'); await page.click('h1'); await page.waitForTimeout(100);
  await page.click('[data-tab=result]'); assert((await text('#sheet')).includes('を四捨五入')); await shot('average');
  assert.deepStrictEqual(await page.evaluate(() => [2.4967, 2.5, 1.15, 3].map(meanText)), ['2.49', '2.5', '1.15', '3']); // 平均の表示は切り捨て
  await page.click('[data-tab=settings]'); await page.selectOption('[data-act=yearMethod]', 'scores'); await page.check('[data-act=basis][value=points]'); await page.waitForTimeout(100);
  await page.click('[data-tab=result]'); assert((await text('#sheet')).includes('点以上')); await shot('points');
  await view('stats'); assert.strictEqual(await page.locator('[data-act=trial][data-key=rate]').count(), 0);

  // 印刷: 1人分は1枚、40人のクラスの一覧も1クラス1枚に収まる
  const pages = async () => { const b = await page.pdf({ preferCSSPageSize: true }); return (b.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) || []).length; };
  await page.click('[data-tab=settings]'); await page.check('[data-act=basis][value=rate]'); await page.click('[data-tab=result]');
  await page.evaluate(() => { window.printed = 0; window.print = () => { window.printed++; }; });
  await view('sheet'); await page.selectOption('#periodSel', '1'); assert.strictEqual(await pages(), 1);
  await page.click('[data-act=print]'); assert.strictEqual(await page.evaluate(() => window.printed), 1);
  await page.evaluate(() => { for (const c of data.classes) while (c.students.length < 40) c.students.push({ ...JSON.parse(JSON.stringify(c.students[c.students.length % 12])), id: uid('s'), no: String(c.students.length + 1) }); render(); });
  await view('list'); await page.selectOption('#classSel', 'all'); await page.selectOption('#periodSel', 'year');
  await fits('一覧'); assert.strictEqual(await page.locator('.paper').count(), 2); assert.strictEqual(await pages(), 2);
  await page.pdf({ path: path.join(tmp, 'list.pdf'), preferCSSPageSize: true }); await shot('list');

  // 照らし合わせ: アプリでコピーした表をそのまま貼れば「同じ」、1行ずらすと知らせる
  await page.click('[data-tab=data]'); await page.click('[data-act=wipe]'); await page.click('[data-tab=roster]'); await openFold(page, 'read'); await page.click('[data-act=sample]'); await page.selectOption('#classSel', { index: 1 });
  await page.click('[data-tab=result]'); await view('transfer'); await page.click('[data-act=copyAll]'); await page.waitForTimeout(200);
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  const run = async t => { if (!(await page.locator('.verify').evaluate(e => e.open))) await page.click('.verify summary'); await page.fill('.verify textarea', t); await page.click('[data-act=verifyRun]'); };
  await run(clip); assert((await text('[data-verdict=ok]')).includes('11人の4列')); await fits('照合');
  await run(clip.split('\r\n').slice(0, 10).join('\r\n')); assert((await text('[data-verdict=count]')).includes('10行'));
  await page.evaluate(() => { const s = data.classes[0].students; s.forEach((p, i) => { p.periods[1] = { hold: false, override: { 3: { v1: 'ABC'[i % 3], h: i % 5 + 1 } }, reason: '', checked: '' }; }); changed(); render(); });
  const app = await page.evaluate(() => tsv(data.classes[0].students.filter(s => !isOut(s))).split('\r\n'));
  await run([...app.slice(0, 4), '\t\t\t', ...app.slice(4, 10)].join('\r\n'));
  assert((await text('[data-verdict=shift]')).includes('1行下')); await shot('verify');
  // 貼った表は控えに残らない
  assert(!(await page.evaluate(() => JSON.stringify({ ...localStorage }))).includes('"picked"'));
  assert.deepStrictEqual(errors, []);
  console.log('分布と内訳のテスト OK 写真:', tmp);
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
