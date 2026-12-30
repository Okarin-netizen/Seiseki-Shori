// 説明書なしで使うための直し(ver 0.20)のテスト。札の順番、「いまここ」、打ち間違い、「入力中」、名簿の読み取り、基準の確かめ
const fs = require('fs'), assert = require('assert'), path = require('path');
const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'seiseki-'));
const { chromium } = require('playwright');
const openFold = require('./test-open.js');

(async () => {
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const dialogs = []; page.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
  await page.goto(require('url').pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
  const shot = name => page.screenshot({ path: path.join(tmp, name + '.png') });
  const tab = k => page.click(`[data-tab=${k}]`), text = s => page.locator(s).innerText(), wait = () => page.waitForTimeout(80);
  const type = async (...keys) => { for (const k of keys) /^(Enter|Tab|Escape|Arrow.*|Shift\+.*)$/.test(k) ? await page.keyboard.press(k) : await page.keyboard.type(k); await wait(); };
  const cell = (r, c) => page.locator(`input.score[data-r="${r}"][data-c="${c}"]`);
  const at = () => page.evaluate(() => { const a = document.activeElement; return a.classList.contains('score') ? `${a.dataset.r},${a.dataset.c}` : ''; });
  const score = (r, c) => page.evaluate(([i, n]) => data.classes[0].students[i].scores[columnsOfItems()[n].id], [r, c]);
  const read = async t => { await tab('roster'); await openFold(page, 'read'); await page.fill('#paste', t); await page.click('[data-act=pasteRead]'); };

  assert((await text('.title')).includes('年度 (学年・教科は未入力)')); assert.strictEqual(await page.isVisible('#grade'), false);
  // 札は作業の順。名簿がない間はクラスの欄を出さず、どの札からも名簿へ行ける
  assert.deepStrictEqual(await page.locator('#tabs button').allInnerTexts(), ['1 名簿', '2 得点', '3 要確認', '4 結果・書き出し', '出欠', '基準の設定', 'データと控え', '使い方Q&A']);
  assert.strictEqual(await page.isVisible('#classSel'), false);
  for (const k of ['scores', 'check', 'result', 'attend']) { await tab(k); await page.click('#main [data-act=go]'); assert.strictEqual(await page.evaluate(() => tab), 'roster', k); }

  // 名簿に見えないものは赤で知らせ、取り込むボタンを青くしない。読み取り方の欄は開いておく
  const colsOpen = () => page.locator('[data-fold=cols]').evaluate(e => e.open);
  for (const t of ['お知らせ', 'これは名簿ではない文章です。\n次の文です。\nおわりです。', '1 見本 一郎\n2 見本 二郎\n3 見本 三郎', '番号\t氏名\nあ\t見本 一\nい\t見本 二']) {
    await read(t); assert.strictEqual(await page.locator('#import .alert.bad').count(), 1, t); assert(await colsOpen()); assert.strictEqual(await page.locator('[data-act=impRun].primary').count(), 0, t);
    await page.click('[data-act=impCancel]');
  }
  // 氏名だけの名簿は、番号を上から付ける(組ごと)
  const nos = () => page.evaluate(() => importPlan().map(p => p.name + p.list.map(x => x.no + x.name).join()));
  await read('氏名\n見本 一郎\n見本 二郎\n見本 三郎'); assert.deepStrictEqual(await nos(), ['1組1見本 一郎,2見本 二郎,3見本 三郎']); assert((await text('#import')).includes('番号を上から')); await page.click('[data-act=impCancel]');
  await read('組\t氏名\n1\t見本 一\n2\t見本 二\n1\t見本 三'); assert.deepStrictEqual(await nos(), ['1組1見本 一,2見本 三', '2組1見本 二']); await page.click('[data-act=impCancel]');

  // 名簿の読み取り: 人数を先に出し、列の選び方はたたむ。教科をここで聞く
  const lines = ['学年\t組\t番号\t氏名\tふりがな'];
  for (const k of [1, 2, 3]) for (let n = 1; n <= 10; n++) lines.push(`2\t${k}\t${n}\t架空 ${k}の${n}\t`);
  await read(lines.join('\n'));
  assert.strictEqual(await text('#import h2'), '名簿を読み取りました: 2年 1組〜3組、30人'); assert.strictEqual(await colsOpen(), false);
  assert.deepStrictEqual(await page.locator('td.role').allInnerTexts(), ['学年', '組', '出席番号', '氏名', '使わない']);
  assert.strictEqual(await text('[data-act=impRun]'), 'この30人を取り込む'); await shot('import');
  await page.fill('[data-act=impSubject]', '技術'); await page.click('[data-act=impRun]'); await wait();
  assert.strictEqual(await page.inputValue('#subject'), '技術'); assert((await text('#now')).includes('30人を取り込みました'));
  // いちばん上の年度・学年・教科は文字だけで、「直す」を押したときだけ欄が開く
  const title = async () => [(await text('.title')).replace(/\s+/g, ' ').replace(/^.*?\) /, ''), await page.isVisible('#grade')], focus = () => page.evaluate(() => document.activeElement.id);
  await page.evaluate(() => { data.year = '2026'; changed(); render(); unsaved = false; });
  assert.deepStrictEqual(await title(), ['2026年度 2年 技術 直す', false]); await shot('title');
  await page.click('#titleEdit'); await wait(); assert.strictEqual(await page.isVisible('#titleText'), false); assert.strictEqual(await page.isVisible('#grade'), true); assert.strictEqual(await focus(), 'year'); await shot('title_open');
  assert.strictEqual(await page.evaluate(() => $('#btnOpen').offsetTop === $('#btnSave').offsetTop && $('#btnSave').offsetTop < $('.title').offsetTop + $('.title').offsetHeight), true, '欄を開くとボタンが次の行に落ちる');
  await page.keyboard.press('Control+A'); await type('99', 'Enter'); assert.strictEqual(await page.isVisible('#grade'), true); assert.strictEqual(await page.evaluate(() => data.year), '2026'); // 使えない年度では閉じない
  await page.fill('#subject', '家庭'); await type('Escape'); assert.deepStrictEqual(await title(), ['2026年度 2年 技術 直す', false]); assert.strictEqual(await page.evaluate(() => unsaved), false); assert.strictEqual(await focus(), 'titleEdit');
  await page.click('#titleEdit'); await page.selectOption('#grade', '3年'); await page.fill('#subject', '家庭'); await type('Enter'); assert.deepStrictEqual(await title(), ['2026年度 3年 家庭 直す', false]);
  await page.click('#titleEdit'); await page.selectOption('#grade', '2年'); await page.fill('#subject', ''); await page.click('[data-act=titleClose]', { delay: 60 }); await wait(); assert.deepStrictEqual(await title(), ['2026年度 2年 (教科は未入力) 直す', false]);
  /* 空欄は赤い字で知らせ、保存のときに聞かない(パスワードの箱がすぐ出る) */
  assert.strictEqual(await page.locator('#titleText .needText').count(), 1); const asked = dialogs.length;
  await page.click('#btnSave'); await wait(); assert.strictEqual(await focus(), 'pass1'); await page.click('#passCancel'); assert.strictEqual(dialogs.length, asked);
  await page.click('#titleEdit'); await page.fill('#subject', '技術'); await type('Enter'); assert.deepStrictEqual(await title(), ['2026年度 2年 技術 直す', false]);
  /* 札を移ると閉じる。新しいデータを作ったときは、確かめられるように開いている */
  await page.click('#titleEdit'); await tab('data'); assert.strictEqual(await page.isVisible('#grade'), false);
  const here = await page.evaluate(() => data.id); await page.click('[data-act=bookNew]'); await wait(); assert.strictEqual(await focus(), 'grade'); await shot('title_new');
  await page.evaluate(id => { openBook(id); render(); }, here); assert.deepStrictEqual(await title(), ['2026年度 2年 技術 直す', false]); await tab('roster');
  // 点がまだないときの要確認と結果は、行き先だけを出す
  for (const k of ['check', 'result']) { await tab(k); assert((await text('#main')).includes('まだ点が入っていません')); assert.strictEqual(await page.locator('#main button').count(), 1); assert.strictEqual(await text('#now'), ''); }
  await page.click('#main [data-act=go]'); assert((await text('#now')).includes('テストや提出物を1つ足すと'));

  // 足し方は1つ。Enter でも足せて、観点1つだけなら名前のまま
  await page.selectOption('#classSel', { label: '1組' });
  await page.fill('#testName', '中間'); await page.fill('#testMax-v1', '50'); await page.fill('#testMax-v2', '50'); await page.press('#testMax-v2', 'Enter'); await wait();
  await page.fill('#testName', 'ノート'); await page.fill('#testMax-v1', '20'); await page.click('[data-act=testAdd]'); await wait();
  assert.deepStrictEqual(await page.evaluate(() => columnsOfItems().map(i => i.name)), ['中間 知識', 'ノート', '中間 思考']);
  assert.strictEqual(await page.locator('#main .alert').count(), 0); // 足した直後に赤い注意を出さない
  const head = await text('#grid thead'); assert(head.includes('項目なし') && head.includes('3観点そろうと出ます') && head.includes('A 80%以上・B 50%以上'));

  // 満点より大きい点は、マスに残してカーソルを動かさない。Enter を続けて押しても同じ
  await cell(0, 0).focus(); await type('30', 'Enter', '60', 'Enter');
  assert.strictEqual(await at(), '1,0'); assert.strictEqual(await cell(1, 0).inputValue(), '60'); assert.strictEqual(await score(1, 0), undefined);
  assert((await text('#cellNote')).includes('2 架空 1の2の「中間 知識」は満点が50です')); assert.strictEqual(await page.locator('td.wrong').count(), 1); await shot('wrong');
  await type('Enter'); assert.strictEqual(await at(), '1,0');
  await type('45', 'Enter'); assert.strictEqual(await at(), '2,0'); assert.strictEqual(await score(1, 0), 45); assert.strictEqual(await text('#cellNote'), '');
  // Tab やクリックで離れても戻る。Esc で前の点に戻る
  await cell(1, 0).focus(); await page.keyboard.press('Control+A'); await type('abc', 'Tab'); assert.strictEqual(await at(), '1,0'); assert((await text('#cellNote')).includes('「abc」では読めません') && (await text('#cellNote')).includes('「45」に戻ります'));
  /* もう一度わざと離れたときは止めないが、知らせとマスの赤は残る */
  await cell(5, 0).click(); await wait(); assert.strictEqual(await at(), '5,0'); assert.strictEqual(await page.locator('td.wrong').count(), 1); assert((await text('#cellNote')).includes('「abc」'));
  await cell(1, 0).focus();
  await type('Escape'); assert.strictEqual(await cell(1, 0).inputValue(), '45'); assert.strictEqual(await text('#cellNote'), ''); assert.strictEqual(await score(1, 0), 45);
  // 直さずに別の札へ移っても忘れない。満点を直すと、その点が入る
  await cell(2, 0).focus(); await type('60', 'Enter'); await tab('roster'); assert((await text('#now')).includes('まだ入っていない点があります')); await page.click('[data-act=badGo]'); await wait();
  assert.strictEqual(await at(), '2,0'); assert.strictEqual(await cell(2, 0).inputValue(), '60');
  await page.click('#items summary'); await page.locator('[data-act=itemMax]').first().fill('60'); await page.press('[data-act=itemMax]', 'Tab'); await wait();
  assert.strictEqual(await score(2, 0), 60); assert.strictEqual(await page.locator('td.wrong').count(), 0);
  await page.click('#items summary');
  // 「欠」は「免」として入り、そのことを知らせる
  await cell(3, 0).focus(); await type('欠', 'Enter', '欠席', 'Enter'); assert.deepStrictEqual([await score(3, 0), await score(4, 0), await at()], ['免', '免', '5,0']); assert((await text('#cellNote')).includes('として入れました'));

  // 入力中: 半分(10人中5人)に届くまで、未入力の印と要確認に入れない
  await page.evaluate(() => { for (const s of data.classes[0].students) s.scores = {}; changed(); render(); });
  const late = () => page.evaluate(() => [document.querySelectorAll('#grid td.calc .tag').length, checkList().filter(x => x.marks.some(m => LATE_MARKS.includes(m))).length]);
  await cell(0, 0).focus(); for (const v of ['33', '34', '35', '36']) await type(v, 'Enter');
  assert.deepStrictEqual(await late(), [0, 0]); assert((await text('#grid thead')).includes('入力中 4/10人')); assert((await text('#now')).includes('「中間 知識」4/10人'));
  await type('37', 'Enter'); assert.deepStrictEqual(await late(), [5, 5]); assert((await text('#grid thead')).includes('あと5人')); // 残りの生徒の印も、描き直さずに出る
  await tab('result'); assert((await text('.before')).includes('まだ入力中のもの: 「中間 思考」0/10人、「ノート」0/10人')); assert((await text('.before')).includes('点が未入力の生徒: 全員(10人)'));
  /* 評価そのものは変わらない */
  assert.strictEqual(await page.evaluate(() => { const s = data.classes[0].students[0]; return ev(s).missing; }), 2);
  // 保留の生徒は、入った人数に数えない
  assert.strictEqual(await page.evaluate(() => { const s = data.classes[0].students[9]; editState(s).hold = true; const n = itemProgress(data.classes[0])[0].total; editState(s).hold = false; return n; }), 9);

  // 表のいちばん下で Enter を押すと次の列の上へ、最後のマスでは動かない
  await tab('scores'); await cell(9, 0).focus(); await type('40', 'Enter'); assert.strictEqual(await at(), '0,1'); await type('Shift+Enter'); assert.strictEqual(await at(), '9,0');
  await cell(9, 2).focus(); await type('40', 'Enter'); assert.strictEqual(await at(), '9,2');

  // 「いまここ」: 全員入ると要確認へ、確かめ終わると結果へ、コピーすると貼り方と次のクラス
  await page.evaluate(() => { for (const s of data.classes[0].students) for (const i of data.items) s.scores[i.id] = Math.round(i.max * 0.65); data.classes[0].students[0].flag = true; changed(); render(); });
  assert((await text('#now')).includes('全員入りました。確かめる生徒が1人います')); await page.click('#now button'); assert.strictEqual(await page.evaluate(() => tab), 'check');
  await page.locator('[data-act=checked]').check(); await wait(); assert((await text('#now')).includes('確かめ終わりました')); await page.click('#now button');
  await page.selectOption('#classSel', 'all'); assert.strictEqual((await text('#now')).replace(/\s+/g, ' '), 'いまここ 1組 済み、2組 まだ、3組 まだ 2 得点へ');
  assert.strictEqual(await page.locator('[data-act=copyAll]').count(), 1); // 点のないクラスにコピーのボタンを出さない
  await page.selectOption('#classSel', { label: '1組' }); await page.click('[data-act=copyAll]'); await page.waitForTimeout(200);
  assert((await text('#now')).includes('10行をコピーしました') && (await text('#now')).includes('1人目(1 架空 1の1)')); await shot('copied');
  await page.click('#now button'); assert.strictEqual(await page.evaluate(() => cls().name), '2組'); assert(!(await text('#now')).includes('コピーしました'));

  // 基準が初めの値のままなら、貼る前に知らせる。押すか、数字を変えると消える。前の版のデータには出さない
  await page.selectOption('#classSel', { label: '1組' }); const warned = async () => (await text('#main')).includes('初めの値のまま');
  assert(await warned()); await page.click('[data-act=cutsOk]'); assert.strictEqual(await warned(), false); await page.click('[data-tab=settings]'); assert.strictEqual(await page.locator('#cutsNote').count(), 0);
  await page.evaluate(() => { data.settings.cutsOk = false; changed(); render(); }); assert.strictEqual(await page.locator('#cutsNote').count(), 1);
  await page.reload(); assert.strictEqual(await page.evaluate(() => data.settings.cutsOk), false); await tab('settings');
  await page.fill('[data-act=rateCut]', '82'); await page.press('[data-act=rateCut]', 'Tab'); await wait(); assert.strictEqual(await page.evaluate(() => data.settings.cutsOk), true);
  assert.deepStrictEqual(await page.evaluate(() => { const d = JSON.parse(JSON.stringify(data)); delete d.settings.cutsOk; return [normalize(d).settings.cutsOk, emptyData().settings.cutsOk]; }), [true, false]);

  // 5段階で「得点の合計で決める」にしても、基準点の表が右の列に重ならない
  await page.check('[data-act=scale][value="5"]'); await wait(); await page.check('[data-act=basis][value=points]'); await wait();
  assert(await page.evaluate(() => document.querySelector('table.cuts').getBoundingClientRect().right <= document.querySelectorAll('.sheet>div')[1].getBoundingClientRect().left)); await shot('settings');

  // 名簿: 印の意味は、付ける前から見出しに出ている。付けても行の高さは変わらない
  await tab('roster'); const heads = (await page.locator('.people th.flag').allInnerTexts()).map(t => t.replace(/、\n/g, '、').replace('評価を\n', '評価を'));
  assert.deepStrictEqual(heads.map(t => t.split('\n')[0]), ['保留', '校務に入力しない', '気になる', '転出']); assert(heads[1].includes('評価は出し、貼る表から外す') && heads[0].includes('1学期の評価を自動で出さない'));
  const tall = () => page.locator('.people tbody').nth(1).evaluate(e => e.offsetHeight), before = await tall();
  await page.locator('[data-key=skip]').nth(1).check(); await wait(); assert.strictEqual(await tall(), before); assert.strictEqual(await page.evaluate(() => viewStudents()[1].skip), true);
  await page.evaluate(() => { data.settings.report.terms = { 1: false, 2: false, 3: false }; period = 'report'; tab = 'result'; render(); }); assert((await text('#main')).includes('調査書に使う学期が選ばれていません'));
  assert.deepStrictEqual(errors, []);
  console.log('「いまここ」と打ち間違いのテスト OK 写真:', tmp);
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
