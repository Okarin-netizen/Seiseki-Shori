// 採点結果の取り込みと、評価項目の使い回しのテスト
const fs = require('fs'), assert = require('assert'), path = require('path');
const index = path.join(__dirname, '..', 'index.html');
const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'seiseki-'));
const { chromium } = require('playwright');
const runImport = require('./test-import.js');
const openFold = require('./test-open.js');
const C = new Function(fs.readFileSync(__dirname + '/core.js', 'utf8') + ';return {defaultSettings,parseTable,readScoreTable,matchScores,scoreCells,guessVp,vpShort,testNameOf,copyItems};')();

// 電子採点システム君の採点表(21_analysis_csv.js の scCsv)と同じ形。氏名は架空
const line = a => a.map(x => `"${x}"`).join(',');
const K = '知識・技能', T = '思考・判断・表現';
const pupil = (sid, name, k, t, { state = '', q2 = '1' } = {}) => state === '欠席' || state === '転出'
  ? line([sid, name, state === '欠席' ? '*' : '転出', '', '', state, '', '', '', '', '', '', '', '', '', '', ''])
  : line([sid, name, k + t, '1', '50.0', state, k, t, '61.5', 'B', '61.5', 'B', 'ア', q2, '○', 'x.jpg', '1']);
const csv = (pupils, maxK = 50, maxT = 50) => '\uFEFF' + [
  line(['学籍番号', '氏名', '得点', '順位', '偏差値', '区分', K, T, `${K} 得点率(%)`, `${K} 判定`, `${T} 得点率(%)`, `${T} 判定`, '1', '2（記述）', '1正誤', 'ファイル', 'ページ']),
  line(['正解（満点）', '', maxK + maxT, '', '', '', maxK, maxT, '100', '', '100', '', 'ア', '2', '', '', '']),
  ...pupils, '',
  line(['問', '正答', '配点', '観点', '正答数', '正答率(%)', '無答数', '複数マーク数']), line(['2101', 'ア', '1', K, '5', '71.4', '0', '0']), '',
  line(['区分', '人数', '平均点', '標準偏差', '最高点', '最低点', `${K} 平均`, `${T} 平均`]), line(['全体', '6', '17', '2', '22', '15', '8', '9']), '',
  line(['観点', '満点', '平均点']), line([K, '50', '30'])
].join('\r\n');

// 読み取り: 満点の行、観点の列、下に続く集計を読まないこと
let t = C.readScoreTable(C.parseTable(csv([pupil('2101', '見本 一郎', 40, 30.5), pupil('2102', '見本 二郎', 1, 2, { q2: '未採点' })])));
assert(t.saiten); assert.strictEqual(t.rows.length, 2);
assert.deepStrictEqual(t.cols.map(c => [c.label, c.max, t.rows[0].cells[c.i]]), [[K, 50, '40'], [T, 50, '30.5']]);
assert.deepStrictEqual(t.rows.map(r => r.pending), [false, true]);
// 観点を付けていないテストは、得点の列だけを出す
t = C.readScoreTable(C.parseTable('学籍番号,得点,順位,偏差値,区分,1\n正解（満点）,26,,,,ア\n2101,12,1,50,,ア\n\n区分,人数\n全体,1'));
assert.deepStrictEqual(t.cols.map(c => [c.label, c.max]), [['得点', 26]]); assert.strictEqual(t.rows.length, 1); assert(!t.hasName);
// 番号と氏名の表。見分ける列がなければ読まない
t = C.readScoreTable(C.parseTable('組,番号,氏名,ふりがな,知識,ノート\n1,1,見本 一郎,みほん,30,A\n1,2,見本 二郎,みほん,欠,B'));
assert.deepStrictEqual(t.cols.map(c => c.label), ['知識']); assert(!t.saiten);
assert.strictEqual(C.readScoreTable([['氏名', '点'], ['見本', '1']]), null);
assert.strictEqual(C.readScoreTable([['1', '2']]), null);

// 照らし合わせ
const S = (sid, no, name) => ({ sid, no, name, scores: {} });
const people = [{ s: S('2101', '1', '見本 一郎'), cname: '1組' }, { s: S('', '2', '見本 二郎'), cname: '1組' }, { s: S('2202', '2', '見本 二郎'), cname: '2組' }, { s: S('2203', '3', '同番 一'), cname: '2組' }, { s: S('2203', '4', '同番 二'), cname: '2組' }];
const R = (sid, no, name, k = '') => ({ sid, no, name, cls: { g: '', k }, state: '', pending: false, cells: [] });
const M = rows => C.matchScores(rows, people).map(m => (m.why ? m.why : m.student.name + (m.nameDiff ? '?' : '')));
assert.deepStrictEqual(M([R('２１０１', '', '見本　一郎')]), ['見本 一郎']);
assert.deepStrictEqual(M([R('2101', '', '別人')]), ['見本 一郎?']);
assert(M([R('2203', '', '同番 一')])[0].includes('2人以上')); assert(M([R('9999', '', '見本 一郎')])[0].includes('名簿にいません'));
assert.deepStrictEqual(M([R('2101', '', '見本 一郎'), R('2101', '', '見本 一郎')]).map(x => x.includes('2つ以上')), [true, true]);
assert.strictEqual(C.matchScores([R('', '2', '見本 二郎', '2')], people)[0].student, people[2].s);
assert(M([R('', '2', '見本 二郎')])[0].includes('2人以上')); // 組がないと決められない
assert.strictEqual(C.matchScores([R('2102', '2', '見本 二郎', '1')], people)[0].student, people[1].s);
assert(M([R('2299', '2', '見本 二郎', '2')])[0].includes('名簿にいません')); // 学籍番号が食い違う生徒は結ばない

// 入れる点
const cell = (v, before, absent, state = '') => C.scoreCells({ row: { cells: [v], state }, student: { scores: before === undefined ? {} : { a: before } } }, [{ i: 0, max: 50, itemId: 'a' }], absent);
assert.deepStrictEqual(cell('0').cells, [{ n: 0, before: undefined, after: 0 }]);
assert.deepStrictEqual(cell('', 30).cells, []); assert.deepStrictEqual(cell('30', 30).cells, []);
assert(cell('51').errors[0].includes('満点の50')); assert(cell('-1').errors.length); assert.deepStrictEqual(cell('51').cells, []);
assert.deepStrictEqual(cell('', undefined, true, '欠席').cells[0].after, '免'); assert.deepStrictEqual(cell('', 30, true, '欠席').cells, []);
assert.deepStrictEqual(cell('', undefined, false, '欠席').cells, []); assert.deepStrictEqual(cell('30', undefined, true, '転出').cells, []);

// 名前と観点
const vps = C.defaultSettings().viewpoints;
assert.deepStrictEqual([K, '中間 思考', '態度', '知識 得点率(%)', '得点'].map(x => C.guessVp(x, vps)), ['v1', 'v2', 'v3', '', '']);
assert.deepStrictEqual(vps.map(v => C.vpShort(vps, v.id)), ['知識', '思考', '主体']);
assert.strictEqual(C.testNameOf('採点結果_2学期_中間_交流の生徒_20261224 (1).csv'), '2学期_中間');
let id = 0;
const copied = C.copyItems([{ id: 'a', name: '1学期中間', vp: 'v1', term: 1, max: 40, weight: 2 }, { id: 'b', name: 'ノート', vp: 'v3', term: 1, max: 20, weight: 1 }, { id: 'c', name: 'ノート', vp: 'v3', term: 2, max: 10, weight: 1 }], 1, 2, { 1: '1学期', 2: '2学期' }, () => `n${id++}`);
assert.deepStrictEqual(copied, [{ id: 'n0', name: '2学期中間', vp: 'v1', term: 2, max: 40, weight: 2 }]);

(async () => {
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const errors = [], said = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => { said.push(d.message()); d.accept(); });
  await page.goto(require('url').pathToFileURL(index).href);
  await openFold(page, 'read'); await page.fill('#paste', '学年\t組\t番号\t氏名\n2\t1\t1\t見本 一郎\n2\t1\t2\t見本 二郎\n2\t1\t3\t見本 三郎\n2\t1\t4\t見本 四郎\n2\t2\t1\t見本 五郎\n2\t2\t2\t見本 六郎');
  await page.click('[data-act=pasteRead]'); await runImport(page); await page.click('[data-tab=scores]');
  const put = async (name, text) => { fs.writeFileSync(path.join(tmp, name), text); await page.setInputFiles('#scoreFile', path.join(tmp, name)); await page.waitForTimeout(200); };
  const main = () => page.textContent('#main');
  const scores = () => page.evaluate(() => Object.fromEntries(data.classes.flatMap(c => c.students).map(s => [s.name, shownItems().map(i => s.scores[i.id] ?? '')])));
  const items = () => page.evaluate(() => shownItems().map(i => [i.name, i.vp, i.max]));

  // 1組の採点表: 合わない行と氏名の違いは入れず、欠席は選んで「免」にする
  const first = [pupil('2101', '見本 一郎', 40, 30.5), pupil('2102', '別の 生徒', 20, 20), pupil('2103', '見本 三郎', '', '', { state: '欠席' }), pupil('2109', '見本 九郎', 10, 10)];
  await put('採点結果_中間テスト_20261224.csv', csv(first));
  let text = await main();
  for (const x of ['2109 見本 九郎: この学籍番号の生徒が名簿にいません', '番号は合うが氏名が違う生徒 1人', '欠席の生徒 1人', 'ファイルにいない生徒 1人', '見本 四郎']) assert(text.includes(x), x);
  assert(!text.includes('見本 五郎'), '読んでいない組の生徒は出さない');
  assert.deepStrictEqual(await items(), []); // 確かめる間は何も入れない
  await page.screenshot({ path: path.join(tmp, 'import.png'), fullPage: true });
  await page.check('[data-act=scAbsent]'); await page.waitForTimeout(50);
  await page.click('[data-act=scRun]');
  assert.deepStrictEqual(await items(), [['中間テスト 知識', 'v1', 50], ['中間テスト 思考', 'v2', 50]]);
  assert.deepStrictEqual(await scores(), { '見本 一郎': [40, 30.5], '見本 二郎': ['', ''], '見本 三郎': ['免', '免'], '見本 四郎': ['', ''], '見本 五郎': ['', ''], '見本 六郎': ['', ''] });
  // 元に戻すと項目ごと消える。もう一度戻すと入る
  await page.click('[data-act=undo]'); assert.deepStrictEqual(await items(), []);
  await page.click('[data-act=undo]'); assert.strictEqual((await items()).length, 2);
  // 2組の採点表は、同じテスト名なら同じ項目に入る
  await put('採点結果_中間テスト_20261224.csv', csv([pupil('2201', '見本 五郎', 0, 50), pupil('2202', '見本 六郎', 51, 5)]));
  assert((await main()).includes('51点は満点の50を超えています'));
  await page.click('[data-act=scRun]');
  assert.strictEqual((await items()).length, 2);
  assert.deepStrictEqual((await scores())['見本 五郎'], [0, 50]); assert.deepStrictEqual((await scores())['見本 六郎'], ['', 5]);
  // 採点し直した表: 変わる点は印を付けるまで入れない。氏名の違いも印を付ければ入る
  await put('採点結果_中間テスト_20261225.csv', csv([pupil('2101', '見本 一郎', 45, 30.5), first[1]]));
  assert((await main()).includes('採点結果を 1学期 に入れる'));
  await page.fill('[data-act=scTest]', '中間テスト'); await page.check('[data-act=scName]'); await page.waitForTimeout(50);
  assert((await main()).includes('すでに入っている 1か所が変わります'));
  await page.click('[data-act=scRun]'); assert.strictEqual((await scores())['見本 一郎'][0], 40);
  await page.check('[data-act=scOver]'); await page.waitForTimeout(50); await page.click('[data-act=scRun]');
  assert.deepStrictEqual((await scores())['見本 一郎'], [45, 30.5]); assert.deepStrictEqual((await scores())['見本 二郎'], [20, 20]);
  // 満点が違えば入れない。別の項目にすれば入る
  await put('採点結果_中間テスト_20261224.csv', csv([pupil('2101', '見本 一郎', 10, 10)], 60, 50));
  assert(await page.isDisabled('[data-act=scRun]')); assert((await main()).includes('満点は60ですが'));
  await page.locator('[data-act=scTarget]').first().selectOption('new'); await page.waitForTimeout(50);
  assert(await page.isEnabled('[data-act=scRun]'));
  // 「書きかえてよい」は、学期を変えたら付け直し
  await page.check('[data-act=scOver]'); await page.waitForTimeout(50);
  await page.selectOption('#periodSel', 'year'); assert(await page.isDisabled('[data-act=scRun]'));
  await page.selectOption('#periodSel', '2'); assert.strictEqual(await page.locator('[data-act=scOver]').count(), 0);
  await page.click('[data-act=scCancel]'); assert.deepStrictEqual(await items(), []);

  // ほかの学期から写す、テスト1回分を足す、順番を入れ替える
  await page.click('[data-act=itemCopy]');
  assert.deepStrictEqual((await items()).map(i => i[0]), ['中間テスト 知識', '中間テスト 思考']);
  assert.deepStrictEqual((await scores())['見本 一郎'], ['', '']);
  await page.click('#items summary'); await page.click('[data-act=itemCopy]'); assert.strictEqual((await items()).length, 2); // 2回押しても増えない
  await page.evaluate(() => { document.querySelector('#items').open = true; });
  await page.fill('#testName', '期末テスト'); await page.fill('#testMax-v1', '60'); await page.fill('#testMax-v2', '40'); await page.click('[data-act=testAdd]');
  /* 足したテストの、最初のマスにカーソルが移る */
  await page.waitForTimeout(100); assert.deepStrictEqual(await page.evaluate(() => [document.activeElement.dataset.r, itemById(document.activeElement.dataset.item).name]), ['0', '期末テスト 知識']);
  await page.click('#items summary');
  assert.deepStrictEqual((await items()).slice(2), [['期末テスト 知識', 'v1', 60], ['期末テスト 思考', 'v2', 40]]);
  await page.locator('[data-act=itemMove][data-d="-1"]').nth(2).click(); await page.locator('[data-act=itemMove][data-d="-1"]').nth(1).click();
  assert.deepStrictEqual((await items()).map(i => i[0]), ['期末テスト 知識', '中間テスト 知識', '中間テスト 思考', '期末テスト 思考']);
  assert((await page.locator('#grid thead tr').nth(1).locator('th').first().textContent()).startsWith('期末テスト 知識'));
  await page.screenshot({ path: path.join(tmp, 'items.png') });

  // 番号と氏名のある Excel。満点は画面で入れる
  const bytes = await page.evaluate(async () => {
    const rows = [['組', '番号', '氏名', 'レポート'], ['1', '1', '見本 一郎', '18'], ['2', '1', '見本 五郎', '欠席'], ['2', '2', '見本 六郎', 'A']];
    const xml = `<worksheet><sheetData>${rows.map((r, n) => `<row r="${n + 1}">${r.map((v, i) => `<c r="${'ABCD'[i]}${n + 1}" t="inlineStr"><is><t>${v}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`;
    return Array.from(new Uint8Array(await zipStore([['xl/worksheets/sheet1.xml', xml]]).arrayBuffer()));
  });
  await put('レポート.xlsx', Buffer.from(bytes));
  assert(await page.isDisabled('[data-act=scRun]'));
  await page.selectOption('[data-act=scVp]', 'v3'); await page.waitForTimeout(50);
  assert((await main()).includes('満点を入れてください'));
  await page.fill('[data-act=scMax]', '20'); await page.press('[data-act=scMax]', 'Tab'); await page.waitForTimeout(50);
  assert((await main()).includes('「A」は読み取れません'));
  await page.click('[data-act=scRun]');
  assert.deepStrictEqual((await items()).pop(), ['レポート', 'v3', 20]);
  assert.strictEqual((await scores())['見本 一郎'].pop(), 18); assert.strictEqual((await scores())['見本 六郎'].pop(), '');
  // 読めない表は知らせて、何も変えない
  await put('x.csv', 'a,b\n1,2'); assert((await page.innerText('#now')).includes('生徒を見分ける列が見つかりません'));
  assert.deepStrictEqual(errors, []);
  console.log('採点結果と評価項目のテスト OK 写真:', tmp);
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
