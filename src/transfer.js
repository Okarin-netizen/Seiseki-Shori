/* 「4 結果・書き出し」の画面のうち、校務への転記と CSV */
let copyCols = null;
let csvNotes = false;
function columns() {
  return [...data.settings.viewpoints.map(v => ({ key: v.id, label: v.name })), { key: 'h', label: '評定' }];
}
const chosenColumns = () => columns().filter(c => !copyCols || copyCols[c.key] !== false);
function cellValue(r, key) { return key === 'h' ? r.hyotei || '' : r.vp[key].grade || ''; }
function tsv(students) {
  const cols = chosenColumns();
  return students.map(s => { const r = ev(s); return cols.map(c => cellValue(r, c.key)).join('\t'); }).join('\r\n');
}
function viewResult() {
  if (!data.classes.length) return noRoster();
  if (noPoints()) return noPointsPage();
  const views = { stats: viewStats, sheet: viewSheet, list: viewList };
  return resultTabs() + (views[resultView] || viewTransfer)();
}
function viewTransfer() {
  const cols = chosenColumns();
  const pick = `<p><span class="lead">コピーする列</span>${columns().map(col => `<label><input type="checkbox" data-act="copyCol" data-key="${col.key}"${cols.some(x => x.key === col.key) ? ' checked' : ''}> ${esc(col.label)}</label>`).join('')}</p>`;
  const needTerm = periodTerms(data.settings, period).length ? '' : '<div class="alert bad">調査書に使う学期が選ばれていません。「基準の設定」で選んでください。</div>';
  return `<section><h2>${periodLabel(period)}の結果</h2>${needTerm}${partialNote()}${missingSetup()}${periodNote()}${pick}${isAll() ? '<p class="note">クラスごとに貼ります。</p>' : ''}</section>
${liveClasses(viewClasses()).map(transferSection).join('')}
<section><h2>一覧を CSV で書き出す</h2>
<p><label><input type="checkbox" data-act="csvNotes"${csvNotes ? ' checked' : ''}> 生徒ごとの設定とメモの列も入れる</label></p>
<p><button data-act="csv">${periodLabel(period)}の CSV(${wholes().length > 1 ? esc(gradeView().label) : '全クラス'})を保存</button> <button data-act="csvAll">全期間の評定一覧 CSV を保存</button> <span class="note">「校務に入力しない」の生徒も含みます。</span></p></section>`;
}
/* 学年末と調査書で参考に並べる学期。計算に使わない学期も見せる */
const refTerms = () => (isTermKey(period) ? [] : periodTerms(data.settings, 'year'));
function unusedTerms() {
  const used = periodTerms(data.settings, period), rest = refTerms().filter(t => !used.includes(t));
  return rest.length && used.length ? `${termsText(rest)}は、${periodLabel(period)}の自動の計算には入っていません。` : '';
}
function periodNote() {
  if (isTermKey(period)) return '';
  const names = termsText(periodTerms(data.settings, period));
  const fixed = periodMethod(data.settings, period) === 'scores' && viewStudents().some(s => ev(s).marks.includes('学期の手直しは反映なし'));
  return `<p class="note">${names} を対象に、${periodMethod(data.settings, period) === 'average' ? '学期の平均' : '得点をまとめて判定'}で出しています。変えるときは「基準の設定」で選びます。</p>${fixed ? `<div class="alert">学期で手直しした生徒がいます。${periodLabel(period)}は得点から計算していて、手直しは反映していません。要確認の一覧で確かめてください。</div>` : ''}`;
}
const goPlain = to => `<button data-act="go" data-to="${to}">${tabName(to)}へ</button>`;
const namesText = (list, add = () => '') => list.map(x => esc(noOf(x.st) + ' ' + x.st.name) + add(x)).join('、');
/* 人数が多いときは、人数でまとめる */
const NAMES_MAX = 8;
const namesShort = (list, total, add) => (list.length <= NAMES_MAX ? namesText(list, add) : list.length === total ? `全員(${total}人)` : `${list.length}人<details><summary>氏名を見る</summary>${namesText(list)}</details>`);
const nameOfRow = st => `${esc(noOf(st))} ${esc(st.name)}${isAway(st) ? `(${awayText(st)})` : ''}`;
/* 「貼る前に確かめること」。1つずつ [文, ボタン]。all はクラス全員の結果、sent は貼る生徒の結果 */
function transferWarnings(c, all, sent) {
  const here = all.filter(x => !isAway(x.st)), cols = chosenColumns();
  const unchecked = checkOfClass(c).filter(x => !isChecked(x)).length, doing = itemProgress(c).filter(x => x.doing);
  const missing = here.filter(x => x.r.missing > 0), empty = sent.filter(x => cols.some(col => cellValue(x.r, col.key) === ''));
  /* 基準の知らせは、いちばん上のクラスにだけ出す */
  const askCuts = !data.settings.cutsOk && c === liveClasses(viewClasses()).find(x => !isEmptyClass(x));
  return [
    askCuts && [`基準が初めの値のままです(${cutsText()})。学校の基準と同じですか。`, `<button data-act="go" data-to="settings">基準を変える</button> <button data-act="cutsOk">この基準で使う</button>`],
    doing.length && [`まだ入力中のもの: ${esc(openText(doing))}。`, goPlain('scores')],
    unchecked && [`要確認でまだ確認していない生徒が ${unchecked}人います。`, goPlain('check')],
    missing.length && [`点が未入力の生徒: ${namesShort(missing, here.length, x => `(${esc(shortNames(missingItems(x.st).map(itemTitle)))})`)}。`, `<button data-act="scoreGo" data-id="${missing[0].st.id}" data-item="${missingItems(missing[0].st)[0].id}">点を入れる</button>`],
    empty.length && [`評価が空欄の生徒: ${namesShort(empty, sent.length)}。校務の欄も空になります。`]
  ].filter(Boolean);
}
const warnRow = ([text, buttons]) => `<li><span>${text}</span>${buttons ? `<span class="do">${buttons}</span>` : ''}</li>`;
/* 校務に入力しない生徒の所で区切ったコピー */
const transferBlockList = (c, order) => transferBlocks(order.list).map((b, i) => (b.skip
  ? `<div class="skiprow">この行には貼らない: ${nameOfRow(b.student)}</div>`
  : `<div class="block"><button data-act="copyBlock" data-class="${c.id}" data-i="${i}">この区切りをコピー</button><span>${nameOfRow(b.list[0])} 〜 ${nameOfRow(b.list[b.list.length - 1])}(${b.list.length}行)</span>${b.list.every(s => copyOf(c, s) === 'same') ? '<span class="note">コピー済み</span>' : ''}</div>`)).join('');
/* 校務に入力しない生徒がいるとき、校務の画面にその行があるかを聞いて、貼り方を決める。答えは組ごとに覚える(c.skipRow) */
function askRows(c, skipped, sent, order) {
  const names = skipped.map(x => `「${esc(noOf(x.st))} ${esc(x.st.name)}」`), one = skipped.length === 1;
  const parts = transferBlocks(order.list), n = parts.filter(b => !b.skip).length, after = parts.slice(parts.findIndex(b => b.skip)).find(b => !b.skip);
  const why = uniq(skipped.map(x => (isAway(x.st) ? awayText(x.st) : FLAGS.skip.label))).map(t => `「${t}」`).join('');
  const yes = one ? (n > 1 ? `${esc(skipped[0].st.name)}の前と後ろに分けてコピー` : `${esc(skipped[0].st.name)}の行をよけてコピー`) : n > 1 ? `${n}つに分けてコピー` : 'その行をよけてコピー';
  const off = chosenColumns().length && sent.length ? '' : ' disabled', on = v => (c.skipRow === v ? ' class="primary"' : '');
  return `<div class="ask"><b>校務の入力画面に${one || names.length <= 3 ? names.join('') : `${names[0]}など${names.length}人`}の行はありますか</b>
<p><button${on('no')} data-act="copyAll" data-class="${c.id}"${off}>行がない: ${sent.length}行をまとめてコピー</button> <button${on('yes')} data-act="rowsYes" data-class="${c.id}"${off}>${one ? '行がある' : '1人でもある'}: ${yes}</button></p>
<p class="note">${why}の生徒です。${after ? `行があるのにまとめて貼ると、${esc(noOf(after.list[0]))}番からあとが${one ? '1行' : ''}ずれます。` : ''}</p>
${c.skipRow === 'yes' ? transferBlockList(c, order) : ''}</div>`;
}
/* 交流の生徒の、校務での位置を選ぶ欄 */
function transferGuests(c, order, apart) {
  /* 授業を受けていない生徒も、校務の一覧に行があれば、その行に貼らないように位置を選べるようにする */
  const guests = c.students.filter(s => s.kr && !s.moved), idle = guests.filter(s => s.off && order.apart.includes(s)).length, own = c.students.filter(s => !s.kr);
  if (!guests.length) return '';
  const row = st => {
    const alone = order.apart.includes(st);
    const copy = !alone || st.off ? '' : st.skip ? '<span class="tag skip">校務に入力しない</span>' : `<button data-act="copyGuest" data-id="${st.id}"${chosenColumns().length ? '' : ' disabled'}>この生徒をコピー</button>`;
    return `<div class="block"><span>${nameOfRow(st)} <span class="note">${esc(st.home)}</span></span><label>校務での位置 <select data-act="guestAt" data-id="${st.id}">${option('', st.off ? '校務の一覧にいない' : '別に貼る', alone ? '' : st.after)}${options([...(st.krNo ? [['no', `番号の順(${st.krNo}番の位置)`]] : []), ['last', 'いちばん最後'], ...own.map(s => [s.id, `${s.no} ${s.name} の次`])], st.after)}</select></label>${copy}</div>`;
  };
  return `<div class="guests"><h3>交流の生徒 ${guests.length}人</h3>
<p class="note">校務のこの学級の一覧に行があれば、その位置を選びます。なければ「別に貼る」のままにして、1人ずつ貼ります。</p>
${guests.map(row).join('')}
${apart.length ? `<div class="alert bad">「別に貼る」の ${apart.length}人は、上のコピーに入っていません。校務の一覧に行があるのにまとめて貼ると、あとの生徒の成績がずれます。</div>` : ''}${idle ? `<p class="note">授業を受けていない生徒は、校務の一覧に行があるときだけ位置を選びます。その行には貼りません。</p>` : ''}</div>`;
}
/* 貼る順に並べた表。「別に貼る」生徒は最後に出す */
function transferTable(sent, apart) {
  const cols = chosenColumns(), terms = refTerms();
  const cell = (r, key) => { const v = cellValue(r, key); return `<td class="g ${key === 'h' ? (v ? '' : 'gN') : gradeClass(v)}">${v}</td>`; };
  const line = (x, label) => `<tr><td class="num">${label}</td><td class="num">${esc(noOf(x.st))}</td><td>${sheetLink(x.st, x.st.name)}</td>${cols.map(col => cell(x.r, col.key)).join('')}${terms.map(t => `<td class="note" style="text-align:center">${evTerm(x.st, t).hyotei || '—'}</td>`).join('')}</tr>`;
  return `<table class="ledger"><tr><th class="num">行</th><th class="num">番号</th><th>氏名</th>${cols.map(x => `<th class="mid">${esc(x.label)}</th>`).join('')}${terms.map(t => `<th class="ref note">参考 ${termLabel(t)}<br>評定</th>`).join('')}</tr>
${sent.map((x, i) => line(x, i + 1)).join('')}${apart.map(x => line(x, '別')).join('')}</table>`;
}
function transferSection(c) {
  if (isEmptyClass(c)) return `<section data-class="${c.id}">${heading(`${esc(c.name)} 校務への転記`, periodLabel(period))}<p>まだ点が入っていません。</p></section>`;
  const all = c.students.map(st => ({ st, r: ev(st) })), order = transferOrder(c.students);
  const rowsOf = list => list.map(st => all.find(x => x.st === st)), stays = x => !isOut(x.st);
  const main = rowsOf(order.list), apart = rowsOf(order.apart).filter(x => !isAway(x.st));
  const sent = main.filter(stays), apartSent = apart.filter(stays), skipped = main.filter(x => !stays(x));
  const warns = transferWarnings(c, all, [...sent, ...apartSent]);
  const copyLabel = `${apart.length ? '交流の生徒を除く' : '全員'} ${sent.length}行をコピー`;
  return `<section data-class="${c.id}">${heading(`${esc(c.name)} 校務への転記`, periodLabel(period) + (emptyTerms().length ? '、途中の結果' : ''))}
<div class="pair"><div>
${skipped.length ? askRows(c, skipped, sent, order) : ''}
${warns.length ? `<div class="before"><b>貼る前に確かめること</b><ul>${warns.map(warnRow).join('')}</ul></div>` : ''}
${skipped.length ? '' : `<p><button class="primary" data-act="copyAll" data-class="${c.id}"${chosenColumns().length && sent.length ? '' : ' disabled'}>${copyLabel}</button> <span class="note">表の評価だけをコピーします</span></p>`}
${transferGuests(c, order, apart)}
</div><div class="scroll">${transferTable(sent, apartSent)}</div></div>
${viewVerify(c)}</section>
`;
}
const hasExchange = () => allStudents(data).some(s => s.kr || s.off);
const exchangeText = s => [s.kr ? `所属 ${s.home}${s.krNo ? ` ${s.no}番` : ''}` : '', s.off ? '授業を受けていない' : ''].filter(Boolean).join('・');
const hasMoved = () => allStudents(data).some(s => s.moved);
/* 手で直した所の説明(「知識・技能: B→A」) */
function fixedText(r) {
  const fixed = data.settings.viewpoints.map(v => [v.name, r.vp[v.id].auto, r.vp[v.id].override]);
  return [...fixed, ['評定', r.hyoteiAuto, r.hyoteiOverride]].filter(x => x[2]).map(([name, auto, now]) => `${name}: ${auto || '空欄'}→${now}`).join(' / ');
}
/* 必要なときだけ右に足す列。cells は生徒1人分 */
function csvExtras(withNotes) {
  const attend = (st, c) => { const a = attendOf(st); return st.off || !lessonsOf(c, shownTerms()).length ? ['', '', '', '', ''] : [a.total, a.here, a.欠, a.公, a.停]; };
  return [
    { on: withNotes, head: ['判定', '校務への入力', '気になる', 'メモ'], cells: st => [stateOf(st).hold ? '保留' : '自動', isOut(st) ? 'しない' : 'する', st.flag ? 'あり' : '', st.memo] },
    { on: hasLessons(gradeView().classes), head: ['授業の数', '参加', '欠席', '公欠', '出席停止'], cells: attend },
    ...studentExtras()
  ].filter(x => x.on);
}
const studentExtras = () => [
  { on: hasMoved(), head: ['転出'], cells: st => [st.moved ? '転出' : ''] },
  { on: hasExchange(), head: ['交流'], cells: st => [exchangeText(st)] }
].filter(x => x.on);
function buildCsv(withNotes) {
  const vps = data.settings.viewpoints, extras = csvExtras(withNotes);
  const results = [...vps.map(v => v.name + ' 得点率'), ...vps.map(v => v.name + ' 評価'), '評定', '手で直した箇所', '直した理由'];
  const cellsOf = st => {
    if (isAway(st)) return results.map(() => '');
    const r = ev(st), fixed = fixedText(r), state = stateOf(st), rates = vps.map(v => r.vp[v.id].stats.rate);
    return [...rates.map(x => (x === null ? '' : rateText(x))), ...vps.map(v => r.vp[v.id].grade || ''), r.hyotei || '', fixed, fixed || state.hold ? state.reason : ''];
  };
  const rows = [['期間', 'クラス', '学籍番号', '番号', '氏名', ...results, ...extras.flatMap(x => x.head)]];
  for (const c of gradeView().classes) for (const st of c.students) rows.push([periodLabel(period), c.name, st.sid || guestSid(st, c), classNo(st) || st.no, st.name, ...cellsOf(st), ...extras.flatMap(x => x.cells(st, c))]);
  return toCsv(rows);
}
function buildRatingsCsv() {
  const periods = periodList(data.settings), extras = studentExtras();
  const rows = [['クラス', '学籍番号', '番号', '氏名', ...periods.map(p => p.label + ' 評定' + (emptyTerms(p.key).length ? '(途中)' : '')), ...extras.flatMap(x => x.head)]];
  for (const c of gradeView().classes) for (const st of c.students) {
    rows.push([c.name, st.sid || guestSid(st, c), classNo(st) || st.no, st.name, ...periods.map(p => (isAway(st) ? '' : evaluatePeriod(st, data.items, data.settings, p.key).hyotei || '')), ...extras.flatMap(x => x.cells(st))]);
  }
  return toCsv(rows);
}
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function copyText(text) {
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; }
  catch (e) {
    const t = document.createElement('textarea');
    t.value = text; document.body.appendChild(t); t.select();
    ok = document.execCommand('copy'); t.remove();
  }
  if (!ok) showFailure('コピーできませんでした。もう一度コピーのボタンを押してください。');
  return ok;
}
/* ---------- コピーした組を覚える ---------- */
/* 組と期間ごとに、コピーした日と、そのときの生徒ごとの値を残す: c.copied[期間] = { day, rows: { 生徒の id: { 列: 値 } } } */
const copyRecord = c => (c.copied || {})[period];
const sentValue = (r, key) => (key === 'h' || r.vp[key] ? String(cellValue(r, key)) : null);
/* 1人分が、コピーしたときと同じか: 'none'(まだ) / 'same' / 'changed' */
function copyOf(c, s) {
  const row = ((copyRecord(c) || {}).rows || {})[s.id];
  if (!row) return 'none';
  const r = ev(s);
  return Object.entries(row).every(([key, v]) => { const now = sentValue(r, key); return now === null || now === v; }) ? 'same' : 'changed';
}
function rememberCopy(c, list) {
  const keys = chosenColumns().map(k => k.key), old = (copyRecord(c) || { rows: {} }).rows;
  /* 貼らないことにした生徒の分は、コピーし直したときに忘れる */
  const rows = Object.fromEntries(Object.entries(old).filter(([id]) => c.students.some(s => s.id === id && !isOut(s))));
  for (const s of list) { const r = ev(s); rows[s.id] = { ...rows[s.id], ...Object.fromEntries(keys.map(k => [k, sentValue(r, k)])) }; }
  (c.copied || (c.copied = {}))[period] = { day: today(), rows };
}
/* 組のコピーの具合。kind は none(まだ) / old(あとで評価が変わった) / part(残りがある) / done。who は当てはまる生徒 */
function copyState(c) {
  const rec = copyRecord(c), day = rec && rec.day;
  if (!rec) return { c, kind: 'none' };
  const sending = c.students.filter(s => !isOut(s)), changed = sending.filter(s => copyOf(c, s) === 'changed');
  if (changed.length) return { c, day, kind: 'old', who: changed, what: '評価' };
  const gone = c.students.filter(s => s.skip && !isAway(s) && rec.rows[s.id]);
  if (gone.length) return { c, day, kind: 'old', who: gone, what: '貼る生徒' };
  /* 評価が1つもない生徒は、コピーが残っていると数えない */
  const rest = sending.filter(s => { const r = ev(s); return copyOf(c, s) === 'none' && columns().some(k => cellValue(r, k.key) !== ''); });
  return rest.length ? { c, day, kind: 'part', who: rest } : { c, day, kind: 'done' };
}
const copyClasses = () => liveClasses(gradeView().classes).filter(c => c.students.some(s => !isOut(s)));
/* c の次に、まだコピーが済んでいない組。最後まで行ったら、はじめに戻って探す */
function nextToCopy(c) {
  const all = copyClasses(), i = all.indexOf(c);
  return [...all.slice(i + 1), ...all.slice(0, Math.max(i, 0))].find(x => copyState(x).kind !== 'done');
}
/* コピーしたあとの案内は、次の操作をするまで「いまここ」に出しておく */
async function copyRows(c, list, skipRow) {
  if (!await copyText(tsv(list))) return;
  if (skipRow) c.skipRow = skipRow;
  rememberCopy(c, list);
  const state = copyState(c), next = state.kind === 'done' && nextToCopy(c), nameOf = s => `${noOf(s)} ${s.name}`;
  copied = { rows: list.length, first: nameOf(list[0]), next: next && next.id };
  if (state.who) Object.assign(copied, { rest: state.who.length, restFirst: nameOf(state.who[0]) });
  changed(); renderKeepingFocus();
}
const classById = id => data.classes.find(c => c.id === id);

/* ---------- 操作 ---------- */
const transferChanges = {
  guestAt: el => { const s = findStudent(el.dataset.id); if (el.value) s.after = el.value; else delete s.after; },
  copyCol: el => { (copyCols || (copyCols = {}))[el.dataset.key] = el.checked; return 'view'; },
  csvNotes: el => { csvNotes = el.checked; return 'view'; }
};
const transferClicks = {
  copyAll: el => { const c = classById(el.dataset.class), { list } = transferOrder(c.students); copyRows(c, list.filter(s => !isOut(s)), list.some(isOut) && 'no'); },
  copyBlock: el => { const c = classById(el.dataset.class); copyRows(c, transferBlocks(transferOrder(c.students).list)[el.dataset.i].list); },
  copyGuest: el => { const s = findStudent(el.dataset.id); copyRows(classOf(s), [s]); },
  rowsYes: el => { classById(el.dataset.class).skipRow = 'yes'; changed(); },
  csv: () => download(fileLabel(periodLabel(period)) + '.csv', buildCsv(csvNotes), 'text/csv'),
  csvAll: () => download(fileLabel('評定一覧') + '.csv', buildRatingsCsv(), 'text/csv')
};
