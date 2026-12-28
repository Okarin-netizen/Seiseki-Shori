// 画面の操作のテスト(設定、名簿、得点、要確認、結果)
const fs = require('fs'), assert = require('assert'), path = require('path');
const index = path.join(__dirname, '..', 'index.html');
const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'seiseki-'));
const { chromium } = require('playwright');
const runImport = require('./test-import.js');
const openFold = require('./test-open.js');

(async () => {
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const ctx = await browser.newContext({ acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'], viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  page.on('dialog', d => d.accept());
  await page.addInitScript(() => { if (!sessionStorage.getItem('picker')) { delete window.showSaveFilePicker; delete window.showOpenFilePicker; } });
  await page.goto(require('url').pathToFileURL(index).href);
  // 名簿の貼り付け
  await openFold(page, 'read'); await page.fill('#paste', '出席番号\t姓\t名\n1\t見本\t一郎\n2\t見本\t二郎\n3\t<img src=x onerror=alert(1)>\t三郎');
  await page.click('[data-act=pasteRead]');
  await runImport(page);
  assert.strictEqual(await page.locator('[data-act=flagSel][data-key=skip]').count(), 3);
  await page.click('[data-tab=scores]');
  await page.fill('#testName', 'テスト'); for (const v of ['v1', 'v2', 'v3']) await page.fill(`#testMax-${v}`, '100'); await page.click('[data-act=testAdd]');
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
  // 矢印キーで上下左右へ移る。表の端では止まり、入れた点は残る
  const at = () => page.evaluate(() => { const a = document.activeElement; return a.classList.contains('score') ? `${a.dataset.r},${a.dataset.c}` : ''; });
  const press = async (...keys) => { for (const k of keys) await page.keyboard.press(k); return at(); };
  await page.locator('input.score').nth(0).focus();
  assert.strictEqual(await press('ArrowRight'), '0,1'); assert.strictEqual(await press('ArrowDown'), '1,1');
  assert.strictEqual(await press('ArrowLeft'), '1,0'); assert.strictEqual(await press('ArrowUp'), '0,0');
  assert.strictEqual(await press('ArrowLeft', 'ArrowUp'), '0,0');
  assert.strictEqual(await press('ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowDown'), '2,2');
  await page.locator('input.score').nth(0).focus();
  assert.strictEqual(await press('8', '5', 'ArrowRight'), '0,1'); assert.strictEqual(await page.locator('input.score').nth(0).inputValue(), '85');
  assert.strictEqual(await press('Shift+ArrowRight'), '0,1');
  await page.locator('input.score').nth(8).focus(); await press('7', '0', 'ArrowRight');
  assert.strictEqual(await page.evaluate(() => data.classes[0].students[2].scores[data.items[2].id]), 70);
  // 見本データ
  await page.click('[data-tab=roster]'); await openFold(page, 'read'); await page.click('[data-act=sample]');
  await page.click('[data-tab=scores]');
  // 狭い画面でも、移った先のマスが固定した氏名と見出しの下に隠れない
  await page.setViewportSize({ width: 700, height: 500 });
  await page.waitForSelector('#toast', { state: 'hidden' }); // 数秒で消えるお知らせは数えない
  const shown = () => page.evaluate(() => { const a = document.activeElement, b = a.getBoundingClientRect(); return document.elementFromPoint(b.left + 2, b.top + 2) === a && document.elementFromPoint(b.right - 2, b.bottom - 2) === a; });
  await page.locator('input.score').first().focus();
  for (const k of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']) for (let i = 0; i < 15; i++) { const p = await press(k); assert(await shown(), `${k} で ${p} のマスが隠れている`); } // 1366×768 を約2倍に拡大した広さ
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.screenshot({ path: path.join(tmp, 'scores.png') });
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
  await page.click('[data-act=rowsYes]'); await page.locator('[data-act=copyBlock]').first().click(); await page.waitForTimeout(200);
  clip = await page.evaluate(() => navigator.clipboard.readText());
  assert.strictEqual(clip.split(/\r?\n/).length, 4);
  await page.click('[data-tab=check]'); assert((await page.textContent('#main')).includes('点がありません(0/2項目)')); await page.click('[data-tab=result]');
  let [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=csv]')]);
  const csv = fs.readFileSync(await dl.path(), 'utf8');
  assert.strictEqual(csv.trim().split('\r\n').length, 25); assert(!csv.includes('メモ'));
  [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btnSave').then(() => page.click('#passPlain'))]);
  const saved = path.join(tmp, 'saved.json'); await dl.saveAs(saved);
  await page.reload();
  assert.strictEqual(await page.locator('#classSel option').count(), 3);
  await page.click('[data-tab=data]'); await page.click('[data-act=wipe]');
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
  // 全クラス
  await page.click('[data-tab=roster]'); await openFold(page, 'read'); await page.click('[data-act=sample]'); await page.waitForTimeout(100);
  await page.selectOption('#classSel', 'all');
  await page.click('[data-tab=scores]');
  assert.strictEqual(await page.locator('#grid tr[data-row]').count(), 24);
  await page.locator('#grid tr[data-row]').nth(13).locator('input.score').first().fill('50');
  await page.locator('#grid tr[data-row]').nth(13).locator('input.score').first().press('Tab');
  await page.screenshot({ path: path.join(tmp, 'all-scores.png') });
  await page.click('[data-tab=check]');
  assert((await page.textContent('#main')).includes('全クラスの要確認'));
  await page.click('[data-tab=result]');
  assert.strictEqual(await page.locator('[data-act=copyAll]').count(), 2);
  await page.locator('[data-act=copyAll]').nth(1).click(); await page.waitForTimeout(200);
  assert.strictEqual((await page.evaluate(() => navigator.clipboard.readText())).split(/\r?\n/).length, 12);
  await page.screenshot({ path: path.join(tmp, 'all-result.png') });
  // 組の列がある学年の名簿を一度に読み込む
  await page.click('[data-tab=data]'); await page.click('[data-act=wipe]'); await page.waitForTimeout(100);
  await openFold(page, 'read'); await page.fill('#paste', '組\t番号\t氏名\n２\t1\t見本 二\n1\t1\t見本 一\n10\t1\t見本 十');
  await page.click('[data-act=pasteRead]'); await runImport(page); await page.waitForTimeout(100);
  assert.deepStrictEqual(await page.locator('#classSel option').allTextContents(), ['全クラス', '1組', '2組', '10組']);
  assert.strictEqual(await page.locator('#classSel').inputValue(), 'all');
  assert.strictEqual(await page.locator('[data-act=memo]').count(), 3);
  // 期間の切り替え、ver 0.3 の保存ファイル、上書き保存
  await page.click('[data-tab=data]'); await page.click('[data-act=wipe]');
  fs.writeFileSync(path.join(tmp, 'old.json'), JSON.stringify({ app: 'seiseki', version: 1, subject: '数学', settings: {},
    items: [{ id: 'a', name: 'テスト', vp: 'v1', max: 100, weight: 1 }],
    classes: [{ id: 'c1', name: '1組', students: [{ id: 's1', no: '1', name: '見本', hold: true, override: { 3: { v1: 'B' } }, reason: '旧データ', scores: { a: 90 } }] }] }));
  await page.setInputFiles('#fileOpen', path.join(tmp, 'old.json')); await page.waitForTimeout(200);
  await page.click('[data-tab=check]');
  assert.strictEqual(await page.locator('[data-act=override]').first().inputValue(), 'B');
  assert.strictEqual(await page.locator('[data-act=reason]').inputValue(), '旧データ');
  await page.selectOption('#periodSel', '2');
  assert(!(await page.textContent('#main')).includes('旧データ'));
  await page.click('[data-tab=roster]'); await openFold(page, 'read'); await page.click('[data-act=sample]'); await page.waitForTimeout(100);
  await page.selectOption('#periodSel', 'year'); await page.click('[data-tab=scores]');
  assert.strictEqual(await page.locator('#grid tr[data-row]').first().locator('input.score').count(), 12);
  await page.click('[data-tab=result]');
  assert((await page.textContent('#main')).includes('参考 2学期評定'));
  await page.screenshot({ path: path.join(tmp, 'year.png') });
  [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=csvAll]')]);
  assert(fs.readFileSync(await dl.path(), 'utf8').includes('調査書 評定'));
  await page.evaluate(() => {
    window.writes = []; window.picks = 0;
    window.showSaveFilePicker = async o => { window.picks++; window.asked = o; return { name: window.picks === 1 ? 'x.json' : o.suggestedName, createWritable: async () => ({ write: async t => window.writes.push(t), close: async () => {} }) }; };
  });
  await page.click('#btnSave'); await page.click('#passPlain'); await page.click('#btnSave'); await page.waitForTimeout(100);
  assert.deepStrictEqual(await page.evaluate(() => [window.picks, window.writes.length]), [1, 2]);
  assert((await page.textContent('#saveState')).includes('x.json'));
  await page.click('#btnSaveAs'); await page.click('#passPlain'); await page.waitForTimeout(100);
  assert.strictEqual(await page.evaluate(() => window.picks), 2);
  // 前の版の .json は同じファイルに上書きし、別名で保存すると専用の .seiseki になる。開くときは両方選べる
  assert((await page.textContent('#saveState')).includes('x.seiseki'));
  assert.deepStrictEqual(await page.evaluate(() => Object.values(window.asked.types[0].accept).flat()), ['.seiseki']);
  assert.deepStrictEqual(await page.evaluate(() => Object.values(OPEN_TYPES[0].accept).flat()), ['.seiseki', '.json']);
  assert.strictEqual(await page.getAttribute('#fileOpen', 'accept'), '.seiseki,.json');
  assert.strictEqual(await page.getAttribute('#mergeFiles', 'accept'), '.seiseki,.json');
  await page.click('[data-tab=settings]'); await page.screenshot({ path: path.join(tmp, 'settings.png'), fullPage: true });
  await page.click('[data-tab=roster]');
  // 貼り付けの確認、一覧、取り消し
  await openFold(page, 'read'); await page.click('[data-act=sample]'); await page.waitForTimeout(100);
  await page.selectOption('#periodSel', '1'); await page.selectOption('#classSel', { index: 1 });
  await page.click('[data-tab=scores]');
  const val = () => page.locator('input.score').first().inputValue();
  const before = await val();
  await page.locator('input.score').first().evaluate(el => {
    const dt = new DataTransfer(); dt.setData('text', '1\t休\n2\t999');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  assert.strictEqual(await val(), '1');
  let text = await page.textContent('#main');
  assert(text.includes('入れられなかった値 2件') && text.includes('欠席は「免」'));
  await page.click('[data-act=pasteUndo]');
  assert.strictEqual(await val(), before);
  // 見出しの前に表題がある名簿、Excel ファイル
  await page.click('[data-tab=roster]');
  await openFold(page, 'read'); await page.fill('#paste', '2年 生徒名簿\n学年\t組\t出席番号\t氏名\n2\t1\t1\t見本 一');
  await page.click('[data-act=pasteRead]');
  assert.deepStrictEqual(await page.locator('[data-act=impNo], [data-act=impName], [data-act=impClass]').evaluateAll(e => e.map(x => x.value)), ['2', '3', '1']);
  assert((await page.textContent('#main')).includes('1組、1人'));
  await page.click('[data-act=impCancel]');
  fs.writeFileSync(path.join(tmp, 'a.xlsx'), 'PK\u0003\u0004xxxx');
  await page.setInputFiles('#rosterFile', path.join(tmp, 'a.xlsx')); await page.waitForTimeout(200);
  assert((await page.innerText('#now')).includes('Excel')); // 読めない知らせは「いまここ」に残る
  // 要確認の絞り込みと、1366 の幅
  await page.setViewportSize({ width: 1366, height: 768 });
  // 学校のパソコンの広さで、得点の表が画面の上のほうから始まり、横にはみ出さない
  const back = await page.evaluate(() => tab); await page.click('[data-tab=scores]');
  const place = await page.evaluate(() => ({ top: $('#grid').getBoundingClientRect().top + scrollY, wide: document.documentElement.scrollWidth }));
  assert(place.top < 310, `得点の表が下がりすぎ: ${place.top}`); assert(place.wide <= 1366, `横にはみ出し: ${place.wide}`);
  await page.click(`[data-tab=${back}]`);
  await page.selectOption('#classSel', 'all'); await page.click('[data-tab=check]');
  assert((await page.locator('td.why').first().textContent()).includes('保留'));
  assert(await page.locator('#main .scroll').evaluate(e => e.scrollWidth <= e.clientWidth), '要確認の表が横にはみ出す');
  assert(await page.locator('td.why').first().evaluate(e => new Set([...e.querySelectorAll('.chip')].map(x => x.offsetTop)).size === 1), '扱いのボタンが2段に折れる');
  await page.screenshot({ path: path.join(tmp, 'check.png') });
  await page.selectOption('[data-act=checkFilter]', '校務に入力しない'); await page.waitForTimeout(100);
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
  await page.fill('#testName', 'ノート2'); await page.fill('#testMax-v3', '10'); await page.click('[data-act=testAdd]'); await page.waitForTimeout(100);
  assert.strictEqual(await page.locator('#items').evaluate(e => e.open), false); assert(await page.evaluate(() => document.activeElement.classList.contains('score'))); /* 足したら、点を入れる表へ移る */
  await page.click('#items summary'); assert(await page.locator('#items').evaluate(e => e.open));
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
  await page.click('[data-tab=data]'); await page.click('[data-act=wipe]');
  let got = page.waitForEvent('download'); await page.click('[data-act=template]');
  const tpl = path.join(tmp, 'tpl.xlsx'); await (await got).saveAs(tpl);
  await page.setInputFiles('#rosterFile', tpl); await page.waitForTimeout(300);
  assert((await page.textContent('#main')).includes('氏名が入っている行がありません'));
  const filled = await page.evaluate(async () => {
    const cell = (v, i, n) => `<c r="${'ABCD'[i]}${n}" t="inlineStr"><is><t>${v}</t></is></c>`;
    const rows = [['学年', '組', '番号', '氏名'], ['2', '1', '1', '見本 一郎'], ['2', '1', '3', '見本 三郎'], ['2', '2', '1', '見本 四郎'], ['特別支援', '知的', '1', '見本 五郎']];
    const xml = `<worksheet><sheetData>${rows.map((r, n) => `<row r="${n + 1}">${r.map((v, i) => cell(v, i, n + 1)).join('')}</row>`).join('')}</sheetData></worksheet>`;
    return Array.from(new Uint8Array(await zipStore([['xl/worksheets/sheet1.xml', xml]]).arrayBuffer()));
  });
  const xlsx = path.join(tmp, 'ros.xlsx'); fs.writeFileSync(xlsx, Buffer.from(filled));
  const classes = () => page.evaluate(() => data.classes.map(c => [c.name, c.students.map(s => s.no + s.name + (s.moved ? '(転出)' : ''))]));
  const load = async () => { if (await page.locator('[data-act=impCancel]').count()) await page.click('[data-act=impCancel]'); await page.setInputFiles('#rosterFile', xlsx); await page.waitForTimeout(300); await runImport(page); };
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
  await page.check('#impOk'); await runImport(page);
  assert.deepStrictEqual((await classes())[0][1], ['1見本 一郎', '3見本 三郎', '4見本 五郎']);
  assert.strictEqual((await classes()).length, 2);
  await page.selectOption('#classSel', { label: '1組' });
  await page.locator('[data-act=flagSel][data-key=moved]').nth(1).check(); await page.waitForTimeout(100);
  await page.evaluate(() => { data.items.push({ id: 'z', name: '小テスト', vp: 'v1', max: 10, weight: 1, term: 1 }); data.classes[0].students[0].scores.z = 5; changed(); });
  await page.click('[data-tab=result]');
  assert((await page.locator('#main section[data-class]').textContent()).includes('「転出」の生徒です'));
  await page.click('[data-tab=roster]');
  got = page.waitForEvent('download'); await page.click('[data-act=rosterSave]');
  const meibo = path.join(tmp, 'meibo.csv'); await (await got).saveAs(meibo);
  assert(fs.readFileSync(meibo, 'utf8').includes('2103,1組,3,見本 三郎,転出'));
  await page.locator('[data-act=stDel]').nth(2).click();
  assert.deepStrictEqual((await classes())[0][1], ['1見本 一郎', '3見本 三郎(転出)']);
  await page.screenshot({ path: path.join(tmp, 'roster.png') });
  console.log('名簿の画面の写真:', path.join(tmp, 'roster.png'));
  // 保存した名簿を入れ直すと学籍番号が残る。出席番号の列がない名簿は学籍番号から番号を出す
  await page.setInputFiles('#rosterFile', meibo); await page.waitForTimeout(300); if (await page.locator('#impOk').count()) await page.check('#impOk'); await runImport(page);
  assert((await sids()).includes('2103'));
  await page.click('[data-tab=data]'); await page.click('[data-act=wipe]');
  await openFold(page, 'read'); await page.fill('#paste', '学籍番号\t氏名\t所属学級\n2105\t見本 六郎\t2年1組'); await page.click('[data-act=pasteRead]'); await runImport(page);
  assert.deepStrictEqual(await classes(), [['1組', ['5見本 六郎']]]); assert.deepStrictEqual(await sids(), ['2105']);
  // 保存した名簿を空の状態に入れても、転出の印と学籍番号が残る
  await page.click('[data-tab=data]'); await page.click('[data-act=wipe]');
  await page.setInputFiles('#rosterFile', meibo); await page.waitForTimeout(300); await runImport(page);
  assert((await classes()).flatMap(c => c[1]).includes('3見本 三郎(転出)')); assert((await sids()).includes('2103'));
  // 全学年が入った名簿は、選んだ学年の生徒だけを取り込む
  const school = '学年\t組\t番号\t氏名\n1\t1\t1\t見本 一年\n2\t1\t1\t見本 二年\n2\t2\t1\t見本 二年二\n3\t1\t1\t見本 三年\n特別支援\t知的\t1\t見本 支援';
  const wipe = async () => { await page.click('[data-tab=data]'); await page.click('[data-act=wipe]'); };
  const readSchool = async () => { await page.click('[data-tab=roster]'); await openFold(page, 'read'); await page.fill('#paste', school); await page.click('[data-act=pasteRead]'); };
  const options = () => page.locator('#classSel option').allTextContents();
  await wipe(); await readSchool();
  await runImport(page); assert.deepStrictEqual(await classes(), []); // 学年を選ぶまで取り込まない
  await page.selectOption('[data-act=impPick]', '2'); await page.waitForTimeout(50);
  /* ver 0.25 見本の5人は、選んだ学年の生徒にする */
  assert(await page.locator('#impTable tr:has(td:not(.role,.head))').evaluateAll(rows => rows.length > 0 && rows.every(r => r.cells[0].textContent.trim().startsWith('2'))), '見本にほかの学年の生徒が出ている');
  assert((await page.textContent('#main')).includes('学年が分からない1人(特別支援知的)は取り込みません'));
  await page.screenshot({ path: path.join(tmp, 'pick.png') }); console.log('学年を選ぶ画面の写真:', path.join(tmp, 'pick.png'));
  await runImport(page);
  assert.deepStrictEqual(await classes(), [['1組', ['1見本 二年']], ['2組', ['1見本 二年二']]]);
  assert.strictEqual(await page.inputValue('#grade'), '2年'); assert.deepStrictEqual(await options(), ['全クラス', '1組', '2組']);
  assert.deepStrictEqual(await sids(), ['2101', '2201']);
  await readSchool(); assert.strictEqual(await page.inputValue('[data-act=impPick]'), '2'); // 開いているデータの学年が初めから選ばれる
  await page.click('[data-act=impCancel]');
  // 前の版で全学年を取り込んだデータ。どの画面の「全体」も1つの学年だけ
  await wipe();
  const st = (id, name) => ({ id, no: '1', name, scores: { a: 90 } });
  fs.writeFileSync(path.join(tmp, 'school.json'), JSON.stringify({ app: 'seiseki', version: 1, id: 'dschool', year: '2026', grade: '', subject: '技術', settings: {},
    items: [{ id: 'a', name: 'テスト', vp: 'v1', max: 100, weight: 1, term: 1 }],
    classes: [['c1', '1年1組', 's1', '見本 一年'], ['c2', '2年1組', 's2', '見本 二年'], ['c3', '2年2組', 's3', '見本 二年二'], ['c4', '3年1組', 's4', '見本 三年']].map(([id, name, s, n]) => ({ id, name, students: [st(s, n)] })) }));
  await page.setInputFiles('#fileOpen', path.join(tmp, 'school.json')); await page.waitForTimeout(200);
  assert.deepStrictEqual((await options()).slice(0, 3), ['1年全体', '2年全体', '3年全体']);
  await page.selectOption('#classSel', 'all1'); await page.click('[data-act=titleEdit]'); await page.selectOption('#grade', '2年'); // 上の「学年」に合わせて切り替わる
  assert.strictEqual(await page.inputValue('#classSel'), 'all2');
  const only2 = async where => { const t = await page.textContent('#main'); assert(t.includes('見本 二年二') && !/見本 [一三]年/.test(t), where); };
  await page.click('[data-tab=roster]'); await only2('名簿'); await page.click('[data-tab=scores]'); await only2('得点');
  await page.click('[data-tab=check]'); await page.selectOption('[data-act=checkFilter]', '全員'); await page.waitForTimeout(100); await only2('要確認');
  await page.click('[data-tab=result]'); await only2('結果');
  got = page.waitForEvent('download'); await page.click('[data-act=csv]');
  const csv2 = path.join(tmp, 'g2.csv'); await (await got).saveAs(csv2);
  assert.strictEqual(fs.readFileSync(csv2, 'utf8').split('\r\n').length, 3);
  got = page.waitForEvent('download'); await page.click('[data-act=csvAll]'); await (await got).saveAs(csv2);
  assert.strictEqual(fs.readFileSync(csv2, 'utf8').split('\r\n').length, 3);
  await page.click('[data-act=resView][data-v=list]'); await only2('成績一覧');
  await page.click('[data-act=resView][data-v=stats]');
  assert.deepStrictEqual(await page.locator('[data-dist=h] tr td:first-child').allTextContents(), ['2年1組', '2年2組', '2年全体']);
  await page.click('[data-act=resView][data-v=sheet]'); assert.strictEqual(await page.locator('[data-act=sheetPick] option').count(), 2);
  // 入れ直しても同じ生徒を二重に入れず、得点が残り、ほかの学年はそのまま
  await readSchool(); await runImport(page);
  assert.deepStrictEqual((await classes()).map(c => c[0]), ['1年1組', '2年1組', '2年2組', '3年1組']);
  assert.strictEqual(await page.evaluate(() => data.classes.flatMap(c => c.students).filter(s => s.scores.a === 90).length), 4);
  assert.deepStrictEqual(errors, []);
  console.log('画面のテスト OK');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
