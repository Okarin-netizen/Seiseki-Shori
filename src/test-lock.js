// 保存ファイルのパスワードのテスト
const fs = require('fs'), assert = require('assert'), path = require('path');
const index = path.join(__dirname, '..', 'index.html');
const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'seiseki-'));
const { chromium } = require('playwright');
const runImport = require('./test-import.js');
const openFold = require('./test-open.js');

(async () => {
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const url = require('url').pathToFileURL(index).href, errors = [];
  const open = async (picker = false) => {
    const page = await (await browser.newContext({ deviceScaleFactor: 2, acceptDownloads: true, viewport: { width: 1366, height: 768 } })).newPage();
    page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
    await page.addInitScript(on => {
      window.writes = [];
      delete window.showOpenFilePicker; delete window.showSaveFilePicker;
      if (on) window.showSaveFilePicker = async o => ({ name: o.suggestedName, createWritable: async () => ({ write: async t => window.writes.push(t), close: async () => {} }) });
    }, picker);
    await page.goto(url);
    return page;
  };
  const roster = async page => {
    await page.click('[data-tab=roster]');
    await openFold(page, 'read'); await page.fill('#paste', '学年\t組\t番号\t氏名\n2\t1\t1\t見本 一郎\n2\t1\t2\t見本 二郎'); await page.click('[data-act=pasteRead]'); await runImport(page);
    await page.click('[data-act=titleEdit]'); await page.fill('#subject', '技術'); await page.press('#subject', 'Tab'); await page.waitForTimeout(50);
  };
  const names = page => page.evaluate(() => allStudents(data).map(s => s.name));
  const grab = async (page, name, run) => { const [d] = await Promise.all([page.waitForEvent('download'), run()]); const to = path.join(tmp, name); await d.saveAs(to); return to; };
  const err = page => page.innerText('#passErr');
  const PASS = 'みかん-7-かもめ-42';

  // 付ける: 短いもの、2回が違うものは進めない。中身は読めない形になる
  let page = await open(); await roster(page);
  await page.click('#btnSave'); await page.waitForSelector('#passBox');
  await page.screenshot({ path: path.join(tmp, 'pass-save.png') });
  await page.click('#passOk'); assert((await err(page)).includes('入れてください'));
  await page.fill('#pass1', 'abc'); await page.fill('#pass2', 'abc'); await page.click('#passOk'); assert((await err(page)).includes('8文字以上'));
  await page.fill('#pass1', PASS); await page.fill('#pass2', PASS + 'x'); await page.click('#passOk'); assert((await err(page)).includes('違います'));
  await page.fill('#pass2', PASS);
  const locked = await grab(page, 'locked.seiseki', () => page.click('#passOk'));
  const text = fs.readFileSync(locked, 'utf8');
  assert.deepStrictEqual(Object.keys(JSON.parse(text)).sort(), ['app', 'body', 'iter', 'iv', 'salt', 'version']);
  for (const s of ['見本', '技術', 'みかん']) assert(!text.includes(s) && !Buffer.from(JSON.parse(text).body, 'base64').toString('utf8').includes(s));
  // 2回目は聞かずに、同じパスワードで上書きする。毎回ちがう暗号になる
  const again = await grab(page, 'again.seiseki', () => page.click('#btnSave'));
  assert(fs.readFileSync(again, 'utf8').includes('seiseki-lock')); assert.notStrictEqual(JSON.parse(fs.readFileSync(again, 'utf8')).iv, JSON.parse(text).iv);
  // パスワードはブラウザに残らない。開き直すと、また聞く
  assert(!(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).includes('みかん'));
  await page.reload(); await page.click('#btnSave'); await page.waitForSelector('#passBox');
  // Esc でやめると保存しない
  await page.keyboard.press('Escape'); await page.waitForSelector('#passBox', { state: 'detached' });
  assert.strictEqual(await page.evaluate(() => locks.size), 0);

  // 開く: 別のパソコンで。違うと開けない、やめると何も変わらない、全角で入れても同じ
  page = await open();
  await page.setInputFiles('#fileOpen', locked); await page.waitForSelector('#passBox');
  await page.screenshot({ path: path.join(tmp, 'pass-open.png') });
  await page.fill('#pass1', 'ちがうパスワード'); await page.press('#pass1', 'Enter'); await page.waitForSelector('#passErr:not([hidden])'); assert((await err(page)).includes('違います'));
  assert.deepStrictEqual(await names(page), []);
  await page.click('#passCancel'); await page.waitForTimeout(100); assert.deepStrictEqual(await names(page), []);
  await page.setInputFiles('#fileOpen', locked); await page.waitForSelector('#passBox');
  await page.fill('#pass1', PASS.replace(/[!-~]/g, c => String.fromCharCode(c.charCodeAt(0) + 0xfee0))); await page.press('#pass1', 'Enter');
  await page.waitForSelector('#passBox', { state: 'detached' }); await page.waitForTimeout(100);
  assert.deepStrictEqual(await names(page), ['見本 一郎', '見本 二郎']);
  // パスワードつきで開いたファイルは、聞かずにパスワードつきで保存する
  const back = await grab(page, 'back.seiseki', () => page.click('#btnSave'));
  assert(JSON.parse(fs.readFileSync(back, 'utf8')).app === 'seiseki-lock');
  // 別名で保存: 今と同じか、外すかを選べる
  const kept = await grab(page, 'kept.seiseki', async () => { await page.click('#btnSaveAs'); await page.click('#passKeep'); });
  assert(JSON.parse(fs.readFileSync(kept, 'utf8')).app === 'seiseki-lock');
  const plain = await grab(page, 'plain.seiseki', async () => { await page.click('#btnSaveAs'); await page.click('#passPlain'); });
  assert.strictEqual(JSON.parse(fs.readFileSync(plain, 'utf8')).app, 'seiseki');
  assert.strictEqual(JSON.parse(fs.readFileSync(await grab(page, 'plain2.seiseki', () => page.click('#btnSave')), 'utf8')).app, 'seiseki'); // 付けない、も続く

  // こわれたファイルと、書きかえられたファイルは開かない
  page = await open();
  for (const [name, change] of [['b1', b => { b.iter = 1e12; }], ['b2', b => { b.body = '%%%'; }]]) {
    const b = JSON.parse(text); change(b); fs.writeFileSync(path.join(tmp, name + '.seiseki'), JSON.stringify(b));
    await page.setInputFiles('#fileOpen', path.join(tmp, name + '.seiseki')); await page.waitForSelector('#passBox');
    await page.fill('#pass1', PASS); await page.press('#pass1', 'Enter'); await page.waitForSelector('#passErr:not([hidden])'); assert(/開けません|こわれて/.test(await err(page)));
    await page.click('#passCancel');
  }
  const cut = JSON.parse(text), bytes = Buffer.from(cut.body, 'base64'); bytes[20] ^= 1; cut.body = bytes.toString('base64'); fs.writeFileSync(path.join(tmp, 'b3.seiseki'), JSON.stringify(cut));
  await page.setInputFiles('#fileOpen', path.join(tmp, 'b3.seiseki')); await page.waitForSelector('#passBox');
  await page.fill('#pass1', PASS); await page.press('#pass1', 'Enter'); await page.waitForSelector('#passErr:not([hidden])'); await page.click('#passCancel');
  assert.deepStrictEqual(await names(page), []);

  // まとめる: 同じパスワードは1回だけ聞く。やめたファイルは入れない
  page = await open();
  await page.setInputFiles('#fileOpen', plain); await page.waitForTimeout(200); await page.click('[data-tab=data]');
  await page.setInputFiles('#mergeFiles', [locked, back]); await page.waitForSelector('#passBox');
  await page.fill('#pass1', PASS); await page.press('#pass1', 'Enter'); await page.waitForSelector('[data-act=mgCancel]');
  assert.strictEqual(await page.locator('#merge .alert.bad').count(), 0);
  assert.strictEqual(await page.evaluate(() => mergeState.files.length), 2);
  await page.reload(); await page.click('[data-tab=data]');
  await page.setInputFiles('#mergeFiles', [locked, plain]); await page.waitForSelector('#passBox'); await page.click('#passCancel'); await page.waitForSelector('[data-act=mgCancel]');
  assert((await page.innerText('#merge .alert.bad')).includes('locked')); assert.strictEqual(await page.evaluate(() => mergeState.files.length), 1);

  // 上書き保存でも暗号化して書く。暗号化に失敗したら、パスワードなしで書き出さない
  page = await open(true); await roster(page);
  await page.click('#btnSave'); await page.fill('#pass1', PASS); await page.fill('#pass2', PASS); await page.click('#passOk');
  await page.waitForFunction(() => writes.length === 1); assert(await page.evaluate(() => JSON.parse(writes[0]).app === 'seiseki-lock'));
  await page.evaluate(() => { crypto.subtle.encrypt = async () => { throw new Error('x'); }; });
  await page.click('#btnSave'); await page.waitForFunction(() => $('#now').textContent.includes('保存しませんでした'));
  assert.strictEqual(await page.evaluate(() => writes.length), 1);

  assert.deepStrictEqual(errors, []);
  console.log('パスワードのテスト OK 写真:', tmp);
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
