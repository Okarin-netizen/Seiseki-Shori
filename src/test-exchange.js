// 特別支援学級の生徒を交流学級で成績処理するテスト(計算と画面)
const fs = require('fs'), assert = require('assert'), path = require('path');
const { chromium } = require('playwright');
const runImport = require('./test-import.js');
const openFold = require('./test-open.js');
const core = fs.readFileSync(path.join(__dirname, 'core.js'), 'utf8');
const C = new Function(core + ';return {transferOrder,matchScores,readSchoolTable,compareSchool,needsCheck,isSupportName};')();
const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'seiseki-'));

/* 校務に貼る順番。交流の生徒は、位置を選ぶまで分ける */
const p = (id, rest) => ({ id, no: id.slice(1), name: '見本' + id, sid: '', ...rest });
const ids = list => { const o = C.transferOrder(list); return [o.list.map(s => s.id).join(), o.apart.map(s => s.id).join()]; };
const base = [p('s1'), p('s2'), p('s3')], kr = (id, after) => p(id, { kr: true, home: '特別支援知的', after });
assert.deepStrictEqual(ids([...base, kr('k1')]), ['s1,s2,s3', 'k1']);
assert.deepStrictEqual(ids([...base, kr('k1', 's1'), kr('k2', 's1'), kr('k3', 'last'), kr('k4', 'いない')]), ['s1,k1,k2,s2,s3,k3', 'k4']);
/* 番号を決めた生徒は、選べば番号の順に入る。番号がなければ分けたまま */
const num = (id, krNo, after) => ({ ...kr(id, after), krNo });
assert.deepStrictEqual(ids([...base, num('k1', '2', 'no'), num('k2', '9', 'no'), num('k3', '2'), kr('k4', 'no')]), ['s1,s2,k1,s3,k2', 'k3,k4']);
/* 採点表とは、学籍番号がなくても、同じ氏名がほかにいなければ結ぶ */
const row = (sid, name) => ({ sid, no: '', name, cls: { g: '', k: '' }, cells: [] });
const people = list => list.map(s => ({ s, cname: '1組' }));
assert.strictEqual(C.matchScores([row('2138', '見本k1')], people([...base, kr('k1')]))[0].student.id, 'k1');
assert.strictEqual(C.matchScores([row('2138', '見本k1')], people([...base, kr('k1'), p('s9', { name: '見本k1' })]))[0].student, null);
assert.strictEqual(C.matchScores([row('2138', '見本s1')], people(base))[0].student, null);
const guest = [...people(base), { s: num('k1', '31'), cname: '1組', guestSid: '2131' }];
assert.strictEqual(C.matchScores([row('2131', '')], guest)[0].student.id, 'k1');
assert.strictEqual(C.matchScores([row('2131', '見本ちがう')], guest)[0].nameDiff, true);
assert.strictEqual(C.matchScores([row('2132', '')], guest)[0].student, null);
assert(C.matchScores([row('2101', '')], people([p('s1', { sid: '2101', off: true })]))[0].why);
assert.strictEqual(C.needsCheck({ off: true, flag: true }, { hold: false }, { marks: ['未入力あり'] }), false);
/* 照らし合わせ。番号だけの表で、交流の1番を学級の1番と取り違えない */
const cols = [{ key: 'h', label: '評定' }], seven = [1, 2, 3, 4, 5, 6].map(n => p('s' + n));
const t = C.readSchoolTable('番号\t評定\n' + seven.map(s => `${s.no}\t3`).join('\n'), [...seven, kr('k1')], [], cols);
assert.strictEqual(t.pairs.length, 6); assert.deepStrictEqual([t.unknown.length, t.missing.length, t.apart.length], [0, 0, 1]);
const numbered = C.readSchoolTable('番号\t評定\n' + [1, 2, 3, 4, 5, 6, 7].map(n => `${n}\t3`).join('\n'), [...seven, num('k1', '7')], [], cols);
assert.deepStrictEqual([numbered.pairs.length, numbered.pairs[6].student.id, numbered.unknown.length], [7, 'k1', 0]);
const byRow = C.readSchoolTable('3\n3\n5\n3', [...base, kr('k1', 's2')], [], cols);
assert.deepStrictEqual(byRow.pairs.map(x => x.student.id), ['s1', 's2', 'k1', 's3']);

(async () => {
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const ctx = await browser.newContext({ acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'], viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  await page.goto(require('url').pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
  const school = '学年\t組\t番号\t氏名\n1\t1\t1\t見本 一年\n2\t1\t1\t見本 一郎\n2\t1\t2\t見本 二郎\n2\t2\t1\t見本 四郎\n特別支援\t知的\t1\t見本 交流\n特別支援\t知的\t2\t見本 不参加\n特別支援\t情緒\t1\t見本 別学年\n特別支援\t情緒\t2\t見本 あとで';
  const classes = () => page.evaluate(() => Object.fromEntries(data.classes.map(c => [c.name, c.students.map(s => noOf(s) + s.name + (s.off ? '×' : '')).join()])));
  const tab = async k => { await page.click(`[data-tab=${k}]`); };
  const read = async text => { await tab('roster'); await openFold(page, 'read'); await page.fill('#paste', text); await page.click('[data-act=pasteRead]'); };
  const shot = name => page.screenshot({ path: path.join(tmp, name + '.png'), fullPage: true });
  const row = '#main section:not(#support) table.ledger'; /* 名簿の表。1人が1つの tbody */
  // off: true なら「受けていない」、false なら「受けている」を押す
  const takes = async (table, name, off) => { await page.locator(`${table === row ? table + ' tbody' : table + ' tr'}`, { hasText: name }).locator('.takes .chip').nth(off ? 1 : 0).click(); await page.waitForTimeout(50); };
  const pick = (table, name, label) => page.locator(`${table === row ? table + ' tbody' : table + ' tr'}`, { hasText: name }).locator('select').selectOption({ label });
  const copied = async sel => { await page.click(sel); await page.waitForTimeout(100); return (await page.evaluate(() => navigator.clipboard.readText())).split('\r\n'); };
  const text = () => page.textContent('#main');

  // 名簿を読み込むときに選ぶ。選ばなければ取り込まない
  await read(school); await page.selectOption('[data-act=impPick]', '2'); await page.waitForTimeout(50);
  assert.strictEqual(await page.locator('#supportPick select').count(), 4);
  await pick('#supportPick', '見本 交流', '1組に入れる'); await page.waitForTimeout(50);
  await pick('#supportPick', '見本 不参加', '1組に入れる'); await page.waitForTimeout(50); await takes('#supportPick', '見本 不参加', true);
  assert((await text()).includes('学年が分からない2人(特別支援情緒)は取り込みません'));
  await shot('import'); await runImport(page);
  assert.deepStrictEqual(await classes(), { '1組': '1見本 一郎,2見本 二郎,交流1見本 交流,交流2見本 不参加×', '2組': '1見本 四郎' });

  // 得点。授業を受けていない生徒は、得点・要確認・人数・転記に出ない
  await page.evaluate(() => {
    data.settings.viewpoints.forEach((v, i) => data.items.push({ id: 'i' + i, name: '項目' + i, vp: v.id, max: 100, weight: 1, term: 1 }));
    const pt = { '見本 一郎': 95, '見本 二郎': 60, '見本 交流': 30, '見本 四郎': 95 };
    for (const s of allStudents(data)) if (pt[s.name]) for (const i of data.items) s.scores[i.id] = pt[s.name];
    changed(); render();
  });
  await tab('scores'); assert.strictEqual(await page.locator('#grid tr[data-row]').count(), 4); assert(!(await text()).includes('見本 不参加'));
  await tab('check'); await page.selectOption('[data-act=checkFilter]', '全員'); await page.waitForTimeout(50);
  assert((await text()).includes('交流1 見本 交流') && !(await text()).includes('見本 不参加'));
  await tab('result'); assert.strictEqual(await page.locator('#main section[data-class]').count(), 2);
  assert(!(await page.locator('#main section[data-class] table.ledger').allTextContents()).join().includes('見本 不参加'));

  // 校務への貼り付け。位置を選ぶまで、ほかの生徒の行に混ざらない
  await page.selectOption('#classSel', { label: '1組' });
  let rows = await copied('[data-act=copyAll]'); assert.strictEqual(rows.length, 2);
  const [ichi, ni] = rows, [guest] = await copied('[data-act=copyGuest]');
  assert(ichi !== ni && guest !== ni && guest !== ichi);
  await shot('transfer');
  await page.locator('[data-act=guestAt]').first().selectOption({ label: '1 見本 一郎 の次' }); await page.waitForTimeout(100);
  assert.deepStrictEqual(await copied('[data-act=copyAll]'), [ichi, guest, ni]);
  await page.locator('[data-act=guestAt]').first().selectOption('last'); await page.waitForTimeout(100);
  assert.deepStrictEqual(await copied('[data-act=copyAll]'), [ichi, ni, guest]);
  // 授業を受けていない生徒の行が校務にあるときは、位置を選ぶと、そこで区切って貼れる
  await page.locator('[data-act=guestAt]').nth(1).selectOption({ label: '1 見本 一郎 の次' }); await page.waitForTimeout(100);
  assert.deepStrictEqual(await copied('[data-act=copyAll]'), [ichi, ni, guest]);
  await page.click('[data-act=rowsYes]');
  assert((await page.locator('.skiprow').textContent()).includes('見本 不参加(授業を受けていない)'));
  assert.deepStrictEqual(await copied('[data-act=copyBlock][data-i="2"]'), [ni, guest]);
  let got = page.waitForEvent('download'); await page.click('[data-act=csv]');
  const csv = path.join(tmp, 'a.csv'); await (await got).saveAs(csv);
  assert(/見本 交流.*所属 特別支援知的/.test(fs.readFileSync(csv, 'utf8')) && /見本 不参加,*所属 特別支援知的・授業を受けていない/.test(fs.readFileSync(csv, 'utf8')));
  await page.click('[data-act=resView][data-v=stats]');
  assert.strictEqual(await page.evaluate(() => distribution(allStudents(data), data.items, data.settings, '1').n), 4);
  for (const v of ['sheet', 'list']) await page.click(`[data-act=resView][data-v=${v}]`);

  // 名簿の表の行から選ぶ。学級を変えても、授業を受けているかと得点は変わらない
  const score = () => page.evaluate(() => allStudents(data).find(s => s.name === '見本 交流').scores.i0);
  await tab('roster'); await page.selectOption('#classSel', 'all'); await page.waitForTimeout(50);
  assert.strictEqual(await page.locator(`${row} [data-act=exchange]`).count(), 2); // ふつうの生徒の行には出ない
  await shot('roster'); await page.locator(`${row} tbody`, { hasText: '見本 交流' }).locator('select').focus();
  await pick(row, '見本 交流', '2組に入れる'); await page.waitForTimeout(100);
  assert.strictEqual(await page.evaluate(() => findStudent(document.activeElement.dataset.id)?.name), '見本 交流'); // 行が動いても、同じ生徒の欄が選ばれたまま
  await pick(row, '見本 不参加', '2組に入れる'); await page.waitForTimeout(100);
  assert.deepStrictEqual(await classes(), { '1組': '1見本 一郎,2見本 二郎', '2組': '1見本 四郎,交流1見本 交流,交流2見本 不参加×' });
  await takes(row, '見本 交流', true); await takes(row, '見本 不参加', false);
  assert.strictEqual((await classes())['2組'], '1見本 四郎,交流1見本 交流×,交流2見本 不参加');
  await tab('scores'); assert.deepStrictEqual(await page.evaluate(() => [...document.querySelectorAll('#grid tr[data-row]')].map(r => findStudent(r.dataset.row).name)), ['見本 一郎', '見本 二郎', '見本 四郎', '見本 不参加']);
  await tab('roster'); await takes(row, '見本 交流', false); assert.strictEqual(await score(), 30);
  // 特別支援学級の名簿では、交流学級に入れた生徒も表に残り、続けて選べる
  await pick(row, '見本 交流', '入れない(特別支援知的のまま)'); await page.waitForTimeout(100);
  assert.strictEqual((await classes())['特別支援知的'], '1見本 交流');
  await page.selectOption('#classSel', { label: '特別支援知的' }); await page.waitForTimeout(50);
  assert.strictEqual(await page.locator(`${row} [data-act=exchange]`).count(), 2); await shot('support-class');
  await pick(row, '見本 不参加', '1組に入れる'); await page.waitForTimeout(100);
  assert.strictEqual(await page.locator(`${row} [data-act=exchange]`).count(), 2);
  await pick(row, '見本 交流', '2組に入れる'); await page.waitForTimeout(100);
  // 「まとめて選ぶ」からも同じように選べる
  await openFold(page, 'support'); await takes('#support', '見本 不参加', true); await shot('support-all'); await takes('#support', '見本 不参加', false);
  assert.deepStrictEqual(await classes(), { '1組': '1見本 一郎,2見本 二郎,交流2見本 不参加', '2組': '1見本 四郎,交流1見本 交流' });
  assert.strictEqual(await score(), 30);

  // 交流学級での番号。番号の順に並び、同じ番号ならその場で知らせる
  const setNo = async (name, no) => { const i = page.locator(`${row} tbody`, { hasText: name }).locator('[data-act=exchangeNo]'); await i.fill(no); await i.press('Tab'); await page.waitForTimeout(100); };
  await page.selectOption('#classSel', 'all'); await page.waitForTimeout(50);
  await setNo('見本 不参加', '１'); assert((await page.locator(row).textContent()).includes('1組の1番は 見本 一郎 と同じです'));
  await setNo('見本 不参加', 'あ'); assert.strictEqual(await page.evaluate(() => allStudents(data).find(s => s.name === '見本 不参加').krNo), '1');
  await setNo('見本 不参加', '3'); assert(!(await page.locator(row).textContent()).includes('と同じです'));
  await page.selectOption('#classSel', { label: '1組' }); await page.waitForTimeout(50);
  await page.fill('#addName', '見本 四番'); assert.strictEqual(await page.inputValue('#addNo'), '4'); await page.click('[data-act=stAdd]'); await page.waitForTimeout(50);
  assert.strictEqual((await classes())['1組'], '1見本 一郎,2見本 二郎,3見本 不参加,4見本 四番'); await shot('number');
  assert((await page.locator(`${row} tbody`, { hasText: '見本 不参加' }).textContent()).includes('2103')); // 組と番号から作った学籍番号
  await tab('result'); await page.click('[data-act=resView][data-v=transfer]'); await page.waitForTimeout(50);
  assert.strictEqual((await copied('[data-act=copyAll]')).length, 3); // 位置を選ぶまでは別に貼る
  await page.selectOption('[data-act=guestAt]', 'no'); await page.waitForTimeout(100); await shot('transfer-number');
  assert.strictEqual((await copied('[data-act=copyAll]')).length, 4);
  assert.deepStrictEqual(await page.locator('#main section[data-class] table.ledger tr td:nth-child(3)').allTextContents(), ['見本 一郎', '見本 二郎', '見本 不参加', '見本 四番']);
  await tab('roster'); await page.locator(`${row} tbody`, { hasText: '見本 四番' }).locator('[data-act=stDel]').click(); await page.waitForTimeout(50);
  await pick(row, '見本 不参加', '2組に入れる'); await page.waitForTimeout(100); // 組を変えたら、番号は入れ直す
  assert.strictEqual((await classes())['2組'], '1見本 四郎,交流1見本 交流,交流2見本 不参加');
  await page.selectOption('#classSel', 'all'); await page.waitForTimeout(50); await pick(row, '見本 不参加', '1組に入れる'); await page.waitForTimeout(100); await setNo('見本 不参加', '3');

  // 名簿を入れ直しても、選んだ学級と得点は残る。新しい生徒だけ選ぶ
  const before = await classes();
  await read(school); assert.strictEqual(await page.locator('#supportPick select').count(), 2);
  await runImport(page); assert.deepStrictEqual(await classes(), before); assert.strictEqual(await score(), 30);
  // 特別支援学級が入っていない名簿でも、交流の生徒は消えない
  await read('学年\t組\t番号\t氏名\n2\t1\t1\t見本 一郎\n2\t1\t2\t見本 二郎\n2\t2\t1\t見本 四郎'); assert.strictEqual(await page.locator('#impOk').count(), 0);
  await runImport(page); assert.deepStrictEqual(await classes(), before);
  // 特別支援学級だけの名簿から足しても、交流学級の生徒は消えない
  await read('学年\t組\t番号\t氏名\n特別支援\t情緒\t2\t見本 あとで'); await pick('#supportPick', '見本 あとで', '1組に入れる'); await page.waitForTimeout(50); await page.fill('#supportPick [data-act=impGuestNo]', '5'); await page.press('#supportPick [data-act=impGuestNo]', 'Tab'); await page.waitForTimeout(50); await shot('import-number');
  assert.strictEqual(await page.locator('#impOk').count(), 0); await runImport(page);
  assert.strictEqual((await classes())['1組'], '1見本 一郎,2見本 二郎,3見本 不参加,5見本 あとで'); assert.strictEqual(await page.evaluate(() => allStudents(data).find(s => s.name === '見本 一郎').scores.i0), 95);

  // 保存した名簿を空の状態に入れると、交流学級と「受けていない」が元どおりになる
  await takes(row, '見本 あとで', true);
  const saved = await classes();
  got = page.waitForEvent('download'); await page.click('[data-act=rosterSave]'); const meibo = path.join(tmp, 'm.csv'); await (await got).saveAs(meibo);
  await page.reload(); assert.deepStrictEqual(await classes(), saved);
  await tab('data'); await page.click('[data-act=wipe]'); await tab('roster');
  await page.setInputFiles('#rosterFile', meibo); await page.waitForTimeout(300); await runImport(page);
  assert.deepStrictEqual(await classes(), saved);
  // ver 0.21 までの名簿の CSV と保存ファイルの「授業を受けていない」も、そのまま読める
  await tab('data'); await page.click('[data-act=wipe]');
  await read('学籍番号\t組\t番号\t氏名\t転出\t交流学級\n2101\t1組\t1\t見本 一郎\t\t\n\t特別支援知的\t2\t見本 不参加\t\t授業を受けていない\n\t特別支援知的\t1\t見本 交流\t\t1組'); await runImport(page);
  assert.deepStrictEqual(await classes(), { '1組': '1見本 一郎,交流1見本 交流', '特別支援知的': '2見本 不参加×' });
  assert.deepStrictEqual(await page.evaluate(() => { const s = normalize({ ...data, classes: [{ id: 'c1', name: '特別支援知的', students: [{ id: 's1', no: '1', name: '見本', off: true, kr: false }] }] }).classes[0].students[0]; return [s.off, s.kr]; }), [true, false]);
  assert.deepStrictEqual(errors, []);
  console.log('交流学級のテスト OK 写真:', tmp);
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
