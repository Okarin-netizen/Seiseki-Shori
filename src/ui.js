const STORE = 'seiseki-trial-v1';
const $ = s => document.querySelector(s);
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let seq = 0;
const uid = p => p + Date.now().toString(36) + (seq++).toString(36);
const TABS = [['settings', '1 設定'], ['roster', '2 名簿'], ['scores', '3 得点'], ['check', '4 要確認'], ['result', '5 結果・書き出し']];

function emptyData() { return { app: 'seiseki', version: 1, subject: '', settings: defaultSettings(), items: [], classes: [], isSample: false }; }
function newStudent(no, name) { return { id: uid('s'), no, name, sid: '', skip: false, moved: false, flag: false, memo: '', scores: {}, periods: {} }; }

/* 読み込むデータは形を確かめ、足りない所を初期値で埋める */
function normalize(raw) {
  if (!raw || raw.app !== 'seiseki' || !Array.isArray(raw.classes) || !Array.isArray(raw.items)) throw new Error('このアプリの保存ファイルではありません。');
  const d = emptyData(), def = defaultSettings();
  const okId = x => typeof x === 'string' && /^[\w-]+$/.test(x);
  const s = Object.assign(def, raw.settings || {});
  s.scale = s.scale === 5 ? 5 : 3;
  s.basis = s.basis === 'points' ? 'points' : 'rate';
  s.viewpoints = s.viewpoints.filter(v => okId(v.id)).map(v => ({ id: v.id, name: String(v.name) }));
  const num = v => (typeof v === 'number' && isFinite(v) ? v : null);
  const nums = a => (Array.isArray(a) ? a.map(num) : []);
  for (const k of [3, 5]) {
    s.rateCuts[k] = nums(s.rateCuts[k]);
    s.hyotei[k] = { count: num(s.hyotei[k].count), cuts: nums(s.hyotei[k].cuts) };
    for (const g of GRADES[k]) s.gradePoints[k][g] = num(s.gradePoints[k][g]) || 0;
  }
  /* ver 0.4 までの基準点は期間の区別がないので、1学期の分として引き継ぐ */
  const cutsByPeriod = {};
  for (const [key, value] of Object.entries(s.pointCuts || {})) {
    const isPeriod = ['1', '2', '3', 'year', 'report'].includes(key);
    for (const [vp, byScale] of Object.entries(isPeriod ? value : { [key]: value })) {
      const target = cutsByPeriod[isPeriod ? key : '1'] || (cutsByPeriod[isPeriod ? key : '1'] = {});
      target[vp] = Object.fromEntries(Object.entries(byScale).map(([k, a]) => [k, nums(a)]));
    }
  }
  s.pointCuts = cutsByPeriod;
  s.terms = s.terms === 2 ? 2 : 3;
  s.termWeights = Object.fromEntries([1, 2, 3].map(t => [t, Math.max(0, num((s.termWeights || {})[t]) ?? 1)]));
  s.yearMethod = s.yearMethod === 'average' ? 'average' : 'scores';
  const rp = s.report || {};
  s.report = { terms: Object.fromEntries([1, 2, 3].map(t => [t, !!(rp.terms || { 1: 1, 2: 1 })[t]])), method: rp.method === 'average' ? 'average' : 'scores' };
  s.near = num(s.near) ?? 1;
  s.low = num(s.low) ?? 50;
  d.settings = s;
  d.subject = String(raw.subject || '');
  d.isSample = !!raw.isSample;
  d.items = raw.items.filter(i => okId(i.id)).map(i => ({ id: i.id, name: String(i.name), vp: String(i.vp), max: Number(i.max) || 0, weight: Number(i.weight) || 0, term: [1, 2, 3].includes(i.term) ? i.term : 1 }));
  d.classes = raw.classes.filter(c => okId(c.id)).map(c => ({ id: c.id, name: String(c.name), students: (c.students || []).filter(x => okId(x.id)).map(x => {
    const st = Object.assign(newStudent('', ''), x);
    st.no = String(st.no); st.name = String(st.name); st.sid = String(st.sid || '');
    /* ver 0.3 までの保存内容は、1学期の分として引き継ぐ */
    if (!x.periods && (x.hold || x.override || x.reason || x.checked)) st.periods = { 1: { hold: !!x.hold, override: x.override || {}, reason: x.reason || '', checked: x.checked || '' } };
    delete st.hold; delete st.override; delete st.reason; delete st.checked;
    return st;
  }) }));
  return d;
}

let data = emptyData();
let tab = 'settings';
let classId = null;
let unsaved = false;
let importState = null;
let period = '1';
let fileHandle = null;
let fileName = '';
let pasteLog = null;
let checkFilter = '';
let editId = null;
let itemsOpen = false;
const gradeClass = g => (!g ? 'gN' : g[0] === 'A' ? 'gA' : g[0] === 'C' ? 'gC' : '');
let storageBroken = false;

/* 表示の対象。classId が 'all' なら学年全体(cls() は null) */
const isAll = () => classId === 'all' && data.classes.length > 1;
const cls = () => (isAll() ? null : data.classes.find(c => c.id === classId) || data.classes[0] || null);
const viewClasses = () => (isAll() ? data.classes : cls() ? [cls()] : []);
const viewStudents = () => viewClasses().flatMap(c => c.students);
const viewName = () => (isAll() ? '学年全体' : cls().name);
const classOf = st => data.classes.find(c => c.students.includes(st));
const classHead = () => (isAll() ? '<th>組</th>' : '');
const classCell = st => (isAll() ? `<td>${esc(classOf(st).name)}</td>` : '');
const fullName = st => `${isAll() ? classOf(st).name + ' ' : ''}${st.no} ${st.name}`;
const sortClasses = () => data.classes.sort((a, b) => a.name.localeCompare(b.name, 'ja', { numeric: true }));
const ev = s => evaluatePeriod(s, data.items, data.settings, period);
const stateOf = s => periodState(s, period);
const editState = s => s.periods[period] || (s.periods[period] = { hold: false, override: {}, reason: '', checked: '' });
const periodLabel = key => (periodList(data.settings).find(p => p.key === key) || {}).label || '';
const shownItems = () => data.items.filter(i => periodTerms(data.settings, period).includes(i.term));
const columnsOfItems = () => data.settings.viewpoints.flatMap(v => shownItems().filter(i => i.vp === v.id).sort((a, b) => a.term - b.term));
const findStudent = id => data.classes.flatMap(c => c.students).find(s => s.id === id);
const vpName = id => (data.settings.viewpoints.find(v => v.id === id) || {}).name || '';

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.style.display = 'block';
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.style.display = 'none'; }, 5000);
}
function autosave() {
  try { localStorage.setItem(STORE, JSON.stringify({ data, unsaved, classId, period, fileName })); storageBroken = false; }
  catch (e) { storageBroken = true; }
  showSaveState();
}
function changed() { unsaved = true; autosave(); }
function showSaveState() {
  $('#btnSave').className = unsaved || storageBroken ? 'primary' : '';
  $('#saveState').textContent = storageBroken ? '⚠ このブラウザに自動保存できません。こまめにファイルへ保存してください'
    : unsaved ? '● 自動保存済み・ファイルには未保存'
    : fileName ? `ファイル「${fileName}」に保存済み` : data.classes.length ? 'このブラウザに自動保存済み' : '';
}

function showTabs() {
  const left = data.classes.length ? checkList().filter(x => !isChecked(x)).length : 0;
  $('#tabs').innerHTML = TABS.map(([k, label]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${label}${k === 'check' && left ? `<span class="badge" title="未確認の人数">${left}</span>` : ''}</button>`).join('');
}
function render() {
  classId = isAll() ? 'all' : cls() ? cls().id : null;
  if (!periodList(data.settings).some(p => p.key === period) || (data.settings.terms === 2 && period === '3')) period = '1';
  $('#periodSel').innerHTML = periodList(data.settings).map(p => `<option value="${p.key}"${p.key === period ? ' selected' : ''}>${p.label}</option>`).join('');
  $('#subject').value = data.subject;
  const whole = data.classes.length > 1 ? `<option value="all"${isAll() ? ' selected' : ''}>学年全体</option>` : '';
  $('#classSel').innerHTML = data.classes.length ? whole + data.classes.map(x => `<option value="${x.id}"${x.id === classId ? ' selected' : ''}>${esc(x.name)}</option>`).join('') : '<option>(名簿なし)</option>';
  showTabs();
  const sample = data.isSample ? '<div class="alert">表示しているのは架空の見本データです。実際の名簿を入れる前に、「2 名簿」の下にある「すべて消して最初から」を押してください。</div>' : '';
  const scroll = [...document.querySelectorAll('.scroll')].map(e => [e.scrollLeft, e.scrollTop]);
  const guide = tab === 'roster' && (!data.classes.length || data.isSample) ? `<section><h2>はじめての手順</h2><ol><li>「1 設定」で観点と基準を学校に合わせる</li><li>「2 名簿」で名簿を読み込み、「3 得点」で項目と点を入れる</li><li>「4 要確認」を片づけて、「5 結果・書き出し」で校務に貼る</li></ol></section>` : '';
  $('#main').innerHTML = sample + guide + ({ settings: viewSettings, roster: viewRoster, scores: viewScores, check: viewCheck, result: viewResult })[tab]();
  document.querySelectorAll('.scroll').forEach((e, i) => { if (scroll[i]) [e.scrollLeft, e.scrollTop] = scroll[i]; });
  showSaveState();
}

/* ---------- 設定 ---------- */
function viewSettings() {
  const s = data.settings, g = GRADES[s.scale];
  const vpRows = s.viewpoints.map(v => `<tr><td><input data-act="vpName" data-id="${v.id}" value="${esc(v.name)}" size="28"></td><td><button class="danger" data-act="vpDel" data-id="${v.id}">削除</button></td></tr>`).join('');
  const head = g.slice(0, -1).map(x => `<th>${x} の下限</th>`).join('');
  let cutTable;
  if (s.basis === 'rate') {
    const bad = !cutRates(s, null, 1);
    cutTable = `<table><tr>${head}</tr><tr>${s.rateCuts[s.scale].map((c, i) => `<td><input type="number" data-act="rateCut" data-i="${i}" value="${c ?? ''}"> %</td>`).join('')}</tr></table>` +
      (bad ? '<div class="alert bad">左から順に小さくなる数値を入れてください。今は判定できません。</div>' : `<p class="note">下限ちょうどは上の段階です。どれにも届かなければ ${g[g.length - 1]}。全観点で共通です。</p>`);
  } else {
    cutTable = `<h3>${periodLabel(period)}の基準点</h3><table><tr><th>観点</th><th>満点(重み込み)</th>${head}</tr>` + s.viewpoints.map(v => {
      const full = fullPoints(v.id);
      const p = ((s.pointCuts[period] || {})[v.id] || {})[s.scale] || [];
      const warn = !full ? 'この期間の項目がありません' : !cutRates(s, v.id, full, period) ? '順序が違うため判定できません' : p.some(x => x > full) ? '満点を超えています' : '';
      return `<tr><td>${esc(v.name)}</td><td class="num">${full}</td>${g.slice(0, -1).map((_, i) => `<td><input type="number" data-act="pointCut" data-vp="${v.id}" data-i="${i}" value="${p[i] ?? ''}" placeholder="${full ? Math.round(full * s.rateCuts[s.scale][i] / 10) / 10 : ''}"> 点</td>`).join('')}<td>${warn ? `<span class="tag">${warn}</span>` : ''}</td></tr>`;
    }).join('') + `</table><p><button data-act="resetPoints">この期間を自動に戻す</button> <span class="note">基準点は期間ごとです(上の「期間」で切り替え)。空の欄は、その期間の満点に得点率の割合を掛けた点(薄い数字)を使います。「免」や空欄がある生徒は、同じ比率に換算します。</span></p>`;
  }
  const h = s.hyotei[s.scale];
  return `<div class="cols">
<section><h2>観点</h2><table>${vpRows}</table><p><button data-act="vpAdd">観点を追加</button></p></section>
<section><h2>段階と基準</h2>
  <p class="info">基準の数値と評定の換算は、アプリの初期値です。学校の基準に合わせてください。</p>
  <p><label><input type="radio" name="scale" data-act="scale" value="3"${s.scale === 3 ? ' checked' : ''}> 3段階(A・B・C)</label>
     <label><input type="radio" name="scale" data-act="scale" value="5"${s.scale === 5 ? ' checked' : ''}> 5段階(A○・A・B・C○・C)</label> <span class="note">C○は、Cより良く、Bに届かない段階です。</span></p>
  <p><label><input type="radio" name="basis" data-act="basis" value="rate"${s.basis === 'rate' ? ' checked' : ''}> 得点率で決める</label>
     <label><input type="radio" name="basis" data-act="basis" value="points"${s.basis === 'points' ? ' checked' : ''}> 得点の合計で決める</label></p>
  ${cutTable}
</section>
<section><h2>評定の案</h2>
  <p class="note">観点ごとの評価を点に換えて合計し、合計の範囲で決めます。</p>
  <p>点: ${g.map(x => `<label>${x} = <input type="number" data-act="gradePoint" data-g="${x}" value="${s.gradePoints[s.scale][x]}" style="width:4em"></label>`).join('')}</p>
  <table><tr><th>評定5の下限</th><th>4の下限</th><th>3の下限</th><th>2の下限</th></tr><tr>${h.cuts.map((c, i) => `<td><input type="number" data-act="hCut" data-i="${i}" value="${c ?? ''}"></td>`).join('')}</tr></table>
  <p class="note">2の下限に届かなければ1です。</p>
  ${h.count !== s.viewpoints.length ? `<div class="alert bad">観点の数が変わりました(範囲は${h.count}観点用)。範囲を直すまで評定の案は出ません。<button data-act="hScale">${s.viewpoints.length}観点用に比率で作り直す</button></div>` : !hyoteiReady(s) ? '<div class="alert bad">左から順に小さくなる数値を入れてください。</div>' : ''}
</section>
<section><h2>学期・学年・調査書</h2>
  <p><label><input type="radio" name="terms" data-act="terms" value="3"${s.terms === 3 ? ' checked' : ''}> 3学期制</label>
     <label><input type="radio" name="terms" data-act="terms" value="2"${s.terms === 2 ? ' checked' : ''}> 2学期制(前期・後期)</label></p>
  <p>学年の評定の出し方: ${methodSelect('yearMethod', s.yearMethod)}</p>
  <p>調査書の評定の出し方: ${methodSelect('reportMethod', s.report.method)} 使う学期: ${periodList(s).slice(0, s.terms).map(p => `<label><input type="checkbox" data-act="reportTerm" data-t="${p.key}"${s.report.terms[p.key] ? ' checked' : ''}> ${p.label}</label>`).join('')}</p>
  ${periodTerms(s, 'report').length ? '' : '<div class="alert bad">調査書に使う学期を1つ以上選んでください。</div>'}
  <p>学期の重み(「学期の平均」で使う): ${periodList(s).slice(0, s.terms).map(p => `<label>${p.label} <input type="number" min="0" step="0.5" data-act="termWeight" data-t="${p.key}" value="${s.termWeights[p.key]}" style="width:4em"></label>`).join('')}</p>
  <p class="note">「得点をまとめて判定」は、対象の学期の得点を合わせて、上の基準で判定します。「学期の平均」は、学期の評価と評定を平均して四捨五入します。重み0の学期は平均に入れません。</p>
</section>
<section><h2>「要確認」の条件</h2>
  <p><label>境界まで <input type="number" data-act="near" value="${s.near}" style="width:4em"> % 以内</label>
     <label>得点のある項目が観点内の <input type="number" data-act="low" value="${s.low}" style="width:4em"> % 未満</label></p>
</section></div>`;
}

function methodSelect(act, value) {
  return `<select data-act="${act}"><option value="scores">得点をまとめて判定</option><option value="average"${value === 'average' ? ' selected' : ''}>学期の平均</option></select>`;
}

const fullPoints = vpId => shownItems().filter(i => i.vp === vpId).reduce((a, i) => a + i.max * i.weight, 0);
/* 得点の画面と結果の画面に出す、判定の前提の知らせ */
function missingSetup() {
  const s = data.settings, out = [];
  if (!shownItems().length) return '';
  for (const v of s.viewpoints) {
    const full = fullPoints(v.id);
    if (!full) out.push(`「${v.name}」の項目が${periodLabel(period)}にありません。評定は出ません。`);
    else if (!cutRates(s, v.id, full, period)) out.push(`「${v.name}」の基準が正しくないため判定できません。「1 設定」を確かめてください。`);
  }
  if (!hyoteiReady(s)) out.push('評定の範囲が観点の数に合っていないか、順序が違います。「1 設定」を確かめてください。');
  return out.map(x => `<div class="alert bad">${esc(x)}</div>`).join('');
}
/* 学年・調査書で、まだ誰にも得点がない学期 */
function emptyTerms(key = period) {
  if (/^\d$/.test(key)) return [];
  const all = data.classes.flatMap(c => c.students);
  return periodTerms(data.settings, key).filter(t => !data.items.some(i => i.term === t && all.some(s => s.scores[i.id] !== undefined)));
}
function partialNote() {
  const t = emptyTerms();
  if (!t.length) return '';
  const names = t.map(x => periodLabel(String(x))).join('・');
  const average = periodMethod(data.settings, period) === 'average';
  return `<div class="alert bad"><b>途中の結果です。</b>${names}の得点がまだありません。${average ? '「学期の平均」では、そろうまで空欄になります。' : '入力のある学期だけで出しています。'}</div>`;
}

const HOWTO = `<details><summary>よくある場面での操作(保留・飛ばす・気になるの使い分け)</summary><table>
<tr><th>場面</th><th>操作</th></tr>
<tr><td>長欠でほとんど受けていない</td><td>判定を「保留」にする。得点の入力は不要</td></tr>
<tr><td>長欠だが一部は受けている</td><td>受けていない項目を、まとめて「免」にする</td></tr>
<tr><td>特別支援で、校務には入力しない</td><td>転記を「飛ばす」にする。基準と判定は同じ</td></tr>
<tr><td>出席数が気になる</td><td>「気になる」を「あり」にしてメモを書く</td></tr>
<tr><td>1回だけ欠席した</td><td>そのセルに「免」と入れる</td></tr></table></details>`;

/* ---------- 名簿 ---------- */
function viewRoster() {
  const c = cls();
  let preview = '';
  if (importState) {
    const { rows } = importState;
    const width = Math.max(...rows.map(r => r.length));
    const header = importState.headerRow >= 0 ? rows[importState.headerRow] : [];
    const opts = (sel, none) => (none ? `<option value="-1">${none}</option>` : '') + [...Array(width).keys()].map(i => `<option value="${i}"${i === sel ? ' selected' : ''}>${i + 1}列目 ${esc(header[i] || '')}</option>`).join('');
    const plan = importPlan();
    preview = `<h3>取り込む列を選ぶ</h3>
<p><label>見出しの行 <select data-act="impHeader"><option value="-1">なし</option>${rows.slice(0, 10).map((r, i) => `<option value="${i}"${i === importState.headerRow ? ' selected' : ''}>${i + 1}行目 ${esc(r.filter(Boolean).slice(0, 3).join(' '))}</option>`).join('')}</select></label>
 <label>学籍番号の列 <select data-act="impSid">${opts(importState.sid, 'なし(学年・組・番号から作る)')}</select></label>
 <label>番号(出席番号) <select data-act="impNo">${opts(importState.no, importState.sid >= 0 ? 'なし' : '')}</select></label>
 ${importState.grade < 0 && importState.sid < 0 ? `<label>学年(学籍番号を作るとき) <input data-act="impGrade" value="${esc(importState.gradeInput || '')}" size="2"></label>` : ''}
 <label>氏名(姓) <select data-act="impName">${opts(importState.name)}</select></label>
 <label>名が別の列なら <select data-act="impName2">${opts(importState.name2, 'なし')}</select></label>
 <label>組の列 <select data-act="impClass">${opts(importState.klass, 'なし')}</select></label>
 ${importState.klass < 0 ? `<label>クラス名 <input data-act="impClassName" value="${esc(importState.className)}" size="8"></label>` : ''}</p>
<div class="scroll" style="max-height:200px"><table>${rows.slice(Math.max(0, importState.headerRow), Math.max(0, importState.headerRow) + 6).map(r => `<tr>${[...Array(width).keys()].map(i => `<td>${esc(r[i] || '')}</td>`).join('')}</tr>`).join('')}</table></div>
<ul>${plan.map(p => `<li>${esc(p.name)}: ${p.list.length}人${p.target ? `(引き継ぎ ${p.kept}人、追加 ${p.list.length - p.kept}人)` : '(新しいクラス)'}${p.dup.length ? ` <span class="tag">番号の重複: ${esc(p.dup.join(', '))}</span>` : ''}${p.dupSid.length ? ` <span class="tag">学籍番号の重複: ${esc(p.dupSid.join(', '))}</span>` : ''}</li>`).join('')}</ul>
${plan.some(p => p.removed.length) ? `<div class="alert bad">次の生徒は新しい名簿にないため、得点と設定ごと消えます: ${plan.flatMap(p => p.removed.map(s => esc(p.name + ' ' + s.no + ' ' + s.name))).join('、')}<br><label><input type="checkbox" id="impOk"> 消えてよい</label></div>` : ''}
<p><button class="primary" data-act="impRun">この内容で取り込む</button> <button data-act="impCancel">やめる</button></p>`;
  }
  const students = viewStudents();
  const classList = `<datalist id="classNames">${data.classes.map(x => `<option value="${esc(x.name)}">`).join('')}</datalist>`;
  const row = s => s.id === editId
    ? `<tr class="editing">${classCell(s)}<td><input id="edSid" value="${esc(s.sid)}" size="6" aria-label="学籍番号"></td><td><input id="edNo" value="${esc(s.no)}" size="4" aria-label="番号"></td><td><input id="edName" value="${esc(s.name)}" size="14" aria-label="氏名"></td><td colspan="2">組 <input id="edClass" list="classNames" value="${esc(classOf(s).name)}" size="8"></td><td class="acts"><button class="primary" data-act="stSave" data-id="${s.id}">保存</button> <button data-act="stCancel">やめる</button></td></tr>`
    : `<tr>${classCell(s)}<td>${esc(s.sid)}</td><td>${esc(s.no)}</td><td>${esc(s.name)}${s.moved ? ' <span class="tag skip">転出</span>' : ''}</td><td>${settingSelects(s)}${movedChip(s)}</td><td><input data-act="memo" data-id="${s.id}" value="${esc(s.memo)}" size="24"></td><td class="acts"><button data-act="stEdit" data-id="${s.id}">直す</button> <button class="danger" data-act="stDel" data-id="${s.id}">消す</button></td></tr>`;
  const moved = students.filter(s => s.moved).length;
  const table = students.length || c ? `<section><h2>${esc(viewName())} の生徒(${students.length}人${moved ? `・うち転出 ${moved}人` : ''})</h2>
<p class="note">「保留」は自動判定をしません(上の「期間」ごとに設定します)。「飛ばす」は校務への転記用の表から外します。「気になる」は要確認の一覧に出します。「転出」は名簿に残したまま、要確認と転記の表から外します。</p>
<div class="scroll"><table><tr>${classHead()}<th>学籍番号</th><th>番号</th><th>氏名</th><th>この生徒の扱い(押すと切り替え)</th><th>メモ</th><th></th></tr>
${students.map(row).join('')}
</table></div>
<p class="addrow"><b>1人足す(転入など)</b> <label>学籍番号 <input id="addSid" size="6"></label> <label>番号 <input id="addNo" size="4"></label> <label>氏名 <input id="addName" size="14"></label> <label>組 <input id="addClass" list="classNames" value="${esc(c ? c.name : '')}" size="8"></label> <button data-act="stAdd">足す</button></p>${classList}
<p><button data-act="rosterSave">名簿を CSV で保存(ほかの先生に配る)</button>${c ? ' <button data-act="classRename">クラス名を変える</button> <button class="danger" data-act="classDel">このクラスを削除</button>' : ''}</p></section>` : '';
  return `<section><h2>名簿を読み込む</h2>
<p>スズキ校務などから出した CSV か Excel(.xlsx)のファイルを選ぶか、Excel の表をコピーして下の欄に貼り付けます。組の列があれば、学年の全クラスを一度に読み込めます。</p>
<p><input type="file" id="rosterFile" accept=".csv,.tsv,.txt,.xlsx,.xlsm"> <button data-act="template">名簿のひな形(Excel)をダウンロード</button></p>
<textarea id="paste" placeholder="番号&#9;氏名&#10;1&#9;見本 一郎"></textarea>
<p><button class="primary" data-act="pasteRead">貼り付けた内容を読む</button> <button data-act="sample">架空の見本データで試す</button></p>
${preview}</section>${table}
<section><h2>データの整理</h2>
<p><button data-act="newYear">新しい年度用のデータを作る(設定と名簿だけ残す)</button> <button class="danger" data-act="wipe">すべて消して最初から</button></p>
<p class="note">名簿、得点、設定は、このブラウザに自動保存され、次に開くと続きから使えます。ブラウザの履歴やデータを消すと自動保存も消えるので、区切りごとに「ファイルに保存」も使ってください。別のPCでは、そのファイルを「ファイルを開く」で読み込みます。共用のPCでは、ファイルに保存してから「すべて消して最初から」を押してください。</p></section>`;
}
const movedChip = s => `<label class="chip"><input type="checkbox" data-act="flagSel" data-key="moved" data-id="${s.id}"${s.moved ? ' checked' : ''}>転出</label>`;
const settingSelects = s => [['hold', '保留'], ['skip', '飛ばす'], ['flag', '気になる']].map(([key, label]) => `<label class="chip"><input type="checkbox" data-act="flagSel" data-key="${key}" data-id="${s.id}"${(key === 'hold' ? stateOf(s).hold : s[key]) ? ' checked' : ''}>${label}</label>`).join('');

function guessColumns(st) {
  const head = st.headerRow >= 0 ? st.rows[st.headerRow].map(x => x.replace(/\s/g, '')) : [];
  const find = (re, d) => { const i = head.findIndex(x => re.test(x)); return i < 0 ? d : i; };
  st.sid = find(/^(学籍番号|生徒番号)$/, -1);
  st.no = find(/出席番号/, head.findIndex((x, i) => i !== st.sid && /番号/.test(x)));
  if (st.no < 0 && st.sid < 0) st.no = 0;
  st.name = find(/氏名|名前|生徒名$|^姓$/, Math.min(1, st.rows[0].length - 1));
  st.name2 = find(/^名$/, -1);
  st.klass = find(/^(組|クラス|学級|学級名|クラス名|所属学級|在籍学級)$/, -1);
  st.grade = find(/^学年$/, -1);
  st.moved = find(/^(転出|転出日|転出した日)$/, -1);
}
function startImport(text) { startRows(parseTable(text)); }
function startRows(rows) {
  if (!rows.length) return toast('読み取れる行がありません。');
  importState = { rows, headerRow: findHeaderRow(rows), className: cls() && !data.isSample ? cls().name : '1組' };
  guessColumns(importState);
  render();
}
function readRosterFile(file) {
  return file.arrayBuffer().then(async buf => {
    const b = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
    const fail = msg => { importState = null; render(); alert(msg); };
    /* xlsx は zip(PK)、古い xls は D0 CF で始まる */
    if (b[0] === 0xd0 && b[1] === 0xcf) return fail('古い形の Excel(.xls)や、パスワード付きのファイルは読めません。表をコピーして下の欄に貼るか、CSV で保存してください。');
    if (b[0] === 0x50 && b[1] === 0x4b) {
      try { return startRows(await xlsxRows(buf)); }
      catch (e) { return fail(`Excel のファイルを読めませんでした(${e.message})。表をコピーして下の欄に貼ってください。`); }
    }
    startImport(decodeBytes(buf));
  });
}
function importPlan() {
  const st = importState;
  const get = (r, i) => (i >= 0 ? (r[i] || '').trim() : '');
  const body = st.rows.slice(st.headerRow + 1).map(r => ({
    r, name: [get(r, st.name), get(r, st.name2)].filter(Boolean).join(' '),
    cls: splitClass(get(r, st.grade), st.klass >= 0 ? get(r, st.klass) : st.className)
  })).filter(x => x.name);
  const multi = new Set(body.map(x => x.cls.g).filter(g => /^\d+$/.test(g))).size > 1;
  /* 学年の欄がないときは、画面で入れた学年を使う */
  const gradeOf = x => x.cls.g || (st.gradeInput || '');
  const wide = new Set(body.filter(x => Number(x.cls.k) >= 10).map(gradeOf));
  const groups = new Map(), moves = [];
  const plain = v => String(v).normalize('NFKC').replace(/\s/g, '');
  const group = name => { if (!groups.has(name)) groups.set(name, []); return groups.get(name); };
  for (const x of body) {
    const cname = classLabel(x.cls, multi) || (st.klass >= 0 ? '(組なし)' : '1組');
    const item = { no: get(x.r, st.no).normalize('NFKC'), name: x.name };
    const given = get(x.r, st.sid).normalize('NFKC');
    if (st.no < 0) item.no = noFromSid(given, gradeOf(x), x.cls.k);
    const sid = given || makeSid(gradeOf(x), x.cls.k, item.no, wide.has(gradeOf(x)));
    if (sid) item.sid = sid;
    if (st.moved >= 0) item.moved = !!get(x.r, st.moved);
    /* 前に別の組へ移した生徒は、移した先のままにする(番号も直した番号のまま) */
    const c = data.isSample ? null : data.classes.find(k => k.students.some(s => s.home === cname && plain(s.name) === plain(x.name)));
    if (c) {
      const s = c.students.find(s => s.home === cname && plain(s.name) === plain(x.name));
      moves.push({ to: c.name, item: { ...item, no: s.no, ...(s.sid ? { sid: s.sid } : {}) } });
    } else group(cname).push(item);
  }
  for (const m of moves) place(group(m.to), m.item);
  return [...groups].map(([name, list]) => {
    const target = data.isSample ? null : data.classes.find(c => c.name === name) || null;
    const m = matchRoster(target ? target.students : [], list);
    const nos = list.map(x => x.no);
    const sids = list.map(x => x.sid).filter(Boolean);
    const dupSid = [...new Set(sids.filter((n, i) => sids.indexOf(n) !== i))];
    return { name, list, target, match: m, removed: m.removed, kept: m.rows.filter(x => x.old).length, dupSid, dup: [...new Set(nos.filter((n, i) => n && nos.indexOf(n) !== i))] };
  });
}
function runImport() {
  const plan = importPlan();
  if (!plan.length) return toast('氏名が入っている行がありません。列の選び方を確かめてください。');
  if (plan.some(p => p.removed.length) && !($('#impOk') || {}).checked) return toast('消える生徒がいます。「消えてよい」にチェックを入れるか、名簿を確かめてください。');
  if (data.isSample) { data.classes = []; data.items = []; data.subject = ''; data.isSample = false; }
  for (const p of plan) {
    let c = p.target;
    if (!c) { c = { id: uid('c'), name: p.name, students: [] }; data.classes.push(c); }
    c.students = p.match.rows.map(r => (r.old ? Object.assign(r.old, r.incoming) : Object.assign(newStudent(r.incoming.no, r.incoming.name), r.incoming)));
    classId = c.id;
  }
  sortClasses();
  if (plan.length > 1) classId = 'all';
  importState = null; changed(); render(); toast('名簿を取り込みました。');
}

/* 番号の順の位置に入れる(番号が数字でなければ最後) */
function place(list, student) {
  const i = list.findIndex(x => Number(x.no) > Number(student.no));
  list.splice(i < 0 ? list.length : i, 0, student);
}
function classNamed(name) {
  let c = data.classes.find(x => x.name === name);
  if (!c) { c = { id: uid('c'), name, students: [] }; data.classes.push(c); sortClasses(); }
  return c;
}
/* 「直す」「1人足す」の入力。おかしいときは知らせて null */
function studentInput(prefix, self) {
  const no = $(`#${prefix}No`).value.normalize('NFKC').trim();
  const name = $(`#${prefix}Name`).value.trim();
  const raw = $(`#${prefix}Class`).value.normalize('NFKC').trim();
  const cname = /^\d+$/.test(raw) ? `${Number(raw)}組` : raw;
  if (!name) { toast('氏名を入れてください。'); return null; }
  if (!cname) { toast('組を入れてください。'); return null; }
  const c = data.classes.find(x => x.name === cname);
  const same = no && c && c.students.find(s => s !== self && s.no === no);
  if (same && !confirm(`${cname}には番号 ${no} の生徒がいます(${same.name})。同じ番号のまま入れますか?`)) return null;
  const sid = $(`#${prefix}Sid`).value.normalize('NFKC').trim();
  const other = sid && data.classes.flatMap(k => k.students).find(s => s !== self && s.sid === sid);
  if (other) { toast(`学籍番号 ${sid} は ${other.name} が使っています。`); return null; }
  return { sid, no, name, cname };
}
function buildRosterCsv() {
  const rows = [['学籍番号', '組', '番号', '氏名', '転出']];
  for (const c of data.classes) for (const s of c.students) rows.push([s.sid, c.name, s.no, s.name, s.moved ? '転出' : '']);
  return '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n');
}

/* ---------- 得点 ---------- */
function viewScores() {
  const s = data.settings, students = viewStudents();
  const vpOpts = sel => s.viewpoints.map(v => `<option value="${v.id}"${v.id === sel ? ' selected' : ''}>${esc(v.name)}</option>`).join('');
  const orphan = data.items.some(i => !s.viewpoints.some(v => v.id === i.vp));
  const shown = shownItems(), isTerm = /^\d$/.test(period);
  const termOpts = sel => periodList(s).slice(0, s.terms).map(p => `<option value="${p.key}"${Number(p.key) === sel ? ' selected' : ''}>${p.label}</option>`).join('');
  const itemRows = shown.map(i => `<tr><td><input data-act="itemName" data-id="${i.id}" value="${esc(i.name)}"></td><td><select data-act="itemTerm" data-id="${i.id}">${termOpts(i.term)}</select></td><td><select data-act="itemVp" data-id="${i.id}">${vpOpts(i.vp)}</select></td><td><input type="number" min="1" data-act="itemMax" data-id="${i.id}" value="${i.max}"></td><td><input type="number" min="0" step="0.5" data-act="itemWeight" data-id="${i.id}" value="${i.weight}"></td><td class="num">${fullPoints(i.vp) ? Math.round(i.max * i.weight / fullPoints(i.vp) * 100) + '%' : '—'}</td><td><button class="danger" data-act="itemDel" data-id="${i.id}">削除</button></td></tr>`).join('');
  const items = `<section><details id="items"${itemsOpen || !shown.length || orphan ? ' open' : ''}><summary><b>${periodLabel(period)} の評価項目(${shown.length}件)</b><span class="note">${s.viewpoints.map(v => `${esc(v.name)} ${shown.filter(i => i.vp === v.id).length}件`).join('、')}。押すと、項目の追加や満点・重みの変更ができます</span></summary>
${shown.length ? `<table><tr><th>項目名</th><th>学期</th><th>観点</th><th>満点</th><th>重み(0は参考で数えない)</th><th>観点の中で占める割合</th><th></th></tr>${itemRows}</table>` : '<p class="note">テストや提出物などを1つずつ追加します。</p>'}
${orphan ? '<div class="alert bad">観点が決まっていない項目があります。観点を選び直してください。</div>' : ''}
<p>${isTerm ? '<button data-act="itemAdd">項目を追加</button>' : '<span class="note">項目を追加するときは、上の「期間」で学期を選んでください。</span>'}</p></details></section>`;
  if (!data.classes.length) return items + '<section>先に「2 名簿」で名簿を読み込んでください。</section>';
  if (!shown.length || !s.viewpoints.length) return items;
  const cols = columnsOfItems();
  const opts = sel => cols.map((i, n) => `<option value="${n}"${n === sel ? ' selected' : ''}>${esc(i.name)}</option>`).join('');
  return items + `<section><h2>${esc(viewName())} の得点(${periodLabel(period)})</h2>
${partialNote()}${missingSetup()}${pasteReport()}
<details><summary class="note">入れ方: 数字、0、「免」(欠席などで分母から外す)。Excel の範囲も貼り付けられます。押すと、まとめて「免」にできます</summary>
<p>まとめて「免」: <select id="exStudent">${students.map(x => `<option value="${x.id}">${esc(fullName(x))}</option>`).join('')}</select> の
 <select id="exFrom">${opts(0)}</select> から <select id="exTo">${opts(cols.length - 1)}</select> までの空欄を <button data-act="exRange">「免」にする</button></p></details>
<div class="scroll tall" style="margin-top:8px"><table id="grid"><thead><tr><th class="who" rowspan="2">${isAll() ? '組 ' : ''}番号 氏名</th>
${s.viewpoints.map(v => { const n = cols.filter(i => i.vp === v.id).length; return n ? `<th class="end" colspan="${n}">${esc(v.name)}</th>` : ''; }).join('')}<th colspan="${s.viewpoints.length + 1}">評価</th></tr>
<tr>${cols.map((i, n) => `<th class="${lastOfVp(cols, n)}">${esc(i.name)}<br><span class="note">${isTerm ? '' : periodLabel(String(i.term)) + ' '}/${i.max}</span></th>`).join('')}
${s.viewpoints.map(v => `<th><b>${esc(v.name)}</b></th>`).join('')}<th><b>評定案</b></th></tr></thead>
${students.map((st, r) => `<tr data-row="${st.id}"><td class="who">${esc(fullName(st))}${stateOf(st).hold ? ' <span class="tag hold">保留</span>' : ''}${st.skip ? ' <span class="tag skip">飛ばす</span>' : ''}${st.moved ? ' <span class="tag skip">転出</span>' : ''}</td>
${cols.map((i, n) => { const v = st.scores[i.id]; return `<td class="in ${lastOfVp(cols, n)} ${v === '免' ? 'ex' : v === undefined || v === '' ? 'blank' : ''}"><input class="score" data-r="${r}" data-c="${n}" data-item="${i.id}" data-id="${st.id}" value="${esc(v ?? '')}"></td>`; }).join('')}
${gradeCells(st)}</tr>`).join('')}
</table></div></section>`;
}
const lastOfVp = (cols, n) => (!cols[n + 1] || cols[n + 1].vp !== cols[n].vp ? 'end' : '');
function gradeCells(st) {
  const r = ev(st);
  return data.settings.viewpoints.map(v => {
    const x = r.vp[v.id];
    const tip = x.stats.rate === null ? '得点なし' : `${x.stats.got}/${x.stats.full}点`;
    const sub = [x.stats.rate === null ? '' : `${x.stats.rate.toFixed(1)}%`, x.stats.missing && !stateOf(st).hold ? '<span class="tag">未入力</span>' : ''].filter(Boolean).join(' ');
    return `<td class="g calc ${gradeClass(x.grade)}" title="${tip}">${x.grade || '—'}${x.override ? '*' : ''}<div class="rate">${sub}</div></td>`;
  }).join('') + `<td class="g calc ${r.hyotei ? '' : 'gN'}">${r.hyotei || '—'}${r.hyoteiOverride ? '*' : ''}</td>`;
}
function pasteReport() {
  if (!pasteLog) return '';
  const { changes, errors } = pasteLog;
  return `<div class="alert${errors.length ? ' bad' : ''}">直前の貼り付け: ${changes.length}か所を変更${errors.length ? `、入れられなかった値 ${errors.length}件` : ''}。
${errors.length ? `<ul style="max-height:10em;overflow:auto">${errors.map(e => `<li>${esc(e)}</li>`).join('')}</ul>` : ''}
<button data-act="pasteUndo"${changes.length ? '' : ' disabled'}>貼り付けを元に戻す</button> <button data-act="pasteClose">閉じる</button></div>`;
}

/* 値を入れる。入れられないときは理由を返す */
function setScore(student, itemId, text) {
  const item = data.items.find(i => i.id === itemId);
  const v = parseScore(text);
  if (v === null) return `「${String(text).trim()}」は読み取れません。欠席は「免」、0点にするなら「0」を入れます`;
  if (typeof v === 'number' && v > item.max) return `${item.name}の満点は${item.max}です(入力: ${v})`;
  if (v === '') delete student.scores[itemId]; else student.scores[itemId] = v;
  return null;
}
function refreshRow(st) {
  const tr = document.querySelector(`tr[data-row="${st.id}"]`);
  tr.querySelectorAll('input.score').forEach(inp => {
    const v = st.scores[inp.dataset.item];
    inp.value = v ?? '';
    const td = inp.parentElement; td.classList.toggle('ex', v === '免'); td.classList.toggle('blank', v === undefined);
  });
  tr.querySelectorAll('td.calc').forEach(td => td.remove());
  tr.insertAdjacentHTML('beforeend', gradeCells(st));
}

/* ---------- 要確認 ---------- */
function gradeSelects(st, r) {
  const g = GRADES[data.settings.scale];
  const sel = (key, list, value, auto) => `<select data-act="override" data-id="${st.id}" data-key="${key}"><option value="">${auto ? '自動: ' + auto : '(空欄)'}</option>${list.map(x => `<option value="${x}"${value === x ? ' selected' : ''}>${x}</option>`).join('')}</select>`;
  return data.settings.viewpoints.map(v => {
    const x = r.vp[v.id];
    const info = x.stats.rate === null ? '得点なし' : `${x.stats.rate.toFixed(1)}%`;
    return `<td>${sel(v.id, g, x.override, x.auto)}<br><span class="note">${info}・${x.stats.total}項目中${x.stats.count}</span></td>`;
  }).join('') + `<td>${sel('h', [5, 4, 3, 2, 1], r.hyoteiOverride, r.hyoteiAuto)}</td>`;
}
function checkList() {
  return viewStudents().map(st => ({ st, r: ev(st) })).filter(x => needsCheck(x.st, stateOf(x.st), x.r));
}
const isChecked = x => stateOf(x.st).checked === signature(x.st, stateOf(x.st), x.r);
function viewCheck() {
  if (!data.classes.length) return '<section>先に「2 名簿」で名簿を読み込んでください。</section>';
  const whole = checkList().map(x => ({ ...x, reasons: reasonsOf(x.st, stateOf(x.st), x.r) }));
  whole.sort((a, b) => REASONS.indexOf(a.reasons[0]) - REASONS.indexOf(b.reasons[0]));
  const left = whole.filter(x => !isChecked(x)).length;
  if (checkFilter && !whole.some(x => x.reasons.includes(checkFilter))) checkFilter = '';
  const list = checkFilter ? whole.filter(x => x.reasons.includes(checkFilter)) : whole;
  const filter = `<p><label>理由で絞り込む <select data-act="checkFilter"><option value="">すべて(${whole.length}人)</option>${REASONS.filter(n => whole.some(x => x.reasons.includes(n))).map(n => `<option value="${n}"${n === checkFilter ? ' selected' : ''}>${n}(${whole.filter(x => x.reasons.includes(n)).length}人)</option>`).join('')}</select></label></p>`;
  return `<section><h2>${esc(viewName())} の要確認・${periodLabel(period)}(${whole.length}人、未確認 ${left}人)</h2>${partialNote()}${missingSetup()}
<p class="note">保留、飛ばす、気になる、自動の印が付いた生徒が並びます。評価を選ぶと手で直せます。内容が変わると「確認済み」は外れます。保留や材料不足の生徒が先に並びます。</p>${HOWTO}${filter}
${list.length ? `<div class="scroll"><table><tr><th>確認済み</th>${classHead()}<th>番号 氏名</th><th>扱い / 理由</th><th>メモ / 直した理由</th>${data.settings.viewpoints.map(v => `<th>${esc(v.name)}</th>`).join('')}<th>評定</th></tr>
${list.map(x => `<tr><td style="text-align:center"><input type="checkbox" data-act="checked" data-id="${x.st.id}"${isChecked(x) ? ' checked' : ''}></td>${classCell(x.st)}<td>${esc(x.st.no)} ${esc(x.st.name)}</td>
<td class="why">${settingSelects(x.st)}<br>${x.reasons.filter(m => !['保留', '飛ばす', '気になる'].includes(m)).map(m => `<span class="tag">${m}</span>`).join(' ')}</td>
<td class="memo"><input data-act="memo" data-id="${x.st.id}" value="${esc(x.st.memo)}" placeholder="メモ"> <input data-act="reason" data-id="${x.st.id}" value="${esc(stateOf(x.st).reason)}" placeholder="直した理由"></td>${gradeSelects(x.st, x.r)}</tr>`).join('')}
</table></div>` : '<p>確認が必要な生徒はいません。</p>'}</section>`;
}

/* ---------- 結果 ---------- */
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
  if (!data.classes.length) return '<section>先に「2 名簿」で名簿を読み込んでください。</section>';
  const cols = chosenColumns();
  const pick = `<p>コピーする列: ${columns().map(col => `<label><input type="checkbox" data-act="copyCol" data-key="${col.key}"${cols.some(x => x.key === col.key) ? ' checked' : ''}> ${esc(col.label)}</label>`).join('')}</p>`;
  const needTerm = periodTerms(data.settings, period).length ? '' : '<div class="alert bad">調査書に使う学期が選ばれていません。「1 設定」で選んでください。</div>';
  return `<section><h2>${periodLabel(period)} の結果</h2>${needTerm}${partialNote()}${missingSetup()}${periodNote()}${pick}${isAll() ? '<p class="note">校務への貼り付けはクラスごとです。下にクラス順に並んでいます。</p>' : ''}</section>
${viewClasses().map(transferSection).join('')}
<section><h2>一覧を CSV で書き出す</h2>
<p><label><input type="checkbox" data-act="csvNotes"${csvNotes ? ' checked' : ''}> 生徒ごとの設定とメモの列も入れる</label></p>
<p><button data-act="csv">${periodLabel(period)}の CSV(全クラス)を保存</button> <button data-act="csvAll">全期間の評定一覧 CSV を保存</button> <span class="note">Excel でそのまま開けます。飛ばす生徒も含みます。</span></p></section>`;
}
const refTerms = () => (/^\d$/.test(period) ? [] : periodTerms(data.settings, period));
function periodNote() {
  if (/^\d$/.test(period)) return '';
  const names = periodTerms(data.settings, period).map(t => periodLabel(String(t))).join('・');
  const fixed = periodMethod(data.settings, period) === 'scores' && viewStudents().some(s => ev(s).marks.includes('学期の手直しは反映なし'));
  return `<p class="note">${names} を対象に、${periodMethod(data.settings, period) === 'average' ? '学期の平均' : '得点をまとめて判定'}で出しています。変えるときは「1 設定」で選びます。</p>${fixed ? `<div class="alert">学期で手直しした生徒がいます。${periodLabel(period)}は得点から計算していて、手直しは反映していません。要確認の一覧で確かめてください。</div>` : ''}`;
}
function transferSection(c) {
  const all = c.students.map(st => ({ st, r: ev(st) }));
  const sent = all.filter(x => !isOut(x.st));
  const skipped = all.filter(x => isOut(x.st));
  const unchecked = all.filter(x => needsCheck(x.st, stateOf(x.st), x.r) && !isChecked(x)).length;
  const missing = all.filter(x => x.r.missing > 0 && !x.st.moved);
  const cols = chosenColumns();
  const empty = sent.filter(x => cols.some(col => cellValue(x.r, col.key) === ''));
  const who = list => list.map(x => esc(x.st.no + ' ' + x.st.name)).join('、');
  const warns = [
    unchecked ? `要確認でまだ確認していない生徒が ${unchecked}人います。` : '',
    missing.length ? `得点が未入力の生徒: ${who(missing)}。未入力は計算から外しているので、評価が実際と違うことがあります。` : '',
    empty.length ? `評価か評定が空欄のまま貼り付ける生徒: ${who(empty)}。校務側の同じ欄が空で上書きされないか確かめてください。` : ''
  ].filter(Boolean);
  const names = st => `${esc(st.no)} ${esc(st.name)}${st.moved ? '(転出)' : ''}`;
  const blocks = transferBlocks(c.students).map((b, i) => b.skip
    ? `<div class="skiprow">ここは飛ばす: ${names(b.student)}</div>`
    : `<div class="block"><button data-act="copyBlock" data-class="${c.id}" data-i="${i}">この区切りをコピー</button><span>${names(b.list[0])} 〜 ${names(b.list[b.list.length - 1])}(${b.list.length}行)</span></div>`).join('');
  return `<section data-class="${c.id}"><h2>${esc(c.name)} 校務への転記(${periodLabel(period)}${emptyTerms().length ? '・途中の結果' : ''})</h2>
<div class="pair"><div>
${skipped.length ? `<div class="alert bad"><b>飛ばす生徒 ${skipped.length}人: ${who(skipped)}</b><br>校務の入力画面にこの生徒の行が残っている場合、まとめて貼ると以降の生徒に別の人の成績が入ります。その場合は下の「区切り」ごとに貼り付けてください。</div>` : ''}
${warns.length ? `<div class="before"><b>貼る前に確かめること</b><ul>${warns.map(w => `<li>${w}</li>`).join('')}</ul></div>` : ''}
<p><button class="primary" data-act="copyAll" data-class="${c.id}"${cols.length && sent.length ? '' : ' disabled'}>${skipped.length ? `飛ばす生徒を外して ${sent.length}行をコピー` : `全員 ${sent.length}行をコピー`}</button> <span class="note">見出し・番号・氏名は含みません。並びは表と同じです。</span></p>
${skipped.length ? `<h3>区切りごとに貼る</h3>${blocks}` : ''}
</div><div class="scroll"><table><tr><th>行</th><th>番号</th><th>氏名</th>${cols.map(x => `<th>${esc(x.label)}</th>`).join('')}${refTerms().map(t => `<th class="note">参考 ${periodLabel(String(t))}評定</th>`).join('')}</tr>
${sent.map((x, i) => `<tr><td class="num">${i + 1}</td><td>${esc(x.st.no)}</td><td>${esc(x.st.name)}</td>${cols.map(col => `<td class="g ${col.key === 'h' ? (x.r.hyotei ? '' : 'gN') : gradeClass(cellValue(x.r, col.key))}">${cellValue(x.r, col.key)}</td>`).join('')}${refTerms().map(t => `<td class="note" style="text-align:center">${evaluatePeriod(x.st, data.items, data.settings, String(t)).hyotei || '—'}</td>`).join('')}</tr>`).join('')}</table></div></div>
</section>
`;
}
function buildCsv(withNotes) {
  const s = data.settings;
  const head = ['期間', 'クラス', '学籍番号', '番号', '氏名', ...s.viewpoints.map(v => v.name + ' 得点率'), ...s.viewpoints.map(v => v.name + ' 評価'), '評定', '手で直した箇所', '直した理由'];
  if (withNotes) head.push('判定', '転記', '気になる', 'メモ');
  const anyMoved = data.classes.some(c => c.students.some(s => s.moved));
  if (anyMoved) head.push('転出');
  const rows = [head];
  for (const c of data.classes) for (const st of c.students) {
    const r = ev(st);
    const fixed = s.viewpoints.filter(v => r.vp[v.id].override).map(v => `${v.name}: ${r.vp[v.id].auto || '空欄'}→${r.vp[v.id].override}`);
    if (r.hyoteiOverride) fixed.push(`評定: ${r.hyoteiAuto || '空欄'}→${r.hyoteiOverride}`);
    const state = stateOf(st);
    const row = [periodLabel(period), c.name, st.sid, st.no, st.name,
      ...s.viewpoints.map(v => (r.vp[v.id].stats.rate === null ? '' : r.vp[v.id].stats.rate.toFixed(1))),
      ...s.viewpoints.map(v => r.vp[v.id].grade || ''), r.hyotei || '', fixed.join(' / '), fixed.length || state.hold ? state.reason : ''];
    if (withNotes) row.push(state.hold ? '保留' : '自動', isOut(st) ? '飛ばす' : 'する', st.flag ? 'あり' : '', st.memo);
    if (st.moved) row.fill('', 5, 5 + s.viewpoints.length * 2 + 3);
    if (anyMoved) row.push(st.moved ? '転出' : '');
    rows.push(row);
  }
  return '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n');
}
function buildRatingsCsv() {
  const periods = periodList(data.settings);
  const anyMoved = data.classes.some(c => c.students.some(s => s.moved));
  const rows = [['クラス', '学籍番号', '番号', '氏名', ...periods.map(p => p.label + ' 評定' + (emptyTerms(p.key).length ? '(途中)' : '')), ...(anyMoved ? ['転出'] : [])]];
  for (const c of data.classes) for (const st of c.students) {
    rows.push([c.name, st.sid, st.no, st.name, ...periods.map(p => (st.moved ? '' : evaluatePeriod(st, data.items, data.settings, p.key).hyotei || '')), ...(anyMoved ? [st.moved ? '転出' : ''] : [])]);
  }
  return '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n');
}
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function copyText(text, rows) {
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; }
  catch (e) {
    const t = document.createElement('textarea');
    t.value = text; document.body.appendChild(t); t.select();
    ok = document.execCommand('copy'); t.remove();
  }
  toast(ok ? `${rows}行をコピーしました。` : 'コピーできませんでした。');
}

/* ---------- 見本データ ---------- */
function sampleData() {
  const d = emptyData();
  d.isSample = true; d.subject = '数学';
  d.items = [['i1', '中間テスト 知識', 'v1', 50], ['i2', '期末テスト 知識', 'v1', 50], ['i3', '中間テスト 思考', 'v2', 50], ['i4', '期末テスト 思考', 'v2', 50], ['i5', 'ノート', 'v3', 20], ['i6', 'レポート', 'v3', 20]]
    .map(([id, name, vp, max]) => ({ id, name, vp, max, weight: 1 }));
  d.items.forEach(i => { i.term = 1; });
  d.items.push(...d.items.map(i => ({ ...i, id: i.id + 'b', term: 2, name: i.name.replace('中間テスト', '2学期中間').replace('期末テスト', '2学期期末') })));
  const family = ['青空', '泉', '海原', '楓', '霧島', '木立', '汐見', '白波', '若葉', '星野原', '月岡', '花森'];
  const given = ['そら', 'みなと', 'ひなた', 'かえで', 'りく', 'こはる'];
  ['1組', '2組'].forEach((cname, ci) => {
    const students = family.map((f, i) => {
      const st = newStudent(String(i + 1), `${f} ${given[(i + ci) % given.length]}`);
      d.items.forEach((it, j) => { st.scores[it.id] = Math.round(it.max * (35 + ((i * 17 + j * 7 + ci * 11) % 62)) / 100); });
      return st;
    });
    d.classes.push({ id: uid('c'), name: cname, students });
  });
  const s = d.classes[0].students;
  s[2].periods[1] = { hold: true, override: {}, reason: '', checked: '' }; s[2].memo = '長欠(見本)'; s[2].scores = {};
  s[4].skip = true; s[4].memo = '校務には入力しない(見本)';
  s[6].flag = true; s[6].memo = '出席の状況を確認(見本)';
  s[8].scores.i1 = '免'; s[8].scores.i2 = '免';
  delete s[10].scores.i6;
  return d;
}

/* ---------- 操作 ---------- */
const numberOr = (v, d) => (v === '' || !isFinite(Number(v)) ? d : Number(v));
const itemById = id => data.items.find(i => i.id === id);
const hasScores = itemId => data.classes.some(c => c.students.some(s => s.scores[itemId] !== undefined));

const changeActions = {
  vpName: el => { data.settings.viewpoints.find(v => v.id === el.dataset.id).name = el.value; },
  scale: el => { data.settings.scale = Number(el.value); },
  basis: el => { data.settings.basis = el.value; },
  rateCut: el => { data.settings.rateCuts[data.settings.scale][el.dataset.i] = numberOr(el.value, null); },
  pointCut: el => {
    const s = data.settings, byVp = s.pointCuts[period] || (s.pointCuts[period] = {});
    const p = byVp[el.dataset.vp] || (byVp[el.dataset.vp] = {});
    (p[s.scale] || (p[s.scale] = Array(GRADES[s.scale].length - 1).fill(null)))[el.dataset.i] = numberOr(el.value, null);
  },
  gradePoint: el => { data.settings.gradePoints[data.settings.scale][el.dataset.g] = numberOr(el.value, 0); },
  hCut: el => { const h = data.settings.hyotei[data.settings.scale]; h.cuts[el.dataset.i] = numberOr(el.value, null); h.count = data.settings.viewpoints.length; },
  near: el => { data.settings.near = Math.max(0, numberOr(el.value, 1)); },
  low: el => { data.settings.low = Math.max(0, numberOr(el.value, 50)); },
  terms: el => {
    if (el.value === '2' && data.items.some(i => i.term === 3)) { toast('3学期の評価項目があります。先に学期を変えるか削除してください。'); return 'view'; }
    data.settings.terms = Number(el.value);
  },
  yearMethod: el => { data.settings.yearMethod = el.value; },
  reportMethod: el => { data.settings.report.method = el.value; },
  reportTerm: el => { data.settings.report.terms[el.dataset.t] = el.checked; },
  termWeight: el => { data.settings.termWeights[el.dataset.t] = Math.max(0, numberOr(el.value, 1)); },
  itemTerm: el => { itemById(el.dataset.id).term = Number(el.value); },
  memo: el => { findStudent(el.dataset.id).memo = el.value; },
  reason: el => { editState(findStudent(el.dataset.id)).reason = el.value; },
  flagSel: el => {
    const st = findStudent(el.dataset.id), on = el.checked;
    if (el.dataset.key === 'hold') editState(st).hold = on; else st[el.dataset.key] = on;
  },
  checkFilter: el => { checkFilter = el.value; return 'view'; },
  checked: el => { const st = findStudent(el.dataset.id); editState(st).checked = el.checked ? signature(st, stateOf(st), ev(st)) : ''; },
  override: el => {
    const st = findStudent(el.dataset.id), scale = data.settings.scale;
    const state = editState(st);
    const o = state.override[scale] || (state.override[scale] = {});
    if (el.value === '') delete o[el.dataset.key];
    else o[el.dataset.key] = el.dataset.key === 'h' ? Number(el.value) : el.value;
  },
  itemName: el => { itemById(el.dataset.id).name = el.value; },
  itemVp: el => { itemById(el.dataset.id).vp = el.value; },
  itemMax: el => {
    const it = itemById(el.dataset.id), v = numberOr(el.value, 0);
    const top = Math.max(0, ...data.classes.flatMap(c => c.students.map(s => (typeof s.scores[it.id] === 'number' ? s.scores[it.id] : 0))));
    if (v <= 0 || v < top) toast(`満点は ${top || 1} 以上にしてください。`); else it.max = v;
  },
  itemWeight: el => { itemById(el.dataset.id).weight = Math.max(0, numberOr(el.value, 1)); },
  impHeader: el => { importState.headerRow = Number(el.value); guessColumns(importState); return 'view'; },
  impNo: el => { importState.no = Number(el.value); return 'view'; },
  impName: el => { importState.name = Number(el.value); return 'view'; },
  impName2: el => { importState.name2 = Number(el.value); return 'view'; },
  impClass: el => { importState.klass = Number(el.value); return 'view'; },
  impSid: el => { importState.sid = Number(el.value); return 'view'; },
  impGrade: el => { importState.gradeInput = el.value.normalize('NFKC').trim(); return 'view'; },
  impClassName: el => { importState.className = el.value; return 'view'; },
  copyCol: el => { (copyCols || (copyCols = {}))[el.dataset.key] = el.checked; return 'view'; },
  csvNotes: el => { csvNotes = el.checked; return 'view'; }
};

const clickActions = {
  vpAdd: () => { data.settings.viewpoints.push({ id: uid('v'), name: '新しい観点' }); changed(); },
  vpDel: el => {
    const id = el.dataset.id;
    if (data.items.some(i => i.vp === id)) return toast('この観点を使っている評価項目があります。先に項目の観点を変えるか削除してください。');
    if (!confirm(`観点「${vpName(id)}」を削除しますか?`)) return;
    data.settings.viewpoints = data.settings.viewpoints.filter(v => v.id !== id); changed();
  },
  hScale: () => {
    const s = data.settings, h = s.hyotei[s.scale], n = s.viewpoints.length;
    h.cuts = h.cuts.map(c => Math.round(c / h.count * n)); h.count = n; changed();
    toast('範囲を作り直しました。数値を確かめてください。');
  },
  pasteRead: () => startImport($('#paste').value),
  impRun: () => runImport(),
  impCancel: () => { importState = null; },
  sample: () => {
    if (data.classes.length && !confirm('今の内容を見本データに置きかえます。よろしいですか?(必要なら先にファイルに保存してください)')) return;
    data = sampleData(); classId = null; period = '1'; forgetFile(); unsaved = false; autosave();
  },
  stEdit: el => { editId = el.dataset.id; },
  stCancel: () => { editId = null; },
  stSave: el => {
    const s = findStudent(el.dataset.id), v = studentInput('ed', s);
    if (!v) return false;
    const from = classOf(s), moveTo = v.cname !== from.name, renumber = v.no !== s.no;
    s.name = v.name; s.no = v.no; s.sid = v.sid;
    if (moveTo || renumber) {
      from.students = from.students.filter(x => x !== s);
      const to = classNamed(v.cname);
      place(to.students, s);
      if (moveTo) {
        s.home = s.home || from.name;
        if (s.home === to.name) delete s.home;
        if (!from.students.length) data.classes = data.classes.filter(c => c !== from);
        if (classId !== 'all') classId = to.id;
      }
    }
    editId = null; changed();
  },
  stDel: el => {
    const s = findStudent(el.dataset.id), c = classOf(s);
    if (!confirm(`${c.name} ${s.no} ${s.name} を名簿から消しますか?得点と設定も消えて、戻せません。転出した生徒は「転出」を使うと残せます。`)) return false;
    c.students = c.students.filter(x => x !== s); changed();
  },
  stAdd: () => {
    const v = studentInput('add');
    if (!v) return false;
    const c = classNamed(v.cname);
    place(c.students, Object.assign(newStudent(v.no, v.name), { sid: v.sid }));
    if (classId !== 'all') classId = c.id;
    changed(); toast(`${c.name} ${v.no} ${v.name} を足しました。`);
  },
  rosterSave: () => download(`名簿_${new Date().toLocaleDateString('sv')}.csv`, buildRosterCsv(), 'text/csv'),
  template: () => download('名簿のひな形.xlsx', rosterTemplate(), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
  classRename: () => {
    const name = prompt('クラス名', cls().name);
    if (name && name.trim()) { if (data.classes.some(c => c !== cls() && c.name === name.trim())) return toast('同じ名前のクラスがあります。'); cls().name = name.trim(); sortClasses(); changed(); }
  },
  classDel: () => {
    if (!confirm(`「${cls().name}」の名簿と得点を削除しますか?`)) return;
    data.classes = data.classes.filter(c => c !== cls()); classId = null; changed();
  },
  newYear: () => {
    if (!confirm('得点、評価項目、直した評価、メモ、「保留」「気になる」を消します。「転出」の生徒は名簿から消えます。今の内容は先にファイルに保存しましたか?')) return;
    data.items = []; data.settings.pointCuts = {};
    for (const c of data.classes) c.students = c.students.filter(s => !s.moved).map(s => Object.assign(newStudent(s.no, s.name), { sid: s.sid, skip: s.skip }, s.home ? { home: s.home } : {}));
    period = '1'; forgetFile(); changed();
    toast('設定と名簿を残しました。別の名前でファイルに保存してください。');
  },
  wipe: () => {
    if (!confirm('このブラウザの控えを含めて、すべて消しますか?保存していない内容は戻せません。')) return;
    try { localStorage.removeItem(STORE); } catch (e) { /* 控えが使えない環境 */ }
    data = emptyData(); classId = null; period = '1'; forgetFile(); unsaved = false; importState = null;
  },
  itemAdd: () => { data.items.push({ id: uid('i'), name: `項目${data.items.length + 1}`, vp: data.settings.viewpoints[0] ? data.settings.viewpoints[0].id : '', max: 100, weight: 1, term: Number(period) || 1 }); changed(); },
  itemDel: el => {
    const it = itemById(el.dataset.id);
    if (hasScores(it.id) && !confirm(`「${it.name}」には全クラスの得点が入っています。削除しますか?`)) return;
    data.items = data.items.filter(i => i !== it);
    for (const c of data.classes) for (const s of c.students) delete s.scores[it.id];
    changed();
  },
  exRange: () => {
    const st = findStudent($('#exStudent').value);
    const cols = columnsOfItems();
    const [a, b] = [Number($('#exFrom').value), Number($('#exTo').value)].sort((x, y) => x - y);
    let n = 0;
    for (const i of cols.slice(a, b + 1)) if (st.scores[i.id] === undefined) { st.scores[i.id] = '免'; n++; }
    if (n) changed();
    toast(`${st.name}: ${n}項目を「免」にしました(得点がある項目は変えていません)。`);
  },
  resetPoints: () => { delete data.settings.pointCuts[period]; changed(); },
  pasteUndo: () => {
    /* 貼り付けた後に直した欄はそのままにする */
    for (const c of pasteLog.changes) { const st = findStudent(c.id); if (st && st.scores[c.item] === c.after) putScore(st, c.item, c.before); }
    pasteLog = null; changed(); toast('貼り付けを元に戻しました。');
  },
  pasteClose: () => { pasteLog = null; },
  copyAll: el => { const list = data.classes.find(c => c.id === el.dataset.class).students.filter(s => !isOut(s)); copyText(tsv(list), list.length); },
  copyBlock: el => { const b = transferBlocks(data.classes.find(c => c.id === el.dataset.class).students)[el.dataset.i]; copyText(tsv(b.list), b.list.length); },
  csv: () => download(`${data.subject || '成績'}_${periodLabel(period)}.csv`, buildCsv(csvNotes), 'text/csv'),
  csvAll: () => download(`${data.subject || '成績'}_評定一覧.csv`, buildRatingsCsv(), 'text/csv')
};

document.addEventListener('toggle', e => { if (e.target.id === 'items') itemsOpen = e.target.open; }, true);
document.addEventListener('click', e => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.tab) { tab = t.dataset.tab; render(); return; }
  const fn = clickActions[t.dataset.act];
  if (!fn) return;
  if (fn(t) === false) return;
  if (!/^(copy|csv)/.test(t.dataset.act) && t.dataset.act !== 'pasteRead' && t.dataset.act !== 'impRun') render();
});

/* 入力欄から直接ボタンを押すと change が先に来る。指を離してクリックが済むまで描き直しを待つ */
let pressed = false, waiting = null;
function release() {
  pressed = false;
  setTimeout(() => { if (waiting) { const f = waiting; waiting = null; f(); } }, 0);
}
document.addEventListener('pointerdown', () => { pressed = true; }, true);
document.addEventListener('pointerup', release, true);
document.addEventListener('pointercancel', release, true);
function whenReleased(f) {
  setTimeout(() => { if (pressed) waiting = f; else f(); }, 0);
}

document.addEventListener('change', e => {
  const el = e.target;
  if (el.classList.contains('score')) {
    const st = findStudent(el.dataset.id);
    const err = setScore(st, el.dataset.item, el.value);
    if (err) toast(err); else changed();
    refreshRow(st); showTabs();
    return;
  }
  if (el.id === 'subject') { data.subject = el.value; changed(); return; }
  if (el.id === 'classSel') { classId = el.value; autosave(); render(); return; }
  if (el.id === 'periodSel') { period = el.value; autosave(); render(); return; }
  if (el.id === 'rosterFile' && el.files[0]) { readRosterFile(el.files[0]).finally(() => { el.value = ''; }); return; }
  if (el.id === 'fileOpen' && el.files[0]) {
    openData(el.files[0], null).finally(() => { el.value = ''; });
    return;
  }
  const fn = changeActions[el.dataset.act];
  if (!fn) return;
  if (fn(el) !== 'view') changed();
  /* Tab キーで次の欄へ移れるように、描き直しは後で行い、位置を戻す */
  whenReleased(() => {
    const a = document.activeElement, key = a && a.dataset && a.dataset.act;
    const same = key ? [...document.querySelectorAll(`[data-act="${key}"]`)].indexOf(a) : -1;
    render();
    if (same >= 0) { const n = document.querySelectorAll(`[data-act="${key}"]`)[same]; if (n) n.focus(); }
  });
});

document.addEventListener('keydown', e => {
  const el = e.target;
  if (!el.classList.contains('score') || e.isComposing) return;
  const move = { Enter: e.shiftKey ? -1 : 1, ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!move) return;
  e.preventDefault();
  const next = document.querySelector(`input.score[data-r="${Number(el.dataset.r) + move}"][data-c="${el.dataset.c}"]`);
  if (next) { next.focus(); next.select(); } else el.blur();
});

document.addEventListener('paste', e => {
  const el = e.target;
  if (!el.classList.contains('score')) return;
  const text = e.clipboardData.getData('text');
  if (!/[\t\n]/.test(text)) return;
  e.preventDefault();
  const lines = text.replace(/\r/g, '').replace(/\n$/, '').split('\n').map(l => l.split('\t'));
  const errors = [], changes = [];
  let outside = 0, overwrite = 0;
  lines.forEach((line, dr) => line.forEach((value, dc) => {
    const cell = document.querySelector(`input.score[data-r="${Number(el.dataset.r) + dr}"][data-c="${Number(el.dataset.c) + dc}"]`);
    if (!cell) { if (value.trim()) outside++; return; }
    const st = findStudent(cell.dataset.id), item = cell.dataset.item;
    const before = st.scores[item];
    const trial = { scores: { ...st.scores } };
    const err = setScore(trial, item, value);
    if (err) { errors.push(`${fullName(st)}・${data.items.find(i => i.id === item).name}: ${err}`); return; }
    const after = trial.scores[item];
    if (after === before) return;
    if (before !== undefined) overwrite++;
    changes.push({ id: st.id, item, before, after });
  }));
  if (outside) errors.push(`表からはみ出した値が${outside}個あります`);
  if ((overwrite || errors.length) && !confirm(`${overwrite ? `入力済みの${overwrite}か所を書き換えます。` : ''}${errors.length ? `入れられない値が${errors.length}件あります。列や行がずれていないか確かめてください。` : ''}\n貼り付けますか?`)) return;
  for (const c of changes) putScore(findStudent(c.id), c.item, c.after);
  pasteLog = { changes, errors };
  if (changes.length) changed();
  render();
});
function putScore(st, item, value) {
  if (value === undefined) delete st.scores[item]; else st.scores[item] = value;
}

/* Edge と Chrome では同じファイルに上書きする。使えないブラウザではダウンロードになる */
const FILE_TYPES = [{ description: '成績データ', accept: { 'application/json': ['.json'] } }];
const suggestedName = () => `${data.subject || '成績'}_${new Date().toLocaleDateString('sv')}.json`;
function forgetFile() { fileHandle = null; fileName = ''; pasteLog = null; }
async function saveFile(asNew) {
  if (!data.subject.trim() && !confirm('教科が空欄です。ファイル名に教科が入らないので、他の教科と取り違えるかもしれません。このまま保存しますか?')) return $('#subject').focus();
  const json = JSON.stringify(data);
  let name = '';
  if (window.showSaveFilePicker) {
    try {
      const handle = !asNew && fileHandle ? fileHandle : await window.showSaveFilePicker({ suggestedName: fileName || suggestedName(), types: FILE_TYPES });
      const w = await handle.createWritable();
      await w.write(json); await w.close();
      fileHandle = handle; name = handle.name;
    } catch (e) {
      if (e.name === 'AbortError') return;
      fileHandle = null;
    }
  }
  if (!name) { name = suggestedName(); download(name, json, 'application/json'); }
  fileName = name; unsaved = json !== JSON.stringify(data); autosave();
  toast(`「${name}」に保存しました。`);
}
async function openData(file, handle) {
  try {
    const next = normalize(JSON.parse(await file.text()));
    if (unsaved && !confirm('ファイルに保存していない変更は失われます。開きますか?')) return;
    data = next; classId = null; period = '1'; unsaved = false; importState = null;
    fileHandle = handle; fileName = file.name; pasteLog = null;
    autosave(); render(); toast('ファイルを開きました。');
  } catch (err) { toast('開けませんでした: ' + err.message); }
}
$('#btnSave').addEventListener('click', () => saveFile(false));
$('#btnSaveAs').addEventListener('click', () => saveFile(true));
$('#btnOpen').addEventListener('click', async () => {
  if (!window.showOpenFilePicker) return $('#fileOpen').click();
  try {
    const [handle] = await window.showOpenFilePicker({ types: FILE_TYPES });
    await openData(await handle.getFile(), handle);
  } catch (e) { if (e.name !== 'AbortError') $('#fileOpen').click(); }
});
window.addEventListener('beforeunload', e => { if (unsaved && storageBroken) e.preventDefault(); });

try {
  const kept = JSON.parse(localStorage.getItem(STORE) || 'null');
  if (kept) { data = normalize(kept.data); unsaved = !!kept.unsaved; classId = kept.classId; period = String(kept.period || '1'); fileName = String(kept.fileName || ''); tab = data.classes.length ? 'scores' : 'settings'; }
} catch (e) { toast('控えを読めませんでした。保存したファイルを開いてください。'); }
if (!data.classes.length) tab = 'roster';
render();
