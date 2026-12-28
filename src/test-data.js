// 控え、元に戻す、データの切り替え、2つのタブ、通信の禁止、学期の評定の参考のテスト
const fs = require('fs'), assert = require('assert'), path = require('path');
const index = path.join(__dirname, '..', 'index.html');
const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'seiseki-'));
const { chromium } = require('playwright');
const runImport = require('./test-import.js');
const openFold = require('./test-open.js');

(async () => {
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const url = require('url').pathToFileURL(index).href, errors = [];
  const open = async ctx => {
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(e.message));
    page.on('dialog', d => d.accept());
    await page.addInitScript(() => { delete window.showSaveFilePicker; delete window.showOpenFilePicker; });
    await page.goto(url);
    return page;
  };
  const newCtx = () => browser.newContext({ acceptDownloads: true, viewport: { width: 1366, height: 768 } });
  const names = p => p.evaluate(() => data.classes.flatMap(c => c.students.map(s => s.name)));
  const books = p => p.evaluate(() => listBooks().map(b => b.meta.title).sort());
  const snaps = p => p.evaluate(() => snapKeys(data.id).map(k => readEntry(k).meta.label));
  const roster = async (p, text) => { await p.click('[data-tab=roster]'); await openFold(p, 'read'); await p.fill('#paste', text); await p.click('[data-act=pasteRead]'); await runImport(p); };
  const save = async (p, name) => { const [d] = await Promise.all([p.waitForEvent('download'), p.click('#btnSave').then(() => p.evaluate(() => { const b = document.querySelector('#passPlain'); if (b) b.click(); }))]); const to = path.join(tmp, name); await d.saveAs(to); return [to, d.suggestedFilename()]; };

  // 元に戻す、控えの一覧
  let ctx = await newCtx(), page = await open(ctx);
  await roster(page, '学年\t組\t番号\t氏名\n2\t1\t1\t見本 一郎\n2\t1\t2\t見本 二郎');
  assert.strictEqual(await page.inputValue('#grade'), '2年');
  await page.click('[data-act=titleEdit]'); await page.fill('#year', '2026'); await page.fill('#subject', '技術'); await page.press('#subject', 'Tab'); await page.waitForTimeout(50);
  assert((await page.title()).startsWith('2026年度 2年 技術'));
  await page.locator('[data-act=stDel]').first().click();
  assert.deepStrictEqual(await names(page), ['見本 二郎']);
  await page.click('[data-act=undo]');
  assert.deepStrictEqual(await names(page), ['見本 一郎', '見本 二郎']);
  await page.click('[data-act=undo]'); // 戻したことも戻せる
  assert.deepStrictEqual(await names(page), ['見本 二郎']);
  await page.locator('[data-act=memo]').first().fill('メモ'); await page.press('[data-act=memo]', 'Tab'); await page.waitForTimeout(50);
  assert.strictEqual(await page.locator('[data-act=undo]').count(), 0);
  await page.reload(); await page.click('[data-tab=data]');
  assert((await snaps(page)).includes('生徒の削除の前'));
  await page.screenshot({ path: path.join(tmp, 'data.png') });
  await openFold(page, 'snaps'); await page.locator('tr', { hasText: '生徒の削除の前' }).locator('[data-act=snapOpen]').click();
  assert.deepStrictEqual(await names(page), ['見本 一郎', '見本 二郎']);
  assert.strictEqual((await snaps(page))[0], '前の状態に戻す操作の前');

  // 学年ごとの切り替えとファイル名
  const [file2, name2] = await save(page, 'g2.seiseki');
  assert(/^2026年度_2年_技術_\d{4}-\d\d-\d\d\.seiseki$/.test(name2), name2);
  await page.click('[data-tab=data]'); await page.click('[data-act=bookNew]');
  assert.strictEqual(await page.inputValue('#subject'), '技術');
  await roster(page, '学年\t組\t番号\t氏名\n1\t1\t1\t見本 花子');
  assert.deepStrictEqual(await books(page), ['2026年度 1年 技術', '2026年度 2年 技術']);
  await openFold(page, 'read'); await page.fill('#paste', '学年\t組\t番号\t氏名\n2\t1\t1\t見本 花子'); await page.click('[data-act=pasteRead]');
  assert((await page.textContent('#main')).includes('この名簿は2年ですが、今開いているのは1年のデータです'));
  await page.click('[data-act=impCancel]');
  await page.setInputFiles('#fileOpen', file2); await page.waitForTimeout(200); // 同じデータのファイルは、同じ所に開く
  assert.strictEqual(await page.inputValue('#grade'), '2年'); assert.strictEqual((await books(page)).length, 2);
  await page.reload(); assert.strictEqual(await page.inputValue('#grade'), '2年');
  // 新しい年度は別のデータになり、前の年度が残る
  await page.click('[data-tab=data]'); await page.click('[data-act=newYear]');
  assert.strictEqual(await page.inputValue('#year'), '2027'); assert.strictEqual((await names(page)).length, 2);
  assert.strictEqual((await books(page)).length, 3);
  // 1つ消す、すべて消す、どちらも直後なら戻せる
  await page.click('[data-tab=data]'); await page.locator('tr', { hasText: '2026年度 1年' }).locator('[data-act=bookDel]').click();
  assert.strictEqual((await books(page)).length, 2); await page.click('[data-act=undo]'); assert.strictEqual((await books(page)).length, 3);
  await page.click('[data-act=wipe]');
  assert.deepStrictEqual(await page.evaluate(() => Object.keys(localStorage)), []); assert.deepStrictEqual(await names(page), []);
  await page.click('[data-act=undo]');
  assert.strictEqual((await books(page)).length, 3); assert.strictEqual((await names(page)).length, 2);
  // 実際のデータがあるときの見本は、別のデータとして開く
  await page.click('[data-tab=roster]'); await openFold(page, 'read'); await page.click('[data-act=sample]'); await openFold(page, 'read'); await page.click('[data-act=sample]');
  assert.strictEqual((await books(page)).length, 4);
  await ctx.close();

  // ver 0.8 の控えを引き継ぐ
  ctx = await newCtx(); page = await open(ctx);
  await page.evaluate(() => {
    localStorage.setItem('seiseki-trial-v1', JSON.stringify({ unsaved: true, classId: 'c1', period: '2', fileName: 'x.json', data: { app: 'seiseki', version: 1, subject: '技術', settings: {},
      items: [{ id: 'a', name: 'テスト', vp: 'v1', max: 404, weight: 1, term: 2 }], classes: [{ id: 'c1', name: '1組', students: [{ id: 's1', no: '1', name: '見本 一', scores: { a: 323 }, periods: {} }] }] } }));
  });
  await page.reload();
  assert.deepStrictEqual(await names(page), ['見本 一']); assert.strictEqual(await page.inputValue('#periodSel'), '2'); assert.strictEqual(await page.inputValue('#year'), '');
  assert.strictEqual(await page.evaluate(() => localStorage.getItem('seiseki-trial-v1')), null);
  assert((await page.textContent('#grid')).includes('79.9%'));
  await page.reload(); assert.deepStrictEqual(await names(page), ['見本 一']); assert.strictEqual((await books(page)).length, 1);
  // 容量がいっぱいでも、古い控えを消して今の内容を残す
  const full = await page.evaluate(() => {
    for (let i = 0; i < 5; i++) localStorage.setItem(`${SNAP}old:${i + 1}`, '{"at":1}\n' + 'x'.repeat(400000));
    let n = 0; try { for (;;) localStorage.setItem('other' + n++, 'y'.repeat(100000)); } catch (e) { /* いっぱい */ }
    try { for (;;) localStorage.setItem('small' + n++, 'y'.repeat(500)); } catch (e) { /* いっぱい */ }
    data.classes[0].students[0].memo = 'z'.repeat(5000); changed();
    return [storageBroken, readEntry(BOOK + data.id).json.includes('zzzz'), storeKeys(SNAP + 'old:').length];
  });
  assert.strictEqual(full[0], false); assert(full[1]); assert(full[2] < 5);
  await ctx.close();

  // 2つのタブ: 知らせが出て、変更がそろい、片方を閉じると知らせが消える
  ctx = await newCtx(); page = await open(ctx);
  await roster(page, '番号\t氏名\n1\t見本 一\n2\t見本 二');
  const other = await open(ctx); await other.waitForTimeout(200);
  for (const p of [page, other]) assert((await p.textContent('#notice')).includes('別のタブ'));
  await other.click('[data-tab=roster]'); await other.locator('[data-act=stDel]').first().click(); await page.waitForTimeout(200);
  assert.deepStrictEqual(await names(page), ['見本 二']);
  await page.locator('[data-act=memo]').first().fill('こちら'); await page.press('[data-act=memo]', 'Tab'); await other.waitForTimeout(200);
  assert.strictEqual(await other.locator('[data-act=memo]').first().inputValue(), 'こちら');
  // 知らせが届く前に両方で変えたとき、先の変更が消えない
  await page.evaluate(() => { const k = BOOK + data.id, e = readEntry(k), d = JSON.parse(e.json); d.subject = '先の変更'; localStorage.setItem(k, JSON.stringify({ ...e.meta, stamp: 'x' }) + '\n' + JSON.stringify(d)); data.subject = '後の変更'; changed(); });
  await page.waitForTimeout(100);
  assert.strictEqual(await page.inputValue('#subject'), '先の変更'); assert((await snaps(page)).includes('別のタブと重なった変更'));
  await other.close({ runBeforeUnload: true }); await page.waitForTimeout(300);
  assert.strictEqual(await page.textContent('#notice'), '');
  await ctx.close();

  // 控えが使えないブラウザでも、直後の「元に戻す」は効く
  ctx = await newCtx(); await ctx.addInitScript(() => { Storage.prototype.setItem = () => { throw new Error('x'); }; });
  page = await open(ctx); await roster(page, '番号\t氏名\n1\t見本 一\n2\t見本 二');
  assert((await page.textContent('#saveState')).includes('自動保存できません'));
  await page.locator('[data-act=stDel]').first().click(); await page.click('[data-act=undo]');
  assert.strictEqual((await names(page)).length, 2);
  await ctx.close();

  // 学年と調査書は、各学期の評定を並べて見ながら全員分を決められる
  ctx = await newCtx(); page = await open(ctx);
  await openFold(page, 'read'); await page.click('[data-act=sample]'); await page.selectOption('#classSel', { index: 1 });
  for (const key of ['year', 'report']) {
    await page.selectOption('#periodSel', key); await page.click('[data-tab=check]');
    await page.selectOption('[data-act=checkFilter]', '全員'); await page.waitForTimeout(50);
    assert.strictEqual(await page.locator('td.why').count(), 12); assert.strictEqual(await page.locator('th.ref').count(), 3);
    const shown = await page.locator('td.ref').evaluateAll(t => t.map(x => x.textContent));
    assert.deepStrictEqual(shown, await page.evaluate(() => viewStudents().flatMap(s => ['1', '2', '3'].map(t => String(evaluatePeriod(s, data.items, data.settings, t).hyotei || '—')))));
    assert(shown.some(x => x !== '—'));
    assert(await page.locator('#main .scroll').evaluate(e => e.scrollWidth <= e.clientWidth), '要確認が横にはみ出す: ' + key);
    await page.screenshot({ path: path.join(tmp, `ref-${key}.png`) });
  }
  assert((await page.textContent('#main')).includes('3学期は、調査書の自動の計算には入っていません'));
  await page.locator('[data-act=override][data-key=h]').first().selectOption('4'); await page.waitForTimeout(50);
  assert.strictEqual(await page.locator('[data-act=override][data-key=h]').first().inputValue(), '4');
  await page.click('[data-tab=scores]'); await page.selectOption('#periodSel', '1'); await page.screenshot({ path: path.join(tmp, 'head.png') });

  // 外への通信が止まる
  const http = require('http').createServer((q, a) => { hits++; a.end('x'); }); let hits = 0;
  await new Promise(ok => http.listen(0, '127.0.0.1', ok));
  const target = `http://127.0.0.1:${http.address().port}/`;
  const blocked = await page.evaluate(async to => {
    const seen = []; document.addEventListener('securitypolicyviolation', e => seen.push(e.effectiveDirective));
    const failed = await fetch(to).then(() => false, () => true);
    new Image().src = to + 'i.png'; const s = document.createElement('script'); s.src = to + 's.js'; document.head.append(s);
    navigator.sendBeacon(to, 'x'); await new Promise(ok => setTimeout(ok, 300));
    return [failed, seen.sort().join()];
  }, target);
  http.close();
  assert(blocked[0]); assert(/connect-src.*img-src.*script-src/.test(blocked[1]), blocked[1]); assert.strictEqual(hits, 0);
  assert.deepStrictEqual(errors, []);
  console.log('控えとデータのテスト OK 写真:', tmp);
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
