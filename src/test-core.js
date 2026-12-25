// 計算と、版の表記、組み立てのテスト
const fs = require('fs'), assert = require('assert'), path = require('path');
const index = path.join(__dirname, '..', 'index.html');
const core = fs.readFileSync(__dirname + '/core.js', 'utf8');
const C = new Function(core + ';return {defaultSettings,findHeaderRow,reasonsOf,evaluatePeriod,periodList,parseScore,evaluate,parseTable,decodeBytes,matchRoster,transferBlocks,splitClass,classLabel,wholeViews,makeSid,noFromSid,csvCell,needsCheck,rateText,schoolYear,thinSnaps,sameData};')();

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
assert.strictEqual(label('第2学年', '1', true), '2年1組');
const wholes = (names, grade = '') => C.wholeViews(names.map(name => ({ name })), grade).map(w => [w.key, w.label, w.classes.length]);
assert.deepStrictEqual(wholes(['1組']), []);
assert.deepStrictEqual(wholes(['1組', '2組', '特別支援知的']), [['all', '全クラス', 3]]);
assert.deepStrictEqual(wholes(['1年1組', '2年1組', '2年2組', '特別支援知的']), [['all1', '1年全体', 1], ['all2', '2年全体', 2]]);
assert.deepStrictEqual(wholes(['1年1組', '2年1組'], '複数学年').map(w => w[1]), ['全学年', '1年全体', '2年全体']);
assert.strictEqual(C.decodeBytes(new Uint8Array([0xff, 0xfe, 0x6a, 0x75])), '番');
assert.strictEqual(C.needsCheck({ moved: true, flag: true }, { hold: true }, { marks: ['未入力あり'] }), false);
assert.deepStrictEqual(C.transferBlocks([{}, { moved: true }]).map(b => b.skip || b.list.length), [1, true]);
assert.strictEqual(C.makeSid('2', '1組', '５'), '2105');
assert.strictEqual(C.makeSid('2', '1', '5', true), '20105');
assert.strictEqual(C.makeSid('特別支援', '知的', '1'), '');
assert.strictEqual(C.noFromSid('2105', '2', '1'), '5');
assert.strictEqual(C.noFromSid('2105', '2', '2'), '');
// 手で計算した見本。重み2の中間 40/50 と、重み1の課題 15/20 → (80+15)/(100+20) = 79.1666…% で B
const hand = [{ id: 'a', vp: 'v1', max: 50, weight: 2 }, { id: 'b', vp: 'v1', max: 20, weight: 1 }];
r = C.evaluate(st({ a: 40, b: 15 }), hand, S);
assert.strictEqual(r.vp.v1.stats.got, 95); assert.strictEqual(r.vp.v1.stats.full, 120);
assert.strictEqual(C.rateText(r.vp.v1.stats.rate), '79.1'); assert.strictEqual(r.vp.v1.grade, 'B');
// 課題が 16 点なら 96/120 = ちょうど 80% で A
r = C.evaluate(st({ a: 40, b: 16 }), hand, S);
assert.strictEqual(C.rateText(r.vp.v1.stats.rate), '80.0'); assert.strictEqual(r.vp.v1.grade, 'A');
// 3段階の評定: 点の合計 9→5、8→4、7・6・5→3、4→2、3→1
for (const [a, b, c, h] of [[80, 80, 80, 5], [80, 80, 50, 4], [80, 80, 49, 3], [50, 50, 50, 3], [80, 49, 49, 3], [50, 49, 49, 2], [49, 49, 49, 1]]) assert.strictEqual(C.evaluate(st({ a, b, c }), items, S).hyotei, h, [a, b, c].join());
// 5段階の評定: A○=5 A=4 B=3 C○=2 C=1。A○+A○+A=14→5、A+A+B=11→4、B+B+C=7→3、C○+C○+C=5→2、C+C+C=3→1
for (const [a, b, c, h] of [[90, 90, 80, 5], [80, 80, 50, 4], [50, 50, 29, 3], [30, 30, 29, 2], [29, 29, 29, 1]]) assert.strictEqual(C.evaluate(st({ a, b, c }), items, S5).hyotei, h, [a, b, c].join());
// 得点率は切り捨てで出す。323/404 = 79.950…% は「79.9」で B
r = C.evaluate(st({ a: 323 }), [{ id: 'a', vp: 'v1', max: 404, weight: 1 }], S);
assert.strictEqual(C.rateText(r.vp.v1.stats.rate), '79.9'); assert.strictEqual(r.vp.v1.grade, 'B');
for (let full = 1; full <= 200; full++) for (let got = 0; got <= full; got++) {
  const text = C.rateText(got / full * 100);
  assert.strictEqual(text, (Math.floor(got * 1000 / full) / 10).toFixed(1), `${got}/${full}`);
}
// 年度、残す控え、同じデータかどうか
assert.strictEqual(C.schoolYear(new Date(2027, 2, 31)), '2026'); assert.strictEqual(C.schoolYear(new Date(2027, 3, 1)), '2027');
const noon = new Date(2026, 11, 24, 12).getTime(), hour = 3600e3;
const many = Array.from({ length: 24 * 20 }, (_, i) => noon - i * hour), left = C.thinSnaps(many);
assert.strictEqual(left.length, 30); assert.deepStrictEqual(left.slice(0, 20), many.slice(0, 20));
assert.strictEqual(new Set(left.slice(20).map(t => new Date(t).toDateString())).size, 10);
const book = (id, grade, sid) => ({ id, year: '2026', grade, subject: '技術', classes: [{ students: [{ id: sid }] }] });
assert(C.sameData(book('x', '1年', 's1'), book('x', '1年', 's2'))); assert(C.sameData(book('x', '1年', 's1'), book('', '', 's1')));
assert(!C.sameData(book('x', '1年', 's1'), book('x', '2年', 's1'))); assert(!C.sameData(book('x', '1年', 's1'), book('y', '1年', 's2')));
console.log('計算のテスト OK');
const html = fs.readFileSync(index, 'utf8');
assert.strictEqual(html, require('./build.js')(), 'index.html が古い。node src/build.js を流す');
const parts = fs.readdirSync(__dirname).filter(f => f.endsWith('.js') && f !== 'build.js' && !/^test/.test(f));
assert.deepStrictEqual([...require('./build.js').files].sort(), parts.sort(), '新しい部品は、build.js の PARTS に足す');
const vers = [...html.matchAll(/ver (\d+\.\d+\.\d+)/g)].map(m => m[1]);
assert(vers[0] === vers[1] && vers[1] === vers[2], '見出し・下の表記・更新履歴の版がそろっていない'); assert(html.includes('MIT License'));
assert(/<meta http-equiv="Content-Security-Policy" content="default-src 'none';[^"]*connect-src 'none'/.test(html));
assert(!/(src|href)="(https?:)?\/\//.test(html), '外のファイルを読む所がある');
console.log('版の表記と組み立て OK');


