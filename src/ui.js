const STORE = 'seiseki-trial-v1';
const $ = s => document.querySelector(s);
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let seq = 0;
const uid = p => p + Date.now().toString(36) + (seq++).toString(36);
const TABS = [['settings', '1 設定'], ['roster', '2 名簿'], ['scores', '3 得点'], ['check', '4 要確認'], ['result', '5 結果・書き出し']];

function emptyData() { return { app: 'seiseki', version: 1, subject: '', settings: defaultSettings(), items: [], classes: [], isSample: false }; }
function newStudent(no, name) { return { id: uid('s'), no, name, skip: false, flag: false, memo: '', scores: {}, periods: {} }; }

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
  for (const p of Object.values(s.pointCuts)) for (const k of Object.keys(p)) p[k] = nums(p[k]);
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
    st.no = String(st.no); st.name = String(st.name);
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
  $('#saveState').textContent = storageBroken ? '⚠ このブラウザに自動保存できません。こまめにファイルへ保存してください'
    : unsaved ? '● このブラウザに自動保存済み。ファイルには未保存の変更があります'
    : fileName ? `ファイル「${fileName}」に保存済み` : data.classes.length ? 'このブラウザに自動保存済み' : '';
}

function render() {
  classId = isAll() ? 'all' : cls() ? cls().id : null;
  if (!periodList(data.settings).some(p => p.key === period) || (data.settings.terms === 2 && period === '3')) period = '1';
  $('#periodSel').innerHTML = periodList(data.settings).map(p => `<option value="${p.key}"${p.key === period ? ' selected' : ''}>${p.label}</option>`).join('');
  $('#subject').value = data.subject;
  const whole = data.classes.length > 1 ? `<option value="all"${isAll() ? ' selected' : ''}>学年全体</option>` : '';
  $('#classSel').innerHTML = data.classes.length ? whole + data.classes.map(x => `<option value="${x.id}"${x.id === classId ? ' selected' : ''}>${esc(x.name)}</option>`).join('') : '<option>(名簿なし)</option>';
  $('#tabs').innerHTML = TABS.map(([k, label]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${label}</button>`).join('');
  const sample = data.isSample ? '<div class="alert">表示しているのは架空の見本データです。実際の名簿を入れる前に、「2 名簿」の下にある「すべて消して最初から」を押してください。</div>' : '';
  const scroll = [...document.querySelectorAll('.scroll')].map(e => [e.scrollLeft, e.scrollTop]);
  $('#main').innerHTML = sample + ({ settings: viewSettings, roster: viewRoster, scores: viewScores, check: viewCheck, result: viewResult })[tab]();
  document.querySelectorAll('.scroll').forEach((e, i) => { if (scroll[i]) [e.scrollLeft, e.scrollTop] = scroll[i]; });
  showSaveState();
}

/* ---------- 設定 ---------- */
function viewSettings() {
  const s = data.settings, g = GRADES[s.scale];
  const vpRows = s.viewpoints.map(v => `<tr><td><input data-act="vpName" data-id="${v.id}" value="${esc(v.name)}" size="28"></td><td><button data-act="vpDel" data-id="${v.id}">削除</button></td></tr>`).join('');
  const head = g.slice(0, -1).map(x => `<th>${x} の下限</th>`).join('');
  let cutTable;
  if (s.basis === 'rate') {
    const bad = !cutRates(s, null, 1);
    cutTable = `<table><tr>${head}</tr><tr>${s.rateCuts[s.scale].map((c, i) => `<td><input type="number" data-act="rateCut" data-i="${i}" value="${c ?? ''}"> %</td>`).join('')}</tr></table>` +
      (bad ? '<div class="alert bad">左から順に小さくなる数値を入れてください。今は判定できません。</div>' : `<p class="note">下限ちょうどは上の段階です。どれにも届かなければ ${g[g.length - 1]}。全観点で共通です。</p>`);
  } else {
    cutTable = `<table><tr><th>観点</th><th>満点(重み込み)</th>${head}</tr>` + s.viewpoints.map(v => {
      const full = data.items.filter(i => i.vp === v.id).reduce((a, i) => a + i.max * i.weight, 0);
      const p = (s.pointCuts[v.id] || {})[s.scale] || [];
      return `<tr><td>${esc(v.name)}</td><td class="num">${full}</td>${g.slice(0, -1).map((_, i) => `<td><input type="number" data-act="pointCut" data-vp="${v.id}" data-i="${i}" value="${p[i] ?? ''}"> 点</td>`).join('')}<td>${cutRates(s, v.id, full) ? '' : '<span class="tag">未設定か順序が違う</span>'}</td></tr>`;
    }).join('') + `</table><p><button data-act="fillPoints">得点率の割合から点数を埋める</button> <span class="note">「免」や空欄がある生徒は、満点の違いに合わせて境界を同じ比率に換算します。</span></p>`;
  }
  const h = s.hyotei[s.scale];
  return `
<section><h2>観点</h2><table>${vpRows}</table><p><button data-act="vpAdd">観点を追加</button></p></section>
<section><h2>段階と基準</h2>
  <p><label><input type="radio" name="scale" data-act="scale" value="3"${s.scale === 3 ? ' checked' : ''}> 3段階(A・B・C)</label>
     <label><input type="radio" name="scale" data-act="scale" value="5"${s.scale === 5 ? ' checked' : ''}> 5段階(A○・A・B・C○・C)</label></p>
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
</section>`;
}

function methodSelect(act, value) {
  return `<select data-act="${act}"><option value="scores">得点をまとめて判定</option><option value="average"${value === 'average' ? ' selected' : ''}>学期の平均</option></select>`;
}

/* ---------- 名簿 ---------- */
function viewRoster() {
  const c = cls();
  let preview = '';
  if (importState) {
    const { rows } = importState;
    const width = Math.max(...rows.map(r => r.length));
    const header = importState.header ? rows[0] : [];
    const opts = (sel, none) => (none ? `<option value="-1">${none}</option>` : '') + [...Array(width).keys()].map(i => `<option value="${i}"${i === sel ? ' selected' : ''}>${i + 1}列目 ${esc(header[i] || '')}</option>`).join('');
    const plan = importPlan();
    preview = `<h3>取り込む列を選ぶ</h3>
<p><label><input type="checkbox" data-act="impHeader"${importState.header ? ' checked' : ''}> 1行目は見出し</label>
 <label>番号 <select data-act="impNo">${opts(importState.no)}</select></label>
 <label>氏名(姓) <select data-act="impName">${opts(importState.name)}</select></label>
 <label>名が別の列なら <select data-act="impName2">${opts(importState.name2, 'なし')}</select></label>
 <label>組の列 <select data-act="impClass">${opts(importState.klass, 'なし')}</select></label>
 ${importState.klass < 0 ? `<label>クラス名 <input data-act="impClassName" value="${esc(importState.className)}" size="8"></label>` : ''}</p>
<div class="scroll" style="max-height:200px"><table>${rows.slice(0, 6).map(r => `<tr>${[...Array(width).keys()].map(i => `<td>${esc(r[i] || '')}</td>`).join('')}</tr>`).join('')}</table></div>
<ul>${plan.map(p => `<li>${esc(p.name)}: ${p.list.length}人${p.target ? `(引き継ぎ ${p.kept}人、追加 ${p.list.length - p.kept}人)` : '(新しいクラス)'}${p.dup.length ? ` <span class="tag">番号の重複: ${esc(p.dup.join(', '))}</span>` : ''}</li>`).join('')}</ul>
${plan.some(p => p.removed.length) ? `<div class="alert bad">次の生徒は新しい名簿にないため、得点と設定ごと消えます: ${plan.flatMap(p => p.removed.map(s => esc(p.name + ' ' + s.no + ' ' + s.name))).join('、')}<br><label><input type="checkbox" id="impOk"> 消えてよい</label></div>` : ''}
<p><button class="primary" data-act="impRun">この内容で取り込む</button> <button data-act="impCancel">やめる</button></p>`;
  }
  const students = viewStudents();
  const table = students.length || c ? `<section><h2>${esc(viewName())} の生徒(${students.length}人)</h2>
<p class="note">「保留」は自動判定をしません(上の「期間」ごとに設定します)。「飛ばす」は校務への転記用の表から外します。「気になる」は要確認の一覧に出します。</p>
<div class="scroll"><table><tr>${classHead()}<th>番号</th><th>氏名</th><th>判定</th><th>校務への転記</th><th>気になる</th><th>メモ</th></tr>
${students.map(s => `<tr>${classCell(s)}<td>${esc(s.no)}</td><td>${esc(s.name)}</td>${settingCells(s)}<td><input data-act="memo" data-id="${s.id}" value="${esc(s.memo)}" size="30"></td></tr>`).join('')}
</table></div>
${c ? '<p><button data-act="classRename">クラス名を変える</button> <button data-act="classDel">このクラスを削除</button></p>' : ''}</section>` : '';
  return `<section><h2>名簿を読み込む</h2>
<p>スズキ校務などから出した CSV ファイルを選ぶか、Excel の表をコピーして下の欄に貼り付けます。組の列があれば、学年の全クラスを一度に読み込めます。</p>
<p><input type="file" id="rosterFile" accept=".csv,.tsv,.txt"></p>
<textarea id="paste" placeholder="番号&#9;氏名&#10;1&#9;見本 一郎"></textarea>
<p><button data-act="pasteRead">貼り付けた内容を読む</button> <button data-act="sample">架空の見本データで試す</button></p>
${preview}</section>${table}
<section><h2>データの整理</h2>
<p><button data-act="newYear">新しい年度用のデータを作る(設定と名簿だけ残す)</button> <button data-act="wipe">すべて消して最初から</button></p>
<p class="note">名簿、得点、設定は、このブラウザに自動保存され、次に開くと続きから使えます。ブラウザの履歴やデータを消すと自動保存も消えるので、区切りごとに「ファイルに保存」も使ってください。別のPCでは、そのファイルを「ファイルを開く」で読み込みます。共用のPCでは、ファイルに保存してから「すべて消して最初から」を押してください。</p></section>`;
}
const SETTINGS = [['hold', '判定', '自動', '保留'], ['skip', '転記', 'する', '飛ばす'], ['flag', '気になる', 'なし', 'あり']];
const settingSelect = (s, [key, , a, b]) => `<select data-act="flagSel" data-key="${key}" data-id="${s.id}"><option value="0">${a}</option><option value="1"${(key === 'hold' ? stateOf(s).hold : s[key]) ? ' selected' : ''}>${b}</option></select>`;
const settingCells = s => SETTINGS.map(x => `<td>${settingSelect(s, x)}</td>`).join('');
const settingSelects = s => SETTINGS.map(x => `<div>${x[1]} ${settingSelect(s, x)}</div>`).join('');

function startImport(text) {
  const rows = parseTable(text);
  if (!rows.length) return toast('読み取れる行がありません。');
  const head = rows[0].map(x => x.trim());
  const find = (re, d) => { const i = head.findIndex(x => re.test(x)); return i < 0 ? d : i; };
  const header = head.some(x => /番号|氏名|名前|姓|組|クラス/.test(x));
  importState = {
    rows, header,
    no: find(/出席番号/, find(/^番号$|番号/, 0)),
    name: find(/氏名|名前|^姓$/, Math.min(1, rows[0].length - 1)),
    name2: find(/^名$/, -1),
    klass: header ? find(/^(組|クラス|学級|学級名|クラス名)$/, -1) : -1,
    className: cls() && !data.isSample ? cls().name : '1組'
  };
  render();
}
function importPlan() {
  const st = importState;
  const body = st.header ? st.rows.slice(1) : st.rows;
  const groups = new Map();
  for (const r of body) {
    const get = i => (i >= 0 ? (r[i] || '').trim() : '');
    const name = [get(st.name), get(st.name2)].filter(Boolean).join(' ');
    if (!name) continue;
    const raw = st.klass >= 0 ? get(st.klass).normalize('NFKC') : st.className.trim();
    const cname = /^\d+$/.test(raw) ? `${Number(raw)}組` : raw || (st.klass >= 0 ? '(組なし)' : '1組');
    if (!groups.has(cname)) groups.set(cname, []);
    groups.get(cname).push({ no: get(st.no).normalize('NFKC'), name });
  }
  return [...groups].map(([name, list]) => {
    const target = data.isSample ? null : data.classes.find(c => c.name === name) || null;
    const m = matchRoster(target ? target.students : [], list);
    const nos = list.map(x => x.no);
    return { name, list, target, match: m, removed: m.removed, kept: m.rows.filter(x => x.old).length, dup: [...new Set(nos.filter((n, i) => n && nos.indexOf(n) !== i))] };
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
    c.students = p.match.rows.map(r => (r.old ? Object.assign(r.old, r.incoming) : newStudent(r.incoming.no, r.incoming.name)));
    classId = c.id;
  }
  sortClasses();
  if (plan.length > 1) classId = 'all';
  importState = null; changed(); render(); toast('名簿を取り込みました。');
}

/* ---------- 得点 ---------- */
function viewScores() {
  const s = data.settings, students = viewStudents();
  const vpOpts = sel => s.viewpoints.map(v => `<option value="${v.id}"${v.id === sel ? ' selected' : ''}>${esc(v.name)}</option>`).join('');
  const orphan = data.items.some(i => !s.viewpoints.some(v => v.id === i.vp));
  const shown = shownItems(), isTerm = /^\d$/.test(period);
  const termOpts = sel => periodList(s).slice(0, s.terms).map(p => `<option value="${p.key}"${Number(p.key) === sel ? ' selected' : ''}>${p.label}</option>`).join('');
  const itemRows = shown.map(i => `<tr><td><input data-act="itemName" data-id="${i.id}" value="${esc(i.name)}"></td><td><select data-act="itemTerm" data-id="${i.id}">${termOpts(i.term)}</select></td><td><select data-act="itemVp" data-id="${i.id}">${vpOpts(i.vp)}</select></td><td><input type="number" min="1" data-act="itemMax" data-id="${i.id}" value="${i.max}"></td><td><input type="number" min="0" step="0.5" data-act="itemWeight" data-id="${i.id}" value="${i.weight}"></td><td><button data-act="itemDel" data-id="${i.id}">削除</button></td></tr>`).join('');
  const items = `<section><h2>${periodLabel(period)} の評価項目(全クラス共通)</h2>
${shown.length ? `<table><tr><th>項目名</th><th>学期</th><th>観点</th><th>満点</th><th>重み(0は参考で数えない)</th><th></th></tr>${itemRows}</table>` : '<p class="note">テストや提出物などを1つずつ追加します。</p>'}
${orphan ? '<div class="alert bad">観点が決まっていない項目があります。観点を選び直してください。</div>' : ''}
<p>${isTerm ? '<button data-act="itemAdd">項目を追加</button>' : '<span class="note">項目を追加するときは、上の「期間」で学期を選んでください。</span>'}</p></section>`;
  if (!data.classes.length) return items + '<section>先に「2 名簿」で名簿を読み込んでください。</section>';
  if (!shown.length || !s.viewpoints.length) return items;
  const cols = columnsOfItems();
  const opts = sel => cols.map((i, n) => `<option value="${n}"${n === sel ? ' selected' : ''}>${esc(i.name)}</option>`).join('');
  return items + `<section><h2>${esc(viewName())} の得点(${periodLabel(period)})</h2>
<p class="note">数字、0、「免」(分母から外す。ex でも可)を入れます。空欄は未入力です。Excel の範囲はセルに貼り付けられます。Enter で下へ移ります。</p>
<p>まとめて「免」: <select id="exStudent">${students.map(x => `<option value="${x.id}">${esc(fullName(x))}</option>`).join('')}</select> の
 <select id="exFrom">${opts(0)}</select> から <select id="exTo">${opts(cols.length - 1)}</select> までの空欄を <button data-act="exRange">「免」にする</button></p>
<div class="scroll"><table id="grid"><tr>${classHead()}<th>番号</th><th>氏名</th>
${cols.map(i => `<th>${esc(i.name)}<br><span class="note">${isTerm ? '' : periodLabel(String(i.term)) + ' '}${esc(vpName(i.vp))} /${i.max}</span></th>`).join('')}
${s.viewpoints.map(v => `<th>${esc(v.name)}<br><span class="note">評価</span></th>`).join('')}<th>評定案</th></tr>
${students.map((st, r) => `<tr data-row="${st.id}">${classCell(st)}<td>${esc(st.no)}</td><td>${esc(st.name)}${stateOf(st).hold ? ' <span class="tag hold">保留</span>' : ''}</td>
${cols.map((i, n) => { const v = st.scores[i.id]; return `<td class="${v === '免' ? 'ex' : v === undefined || v === '' ? 'blank' : ''}"><input class="score" data-r="${r}" data-c="${n}" data-item="${i.id}" data-id="${st.id}" value="${esc(v ?? '')}"></td>`; }).join('')}
${gradeCells(st)}</tr>`).join('')}
</table></div></section>`;
}
function gradeCells(st) {
  const r = ev(st);
  return data.settings.viewpoints.map(v => {
    const x = r.vp[v.id];
    const tip = x.stats.rate === null ? '得点なし' : `${x.stats.got}/${x.stats.full}点 ${x.stats.rate.toFixed(1)}%`;
    return `<td class="g calc" title="${tip}">${x.grade || '—'}${x.override ? '*' : ''}</td>`;
  }).join('') + `<td class="g calc">${r.hyotei || '—'}${r.hyoteiOverride ? '*' : ''}</td>`;
}

/* 値を入れる。入れられないときは理由を返す */
function setScore(student, itemId, text) {
  const item = data.items.find(i => i.id === itemId);
  const v = parseScore(text);
  if (v === null) return `「${text}」は読み取れません`;
  if (typeof v === 'number' && v > item.max) return `${item.name}の満点は${item.max}です(入力: ${v})`;
  if (v === '') delete student.scores[itemId]; else student.scores[itemId] = v;
  return null;
}
function refreshRow(st) {
  const tr = document.querySelector(`tr[data-row="${st.id}"]`);
  tr.querySelectorAll('input.score').forEach(inp => {
    const v = st.scores[inp.dataset.item];
    inp.value = v ?? '';
    inp.parentElement.className = v === '免' ? 'ex' : v === undefined ? 'blank' : '';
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
  const list = checkList();
  const left = list.filter(x => !isChecked(x)).length;
  return `<section><h2>${esc(viewName())} の要確認・${periodLabel(period)}(${list.length}人、未確認 ${left}人)</h2>
<p class="note">保留、飛ばす、気になる、自動の印が付いた生徒が並びます。評価を選ぶと手で直せます。内容が変わると「確認済み」は外れます。</p>
${list.length ? `<div class="scroll"><table><tr><th>確認済み</th>${classHead()}<th>番号 氏名</th><th>理由</th><th>メモ / 直した理由</th>${data.settings.viewpoints.map(v => `<th>${esc(v.name)}</th>`).join('')}<th>評定</th><th>設定</th></tr>
${list.map(x => `<tr><td style="text-align:center"><input type="checkbox" data-act="checked" data-id="${x.st.id}"${isChecked(x) ? ' checked' : ''}></td>${classCell(x.st)}<td>${esc(x.st.no)} ${esc(x.st.name)}</td>
<td>${stateOf(x.st).hold ? '<span class="tag hold">保留</span>' : ''}${x.st.skip ? '<span class="tag skip">飛ばす</span>' : ''}${x.st.flag ? '<span class="tag">気になる</span>' : ''}${x.r.marks.map(m => `<span class="tag">${m}</span>`).join('')}</td>
<td><input data-act="memo" data-id="${x.st.id}" value="${esc(x.st.memo)}" placeholder="メモ"><br><input data-act="reason" data-id="${x.st.id}" value="${esc(stateOf(x.st).reason)}" placeholder="直した理由"></td>${gradeSelects(x.st, x.r)}<td>${settingSelects(x.st)}</td></tr>`).join('')}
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
  return `<section><h2>${periodLabel(period)} の結果</h2>${needTerm}${periodNote()}${pick}${isAll() ? '<p class="note">校務への貼り付けはクラスごとです。下にクラス順に並んでいます。</p>' : ''}</section>
${viewClasses().map(transferSection).join('')}
<section><h2>一覧を CSV で書き出す</h2>
<p><label><input type="checkbox" data-act="csvNotes"${csvNotes ? ' checked' : ''}> 生徒ごとの設定とメモの列も入れる</label></p>
<p><button data-act="csv">${periodLabel(period)}の CSV(全クラス)を保存</button> <button data-act="csvAll">全期間の評定一覧 CSV を保存</button> <span class="note">Excel でそのまま開けます。飛ばす生徒も含みます。</span></p></section>`;
}
const refTerms = () => (/^\d$/.test(period) ? [] : periodTerms(data.settings, period));
function periodNote() {
  if (/^\d$/.test(period)) return '';
  const names = periodTerms(data.settings, period).map(t => periodLabel(String(t))).join('・');
  return `<p class="note">${names} を対象に、${periodMethod(data.settings, period) === 'average' ? '学期の平均' : '得点をまとめて判定'}で出しています。変えるときは「1 設定」で選びます。</p>`;
}
function transferSection(c) {
  const all = c.students.map(st => ({ st, r: ev(st) }));
  const sent = all.filter(x => !x.st.skip);
  const skipped = all.filter(x => x.st.skip);
  const unchecked = all.filter(x => needsCheck(x.st, stateOf(x.st), x.r) && !isChecked(x)).length;
  const missing = all.filter(x => x.r.missing > 0).length;
  const cols = chosenColumns();
  const empty = sent.filter(x => cols.some(col => cellValue(x.r, col.key) === ''));
  const who = list => list.map(x => esc(x.st.no + ' ' + x.st.name)).join('、');
  const warns = [
    unchecked ? `要確認でまだ確認していない生徒が ${unchecked}人います。` : '',
    missing ? `得点が未入力の生徒が ${missing}人います(未入力は計算から外しています)。` : '',
    empty.length ? `評価か評定が空欄のまま貼り付ける生徒: ${who(empty)}。校務側の同じ欄が空で上書きされないか確かめてください。` : ''
  ].filter(Boolean).map(w => `<div class="alert">${w}</div>`).join('');
  const names = st => `${esc(st.no)} ${esc(st.name)}`;
  const blocks = transferBlocks(c.students).map((b, i) => b.skip
    ? `<div class="skiprow">ここは飛ばす: ${names(b.student)}</div>`
    : `<div class="block"><button data-act="copyBlock" data-class="${c.id}" data-i="${i}">この区切りをコピー</button><span>${names(b.list[0])} 〜 ${names(b.list[b.list.length - 1])}(${b.list.length}行)</span></div>`).join('');
  return `<section data-class="${c.id}"><h2>${esc(c.name)} 校務への転記(${periodLabel(period)})</h2>
${warns}
${skipped.length ? `<div class="alert bad"><b>飛ばす生徒 ${skipped.length}人: ${who(skipped)}</b><br>校務の入力画面にこの生徒の行が残っている場合、まとめて貼ると以降の生徒に別の人の成績が入ります。その場合は下の「区切り」ごとに貼り付けてください。</div>` : ''}
<p><button class="primary" data-act="copyAll" data-class="${c.id}"${cols.length && sent.length ? '' : ' disabled'}>${skipped.length ? `飛ばす生徒を外して ${sent.length}行をコピー` : `全員 ${sent.length}行をコピー`}</button> <span class="note">見出し・番号・氏名は含みません。並びは下の表と同じです。</span></p>
${skipped.length ? `<h3>区切りごとに貼る</h3>${blocks}` : ''}
<div class="scroll"><table><tr><th>行</th><th>番号</th><th>氏名</th>${cols.map(x => `<th>${esc(x.label)}</th>`).join('')}${refTerms().map(t => `<th class="note">参考 ${periodLabel(String(t))}評定</th>`).join('')}</tr>
${sent.map((x, i) => `<tr><td class="num">${i + 1}</td><td>${esc(x.st.no)}</td><td>${esc(x.st.name)}</td>${cols.map(col => `<td class="g">${cellValue(x.r, col.key)}</td>`).join('')}${refTerms().map(t => `<td class="note" style="text-align:center">${evaluatePeriod(x.st, data.items, data.settings, String(t)).hyotei || '—'}</td>`).join('')}</tr>`).join('')}</table></div>
</section>
`;
}
function buildCsv(withNotes) {
  const s = data.settings;
  const head = ['期間', 'クラス', '番号', '氏名', ...s.viewpoints.map(v => v.name + ' 得点率'), ...s.viewpoints.map(v => v.name + ' 評価'), '評定', '手で直した箇所', '直した理由'];
  if (withNotes) head.push('判定', '転記', '気になる', 'メモ');
  const rows = [head];
  for (const c of data.classes) for (const st of c.students) {
    const r = ev(st);
    const fixed = s.viewpoints.filter(v => r.vp[v.id].override).map(v => `${v.name}: ${r.vp[v.id].auto || '空欄'}→${r.vp[v.id].override}`);
    if (r.hyoteiOverride) fixed.push(`評定: ${r.hyoteiAuto || '空欄'}→${r.hyoteiOverride}`);
    const state = stateOf(st);
    const row = [periodLabel(period), c.name, st.no, st.name,
      ...s.viewpoints.map(v => (r.vp[v.id].stats.rate === null ? '' : r.vp[v.id].stats.rate.toFixed(1))),
      ...s.viewpoints.map(v => r.vp[v.id].grade || ''), r.hyotei || '', fixed.join(' / '), fixed.length || state.hold ? state.reason : ''];
    if (withNotes) row.push(state.hold ? '保留' : '自動', st.skip ? '飛ばす' : 'する', st.flag ? 'あり' : '', st.memo);
    rows.push(row);
  }
  return '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n');
}
function buildRatingsCsv() {
  const periods = periodList(data.settings);
  const rows = [['クラス', '番号', '氏名', ...periods.map(p => p.label + ' 評定')]];
  for (const c of data.classes) for (const st of c.students) {
    rows.push([c.name, st.no, st.name, ...periods.map(p => evaluatePeriod(st, data.items, data.settings, p.key).hyotei || '')]);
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
    const s = data.settings, p = s.pointCuts[el.dataset.vp] || (s.pointCuts[el.dataset.vp] = {});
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
    const st = findStudent(el.dataset.id), on = el.value === '1';
    if (el.dataset.key === 'hold') editState(st).hold = on; else st[el.dataset.key] = on;
  },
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
  impHeader: el => { importState.header = el.checked; return 'view'; },
  impNo: el => { importState.no = Number(el.value); return 'view'; },
  impName: el => { importState.name = Number(el.value); return 'view'; },
  impName2: el => { importState.name2 = Number(el.value); return 'view'; },
  impClass: el => { importState.klass = Number(el.value); return 'view'; },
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
  fillPoints: () => {
    const s = data.settings;
    for (const v of s.viewpoints) {
      const full = data.items.filter(i => i.vp === v.id).reduce((a, i) => a + i.max * i.weight, 0);
      if (full > 0) (s.pointCuts[v.id] || (s.pointCuts[v.id] = {}))[s.scale] = s.rateCuts[s.scale].map(c => Math.round(full * c / 100 * 10) / 10);
    }
    changed();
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
  classRename: () => {
    const name = prompt('クラス名', cls().name);
    if (name && name.trim()) { if (data.classes.some(c => c !== cls() && c.name === name.trim())) return toast('同じ名前のクラスがあります。'); cls().name = name.trim(); sortClasses(); changed(); }
  },
  classDel: () => {
    if (!confirm(`「${cls().name}」の名簿と得点を削除しますか?`)) return;
    data.classes = data.classes.filter(c => c !== cls()); classId = null; changed();
  },
  newYear: () => {
    if (!confirm('得点、評価項目、直した評価、メモ、「保留」「気になる」を消します。今の内容は先にファイルに保存しましたか?')) return;
    data.items = [];
    for (const c of data.classes) c.students = c.students.map(s => Object.assign(newStudent(s.no, s.name), { skip: s.skip }));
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
  copyAll: el => { const list = data.classes.find(c => c.id === el.dataset.class).students.filter(s => !s.skip); copyText(tsv(list), list.length); },
  copyBlock: el => { const b = transferBlocks(data.classes.find(c => c.id === el.dataset.class).students)[el.dataset.i]; copyText(tsv(b.list), b.list.length); },
  csv: () => download(`${data.subject || '成績'}_${periodLabel(period)}.csv`, buildCsv(csvNotes), 'text/csv'),
  csvAll: () => download(`${data.subject || '成績'}_評定一覧.csv`, buildRatingsCsv(), 'text/csv')
};

document.addEventListener('click', e => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.tab) { tab = t.dataset.tab; render(); return; }
  const fn = clickActions[t.dataset.act];
  if (!fn) return;
  fn(t);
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
    refreshRow(st);
    return;
  }
  if (el.id === 'subject') { data.subject = el.value; changed(); return; }
  if (el.id === 'classSel') { classId = el.value; autosave(); render(); return; }
  if (el.id === 'periodSel') { period = el.value; autosave(); render(); return; }
  if (el.id === 'rosterFile' && el.files[0]) { el.files[0].arrayBuffer().then(b => startImport(decodeBytes(b))); return; }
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
  const errors = [];
  lines.forEach((line, dr) => {
    let st = null;
    line.forEach((value, dc) => {
      const cell = document.querySelector(`input.score[data-r="${Number(el.dataset.r) + dr}"][data-c="${Number(el.dataset.c) + dc}"]`);
      if (!cell) { if (value.trim()) errors.push('表からはみ出した値があります'); return; }
      st = findStudent(cell.dataset.id);
      const err = setScore(st, cell.dataset.item, value);
      if (err) errors.push(`${st.name}: ${err}`);
    });
    if (st) refreshRow(st);
  });
  changed();
  toast(errors.length ? `${errors.length}件は入れられませんでした。${errors[0]}` : '貼り付けました。');
});

/* Edge と Chrome では同じファイルに上書きする。使えないブラウザではダウンロードになる */
const FILE_TYPES = [{ description: '成績データ', accept: { 'application/json': ['.json'] } }];
const suggestedName = () => `${data.subject || '成績'}_${new Date().toLocaleDateString('sv')}.json`;
function forgetFile() { fileHandle = null; fileName = ''; }
async function saveFile(asNew) {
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
    fileHandle = handle; fileName = file.name;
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
