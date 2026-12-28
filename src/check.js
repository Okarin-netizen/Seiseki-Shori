/* 「3 要確認」の画面 */
function gradeSelects(row) {
  const { st, r } = row;
  const g = GRADES[data.settings.scale];
  const sel = (key, list, value, auto) => `<select data-act="override" data-id="${st.id}" data-key="${key}"><option value="">${auto ? '自動: ' + auto : '(空欄)'}</option>${options(list.map(x => [x, x]), value)}</select>`;
  const refs = refTerms().map(t => evTerm(st, t));
  /* 狭い列でも言葉の途中で折れないように、折ってよい所(wbr)を決めておく */
  const pen = (texts, button = '') => (texts.length ? `<div class="pen">${texts.map((t, i) => `<span class="note needText">${esc(t).replace(/\(|まで|より/g, '<wbr>$&').replace('ちょうど', '<wbr>ちょうど')}</span>${i ? '' : button}`).join(' ')}</div>` : '');
  return data.settings.viewpoints.map(v => {
    const x = r.vp[v.id], why = vpReasons(row, v);
    const byTerm = refs.length ? `<span class="note" title="${termsText(refTerms())}の評価">学期 ${refs.map(p => p.vp[v.id].grade || '—').join('・')}</span>` : '';
    const info = x.stats.rate === null ? '点なし' : `${rateText(x.stats.rate)}%`;
    const under = why.texts.length ? pen([(x.stats.rate === null ? '' : info + ' ') + why.texts[0], ...why.texts.slice(1)], why.item ? ` <button class="link" data-act="scoreGo" data-id="${st.id}" data-item="${why.item.id}">点を入れる</button>` : '')
      : `<br><span class="note">${x.stats.total ? `${info}(${x.stats.count}/${x.stats.total}項目)` : '項目なし'}</span>${byTerm ? '<br>' : ''}`;
    return `<td class="why2">${sel(v.id, g, x.override, x.auto)}${under}${byTerm}</td>`;
  }).join('') + refs.map(p => `<td class="ref">${p.hyotei || '—'}</td>`).join('') + `<td class="why2">${sel('h', HYOTEI, r.hyoteiOverride, r.hyoteiAuto)}${pen(hyoteiReasons(row))}</td>`;
}
/* 境に近いとき、どの境にどれだけ近いか。画面の得点率(切り捨て)と差が合うように、下からの差は切り上げる */
function nearText(rate, cuts) {
  const g = GRADES[data.settings.scale];
  return cuts.map((c, i) => ({ c, i, d: rate - c })).filter(x => Math.abs(x.d) <= data.settings.near + EPS).map(({ c, i, d }) => {
    const edge = `${g[i]}と${g[i + 1]}の境(${tidy(c)}%)`;
    if (Math.abs(d) < EPS) return `${edge}ちょうど`;
    if (d < 0) return `${edge}まであと${(Math.ceil(-d * 10 - 1e-6) / 10).toFixed(1)}%`;
    return d < 0.1 ? `${edge}よりわずかに上` : `${edge}より${rateText(d)}%上`;
  });
}
const shortNames = names => (names.length > 2 ? `${names[0]}ほか${names.length - 1}つ` : names.join('・'));
const itemTitle = i => (isTermKey(period) ? '' : termLabel(i.term) + ' ') + i.name;
/* 点が入っていない項目。平均で決める期間では、重み0の学期を見ない */
function missingItems(st, items = shownItems()) {
  const average = periodMethod(data.settings, period) === 'average';
  return items.filter(i => i.weight > 0 && st.scores[i.id] === undefined && !(average && !(data.settings.termWeights[i.term] > 0)));
}
/* 要確認の理由のうち、1つの観点に関わるもの。item は「点を入れる」の行き先 */
function vpReasons({ marks = [], st, r, rest, late }, v) {
  const x = r.vp[v.id], s = data.settings, texts = [], has = m => marks.includes(m);
  const mine = i => i.vp === v.id, empty = has('未入力あり') ? missingItems(st, late).filter(mine) : [];
  const q = (rest || r).vp[v.id].stats, low = has('材料が少ない') && q.total > 0 && q.count / q.total * 100 < s.low - EPS;
  if (low && !q.count) texts.push(`点がありません(0/${q.total}項目)`);
  else if (empty.length) texts.push(`${shortNames(empty.map(itemTitle))}が未入力${low ? `(${q.count}/${q.total}項目)` : ''}`);
  else if (low) texts.push(`点が少ない(${q.count}/${q.total}項目)`);
  const item = texts.length ? empty[0] || late.find(i => mine(i) && i.weight > 0) : null;
  if (has('境界に近い') && x.auto && x.cuts) texts.push(...nearText(x.stats.rate, x.cuts));
  if (has('合計点を換算') && x.auto && x.stats.exempt) texts.push('「免」を除いて換算');
  if (has('手で直した') && x.override && x.override !== x.auto) texts.push(`手で直した(自動は${x.auto || '空欄'})`);
  /* どの生徒にも点がない学期は、画面の上の「途中の結果です」と評定の下にだけ出す */
  const lack = has('学期の評価がそろわない') && x.mean === null ? lackTerms(r, p => p.vp[v.id].grade).filter(t => !emptyTerms().includes(t)) : [];
  if (lack.length) texts.push(`${termsText(lack)}の評価がない`);
  if (has('平均がちょうど中間') && isHalf(x.mean)) texts.push(`平均${meanText(x.mean)}はちょうど中間`);
  return { texts, item };
}
const isHalf = m => typeof m === 'number' && Math.abs(m - Math.floor(m) - 0.5) < EPS;
/* 学期の平均で、値がない学期 */
const lackTerms = (r, value) => r.parts.filter(p => value(p.r) == null).map(p => p.term);
/* 評定か、生徒全体に関わる理由 */
function hyoteiReasons({ marks = [], st, r }) {
  const texts = [], has = m => marks.includes(m), terms = periodTerms(data.settings, period);
  if (has('保留の学期あり')) texts.push(`${termsText(terms.filter(t => periodState(st, String(t)).hold))}が保留`);
  if (has('学期の評価がそろわない') && r.hyoteiMean === undefined) { const lack = lackTerms(r, p => p.hyotei); texts.push(lack.length ? `${termsText(lack)}の評定がない` : '平均に使う学期がない'); }
  if (has('平均がちょうど中間') && isHalf(r.hyoteiMean)) texts.push(`平均${meanText(r.hyoteiMean)}はちょうど中間`);
  if (has('手で直した') && r.hyoteiOverride && r.hyoteiOverride !== r.hyoteiAuto) texts.push(`手で直した(自動は${r.hyoteiAuto || '空欄'})`);
  if (has('学期の手直しは反映なし')) texts.push('学期の手直しは反映なし');
  return texts;
}
/* この期間の点が1つも入っていないクラス。全員が「材料が少ない」になるので、生徒ではなくクラスの名前で知らせる */
function isBlankClass(c) {
  const used = shownItems().filter(i => i.weight > 0), here = c.students.filter(s => !isAway(s));
  return used.length > 0 && here.length > 0 && !here.some(s => used.some(i => s.scores[i.id] !== undefined));
}
const LATE_MARKS = ['材料が少ない', '未入力あり'];
const NO_SCORE_MARKS = [...LATE_MARKS, '学期の評価がそろわない'];
function checkOfClass(c) {
  const blank = isBlankClass(c), doing = doingItems(c), late = data.items.filter(i => !doing.has(i.id));
  return c.students.map(st => {
    const r = ev(st);
    let marks = blank ? r.marks.filter(m => !NO_SCORE_MARKS.includes(m)) : r.marks, rest = r;
    /* 入力中の項目は、未入力や材料不足に数えない(「4 結果」の貼る前の確かめには出す) */
    if (!blank && doing.size && marks.some(m => LATE_MARKS.includes(m))) {
      rest = evaluatePeriod(st, late, data.settings, period);
      marks = marks.filter(m => !LATE_MARKS.includes(m) || rest.marks.includes(m));
    }
    return { st, r, marks, rest, late: late.filter(i => shownItems().includes(i)) };
  }).filter(x => needsCheck(x.st, stateOf(x.st), x));
}
const checkList = () => viewClasses().flatMap(checkOfClass);
const EVERYONE = '全員';
/* 「表示する生徒」に出す言葉。表の赤い字とそろえる */
const REASON_WORDS = { 材料が少ない: '点が少ない', 未入力あり: '未入力', 境界に近い: '境に近い' };
const isChecked = x => stateOf(x.st).checked === signature(x.st, stateOf(x.st), x.r);
function viewCheck() {
  if (!data.classes.length) return noRoster();
  if (noPoints() && !checkList().length) return noPointsPage();
  const marked = checkList().map(x => ({ ...x, reasons: reasonsOf(x.st, stateOf(x.st), x) }));
  marked.sort((a, b) => REASONS.indexOf(a.reasons[0]) - REASONS.indexOf(b.reasons[0]));
  const having = reason => marked.filter(x => x.reasons.includes(reason));
  const left = marked.filter(x => !isChecked(x)).length;
  if (checkFilter && checkFilter !== EVERYONE && !having(checkFilter).length) checkFilter = '';
  const everyone = viewStudents().filter(st => !isAway(st));
  const blank = viewClasses().filter(isBlankClass);
  const blankNote = blank.length ? `<div class="alert" id="blankClasses"><b>まだ点が入っていないクラス: ${esc(blank.map(c => c.name).join('・'))}(${blank.flatMap(c => c.students).filter(s => !isAway(s)).length}人)</b><br>点を入れると、確かめる生徒が下に並びます。</div>` : '';
  const list = checkFilter === EVERYONE ? everyone.map(st => marked.find(x => x.st === st) || { st, r: ev(st), reasons: [], plain: true }) : checkFilter ? having(checkFilter) : marked;
  const filter = `<p><label>表示する生徒 <select data-act="checkFilter"><option value="">要確認の生徒(${marked.length}人)</option>${options([[EVERYONE, `全員(${everyone.length}人)`], ...REASONS.filter(n => having(n).length).map(n => [n, `${REASON_WORDS[n] || n}(${having(n).length}人)`])], checkFilter)}</select></label></p>`;
  return `<section>${heading(`${esc(viewName())}の要確認`, `${periodLabel(period)}、${marked.length}人のうち未確認 ${left}人`)}${partialNote()}${missingSetup()}${blankNote}
${refTerms().length ? `<p class="info">${periodLabel(period)}の評定は、「参考」の列の各学期の評定を見ながら選べます。要確認でない生徒も直すときは、「表示する生徒」を「全員」にしてください。${unusedTerms()}</p>` : ''}${HOWTO}${filter}
${list.length ? `<div class="scroll"><table class="checks${refTerms().length ? ' tight' : ''}"><tr><th title="付けたあとで点や評価が変わると、✓は外れます">確認済み</th>${classHead()}<th class="pin">番号 氏名</th><th>扱い</th><th>メモ / 直した理由</th>${data.settings.viewpoints.map(v => `<th class="vp">${esc(v.name)}</th>`).join('')}${refTerms().map(t => `<th class="ref">参考<br>${termLabel(t)}<br>評定</th>`).join('')}<th>${refTerms().length ? periodLabel(period) + '<br>' : ''}評定</th></tr>
${list.map(x => `<tr><td style="text-align:center">${x.plain ? '' : `<input type="checkbox" data-act="checked" data-id="${x.st.id}"${isChecked(x) ? ' checked' : ''}>`}</td>${classCell(x.st)}<td class="pin">${sheetLink(x.st, `${noOf(x.st)} ${x.st.name}`)}</td>
<td class="why">${settingSelects(x.st)}${attendNote(x.st)}</td>
<td class="memo"><input data-act="memo" data-id="${x.st.id}" value="${esc(x.st.memo)}" placeholder="メモ"><input data-act="reason" data-id="${x.st.id}" value="${esc(stateOf(x.st).reason)}" placeholder="直した理由"></td>${gradeSelects(x)}</tr>`).join('')}
</table></div>` : blank.length === viewClasses().length ? '' : '<p>確認が必要な生徒はいません。</p>'}</section>`;
}

/* ---------- 操作 ---------- */
const checkChanges = {
  reason: el => { editState(findStudent(el.dataset.id)).reason = el.value; },
  checkFilter: el => { checkFilter = el.value; return 'view'; },
  checked: el => { const st = findStudent(el.dataset.id); editState(st).checked = el.checked ? signature(st, stateOf(st), ev(st)) : ''; },
  override: el => {
    const st = findStudent(el.dataset.id), scale = data.settings.scale;
    const state = editState(st);
    const o = state.override[scale] || (state.override[scale] = {});
    if (el.value === '') delete o[el.dataset.key];
    else o[el.dataset.key] = el.dataset.key === 'h' ? Number(el.value) : el.value;
  }
};
