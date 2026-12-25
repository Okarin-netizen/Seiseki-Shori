/* 「3 要確認」の画面 */
function gradeSelects(st, r) {
  const g = GRADES[data.settings.scale];
  const sel = (key, list, value, auto) => `<select data-act="override" data-id="${st.id}" data-key="${key}"><option value="">${auto ? '自動: ' + auto : '(空欄)'}</option>${list.map(x => `<option value="${x}"${value === x ? ' selected' : ''}>${x}</option>`).join('')}</select>`;
  const refs = refTerms().map(t => evaluatePeriod(st, data.items, data.settings, String(t)));
  return data.settings.viewpoints.map(v => {
    const x = r.vp[v.id];
    const byTerm = refs.length ? `<br><span class="note" title="${refTerms().map(t => periodLabel(String(t))).join('・')}の評価">学期 ${refs.map(p => p.vp[v.id].grade || '—').join('・')}</span>` : '';
    const info = x.stats.rate === null ? '点なし' : `${rateText(x.stats.rate)}%`;
    return `<td>${sel(v.id, g, x.override, x.auto)}<br><span class="note">${x.stats.total ? `${info}(${x.stats.count}/${x.stats.total}項目)` : '項目なし'}</span>${byTerm}</td>`;
  }).join('') + refs.map(p => `<td class="ref">${p.hyotei || '—'}</td>`).join('') + `<td>${sel('h', [5, 4, 3, 2, 1], r.hyoteiOverride, r.hyoteiAuto)}</td>`;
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
    let marks = blank ? r.marks.filter(m => !NO_SCORE_MARKS.includes(m)) : r.marks;
    /* 入力中の項目は、未入力や材料不足に数えない(「4 結果」の貼る前の確かめには出す) */
    if (!blank && doing.size && marks.some(m => LATE_MARKS.includes(m))) {
      const rest = evaluatePeriod(st, late, data.settings, period).marks;
      marks = marks.filter(m => !LATE_MARKS.includes(m) || rest.includes(m));
    }
    return { st, r, marks };
  }).filter(x => needsCheck(x.st, stateOf(x.st), x));
}
const checkList = () => viewClasses().flatMap(checkOfClass);
const EVERYONE = '全員';
const isChecked = x => stateOf(x.st).checked === signature(x.st, stateOf(x.st), x.r);
function viewCheck() {
  if (!data.classes.length) return noRoster();
  if (noPoints() && !checkList().length) return noPointsPage();
  const whole = checkList().map(x => ({ ...x, reasons: reasonsOf(x.st, stateOf(x.st), x) }));
  whole.sort((a, b) => REASONS.indexOf(a.reasons[0]) - REASONS.indexOf(b.reasons[0]));
  const left = whole.filter(x => !isChecked(x)).length;
  if (checkFilter && checkFilter !== EVERYONE && !whole.some(x => x.reasons.includes(checkFilter))) checkFilter = '';
  const everyone = viewStudents().filter(st => !isAway(st));
  const blank = viewClasses().filter(isBlankClass);
  const blankNote = blank.length ? `<div class="alert" id="blankClasses"><b>まだ点が入っていないクラス: ${esc(blank.map(c => c.name).join('・'))}(${blank.flatMap(c => c.students).filter(s => !isAway(s)).length}人)</b><br>点を入れると、確かめる生徒が下に並びます。</div>` : '';
  const list = checkFilter === EVERYONE ? everyone.map(st => whole.find(x => x.st === st) || { st, r: ev(st), reasons: [], plain: true }) : checkFilter ? whole.filter(x => x.reasons.includes(checkFilter)) : whole;
  const filter = `<p><label>表示する生徒 <select data-act="checkFilter"><option value="">要確認の生徒(${whole.length}人)</option><option value="${EVERYONE}"${checkFilter === EVERYONE ? ' selected' : ''}>全員(${everyone.length}人)</option>${REASONS.filter(n => whole.some(x => x.reasons.includes(n))).map(n => `<option value="${n}"${n === checkFilter ? ' selected' : ''}>${n}(${whole.filter(x => x.reasons.includes(n)).length}人)</option>`).join('')}</select></label></p>`;
  return `<section><h2>${esc(viewName())}の要確認・${periodLabel(period)}(${whole.length}人、未確認 ${left}人)</h2>${partialNote()}${missingSetup()}${blankNote}
<p>評価を見て、よければ左の□に✓を付けます。直すときは評価を選び直します。</p>${refTerms().length ? `<p class="info">${periodLabel(period)}の評定は、「参考」の列の各学期の評定を見ながら選べます。要確認でない生徒も直すときは、「表示する生徒」を「全員」にしてください。${unusedTerms()}</p>` : ''}${HOWTO}${filter}
${list.length ? `<div class="scroll"><table><tr><th title="付けたあとで点や評価が変わると、✓は外れます">確認済み</th>${classHead()}<th>番号 氏名</th><th>扱い / 理由</th><th>メモ / 直した理由</th>${data.settings.viewpoints.map(v => `<th class="vp">${esc(v.name)}</th>`).join('')}${refTerms().map(t => `<th class="ref">参考<br>${periodLabel(String(t))}<br>評定</th>`).join('')}<th>${refTerms().length ? periodLabel(period) + '<br>' : ''}評定</th></tr>
${list.map(x => `<tr><td style="text-align:center">${x.plain ? '' : `<input type="checkbox" data-act="checked" data-id="${x.st.id}"${isChecked(x) ? ' checked' : ''}>`}</td>${classCell(x.st)}<td>${sheetLink(x.st, `${noOf(x.st)} ${x.st.name}`)}</td>
<td class="why">${settingSelects(x.st)}<br>${x.reasons.filter(m => !['保留', '飛ばす', '気になる'].includes(m)).map(m => `<span class="tag">${m}</span>`).join(' ')}${attendNote(x.st)}</td>
<td class="memo"><input data-act="memo" data-id="${x.st.id}" value="${esc(x.st.memo)}" placeholder="メモ">${refTerms().length ? '<br>' : ' '}<input data-act="reason" data-id="${x.st.id}" value="${esc(stateOf(x.st).reason)}" placeholder="直した理由"></td>${gradeSelects(x.st, x.r)}</tr>`).join('')}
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
