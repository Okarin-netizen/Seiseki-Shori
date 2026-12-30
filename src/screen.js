/* 画面の枠: 知らせ、保存の状態、見出し札、描き直し */
function showNotice() {
  $('#notice').innerHTML = (undo ? `<div class="alert">${esc(undo.msg)} <button data-act="undo">元に戻す</button> <button data-act="undoClose">閉じる</button></div>` : '') +
    (twins.size ? '<div class="alert bad">同じデータを、別のタブでも開いています。変更は両方のタブに反映されますが、取り違えを防ぐため、片方を閉じてください。</div>' : '');
}

function showSaveState() {
  $('#btnSave').className = unsaved || storageBroken ? 'primary' : '';
  $('#saveState').classList.toggle('broken', storageBroken);
  $('#saveState').textContent = storageBroken ? 'このブラウザに自動保存できません。こまめにファイルへ保存してください'
    : unsaved ? '● 自動保存済み・ファイルには未保存'
    : fileName ? `ファイル「${fileName}」に保存済み` : data.classes.length ? 'このブラウザに自動保存済み' : '';
}

function showTabs() {
  const left = data.classes.length ? checkList().filter(x => !isChecked(x)).length : 0;
  $('#tabs').innerHTML = TABS.map(([k, label]) => `<button data-tab="${k}" class="${[/^\d/.test(label) ? '' : 'aux', k === tab ? 'on' : ''].filter(Boolean).join(' ')}">${label}${k === 'check' && left ? `<span class="badge" title="未確認の人数">${left}</span>` : ''}</button>`).join('');
}
/* いちばん上の年度・学年・教科。このデータが何の成績かを示す名札で、ふだんは文字だけを出す */
function showTitle() {
  const blank = DATA_KEYS.filter(([k]) => !data[k].trim()).map(x => x[1]).join('・');
  $('#titleText').innerHTML = [esc(dataTitle()), blank && `<span class="note${data.classes.length ? ' needText' : ''}">(${blank}は未入力)</span>`].filter(Boolean).join(' ');
  $('#titleText').hidden = $('#titleEdit').hidden = titleOpen;
  $('#titleForm').hidden = !titleOpen;
  $('#subject').value = data.subject;
  $('#year').value = data.year;
  $('#grade').innerHTML = options(['', ...GRADE_NAMES].map(g => [g, g || '—']), data.grade);
}
/* 欄を開いて、key(year・grade・subject)の欄にカーソルを置く */
function openTitle(key) {
  titleOpen = true; render();
  setTimeout(() => $('#' + key).focus(), 0);
}
function closeTitle() {
  titleOpen = false; render();
  $('#titleEdit').focus();
}
const titleClicks = { titleEdit: () => openTitle('year'), titleClose: closeTitle };
/* 見出し札ごとの画面 */
const VIEWS = { settings: viewSettings, roster: viewRoster, scores: viewScores, attend: viewAttend, check: viewCheck, result: viewResult, data: viewData, help: viewHelp };
function render() {
  classId = isAll() ? whole().key : cls() ? cls().id : null;
  if (!periodList(data.settings).some(p => p.key === period) || (data.settings.terms === 2 && period === '3')) period = '1';
  $('#periodSel').innerHTML = options(periodList(data.settings).map(p => [p.key, p.label]), period);
  showTitle();
  document.title = [dataTitle(), '成績処理(試作版)'].filter(Boolean).join(' - ');
  showNotice();
  $('#classSel').innerHTML = data.classes.length ? options([...wholes().map(w => [w.key, w.label]), ...data.classes.map(c => [c.id, c.name])], classId) : '<option>(名簿なし)</option>';
  $('#classSel').parentElement.hidden = !data.classes.length;
  showTabs();
  const sample = data.isSample ? '<p class="sample"><b>見本</b>架空の生徒です。「1 名簿」で実際の名簿を読み込むと、入れかわります。</p>' : '';
  const scroll = [...document.querySelectorAll('.scroll')].map(e => [e.scrollLeft, e.scrollTop]);
  $('#main').innerHTML = sample + VIEWS[tab]();
  document.querySelectorAll('.scroll').forEach((e, i) => { if (scroll[i]) [e.scrollLeft, e.scrollTop] = scroll[i]; });
  showSaveState(); showNow();
}
