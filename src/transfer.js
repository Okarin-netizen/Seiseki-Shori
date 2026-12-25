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
  const pick = `<p>コピーする列: ${columns().map(col => `<label><input type="checkbox" data-act="copyCol" data-key="${col.key}"${cols.some(x => x.key === col.key) ? ' checked' : ''}> ${esc(col.label)}</label>`).join('')}</p>`;
  const needTerm = periodTerms(data.settings, period).length ? '' : '<div class="alert bad">調査書に使う学期が選ばれていません。「基準の設定」で選んでください。</div>';
  return `<section><h2>${periodLabel(period)}の結果</h2>${needTerm}${partialNote()}${missingSetup()}${periodNote()}${pick}${isAll() ? '<p class="note">校務への貼り付けはクラスごとです。下にクラス順に並んでいます。</p>' : ''}</section>
${liveClasses(viewClasses()).map(transferSection).join('')}
<section><h2>一覧を CSV で書き出す</h2>
<p><label><input type="checkbox" data-act="csvNotes"${csvNotes ? ' checked' : ''}> 生徒ごとの設定とメモの列も入れる</label></p>
<p><button data-act="csv">${periodLabel(period)}の CSV(${wholes().length > 1 ? esc(gradeView().label) : '全クラス'})を保存</button> <button data-act="csvAll">全期間の評定一覧 CSV を保存</button> <span class="note">Excel でそのまま開けます。飛ばす生徒も含みます。</span></p></section>`;
}
/* 学年末と調査書で参考に並べる学期。計算に使わない学期も見せる */
const refTerms = () => (/^\d$/.test(period) ? [] : periodTerms(data.settings, 'year'));
function unusedTerms() {
  const used = periodTerms(data.settings, period), rest = refTerms().filter(t => !used.includes(t));
  return rest.length && used.length ? `${rest.map(t => periodLabel(String(t))).join('・')}は、${periodLabel(period)}の自動の計算には入っていません。` : '';
}
function periodNote() {
  if (/^\d$/.test(period)) return '';
  const names = periodTerms(data.settings, period).map(t => periodLabel(String(t))).join('・');
  const fixed = periodMethod(data.settings, period) === 'scores' && viewStudents().some(s => ev(s).marks.includes('学期の手直しは反映なし'));
  return `<p class="note">${names} を対象に、${periodMethod(data.settings, period) === 'average' ? '学期の平均' : '得点をまとめて判定'}で出しています。変えるときは「基準の設定」で選びます。</p>${fixed ? `<div class="alert">学期で手直しした生徒がいます。${periodLabel(period)}は得点から計算していて、手直しは反映していません。要確認の一覧で確かめてください。</div>` : ''}`;
}
function transferSection(c) {
  if (isEmptyClass(c)) return `<section data-class="${c.id}"><h2>${esc(c.name)} 校務への転記(${periodLabel(period)})</h2><p>まだ点が入っていません。</p></section>`;
  const all = c.students.map(st => ({ st, r: ev(st) }));
  const order = transferOrder(c.students), rowsOf = list => list.map(st => all.find(x => x.st === st));
  const main = rowsOf(order.list), apart = rowsOf(order.apart).filter(x => !isAway(x.st)), guests = all.filter(x => x.st.kr && !isAway(x.st));
  const sent = main.filter(x => !isOut(x.st)), apartSent = apart.filter(x => !isOut(x.st));
  const skipped = main.filter(x => isOut(x.st));
  const unchecked = checkOfClass(c).filter(x => !isChecked(x)).length, present = all.filter(x => !isAway(x.st)).length;
  const missing = all.filter(x => x.r.missing > 0 && !isAway(x.st));
  const cols = chosenColumns();
  const empty = [...sent, ...apartSent].filter(x => cols.some(col => cellValue(x.r, col.key) === ''));
  const who = list => list.map(x => esc(noOf(x.st) + ' ' + x.st.name)).join('、');
  /* 人数が多いときは、人数でまとめる */
  const whoShort = (list, total) => (list.length <= 8 ? who(list) : list.length === total ? `全員(${total}人)` : `${list.length}人<details><summary>氏名を見る</summary>${who(list)}</details>`);
  const doing = itemProgress(c).filter(x => x.doing);
  const warns = [
    data.settings.cutsOk || c !== liveClasses(viewClasses()).find(x => !isEmptyClass(x)) ? '' : `基準がアプリの初めの値のままです(${cutsText()})。学校の基準と同じか確かめてください。 <button data-act="go" data-to="settings">基準を変える</button> <button data-act="cutsOk">この基準で使う</button>`,
    doing.length ? `まだ入力中のもの: ${esc(openText(doing))}。` : '',
    unchecked ? `要確認でまだ確認していない生徒が ${unchecked}人います。` : '',
    missing.length ? `得点が未入力の生徒: ${whoShort(missing, present)}。未入力は計算から外しているので、評価が実際と違うことがあります。` : '',
    empty.length ? `評価か評定が空欄のまま貼り付ける生徒: ${whoShort(empty, sent.length + apartSent.length)}。校務側の同じ欄が空で上書きされないか確かめてください。` : ''
  ].filter(Boolean);
  const names = st => `${esc(noOf(st))} ${esc(st.name)}${isAway(st) ? `(${awayText(st)})` : ''}`;
  const blocks = transferBlocks(order.list).map((b, i) => b.skip
    ? `<div class="skiprow">ここは飛ばす: ${names(b.student)}</div>`
    : `<div class="block"><button data-act="copyBlock" data-class="${c.id}" data-i="${i}">この区切りをコピー</button><span>${names(b.list[0])} 〜 ${names(b.list[b.list.length - 1])}(${b.list.length}行)</span></div>`).join('');
  const own = c.students.filter(s => !s.kr);
  const guestPart = guests.length ? `<div class="guests"><h3>交流の生徒 ${guests.length}人</h3>
<p class="note">校務のこの学級の一覧に交流の生徒も並んでいるときは、その位置を選びます。上のコピーに、同じ順番で入ります。並んでいないときは「別に貼る」のままにして、その生徒の画面に1人ずつ貼ります。</p>
${guests.map(x => `<div class="block"><span>${names(x.st)} <span class="note">${esc(x.st.home)}</span></span><label>校務での位置 <select data-act="guestAt" data-id="${x.st.id}">${option('', '別に貼る', order.apart.includes(x.st) ? '' : x.st.after)}${option('last', 'いちばん最後', x.st.after)}${own.map(s => option(s.id, `${s.no} ${s.name} の次`, x.st.after)).join('')}</select></label>${order.apart.includes(x.st) ? x.st.skip ? '<span class="tag skip">飛ばす</span>' : `<button data-act="copyGuest" data-id="${x.st.id}"${cols.length ? '' : ' disabled'}>この生徒をコピー</button>` : ''}</div>`).join('')}
${apart.length ? `<div class="alert bad">「別に貼る」の ${apart.length}人は、上のコピーに入っていません。校務の一覧の途中にこの生徒の行があると、まとめて貼ったとき、以降の生徒に別の人の成績が入ります。</div>` : ''}</div>` : '';
  const line = (x, label) => `<tr><td class="num">${label}</td><td>${esc(noOf(x.st))}</td><td>${sheetLink(x.st, x.st.name)}</td>${cols.map(col => `<td class="g ${col.key === 'h' ? (x.r.hyotei ? '' : 'gN') : gradeClass(cellValue(x.r, col.key))}">${cellValue(x.r, col.key)}</td>`).join('')}${refTerms().map(t => `<td class="note" style="text-align:center">${evaluatePeriod(x.st, data.items, data.settings, String(t)).hyotei || '—'}</td>`).join('')}</tr>`;
  return `<section data-class="${c.id}"><h2>${esc(c.name)} 校務への転記(${periodLabel(period)}${emptyTerms().length ? '・途中の結果' : ''})</h2>
<div class="pair"><div>
${skipped.length ? `<div class="alert bad"><b>飛ばす生徒 ${skipped.length}人: ${who(skipped)}</b><br>校務の入力画面にこの生徒の行が残っている場合、まとめて貼ると以降の生徒に別の人の成績が入ります。その場合は下の「区切り」ごとに貼り付けてください。</div>` : ''}
${warns.length ? `<div class="before"><b>貼る前に確かめること</b><ul>${warns.map(w => `<li>${w}</li>`).join('')}</ul></div>` : ''}
<p><button class="primary" data-act="copyAll" data-class="${c.id}"${cols.length && sent.length ? '' : ' disabled'}>${skipped.length ? `飛ばす生徒を外して ${sent.length}行をコピー` : `${apart.length ? '交流の生徒を除く' : '全員'} ${sent.length}行をコピー`}</button> <span class="note">見出し・番号・氏名は含みません。並びは表と同じです。</span></p>
${skipped.length ? `<h3>区切りごとに貼る</h3>${blocks}` : ''}${guestPart}
</div><div class="scroll"><table class="ledger"><tr><th>行</th><th>番号</th><th>氏名</th>${cols.map(x => `<th>${esc(x.label)}</th>`).join('')}${refTerms().map(t => `<th class="note">参考 ${periodLabel(String(t))}評定</th>`).join('')}</tr>
${sent.map((x, i) => line(x, i + 1)).join('')}${apartSent.map(x => line(x, '別')).join('')}</table></div></div>
${viewVerify(c)}</section>
`;
}
const hasExchange = () => allStudents(data).some(s => s.kr || s.off);
const exchangeText = s => (s.off ? '授業を受けていない' : s.kr ? `所属 ${s.home}` : '');
function buildCsv(withNotes) {
  const s = data.settings;
  const head = ['期間', 'クラス', '学籍番号', '番号', '氏名', ...s.viewpoints.map(v => v.name + ' 得点率'), ...s.viewpoints.map(v => v.name + ' 評価'), '評定', '手で直した箇所', '直した理由'];
  if (withNotes) head.push('判定', '転記', '気になる', 'メモ');
  const anyMoved = data.classes.some(c => c.students.some(s => s.moved)), anyKr = hasExchange();
  const anyLesson = hasLessons(gradeView().classes);
  if (anyLesson) head.push('授業の数', '参加', '欠席', '公欠', '出席停止');
  if (anyMoved) head.push('転出');
  if (anyKr) head.push('交流');
  const rows = [head];
  for (const c of gradeView().classes) for (const st of c.students) {
    const r = ev(st);
    const fixed = s.viewpoints.filter(v => r.vp[v.id].override).map(v => `${v.name}: ${r.vp[v.id].auto || '空欄'}→${r.vp[v.id].override}`);
    if (r.hyoteiOverride) fixed.push(`評定: ${r.hyoteiAuto || '空欄'}→${r.hyoteiOverride}`);
    const state = stateOf(st);
    const row = [periodLabel(period), c.name, st.sid, st.no, st.name,
      ...s.viewpoints.map(v => (r.vp[v.id].stats.rate === null ? '' : rateText(r.vp[v.id].stats.rate))),
      ...s.viewpoints.map(v => r.vp[v.id].grade || ''), r.hyotei || '', fixed.join(' / '), fixed.length || state.hold ? state.reason : ''];
    if (withNotes) row.push(state.hold ? '保留' : '自動', isOut(st) ? '飛ばす' : 'する', st.flag ? 'あり' : '', st.memo);
    if (isAway(st)) row.fill('', 5, 5 + s.viewpoints.length * 2 + 3);
    if (anyLesson) { const a = attendOf(st); row.push(...(st.off || !lessonsOf(c, shownTerms()).length ? ['', '', '', '', ''] : [a.total, a.here, a.欠, a.公, a.停])); }
    if (anyMoved) row.push(st.moved ? '転出' : '');
    if (anyKr) row.push(exchangeText(st));
    rows.push(row);
  }
  return '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n');
}
function buildRatingsCsv() {
  const periods = periodList(data.settings);
  const anyMoved = data.classes.some(c => c.students.some(s => s.moved));
  const rows = [['クラス', '学籍番号', '番号', '氏名', ...periods.map(p => p.label + ' 評定' + (emptyTerms(p.key).length ? '(途中)' : '')), ...(anyMoved ? ['転出'] : []), ...(hasExchange() ? ['交流'] : [])]];
  for (const c of gradeView().classes) for (const st of c.students) {
    rows.push([c.name, st.sid, st.no, st.name, ...periods.map(p => (isAway(st) ? '' : evaluatePeriod(st, data.items, data.settings, p.key).hyotei || '')), ...(anyMoved ? [st.moved ? '転出' : ''] : []), ...(hasExchange() ? [exchangeText(st)] : [])]);
  }
  return '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n');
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
  if (!ok) toast('コピーできませんでした。');
  return ok;
}
/* コピーしたあとの案内は、次の操作をするまで「いまここ」に出しておく */
async function copyRows(list, next) {
  if (!await copyText(tsv(list))) return;
  copied = { rows: list.length, first: `${noOf(list[0])} ${list[0].name}`, next };
  showNow();
}
const classAfter = c => { const list = liveClasses(gradeView().classes); return (list[list.indexOf(c) + 1] || {}).id; };

/* ---------- 操作 ---------- */
const transferChanges = {
  guestAt: el => { const s = findStudent(el.dataset.id); if (el.value) s.after = el.value; else delete s.after; },
  copyCol: el => { (copyCols || (copyCols = {}))[el.dataset.key] = el.checked; return 'view'; },
  csvNotes: el => { csvNotes = el.checked; return 'view'; }
};
const transferClicks = {
  copyAll: el => { const c = data.classes.find(x => x.id === el.dataset.class); copyRows(transferOrder(c.students).list.filter(s => !isOut(s)), classAfter(c)); },
  copyBlock: el => { const b = transferBlocks(transferOrder(data.classes.find(c => c.id === el.dataset.class).students).list)[el.dataset.i]; copyRows(b.list); },
  copyGuest: el => copyRows([findStudent(el.dataset.id)]),
  csv: () => download(fileLabel(periodLabel(period)) + '.csv', buildCsv(csvNotes), 'text/csv'),
  csvAll: () => download(fileLabel('評定一覧') + '.csv', buildRatingsCsv(), 'text/csv')
};
