// 年度の途中で名簿を直すテスト(ver 0.23 で直した4件)。打った字と得点をなくさないことを確かめる
const fs = require('fs'), assert = require('assert'), path = require('path');
const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'seiseki-'));
const { chromium } = require('playwright');
const runImport = require('./test-import.js');

(async () => {
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  page.on('dialog', d => d.accept());
  await page.goto(require('url').pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
  const shot = name => page.screenshot({ path: path.join(tmp, name + '.png') });
  const wait = () => page.waitForTimeout(80);
  const read = async list => { await page.evaluate(t => startImport(t), ['学年\t組\t番号\t氏名', ...list].join('\n')); await wait(); };
  const run = async () => { await runImport(page); await wait(); };
  const names = i => page.evaluate(k => data.classes[k].students.map(s => noOf(s) + s.name), i);
  const score = name => page.evaluate(n => { const s = allStudents(data).find(x => x.name === n); return s && s.scores.z; }, name);
  const row = name => page.locator('table.people tbody', { hasText: name }).last();
  const chip = async (name, label) => { await row(name).getByLabel(`${name}: ${label}`).click(); await wait(); };
  const pickClass = async label => { await page.selectOption('#classSel', { label }); await wait(); };
  const value = id => page.inputValue('#' + id);

  const first = ['2\t1\t1\t見本 一郎', '2\t1\t2\t見本 二郎', '2\t1\t3\t見本 三郎', '2\t2\t1\t見本 四郎', '特別支援\t知的\t1\t見本 五郎'];
  await read(first); await run();
  await page.evaluate(() => { data.items.push({ id: 'z', name: '小テスト', vp: 'v1', max: 100, weight: 1, term: 1 }); allStudents(data).forEach((s, i) => { s.scores.z = 10 + i; }); changed(); render(); });

  // 1 直しかけの字は、ほかの札を押しても、画面を移っても残る。別の生徒の「直す」で保存される
  await pickClass('1組');
  await row('見本 二郎').locator('[data-act=stEdit]').click(); await page.fill('#edName', '見本 新二郎');
  await chip('見本 一郎', '気になる'); assert.strictEqual(await value('edName'), '見本 新二郎');
  await page.click('[data-tab=scores]'); await page.click('[data-tab=roster]'); assert.strictEqual(await value('edName'), '見本 新二郎');
  await pickClass('2組'); await pickClass('1組'); assert.strictEqual(await value('edName'), '見本 新二郎'); await shot('typing');
  await row('見本 三郎').locator('[data-act=stEdit]').click(); await wait();
  assert.deepStrictEqual(await names(0), ['1見本 一郎', '2見本 新二郎', '3見本 三郎']); assert.strictEqual(await value('edName'), '見本 三郎');
  // 氏名が空なら保存せず、その生徒の行のまま
  await page.fill('#edName', ''); await row('見本 一郎').locator('[data-act=stEdit]').click(); await wait();
  assert.strictEqual(await value('edNo'), '3'); assert.strictEqual((await names(0))[2], '3見本 三郎');
  // 「やめる」は打った字を捨てる
  await page.click('[data-act=stCancel]'); await row('見本 三郎').locator('[data-act=stEdit]').click(); assert.strictEqual(await value('edName'), '見本 三郎'); await page.click('[data-act=stCancel]');

  // 4 足す欄には次の番号が入り、打ちかけの字も残る。学籍番号は同じ組と同じ作り方で付く
  assert.strictEqual(await value('addNo'), '4');
  await page.fill('#addClass', '2'); assert.strictEqual(await value('addNo'), '2'); await page.fill('#addClass', '1組'); assert.strictEqual(await value('addNo'), '4');
  await page.fill('#addName', '見本 転入'); await chip('見本 一郎', '気になる'); assert.strictEqual(await value('addName'), '見本 転入');
  await page.click('[data-act=stAdd]'); await wait();
  assert.deepStrictEqual((await names(0))[3], '4見本 転入'); assert.strictEqual(await page.evaluate(() => data.classes[0].students[3].sid), '2104');
  assert.strictEqual(await value('addName'), ''); assert.strictEqual(await value('addNo'), '5');
  // 番号を消して足したときは、上ではなく最後に入る
  await page.fill('#addNo', ''); await page.fill('#addName', '見本 番号なし'); await page.click('[data-act=stAdd]'); await wait();
  assert.strictEqual((await names(0)).pop(), '見本 番号なし');
  await row('見本 番号なし').locator('[data-act=stDel]').click(); await wait();

  // 3 転出の生徒は、新しい名簿になくても残る。印のない生徒は、今までどおり消える前に知らせる
  await chip('見本 三郎', '転出');
  const next = ['2\t1\t1\t見本 一郎', '2\t1\t2\t見本 新二郎', '2\t1\t4\t見本 転入', '2\t2\t1\t見本 四郎', '特別支援\t知的\t1\t見本 五郎'];
  await read(next); assert.strictEqual(await page.locator('#impOk').count(), 0); assert((await page.textContent('#import')).includes('転出の生徒1人(1組 3 見本 三郎)'));
  await run(); assert.deepStrictEqual(await names(0), ['1見本 一郎', '2見本 新二郎', '3見本 三郎', '4見本 転入']); assert.strictEqual(await score('見本 三郎'), 12);
  // 転出した生徒の番号を別の生徒が使っても、同じ生徒かとは聞かない
  await read([...next, '2\t1\t3\t見本 後任']); assert.strictEqual(await page.locator('#renamed').count(), 0); await page.click('[data-act=impCancel]');

  // 2 氏名が変わった生徒は、同じ生徒かを聞く。答えるまで取り込まない
  await pickClass('全クラス'); await row('見本 五郎').locator('[data-act=exchange]').selectOption({ label: '2組に入れる' }); await wait();
  const renamed = ['2\t1\t1\t改姓 一郎', '2\t1\t2\t別人 花子', ...next.slice(2, 4), '特別支援\t知的\t1\t改姓 五郎'];
  const answer = async (name, label) => { await page.locator('#renamed tr', { hasText: name }).locator('label.chip', { hasText: label }).click(); await wait(); };
  await read(renamed); await shot('renamed');
  assert.strictEqual(await page.locator('#renamed tr').count(), 4); assert.strictEqual(await page.locator('#impOk').count(), 0);
  await run(); assert.strictEqual(await page.locator('#import').count(), 1); assert.strictEqual((await names(0))[0], '1見本 一郎');
  await answer('改姓 一郎', '同じ生徒'); await answer('別人 花子', '別の生徒'); await answer('改姓 五郎', '同じ生徒'); await shot('answered');
  const gone = await page.locator('#import .alert.bad').innerText(); assert(gone.includes('見本 新二郎') && !gone.includes('見本 一郎') && !gone.includes('見本 五郎'), gone);
  assert.strictEqual(await page.locator('#supportPick').count(), 0);
  await page.check('#impOk'); await run();
  assert.deepStrictEqual(await names(0), ['1改姓 一郎', '2別人 花子', '3見本 三郎', '4見本 転入']); assert.deepStrictEqual(await names(1), ['1見本 四郎', '交流1改姓 五郎']);
  assert.deepStrictEqual([await score('改姓 一郎'), await score('別人 花子'), await score('改姓 五郎')], [10, undefined, 14]);
  assert.strictEqual(await page.evaluate(() => allStudents(data).length), 6);
  // もう一度同じ名簿を入れても、何も聞かず変わらない
  await read(renamed); assert.strictEqual(await page.locator('#renamed, #impOk').count(), 0); await run(); assert.strictEqual(await score('改姓 五郎'), 14);
  // 大勢が入れかわったときは、残りをまとめて「別の生徒」にできる
  await read([1, 2, 4].map(n => `2\t1\t${n}\t新しい ${n}子`).concat('2\t2\t1\t新しい 四子')); await page.click('[data-act=impOthers]'); await wait();
  assert((await page.locator('#import .alert.bad').innerText()).includes('改姓 一郎')); await page.click('[data-act=impCancel]');

  assert.deepStrictEqual(errors, []);
  await browser.close();
  console.log('年度の途中の名簿の直しのテスト OK 写真:', tmp);
})().catch(e => { console.error(e); process.exit(1); });
