// 授業の出欠のテスト
const fs = require('fs'), assert = require('assert'), path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const C = new Function(read('core.js') + read('merge.js').split('/* ---------- 画面')[0] + ';return {defaultSettings,planMerge,attendStats,attendText,lessonText};')();
const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'seiseki-'));
const { chromium } = require('playwright');
const runImport = require('./test-import.js');
const openFold = require('./test-open.js');

// ---- 計算 ----
const L = (id, date, term = 1, koma = 0) => ({ id, date, term, koma });
const S = (id, name, attend) => ({ id, no: id.slice(1), name, sid: '', skip: false, moved: false, off: false, kr: false, flag: false, memo: '', scores: {}, periods: {}, ...(attend ? { attend } : {}) });
const c1 = { id: 'c1', name: '1組', lessons: [L('a', '2026-05-10'), L('b', '2026-04-10'), L('c', '2026-05-10', 1, 2), L('d', '2026-09-10', 2)], students: [] };
const c2 = { id: 'c2', name: '2組', lessons: [L('x', '2026-05-11')], students: [] };
let r = C.attendStats(S('s1', '見本', { a: '欠', b: '外', c: '公', d: '停', x: '欠', none: '欠' }), c1, [c1, c2], [1]);
assert.deepStrictEqual([r.total, r.here, r.欠, r.公, r.停, r.外, r.before.欠], [2, 0, 1, 1, 0, 1, 1]); // 対象外は授業の数に入れない。消えた授業の印は数えない
assert.strictEqual(C.attendText(r), '欠席1・公欠1(授業2回)、前の学級で欠席1');
r = C.attendStats(S('s2', '見本'), c1, [c1, c2], [1, 2]); assert.deepStrictEqual([r.total, r.here], [4, 4]); assert.strictEqual(C.attendText(r), '');
assert.strictEqual(C.lessonText(c1.lessons[2]), '5/10 2校時');

// ---- 先生ごとのファイルをまとめる ----
const base = f => { const d = { app: 'seiseki', version: 1, id: 'd', year: '2026', grade: '2年', subject: '技術', settings: C.defaultSettings(), isSample: false, items: [], classes: [{ id: 'c1', name: '1組', students: [S('s1', '見本 一郎'), S('s2', '見本 二郎')] }] }; if (f) f(d); return d; };
const F = (label, f) => ({ label, d: base(f) });
const A = F('A', d => { d.classes[0].lessons = [L('a', '2026-05-10')]; d.classes[0].students[0].attend = { a: '欠' }; });
const B = F('B', d => { d.classes[0].lessons = [L('b', '2026-05-10'), L('b2', '2026-05-03')]; d.classes[0].students[0].attend = { b: '公', b2: '停' }; d.classes[0].students[1].attend = { b: '欠' }; });
let p = C.planMerge(base(), [A, B]);
assert.deepStrictEqual(p.data.classes[0].lessons.map(l => l.id), ['b2', 'a']); assert.deepStrictEqual(p.newLessons, ['1組 の授業の日 2回']);
assert.strictEqual(p.left, 1); assert.deepStrictEqual(p.conflicts[0].values.map(v => v.v), ['欠', '公']); // 食い違いは先生が選ぶ
p = C.planMerge(base(), [A, B], { choice: { [p.conflicts[0].key]: '"公"' } });
assert.deepStrictEqual(p.data.classes[0].students.map(s => s.attend), [{ a: '公', b2: '停' }, { a: '欠' }]);
assert.strictEqual(C.planMerge(p.data, [F('B2', d => Object.assign(d, { classes: B.d.classes }))]).changes, 0); // もう一度まとめても増えない
// 全員が参加の日だけでもまとめられる。新しい組は、授業の日と印ごと加わる
assert.strictEqual(C.planMerge(base(), [F('C', d => { d.classes[0].lessons = [L('z', '2026-06-01')]; })]).changes, 1);
p = C.planMerge(base(), [F('N', d => { d.classes = [{ id: 'c1', name: '9組', lessons: [L('n', '2026-06-01')], students: [S('s9', '見本 九郎', { n: '欠' })] }]; })]);
const added = p.data.classes.find(c => c.name === '9組'); assert.deepStrictEqual([added.lessons.length, added.students[0].attend, p.data.classes[0].lessons], [1, { n: '欠' }, undefined]);

// ---- 画面 ----
(async () => {
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  page.on('dialog', d => d.accept());
  await page.goto(require('url').pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
  const tab = k => page.click(`[data-tab=${k}]`), text = s => page.locator(s).innerText();
  const shot = n => page.screenshot({ path: path.join(tmp, n + '.png') });
  const marks = n => page.evaluate(i => { const l = lessonsOf(data.classes[0], [1, 2, 3]); const a = data.classes[0].students[i].attend || {}; return l.map(x => a[x.id] || '').join(','); }, n);
  const lines = ['学年\t組\t番号\t氏名'];
  for (const k of [1, 2]) for (let n = 1; n <= 35; n++) lines.push(`2\t${k}\t${n}\t架空 ${k}の${n}`);
  await page.fill('#paste', lines.join('\n')); await page.click('[data-act=pasteRead]'); await runImport(page);
  await page.evaluate(() => { data.classes[0].students[34].moved = true; changed(); });

  // 全クラスや学年末では入力できず、組と学期のボタンから選ぶ
  await tab('attend'); assert.strictEqual(await page.locator('[data-act=lsAdd]').count(), 0);
  await page.selectOption('#periodSel', 'year'); await page.click('[data-act=attTerm][data-t="1"]'); assert.strictEqual(await page.evaluate(() => period), '1');
  await page.locator('[data-act=attClass]', { hasText: '1組' }).click(); assert.strictEqual(await page.evaluate(() => cls().name), '1組');
  const add = async (date, koma = '0') => { await page.fill('#lsDate', date); await page.selectOption('#lsKoma', koma); await page.click('[data-act=lsAdd]'); await page.waitForTimeout(50); };
  await add('2026-05-12'); await add('2026-04-14'); await add('2026-05-12', '2');
  assert.strictEqual(await page.locator('button.att[data-r="0"]').count(), 3);
  await add('2026-05-12'); assert((await text('#toast')).includes('同じ日の授業がもうあります')); assert.strictEqual(await page.evaluate(() => data.classes[0].lessons.length), 3);
  assert.strictEqual(await marks(34), '外,外,外'); // 転出した生徒は数えない
  assert.strictEqual(await page.evaluate(() => data.classes[1].lessons), undefined); // ほかの学級には足さない

  // 押すたびに変わり、ひと回りで参加に戻る。回数もすぐ変わる
  const cell = (row, c) => page.locator(`button.att[data-r="${row}"][data-c="${c}"]`), seen = [];
  for (let i = 0; i < 5; i++) { await cell(0, 0).click(); seen.push(await cell(0, 0).innerText()); }
  assert.deepStrictEqual(seen, ['欠', '公', '停', '外', '']); assert.strictEqual(await page.evaluate(() => data.classes[0].students[0].attend), undefined);
  // キー: 数字で入れ、矢印で移る
  await cell(0, 0).focus(); for (const k of ['1', 'ArrowRight', '2', 'ArrowRight', 'ArrowRight', '3', 'ArrowDown', '1', 'ArrowDown', '4', '0']) await page.keyboard.press(k);
  assert.deepStrictEqual([await marks(0), await marks(1), await marks(2)], ['欠,公,停', ',,欠', ',,']);
  assert.deepStrictEqual(await page.locator('tr[data-row]').first().locator('.cnt').allInnerTexts(), ['1', '1', '1', '0 / 3']);
  await shot('attend');
  /* 表の下の生徒へ矢印で移っても、見出しの下に隠れない */
  await cell(34, 0).focus(); for (let i = 0; i < 34; i++) await page.keyboard.press('ArrowUp');
  assert(await cell(0, 0).evaluate(e => { const b = e.getBoundingClientRect(); return document.elementFromPoint(b.left + 5, b.top + 5) === e; }), 'マスが見出しの下に隠れる');

  // 1人の分をまとめて入れ、元に戻せる
  await openFold(page, 'atRange'); await page.selectOption('#atStudent', { label: '4 架空 1の4' }); await page.selectOption('#atTo', { index: 1 }); await page.selectOption('#atMark', '外'); await page.click('[data-act=atRange]');
  assert.strictEqual(await marks(3), '外,外,'); await page.click('[data-act=undo]'); assert.strictEqual(await marks(3), ',,');

  // 日を直しても印は残る。消すと印も消え、元に戻せる
  await openFold(page, 'lessons'); await page.locator('[data-act=lsDate]').first().fill('2026-04-15'); await page.click('h1'); await page.waitForTimeout(100);
  assert.strictEqual(await marks(0), '欠,公,停'); assert((await text('#grid')).includes('4/15'));
  await page.locator('[data-act=lsDel]').first().click(); assert.strictEqual(await marks(0), '公,停');
  await page.click('[data-act=undo]'); assert.strictEqual(await marks(0), '欠,公,停');

  // 控え・保存ファイルから読み直しても残る。おかしな印は読まない。前の版のデータには何も足さない
  await page.reload(); assert.strictEqual(await marks(0), '欠,公,停');
  assert(await page.evaluate(() => JSON.stringify(normalize(JSON.parse(JSON.stringify(data)))) === JSON.stringify(data)));
  assert.deepStrictEqual(await page.evaluate(() => { const d = JSON.parse(JSON.stringify(data)); d.classes[0].students[1].attend = { zz: '<b>' }; d.classes[0].lessons.push({ id: 'q', date: '<b>' }); delete d.classes[1].lessons; const n = normalize(d); return [n.classes[0].students[1].attend === undefined, n.classes[0].lessons.length, 'lessons' in n.classes[1]]; }), [true, 3, false]);

  // 組を移しても、前の学級の回数が見える。戻せば元どおり
  await tab('roster'); await page.evaluate(() => { const s = data.classes[0].students[0]; data.classes[0].students.shift(); data.classes[1].students.unshift(s); changed(); });
  await page.selectOption('#classSel', { label: '2組' }); await tab('attend'); await add('2026-05-13');
  assert.deepStrictEqual(await page.locator('tr[data-row]').first().locator('.cnt').allInnerTexts(), ['0 前1', '0 前1', '0 前1', '1 / 1']);
  await page.evaluate(() => { const s = data.classes[1].students.shift(); data.classes[0].students.unshift(s); changed(); render(); });
  // 生徒が全員移っても、授業の日のある学級は消えない
  assert(await page.evaluate(() => { const c = data.classes[1], keep = JSON.stringify(data); c.special = true; for (const s of [...c.students]) setExchange(s, data.classes[0].id); const ok = data.classes.includes(c) && c.lessons.length === 1; data = JSON.parse(keep); return ok; }));

  // 要確認・内訳・CSV に回数が出る。評価は変わらない
  await page.selectOption('#classSel', { label: '1組' }); await tab('scores'); await page.fill('#testName', '中間'); for (const v of ['v1', 'v2', 'v3']) await page.fill(`#testMax-${v}`, '50'); await page.click('[data-act=testAdd]');
  const grades = await page.evaluate(() => { const s = data.classes[0].students[0]; for (const i of data.items) s.scores[i.id] = 45; s.flag = true; changed(); render(); const a = JSON.stringify(ev(s)), keep = s.attend; delete s.attend; const b = JSON.stringify(ev(s)); s.attend = keep; return a === b; });
  assert(grades); await tab('check'); assert((await text('#main')).includes('欠席1・公欠1・出席停止1(授業3回)')); await shot('check');
  await page.evaluate(() => { tab = 'result'; resultView = 'sheet'; sheetId = data.classes[0].students[0].id; render(); });
  assert.strictEqual(await text('#sheetAttend'), '授業 3回: 参加 0、欠席 1、公欠 1、出席停止 1');
  const csv = (await page.evaluate(() => buildCsv(false))).split('\r\n').map(x => x.split(',')), at = csv[0].indexOf('授業の数');
  assert.deepStrictEqual([csv[0].slice(at, at + 5), csv[1].slice(at, at + 5), csv[2].slice(at, at + 5)], [['授業の数', '参加', '欠席', '公欠', '出席停止'], ['3', '0', '1', '1', '1'], ['3', '2', '1', '0', '0']]);
  await page.selectOption('#periodSel', '2'); assert(!(await page.evaluate(() => buildCsv(false))).includes('授業の数')); // 授業の日がない学期には列を出さない

  // 学年末では回数だけ。学期制を変えるとき、3学期の授業があれば止める
  await tab('attend'); await page.selectOption('#periodSel', 'year'); assert.strictEqual(await page.locator('button.att').count(), 0); assert((await text('#grid')).includes('0 / 3'));
  await page.selectOption('#periodSel', '3'); await add('2027-01-12'); await tab('settings'); await page.click('[data-act=terms][value="2"]'); await page.waitForTimeout(100);
  assert.strictEqual(await page.evaluate(() => data.settings.terms), 3);
  // 新しい年度には、授業の日も印も写さない
  await tab('data'); await page.click('[data-act=newYear]'); assert(await page.evaluate(() => data.classes.every(c => !c.lessons && c.students.every(s => !s.attend))));

  // 1学期に30回あっても、画面の横にはみ出さない(表の中で動かす)
  await page.evaluate(() => { data.classes[0].lessons = Array.from({ length: 30 }, (_, i) => ({ id: 'm' + i, date: `2027-0${4 + Math.floor(i / 10)}-${10 + i % 10}`, koma: i % 7, term: 1 })); classId = data.classes[0].id; period = '1'; tab = 'attend'; changed(); render(); });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await shot('many');
  await tab('roster'); await openFold(page, 'read'); await page.click('[data-act=sample]'); await page.selectOption('#classSel', { label: '1組' }); await tab('attend'); await shot('sample');
  assert.deepStrictEqual(errors, []);
  console.log('出欠のテスト OK 写真:', tmp);
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
