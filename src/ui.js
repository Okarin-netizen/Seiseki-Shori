const $ = s => document.querySelector(s);
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let seq = 0;
const uid = p => p + Date.now().toString(36) + (seq++).toString(36);
/* 番号の札は、左から順にたどる。番号のない札は、必要なときだけ開く */
const TABS = [['roster', '1 名簿'], ['scores', '2 得点'], ['check', '3 要確認'], ['result', '4 結果・書き出し'], ['attend', '出欠'], ['settings', '基準の設定'], ['data', 'データと控え']];

function emptyData() { return { app: 'seiseki', version: 1, id: uid('d'), year: schoolYear(new Date()), grade: '', subject: '', settings: defaultSettings(), items: [], classes: [], isSample: false }; }
function newStudent(no, name) { return { id: uid('s'), no, name, sid: '', skip: false, moved: false, off: false, kr: false, flag: false, memo: '', scores: {}, periods: {} }; }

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
  /* ver 0.19 までのデータには印がない。使っている基準なので、確かめ済みとして読む */
  s.cutsOk = (raw.settings || {}).cutsOk !== false;
  s.near = num(s.near) ?? 1;
  s.low = num(s.low) ?? 50;
  d.settings = s;
  d.subject = String(raw.subject || '');
  /* ver 0.8 までのデータには年度と学年がない。空欄のままにして、先生に入れてもらう */
  d.id = okId(raw.id) ? raw.id : '';
  d.year = /^\d{4}$/.test(raw.year) ? String(raw.year) : '';
  d.grade = GRADE_NAMES.includes(raw.grade) ? raw.grade : '';
  d.isSample = !!raw.isSample;
  d.items = raw.items.filter(i => okId(i.id)).map(i => ({ id: i.id, name: String(i.name), vp: String(i.vp), max: Number(i.max) || 0, weight: Number(i.weight) || 0, term: [1, 2, 3].includes(i.term) ? i.term : 1 }));
  /* ver 0.18 までのデータには授業の日がない。ないときは欄を作らない */
  const lessonsIn = list => {
    const ok = (Array.isArray(list) ? list : []).filter(l => l && okId(l.id) && /^\d{4}-\d\d-\d\d$/.test(l.date)).map(l => ({ id: l.id, date: l.date, koma: Number(l.koma) || 0, term: [1, 2, 3].includes(l.term) ? l.term : 1 }));
    return ok.length ? { lessons: ok } : {};
  };
  d.classes = raw.classes.filter(c => okId(c.id)).map(c => ({ id: c.id, name: String(c.name), ...(typeof c.special === 'boolean' ? { special: c.special } : {}), students: (c.students || []).filter(x => okId(x.id)).map(x => {
    const st = Object.assign(newStudent('', ''), x);
    st.no = String(st.no); st.name = String(st.name); st.sid = String(st.sid || '');
    /* ver 0.3 までの保存内容は、1学期の分として引き継ぐ */
    if (!x.periods && (x.hold || x.override || x.reason || x.checked)) st.periods = { 1: { hold: !!x.hold, override: x.override || {}, reason: x.reason || '', checked: x.checked || '' } };
    st.kr = !!(st.kr && st.home); st.off = !!st.off;
    const marks = Object.entries(st.attend || {}).filter(([id, m]) => okId(id) && ATTEND[m]);
    if (marks.length) st.attend = Object.fromEntries(marks); else delete st.attend;
    delete st.hold; delete st.override; delete st.reason; delete st.checked;
    return st;
  }), ...lessonsIn(c.lessons) }));
  return d;
}

let data = emptyData();
let tab = 'settings';
let classId = null;
let unsaved = false;
let importState = null;
let scoreImport = null;
let period = '1';
let fileName = '';
let pasteLog = null;
let checkFilter = '';
let editId = null;
let itemsOpen = false;
let bads = []; /* 打ち間違えて、まだ入っていない点 { id, item, text } */
let exemptNote = false; /* 打った「欠」を「免」として入れたことの知らせ */
let folds = {}; /* 先生が自分で開け閉めした欄。画面を移ると初めの形に戻る */
const gradeClass = g => (!g ? 'gN' : g[0] === 'A' ? 'gA' : g[0] === 'C' ? 'gC' : '');
let storageBroken = false;

/* 表示の対象。classId が 'all'(学年が混ざったデータでは 'all2' など)なら全クラス(cls() は null) */
const wholes = () => wholeViews(data.classes, data.grade);
function whole() {
  if (!/^all\d?$/.test(classId || '')) return null;
  const list = wholes();
  return list.find(w => w.key === classId) || list.find(w => w.key === 'all' + data.grade[0]) || list[0] || null;
}
const isAll = () => !!whole();
/* 今見ているクラスの学年の全クラス(分布と CSV に使う) */
const gradeView = () => whole() || wholes().find(w => w.classes.includes(cls())) || { label: cls().name, classes: [cls()] };
const cls = () => (isAll() ? null : data.classes.find(c => c.id === classId) || data.classes[0] || null);
const viewClasses = () => (isAll() ? whole().classes : cls() ? [cls()] : []);
const viewStudents = () => viewClasses().flatMap(c => c.students);
const viewName = () => (isAll() ? whole().label : cls().name);
const classOf = st => data.classes.find(c => c.students.includes(st));
const classHead = () => (isAll() ? '<th>組</th>' : '');
const classCell = st => (isAll() ? `<td>${esc(classOf(st).name)}</td>` : '');
/* 交流の生徒の番号は元の学級のものなので、「交流1」のように出す */
const noOf = st => (st.kr ? '交流' : '') + st.no;
const awayText = st => (st.moved ? '転出' : st.off ? '授業を受けていない' : '');
const fullName = st => `${isAll() ? classOf(st).name + ' ' : ''}${noOf(st)} ${st.name}`;
/* 授業を受けていない生徒だけの学級は、結果に出さない */
const liveClasses = list => { const live = list.filter(c => !c.students.length || c.students.some(s => !s.off)); return live.length ? live : list; };
const sortClasses = () => data.classes.sort((a, b) => a.name.localeCompare(b.name, 'ja', { numeric: true }));
const ev = s => evaluatePeriod(s, data.items, data.settings, period);
const stateOf = s => periodState(s, period);
const editState = s => s.periods[period] || (s.periods[period] = { hold: false, override: {}, reason: '', checked: '' });
const periodLabel = key => (periodList(data.settings).find(p => p.key === key) || {}).label || '';
const shownItems = () => data.items.filter(i => periodTerms(data.settings, period).includes(i.term));
const columnsOfItems = () => data.settings.viewpoints.flatMap(v => shownItems().filter(i => i.vp === v.id).sort((a, b) => a.term - b.term));
const findStudent = id => data.classes.flatMap(c => c.students).find(s => s.id === id);
const vpName = id => (data.settings.viewpoints.find(v => v.id === id) || {}).name || '';

/* 押すと開く欄。描き直しても、先生が開け閉めしたままにする */
const fold = (key, title, note, body, open = false) => `<details data-fold="${key}"${folds[key] ?? open ? ' open' : ''}><summary><b>${title}</b><span class="note">${note}</span></summary>${body}</details>`;

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.style.display = 'block';
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.style.display = 'none'; }, 5000);
}
/* ---------- 控え ---------- */
const AUTO_SNAP_MS = 10 * 60 * 1000;
const tabId = uid('t') + Math.random().toString(36).slice(2);
const handles = new Map(); /* データごとの、上書き保存する先 */
const twins = new Set(); /* 同じデータを開いている、ほかのタブ */
let kept = false; /* 今のデータがブラウザの控えに入っているか */
let stamp = ''; /* このタブが最後に読み書きした控えの印 */
let lastSnapAt = 0;
let loads = 0;
let undo = null;

const today = () => new Date().toLocaleDateString('sv');
const allStudents = d => d.classes.flatMap(c => c.students);
const metaOf = d => ({ at: Date.now(), title: titleParts(d).join(' '), n: allStudents(d).length, m: allStudents(d).reduce((a, s) => a + Object.keys(s.scores).length, 0) });

function writeBook() {
  const next = uid('w') + tabId;
  try {
    kept = true;
    putEntry(BOOK + data.id, { ...metaOf(data), stamp: next, unsaved, classId, period, fileName, sample: data.isSample }, JSON.stringify(data));
    stamp = next; storageBroken = false;
    localStorage.setItem(LAST, data.id); sessionStorage.setItem(LAST, data.id);
  } catch (e) { storageBroken = true; }
  showSaveState();
}
/* ほかのタブが先に書いていたら、その控えを返す */
function newerEntry() {
  const cur = kept ? readEntry(BOOK + data.id) : null;
  return cur && cur.meta.stamp !== stamp ? cur : null;
}
function autosave() {
  if (!kept) return showSaveState();
  const other = newerEntry();
  if (other) loadEntry(other, true); else writeBook();
}
function changed() {
  undo = null; showNotice();
  const other = newerEntry();
  if (other) {
    addSnap(data.id, { ...metaOf(data), label: '別のタブと重なった変更' }, JSON.stringify(data));
    loadEntry(other, true);
    toast('別のタブで先に変更されていたので、その内容を読み込みました。今の変更は「データと控え」に残しました。');
    setTimeout(render, 0);
    return;
  }
  const cur = kept ? readEntry(BOOK + data.id) : null;
  if (cur && Date.now() - lastSnapAt >= AUTO_SNAP_MS) {
    const { at, title, n, m } = cur.meta;
    addSnap(data.id, { at, title, n, m, auto: true, label: '自動' }, cur.json);
    lastSnapAt = Date.now();
  }
  unsaved = true; writeBook();
}

/* 大きな操作の前の状態を控えに残し、直後に「元に戻す」を出す */
function guard(label, run, showUndo = true) {
  const id = data.id, before = JSON.stringify(data), n = loads, meta = metaOf(data), file = fileName, handle = handles.get(id);
  const result = run();
  if (loads !== n || JSON.stringify(data) === before) return result;
  keepBefore(id, label, meta, before, showUndo ? () => restore(before, file, handle) : null);
  return result;
}
function keepBefore(id, label, meta, json, run) {
  addSnap(id, { ...meta, label: `${label}の前` }, json);
  lastSnapAt = Date.now();
  undo = run && { msg: `${label}をしました。`, run };
  showNotice();
}
function restore(json, file = fileName, handle = handles.get(data.id)) {
  const next = normalize(JSON.parse(json));
  guard('前の状態に戻す操作', () => {
    next.id = data.id; data = next;
    fileName = file; if (handle) handles.set(data.id, handle); else handles.delete(data.id);
    editId = null; importState = null; scoreImport = null; pasteLog = null; bads = [];
    changed();
  });
}

/* 控えから読み込む。sync は、ほかのタブの変更に合わせるとき(見ている所は変えない) */
function loadEntry(entry, sync) {
  const id = entry.key.slice(BOOK.length), next = normalize(JSON.parse(entry.json));
  next.id = id; data = next; stamp = entry.meta.stamp; kept = true; loads++;
  unsaved = !!entry.meta.unsaved; fileName = String(entry.meta.fileName || '');
  pasteLog = null; undo = null;
  if (sync) return;
  bads = []; copied = null; imported = 0;
  classId = entry.meta.classId; period = String(entry.meta.period || '1');
  lastSnapAt = 0; importState = null; scoreImport = null; editId = null; storageBroken = false;
  try { localStorage.setItem(LAST, id); sessionStorage.setItem(LAST, id); } catch (e) { /* 控えが使えない環境 */ }
  greet();
}
function openBook(id) {
  const entry = id && readEntry(BOOK + id);
  if (!entry) return false;
  try { loadEntry(entry); return true; }
  catch (e) { toast('この控えは読めませんでした。保存したファイルを開いてください。'); return false; }
}
/* 別のデータに移る。今のデータは控えに残っている */
function startData(next, keep) {
  folds = {}; bads = []; copied = null; imported = 0;
  data = next; classId = null; period = '1'; fileName = ''; unsaved = keep; kept = false; stamp = ''; lastSnapAt = 0; loads++;
  pasteLog = null; undo = null; importState = null; scoreImport = null; editId = null;
  if (keep) writeBook();
  greet();
}
/* 読み込んだ内容を、同じデータがあればそこへ、なければ新しいデータとして入れる。やめたら false */
function adopt(next, name, handle, saved, label) {
  const books = [], here = { id: data.id, d: data };
  for (const b of listBooks()) { if (b.id !== data.id) try { books.push({ id: b.id, d: { ...normalize(JSON.parse(b.json)), id: b.id } }); } catch (e) { /* 読めない控え */ } }
  const list = [...(kept ? [here] : []), ...books].filter(b => sameData(b.d, next));
  const hit = list.find(b => b.id === next.id) || list[0];
  if (!hit) {
    if (!next.id || [data.id, ...books.map(b => b.id)].includes(next.id)) next.id = uid('d');
    startData(next, true);
  } else {
    const entry = hit.id === data.id ? null : readEntry(BOOK + hit.id);
    const dirty = entry ? entry.meta.unsaved : unsaved;
    next.id = hit.id;
    const same = JSON.stringify(next) === JSON.stringify(hit.d);
    if (saved && dirty && !same && !confirm('このデータには、ファイルに保存していない変更があります。ファイルの内容に置きかえますか?(今の内容は控えに残ります)')) return false;
    if (entry && !openBook(hit.id)) return false;
    if (!same) guard(label, () => { data = next; classId = null; period = '1'; pasteLog = null; bads = []; importState = null; scoreImport = null; editId = null; changed(); });
  }
  fileName = name; if (handle) handles.set(data.id, handle); else handles.delete(data.id);
  unsaved = !saved; autosave();
  return true;
}

/* ---------- ほかのタブとのやり取り ---------- */
function call(type) {
  try { localStorage.setItem(CALL, JSON.stringify({ type, from: tabId, book: data.id, t: uid('') })); localStorage.removeItem(CALL); } catch (e) { /* 控えが使えない環境 */ }
}
function greet() { twins.clear(); call('hello'); }
function syncFromStore() {
  const other = newerEntry();
  if (!other) return;
  if (other.json === JSON.stringify(data)) {
    stamp = other.meta.stamp; unsaved = !!other.meta.unsaved; fileName = String(other.meta.fileName || ''); showSaveState();
  } else { loadEntry(other, true); render(); }
}
window.addEventListener('storage', e => {
  if (e.key === CALL) {
    if (!e.newValue) return;
    const m = JSON.parse(e.newValue);
    const had = twins.size;
    if (m.type === 'bye' || m.book !== data.id) twins.delete(m.from); else twins.add(m.from);
    if (m.type === 'hello' && m.book === data.id) call('here');
    if (had !== twins.size) showNotice();
  } else if (kept && e.key === BOOK + data.id && e.newValue === null) {
    startData(emptyData(), false); tab = 'roster'; render();
    toast('このデータは、別のタブで消されました。');
  } else if (e.key === BOOK + data.id) syncFromStore();
  else if (tab === 'data' && e.key && (e.key.startsWith(BOOK) || e.key.startsWith(SNAP))) render();
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) { syncFromStore(); greet(); showNotice(); } });
window.addEventListener('pagehide', () => call('bye'));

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
function render() {
  classId = isAll() ? whole().key : cls() ? cls().id : null;
  if (!periodList(data.settings).some(p => p.key === period) || (data.settings.terms === 2 && period === '3')) period = '1';
  $('#periodSel').innerHTML = periodList(data.settings).map(p => `<option value="${p.key}"${p.key === period ? ' selected' : ''}>${p.label}</option>`).join('');
  $('#subject').value = data.subject;
  $('#year').value = data.year;
  $('#grade').innerHTML = ['', ...GRADE_NAMES].map(g => `<option value="${g}"${g === data.grade ? ' selected' : ''}>${g || '—'}</option>`).join('');
  document.title = [titleParts(data).join(' '), '成績処理(試作版)'].filter(Boolean).join(' - ');
  showNotice();
  const wholeOpts = wholes().map(w => `<option value="${w.key}"${w.key === classId ? ' selected' : ''}>${w.label}</option>`).join('');
  $('#classSel').innerHTML = data.classes.length ? wholeOpts + data.classes.map(x => `<option value="${x.id}"${x.id === classId ? ' selected' : ''}>${esc(x.name)}</option>`).join('') : '<option>(名簿なし)</option>';
  $('#classSel').parentElement.hidden = !data.classes.length;
  showTabs();
  const sample = data.isSample ? '<p class="sample"><b>見本</b>架空の生徒です。「1 名簿」で実際の名簿を読み込むと、入れかわります。</p>' : '';
  const scroll = [...document.querySelectorAll('.scroll')].map(e => [e.scrollLeft, e.scrollTop]);
  $('#main').innerHTML = sample + ({ settings: viewSettings, roster: viewRoster, scores: viewScores, attend: viewAttend, check: viewCheck, result: viewResult, data: viewData })[tab]();
  document.querySelectorAll('.scroll').forEach((e, i) => { if (scroll[i]) [e.scrollLeft, e.scrollTop] = scroll[i]; });
  showSaveState(); showNow();
}

/* ---------- 設定 ---------- */
function viewSettings() {
  const s = data.settings, g = GRADES[s.scale];
  const vpRows = s.viewpoints.map(v => `<tr><td><input data-act="vpName" data-id="${v.id}" value="${esc(v.name)}" size="28"></td><td><button class="danger" data-act="vpDel" data-id="${v.id}">削除</button></td></tr>`).join('');
  const head = g.slice(0, -1).map(x => `<th>${x} の下限</th>`).join('');
  let cutTable;
  if (s.basis === 'rate') {
    const bad = !cutRates(s, null, 1);
    cutTable = `<table class="form"><tr>${head}</tr><tr>${s.rateCuts[s.scale].map((c, i) => `<td><input type="number" data-act="rateCut" data-i="${i}" value="${c ?? ''}"> %</td>`).join('')}</tr></table>` +
      (bad ? '<div class="alert bad">左から順に小さくなる数値を入れてください。今は判定できません。</div>' : `<p class="note">下限ちょうどは上の段階です。どれにも届かなければ ${g[g.length - 1]}。全観点で共通です。</p>`);
  } else {
    cutTable = `<h3>${periodLabel(period)}の基準点</h3><div class="scroll"><table class="form cuts"><tr><th>観点</th><th>満点(重み込み)</th>${head}</tr>` + s.viewpoints.map(v => {
      const full = fullPoints(v.id);
      const p = ((s.pointCuts[period] || {})[v.id] || {})[s.scale] || [];
      const warn = !full ? 'この期間の項目がありません' : !cutRates(s, v.id, full, period) ? '順序が違うため判定できません' : p.some(x => x > full) ? '満点を超えています' : '';
      return `<tr><td>${esc(v.name)}${warn ? `<br><span class="tag">${warn}</span>` : ''}</td><td class="num">${full}</td>${g.slice(0, -1).map((_, i) => `<td><input type="number" data-act="pointCut" data-vp="${v.id}" data-i="${i}" value="${p[i] ?? ''}" placeholder="${full ? Math.round(full * s.rateCuts[s.scale][i] / 10) / 10 : ''}"> 点</td>`).join('')}</tr>`;
    }).join('') + `</table></div><p><button data-act="resetPoints">この期間を自動に戻す</button> <span class="note">基準点は期間ごとです(上の「期間」で切り替え)。空の欄は、その期間の満点に得点率の割合を掛けた点(薄い数字)を使います。「免」や空欄がある生徒は、同じ比率に換算します。</span></p>`;
  }
  const h = s.hyotei[s.scale];
  return `<div class="sheet"><div>
<section><h2>観点</h2><table class="form">${vpRows}</table><p><button data-act="vpAdd">観点を追加</button></p></section>
<section><h2>段階と基準</h2>
  ${s.cutsOk ? '' : '<p class="info" id="cutsNote">基準の数値と評定の換算は、アプリの初めの値です。学校の基準に合わせて直してください。このままでよければ、右のボタンを押します。 <button data-act="cutsOk">この基準で使う</button></p>'}
  <p><label><input type="radio" name="scale" data-act="scale" value="3"${s.scale === 3 ? ' checked' : ''}> 3段階(A・B・C)</label>
     <label><input type="radio" name="scale" data-act="scale" value="5"${s.scale === 5 ? ' checked' : ''}> 5段階(A○・A・B・C○・C)</label> <span class="note">C○は、Cより良く、Bに届かない段階です。</span></p>
  <p><label><input type="radio" name="basis" data-act="basis" value="rate"${s.basis === 'rate' ? ' checked' : ''}> 得点率で決める</label>
     <label><input type="radio" name="basis" data-act="basis" value="points"${s.basis === 'points' ? ' checked' : ''}> 得点の合計で決める</label></p>
  ${cutTable}
</section></div><div>
<section><h2>評定の案</h2>
  <p class="note">観点ごとの評価を点に換えて合計し、合計の範囲で決めます。</p>
  <p>点: ${g.map(x => `<label>${x} = <input type="number" data-act="gradePoint" data-g="${x}" value="${s.gradePoints[s.scale][x]}" style="width:4em"></label>`).join('')}</p>
  <table class="form"><tr><th>評定5の下限</th><th>4の下限</th><th>3の下限</th><th>2の下限</th></tr><tr>${h.cuts.map((c, i) => `<td><input type="number" data-act="hCut" data-i="${i}" value="${c ?? ''}"></td>`).join('')}</tr></table>
  <p class="note">2の下限に届かなければ1です。</p>
  ${h.count !== s.viewpoints.length ? `<div class="alert bad">観点の数が変わりました(範囲は${h.count}観点用)。範囲を直すまで評定の案は出ません。<button data-act="hScale">${s.viewpoints.length}観点用に比率で作り直す</button></div>` : !hyoteiReady(s) ? '<div class="alert bad">左から順に小さくなる数値を入れてください。</div>' : ''}
</section>
<section><h2>学期・学年末・調査書</h2>
  <p><label><input type="radio" name="terms" data-act="terms" value="3"${s.terms === 3 ? ' checked' : ''}> 3学期制</label>
     <label><input type="radio" name="terms" data-act="terms" value="2"${s.terms === 2 ? ' checked' : ''}> 2学期制(前期・後期)</label></p>
  <p>学年末の評定の出し方: ${methodSelect('yearMethod', s.yearMethod)}</p>
  <p>調査書の評定の出し方: ${methodSelect('reportMethod', s.report.method)} 使う学期: ${periodList(s).slice(0, s.terms).map(p => `<label><input type="checkbox" data-act="reportTerm" data-t="${p.key}"${s.report.terms[p.key] ? ' checked' : ''}> ${p.label}</label>`).join('')}</p>
  ${periodTerms(s, 'report').length ? '' : '<div class="alert bad">調査書に使う学期を1つ以上選んでください。</div>'}
  <p>学期の重み(「学期の平均」で使う): ${periodList(s).slice(0, s.terms).map(p => `<label>${p.label} <input type="number" min="0" step="0.5" data-act="termWeight" data-t="${p.key}" value="${s.termWeights[p.key]}" style="width:4em"></label>`).join('')}</p>
  <p class="note">「得点をまとめて判定」は、対象の学期の得点を合わせて、上の基準で判定します。「学期の平均」は、学期の評価と評定を平均して四捨五入します。重み0の学期は平均に入れません。</p>
</section>
<section><h2>「要確認」の条件</h2>
  <p><label>境界まで <input type="number" data-act="near" value="${s.near}" style="width:4em"> % 以内</label>
     <label>得点のある項目が観点内の <input type="number" data-act="low" value="${s.low}" style="width:4em"> % 未満</label></p>
</section></div></div>`;
}

function methodSelect(act, value) {
  return `<select data-act="${act}"><option value="scores">得点をまとめて判定</option><option value="average"${value === 'average' ? ' selected' : ''}>学期の平均</option></select>`;
}

const fullPoints = vpId => shownItems().filter(i => i.vp === vpId).reduce((a, i) => a + i.max * i.weight, 0);
/* 得点の画面と結果の画面に出す、判定の前提の知らせ */
function missingSetup() {
  const s = data.settings, out = [], lack = [];
  if (!shownItems().length) return '';
  for (const v of s.viewpoints) {
    const full = fullPoints(v.id);
    if (!full) lack.push(`「${v.name}」`);
    else if (!cutRates(s, v.id, full, period)) out.push(`「${v.name}」の基準が正しくないため判定できません。「基準の設定」を確かめてください。`);
  }
  if (!hyoteiReady(s)) out.push('評定の範囲が観点の数に合っていないか、順序が違います。「基準の設定」を確かめてください。');
  /* 得点の表では、項目のない観点を見出しに出す */
  return out.map(x => `<div class="alert bad">${esc(x)}</div>`).join('') + (lack.length && tab !== 'scores' ? `<div class="alert">${esc(lack.join('・'))}のテストや提出物が、${periodLabel(period)}にまだありません。評定は出ません。</div>` : '');
}
/* 学年末・調査書で、まだ誰にも得点がない学期 */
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
<tr><td>特別支援の生徒が、交流学級で授業を受けている</td><td>「1 名簿」で交流学級を選ぶ。その学級の生徒と一緒に成績を付けられる</td></tr>
<tr><td>特別支援の生徒が、交流学級で授業を受けていない</td><td>「1 名簿」で「授業を受けていない」を選ぶ。成績の対象から外れる</td></tr>
<tr><td>特別支援で、校務には入力しない</td><td>転記を「飛ばす」にする。基準と判定は同じ</td></tr>
<tr><td>出席数が気になる</td><td>「気になる」を「あり」にしてメモを書く</td></tr>
<tr><td>1回だけ欠席した</td><td>そのセルに「免」と入れる</td></tr></table></details>`;

/* ---------- 名簿 ---------- */
/* 氏名に見えるか。文章・記号・数字で始まるものは、名簿ではないか、番号と同じ列に入っている */
const nameLike = s => s.length <= 20 && !/^\d|[。、!?:;=「」{}@]/.test(s.normalize('NFKC'));
/* 読み取り方に迷うときの知らせ。bad は名簿に見えないとき、note は取り込めるが確かめてほしいとき */
function importDoubt() {
  const st = importState, body = importBody(), width = Math.max(...st.rows.map(r => r.length));
  const mostly = (list, ok) => list.filter(ok).length * 2 > list.length;
  const nos = body.map(x => cellAt(x.r, st.no).normalize('NFKC')).filter(Boolean);
  if (!body.length) return { bad: '氏名が入っている行がありません。' };
  if (st.no === st.name) return { bad: '番号と氏名が同じ列になっています。' };
  if (!mostly(body, x => nameLike(x.name))) return { bad: '氏名の列に、氏名ではなさそうな内容が入っています。' };
  if (nos.length && !mostly(nos, v => /^\d+$/.test(v))) return { bad: '番号の列が数字ではありません。' };
  if (width === 1 && st.headerRow < 0 && body.length < 3) return { bad: '列が1つしかありません。' };
  if (st.no < 0 && st.sid < 0) return { note: '番号の列がないので、番号を上から 1、2、3 と付けます。' };
  return {};
}
/* 「1組〜3組」「1組・3組」。多くて並べられないときは数だけ */
function classesText(names) {
  const n = names.map(x => (/^\d+組$/.test(x) ? parseInt(x, 10) : NaN));
  if (names.length > 2 && n.every((x, i) => !i || x === n[i - 1] + 1)) return `${names[0]}〜${names[names.length - 1]}`;
  return names.length > 4 ? `${names.length}クラス` : names.join('・');
}
function viewImport() {
  const st = importState, { rows } = st, width = Math.max(...rows.map(r => r.length));
  const header = st.headerRow >= 0 ? rows[st.headerRow] : [], columns = [...Array(width).keys()];
  const opts = (sel, none) => (none ? `<option value="-1">${none}</option>` : '') + columns.map(i => `<option value="${i}"${i === sel ? ' selected' : ''}>${i + 1}列目 ${esc(header[i] || '')}</option>`).join('');
  const plan = importPlan(), total = plan.reduce((a, p) => a + p.list.length, 0), doubt = importDoubt();
  const names = plan.map(p => p.name).sort((a, b) => a.localeCompare(b, 'ja', { numeric: true }));
  const roles = [[st.grade, '学年'], [st.klass, '組'], [st.sid, '学籍番号'], [st.no, '出席番号'], [st.name, st.name2 >= 0 ? '姓' : '氏名'], [st.name2, '名'], [st.moved, '転出'], [st.exchange, '交流学級']];
  const roleOf = i => roles.filter(([n]) => n === i).map(x => x[1]).join('・');
  const plain = plan.every(p => !p.target && !p.guests && !p.dup.length && !p.dupSid.length);
  const summary = plain ? plan.map(p => `${esc(p.name)} ${p.list.length}人`).join('・') + (plan.length ? '。' : '')
    : '';
  const detail = plain ? '' : `<ul>${plan.map(p => `<li>${esc(p.name)}: ${p.list.length}人${p.guests ? `・うち交流 ${p.guests}人` : ''}${p.target ? `(引き継ぎ ${p.kept}人、追加 ${p.list.length - p.kept}人)` : '(新しいクラス)'}${p.dup.length ? ` <span class="tag">番号の重複: ${esc(p.dup.join(', '))}</span>` : ''}${p.dupSid.length ? ` <span class="tag">学籍番号の重複: ${esc(p.dupSid.join(', '))}</span>` : ''}</li>`).join('')}</ul>`;
  const fix = fold('cols', '読み取り方が違うときは直す', '見出しの行、学年・組・番号・氏名の列、学籍番号', `<p class="cols"><label>見出しの行 <select data-act="impHeader"><option value="-1">なし</option>${rows.slice(0, 10).map((r, i) => `<option value="${i}"${i === st.headerRow ? ' selected' : ''}>${i + 1}行目 ${esc(r.filter(Boolean).slice(0, 3).join(' '))}</option>`).join('')}</select></label>
 <label>学年の列 <select data-act="impGradeCol">${opts(st.grade, 'なし')}</select></label>
 <label>学籍番号の列 <select data-act="impSid">${opts(st.sid, 'なし(学年・組・番号から作る)')}</select></label>
 <label>番号(出席番号) <select data-act="impNo">${opts(st.no, st.sid >= 0 ? 'なし' : 'なし(上から 1、2、3 と付ける)')}</select></label>
 ${st.grade < 0 && st.sid < 0 ? `<label>学年(学籍番号を作るとき) <input data-act="impGrade" value="${esc(st.gradeInput || '')}" size="2"></label>` : ''}
 <label>氏名(姓) <select data-act="impName">${opts(st.name)}</select></label>
 <label>名が別の列なら <select data-act="impName2">${opts(st.name2, 'なし')}</select></label>
 <label>組の列 <select data-act="impClass">${opts(st.klass, 'なし')}</select></label>
 ${st.klass < 0 ? `<label>クラス名 <input data-act="impClassName" value="${esc(st.className)}" size="8"></label>` : ''}</p>`, !!(doubt.bad || doubt.note));
  const title = doubt.bad ? '名簿ではないかもしれません' : !total ? '名簿を読み取りました' : `名簿を読み取りました: ${importGrade() === '複数学年' ? '' : esc(importGrade()) + ' '}${esc(classesText(names))}、${total}人`;
  const needSubject = data.isSample || !data.subject.trim();
  return `<section id="import"><h2>${title}</h2>
${doubt.bad ? `<div class="alert bad"><b>${doubt.bad}</b>下で読み取り方を直すか、「やめる」を押して別のファイルを選んでください。</div>` : doubt.note ? `<div class="alert">${doubt.note}</div>` : ''}${gradePicker()}
<p class="note">${summary}はじめの5人を出しています。青い見出しが、アプリの読み取り方です。</p>
<div class="scroll" style="max-height:230px"><table id="impTable"><tr>${columns.map(i => `<td class="role${roleOf(i) ? '' : ' none'}">${roleOf(i) || '使わない'}</td>`).join('')}</tr>${st.headerRow >= 0 ? `<tr>${columns.map(i => `<td class="head">${esc(header[i] || '')}</td>`).join('')}</tr>` : ''}${rows.slice(st.headerRow + 1, st.headerRow + 6).map(r => `<tr>${columns.map(i => `<td>${esc(r[i] || '')}</td>`).join('')}</tr>`).join('')}</table></div>
${doubt.bad || doubt.note ? fix : ''}${supportPicker()}${detail}
${wrongGrade()}${plan.some(p => p.removed.length) ? `<div class="alert bad">次の生徒は新しい名簿にないため、得点・出欠・設定ごと消えます: ${plan.flatMap(p => p.removed.map(s => esc(p.name + ' ' + s.no + ' ' + s.name))).join('、')}<br><label><input type="checkbox" id="impOk"> 消えてよい</label></div>` : ''}
${needSubject ? `<p><label>教科 <input data-act="impSubject" class="${(st.subject || '').trim() ? '' : 'need'}" value="${esc(st.subject || '')}" size="10" placeholder="例: 数学"></label>${(st.subject || '').trim() ? '' : '<span class="needText">教科がまだ入っていません。保存するファイルの名前に使います。</span>'}</p>` : ''}
<p class="runbar"><button${doubt.bad ? '' : ' class="primary"'} data-act="impRun">${total ? `この${total}人を取り込む` : '取り込む'}</button> <button data-act="impCancel">やめる</button></p>
${doubt.bad || doubt.note ? '' : fix}</section>`;
}
/* 保留などを付けた生徒の行にだけ、何が起きるかを出す */
const FLAG_NOTES = { hold: () => `保留: ${periodLabel(period)}の評価を自動で出しません`, skip: () => '飛ばす: 校務に貼る表から外します', flag: () => '気になる: 「3 要確認」に出します', moved: () => '転出: 名簿に残し、要確認と校務に貼る表から外します' };
const flagOn = (s, key) => (key === 'hold' ? stateOf(s).hold : s[key]);
const flagNotes = s => Object.keys(FLAG_NOTES).filter(k => flagOn(s, k)).map(k => `<div class="note">${FLAG_NOTES[k]()}</div>`).join('');
function viewRoster() {
  const c = cls();
  const students = viewStudents();
  const classList = `<datalist id="classNames">${data.classes.map(x => `<option value="${esc(x.name)}">`).join('')}</datalist>`;
  const row = s => s.id === editId
    ? `<tr class="editing">${classCell(s)}<td><input id="edSid" value="${esc(s.sid)}" size="6" aria-label="学籍番号"></td><td><input id="edNo" value="${esc(s.no)}" size="4" aria-label="番号"></td><td><input id="edName" value="${esc(s.name)}" size="14" aria-label="氏名"></td><td colspan="2">組 <input id="edClass" list="classNames" value="${esc(classOf(s).name)}" size="8"></td><td class="acts"><button class="primary" data-act="stSave" data-id="${s.id}">保存</button> <button data-act="stCancel">やめる</button></td></tr>`
    : `<tr>${classCell(s)}<td>${esc(s.sid)}</td><td>${esc(noOf(s))}</td><td>${esc(s.name)}${isAway(s) ? ` <span class="tag skip">${awayText(s)}</span>` : ''}${s.kr ? ` <span class="note">${esc(s.home)}</span>` : ''}</td><td>${settingSelects(s)}${movedChip(s)}${flagNotes(s)}</td><td><input data-act="memo" data-id="${s.id}" value="${esc(s.memo)}" size="24"></td><td class="acts"><button data-act="stEdit" data-id="${s.id}">直す</button> <button class="danger" data-act="stDel" data-id="${s.id}">消す</button></td></tr>`;
  const moved = students.filter(s => s.moved).length;
  const table = students.length || c ? `<section><h2>${esc(viewName())}の生徒(${students.length}人${moved ? `・うち転出 ${moved}人` : ''})</h2>
<div class="scroll"><table class="ledger"><tr>${classHead()}<th>学籍番号</th><th>番号</th><th>氏名</th><th>この生徒の扱い(押すと切り替え)</th><th>メモ</th><th></th></tr>
${students.map(row).join('')}
</table></div>
<p class="addrow"><b>1人足す(転入など)</b> <label>学籍番号 <input id="addSid" size="6"></label> <label>番号 <input id="addNo" size="4"></label> <label>氏名 <input id="addName" size="14"></label> <label>組 <input id="addClass" list="classNames" value="${esc(c ? c.name : '')}" size="8"></label> <button data-act="stAdd">足す</button></p>${classList}
<p><button data-act="rosterSave">名簿を CSV で保存(ほかの先生に配る)</button>${c ? ' <button data-act="classRename">クラス名を変える</button> <button class="danger" data-act="classDel">このクラスを削除</button>' + ` <label><input type="checkbox" data-act="special"${isSupport(c) ? ' checked' : ''}> この学級は特別支援学級</label>` : ''}</p></section>` : '';
  const mixed = data.grade !== '複数学年' && wholes().length > 1 ? '<div class="alert">このデータには2つ以上の学年が入っています。「全体」は学年ごとに分けて出しますが、評価項目はすべての学年で共通です。学年ごとに別のテストを入れるときは、「データと控え」の「別の学年・教科のデータを作る」を押してから名簿を読み込み、取り込む学年を選んでください。</div>' : '';
  if (importState) return viewImport() + table;
  const start = !data.classes.length;
  const read = `<div class="ways"><div><h3>名簿のファイルがある</h3><p class="note">校務から出した CSV か Excel(.xlsx)。組の列があれば、全クラスを一度に読み込めます</p><p><button class="primary" data-act="rosterPick">名簿のファイルを選ぶ</button></p></div>
<div><h3>Excel の表をコピーしてある</h3><textarea id="paste" placeholder="ここに貼り付けます(番号と氏名の列)"></textarea><p><button data-act="pasteRead">貼り付けた内容を読む</button></p></div>
${start ? '<div><h3>前の続きをする</h3><p class="note">保存した「.seiseki」のファイル</p><p><button data-act="fileOpen">保存したファイルを開く</button></p></div>' : ''}</div>
<p class="small"><span class="note">使う前に試す</span> <button data-act="sample">架空の見本データで試す</button> <span class="note">名簿を作るとき</span> <button data-act="template">名簿のひな形(Excel)をダウンロード</button></p>`;
  return `<section>${start ? '<h2>名簿を読み込んで始めます</h2>' + read : fold('read', '名簿を読み込む', data.isSample ? '実際の名簿は、ここを押して読み込みます' : '入れ直すときや、クラスを足すときに押します', read)}
${mixed}</section>${viewSupport()}${table}`;
}

/* ---------- 特別支援学級と交流学級 ---------- */
const isSupport = c => c.special ?? isSupportName(c.name);
const plainClasses = () => data.classes.filter(c => !isSupport(c));
const option = (v, t, now) => `<option value="${esc(v)}"${v === now ? ' selected' : ''}>${esc(t)}</option>`;
const OFF_LABEL = '授業を受けていない(成績を付けない)';
function viewSupport() {
  const list = data.classes.flatMap(c => c.students.filter(s => s.kr || s.off || isSupport(c)).map(s => ({ s, c })));
  if (!list.length) return '';
  list.sort((a, b) => homeOf(a.s).localeCompare(homeOf(b.s), 'ja', { numeric: true }) || Number(a.s.no) - Number(b.s.no));
  return `<section id="support"><h2>特別支援学級の生徒の交流学級(${list.length}人)</h2>
<p class="note">交流学級を選ぶと、その学級の最後に「交流」と付けて並び、一緒に得点と成績を付けられます。授業を受けていない生徒は、得点の表・要確認・人数・校務に貼る表から外れます。入れた得点は、選び直しても消えません。</p>
<div class="scroll" style="max-height:50vh"><table><tr><th>所属</th><th>番号</th><th>氏名</th><th>成績を付ける学級</th></tr>
${list.map(({ s, c }) => { const now = s.off ? 'off' : s.kr || !isSupport(c) ? c.id : 'own'; return `<tr><td>${esc(homeOf(s))}</td><td>${esc(s.no)}</td><td>${esc(s.name)}</td><td><select data-act="exchange" data-id="${s.id}" aria-label="${esc(s.name)}の成績を付ける学級">${option('own', '特別支援学級のまま', now)}${plainClasses().map(x => option(x.id, `${x.name} で交流`, now)).join('')}${option('off', OFF_LABEL, now)}</select></td></tr>`; }).join('')}</table></div></section>`;
}
const homeOf = s => s.home || classOf(s).name;
/* value は 'own'(特別支援学級のまま)、'off'(授業を受けていない)、交流学級の id */
function setExchange(s, value) {
  const from = classOf(s), home = homeOf(s), to = data.classes.find(c => c.id === value);
  s.off = value === 'off'; s.kr = !!to;
  delete s.after;
  if (to) s.home = home; else delete s.home;
  from.students = from.students.filter(x => x !== s);
  const target = to || (from.name === home ? from : classNamed(home));
  if (!to && !isSupport(target)) target.special = true;
  place(target.students, s);
  if (!from.students.length && !from.lessons) {
    data.classes = data.classes.filter(c => c !== from);
    if (classId === from.id) classId = 'all';
  }
}
/* 取り込む名簿にある、特別支援学級の生徒。lost は学年が分からない行。known は前に取り込んだ生徒で、今の学級のままにする */
function supportRows(everyRow, pick, multi) {
  const flagged = data.isSample ? [] : data.classes.filter(c => c.special).map(c => c.name);
  const plain = v => String(v).normalize('NFKC').replace(/\s/g, '');
  const rows = [];
  for (const x of everyRow) {
    const cname = classLabel(x.cls, multi), g = rowGrade(x.cls), lost = pick !== 'all' && !g;
    if (!pick || (g && pick !== 'all' && g !== pick) || !(lost || isSupportName(cname) || flagged.includes(cname))) continue;
    const known = !data.isSample && data.classes.some(c => c.students.some(s => (s.home || c.name) === cname && plain(s.name) === plain(x.name)));
    rows.push({ x, cname, lost, known });
  }
  const skip = new Set(rows.map(r => r.x));
  const names = everyRow.filter(x => !skip.has(x) && (pick === 'all' || rowGrade(x.cls) === pick)).map(x => classLabel(x.cls, multi)).filter(Boolean);
  const places = [...new Set([...names, ...(data.isSample ? [] : plainClasses().map(c => c.name))])].sort((a, b) => a.localeCompare(b, 'ja', { numeric: true }));
  for (const r of rows) {
    const v = cellAt(r.x.r, importState.exchange), k = splitClass('', v), to = classLabel(k, multi);
    const preset = /受けていない|入れない/.test(v) ? 'off' : v && places.includes(to) && !(k.g && pick !== 'all' && k.g !== pick) ? 'to:' + to : r.lost ? '' : 'own';
    r.choice = importState.support[r.x.n] ?? preset;
  }
  return { rows, places };
}
function supportPicker() {
  const { rows, places } = importRows().support, fresh = rows.filter(r => !r.known);
  if (!rows.length) return '';
  const left = fresh.filter(r => !r.choice), names = [...new Set(left.map(r => r.cname || '(組なし)'))];
  return `<h3>特別支援学級などの生徒 ${rows.length}人</h3>
${rows.length > fresh.length ? `<p class="note">前に取り込んだ ${rows.length - fresh.length}人は、今の学級のままです。変えるときは、取り込んだあとに「特別支援学級の生徒の交流学級」で選びます。</p>` : ''}
${fresh.length ? `<p class="note">交流学級で授業を受けている生徒は、その学級を選びます。取り込んだあとでも変えられます。</p>
<div class="scroll" style="max-height:40vh"><table id="supportPick"><tr><th>所属</th><th>番号</th><th>氏名</th><th>成績を付ける学級</th></tr>
${fresh.map(r => `<tr><td>${esc(r.cname)}</td><td>${esc(cellAt(r.x.r, importState.no))}</td><td>${esc(r.x.name)}</td><td><select data-act="impSupport" data-n="${r.x.n}" aria-label="${esc(r.x.name)}の成績を付ける学級">${r.lost ? option('', '取り込まない(ほかの学年など)', r.choice) : ''}${option('own', '特別支援学級のまま', r.choice)}${places.map(p => option('to:' + p, `${p} で交流`, r.choice)).join('')}${option('off', OFF_LABEL, r.choice)}</select></td></tr>`).join('')}</table></div>` : ''}
${left.length ? `<div class="alert bad">学年が分からない${left.length}人(${esc(names.join('、'))})は取り込みません。この学年の生徒は、上の表で学級を選んでください。</div>` : ''}`;
}
/* 名簿の行の学年('2' など)。分からなければ '' */
const rowGrade = c => (/^\d+$/.test(c.g) ? String(Number(c.g)) : gradeOfClass(c.k));
const gradesIn = body => [...new Set(body.map(x => rowGrade(x.cls)).filter(Boolean))].sort();
/* 取り込む学年。'all' は全部、'' は先生がまだ選んでいない */
function pickedGrade(grades) {
  if (grades.length < 2) return 'all';
  if (importState.pick === 'all' || grades.includes(importState.pick)) return importState.pick;
  if (data.isSample) return '';
  return data.grade === '複数学年' ? 'all' : grades.find(g => `${g}年` === data.grade) || '';
}
/* 学年が2つ以上ある名簿で、どの学年を取り込むかを選ぶ */
function gradePicker() {
  const body = importBody(), grades = gradesIn(body);
  if (grades.length < 2) return '';
  const pick = pickedGrade(grades);
  return `<div class="alert"><b>この名簿には${grades.map(g => g + '年').join('・')}の生徒が入っています。</b><br><label>取り込む学年 <select data-act="impPick"><option value="">選んでください</option>${[...grades.map(g => [g, `${g}年だけ`]), ['all', 'すべての学年(複数学年で1つのデータ)']].map(([v, t]) => `<option value="${v}"${v === pick ? ' selected' : ''}>${t}</option>`).join('')}</select></label></div>`;
}
/* 名簿の学年が1つに決まるときだけ返す('2年' など)。すべての学年を選んだら '複数学年' */
function importGrade() {
  const grades = gradesIn(importBody()), pick = pickedGrade(grades);
  if (grades.length > 1) return pick === 'all' ? '複数学年' : pick && `${pick}年`;
  const only = `${grades[0] || importState.gradeInput}年`;
  return GRADE_NAMES.includes(only) ? only : '';
}
function wrongGrade() {
  const g = importGrade();
  return g && data.grade && !data.isSample && g !== data.grade ? `<div class="alert bad">この名簿は${g}ですが、今開いているのは${data.grade}のデータです。別の学年を入れるときは、「データと控え」で新しいデータを作ってから読み込んでください。</div>` : '';
}
const movedChip = s => `<label class="chip" title="${FLAG_NOTES.moved()}"><input type="checkbox" data-act="flagSel" data-key="moved" data-id="${s.id}"${s.moved ? ' checked' : ''}>転出</label>`;
const settingSelects = s => [['hold', '保留'], ['skip', '飛ばす'], ['flag', '気になる']].map(([key, label]) => `<label class="chip" title="${FLAG_NOTES[key]()}"><input type="checkbox" data-act="flagSel" data-key="${key}" data-id="${s.id}"${flagOn(s, key) ? ' checked' : ''}>${label}</label>`).join('');

function guessColumns(st) {
  const head = st.headerRow >= 0 ? st.rows[st.headerRow].map(x => x.replace(/\s/g, '')) : [];
  const find = (re, d) => { const i = head.findIndex(x => re.test(x)); return i < 0 ? d : i; };
  st.sid = find(/^(学籍番号|生徒番号)$/, -1);
  const nameHead = /氏名|名前|生徒名$|^姓$/;
  st.no = find(/出席番号/, head.findIndex((x, i) => i !== st.sid && /番号/.test(x)));
  if (st.no < 0) st.no = find(/^(No\.?|№|番)$/i, -1);
  /* 見出しに番号がない名簿と、氏名だけの名簿は、番号を上から付ける */
  if (st.no < 0 && st.sid < 0 && st.rows.some(r => r.length > 1) && !head.some(x => nameHead.test(x))) st.no = 0;
  st.name = find(nameHead, Math.min(1, st.rows[0].length - 1));
  st.name2 = find(/^名$/, -1);
  st.klass = find(/^(組|クラス|学級|学級名|クラス名|所属学級|在籍学級)$/, -1);
  st.grade = find(/^(学年|年)$/, -1);
  st.moved = find(/^(転出|転出日|転出した日)$/, -1);
  st.exchange = find(/^(交流学級|交流学級名|交流クラス|交流先|交流|運用学級|運用学級名|運用組|運用クラス)$/, -1);
  st.support = {}; /* 特別支援学級の生徒ごとに選んだ学級 */
}
function startImport(text) { startRows(parseTable(text)); }
function startRows(rows) {
  if (!rows.length) return toast('読み取れる行がありません。');
  const alone = rows.some(r => r.length > 1) ? -1 : rows.slice(0, 10).findIndex(r => /^(氏名|名前|生徒名)$/.test(r[0].replace(/\s/g, '')));
  folds = {};
  importState = { rows, headerRow: Math.max(alone, findHeaderRow(rows)), className: cls() && !data.isSample ? cls().name : '1組', gradeInput: data.isSample ? '' : (data.grade.match(/^\d/) || [''])[0] };
  guessColumns(importState);
  render(); scrollTo(0, 0);
}
const badFile = back => msg => { back(); render(); alert(msg); };
function readRosterFile(file) {
  return readTableFile(file, startRows, badFile(() => { importState = null; }), '表をコピーして下の欄に貼');
}
/* CSV か Excel のファイルを行と列にして渡す。other は読めないときの別の方法 */
function readTableFile(file, done, fail, other) {
  return file.arrayBuffer().then(async buf => {
    const b = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
    /* xlsx は zip(PK)、古い xls は D0 CF で始まる */
    if (b[0] === 0xd0 && b[1] === 0xcf) return fail(`古い形の Excel(.xls)や、パスワード付きのファイルは読めません。${other}るか、CSV で保存してください。`);
    if (b[0] === 0x50 && b[1] === 0x4b) {
      let rows;
      try { rows = await xlsxRows(buf); }
      catch (e) { return fail(`Excel のファイルを読めませんでした(${e.message})。${other}ってください。`); }
      return done(rows);
    }
    done(parseTable(decodeBytes(buf)));
  });
}
const cellAt = (r, i) => (i >= 0 ? (r[i] || '').trim() : '');
function importBody() {
  const st = importState, get = cellAt;
  return st.rows.slice(st.headerRow + 1).map((r, n) => ({
    r, n, name: [get(r, st.name), get(r, st.name2)].filter(Boolean).join(' '),
    cls: splitClass(get(r, st.grade), st.klass >= 0 ? get(r, st.klass) : st.className)
  })).filter(x => x.name);
}
/* 取り込む行と、特別支援学級の生徒の選び方 */
function importRows() {
  const everyRow = importBody(), grades = gradesIn(everyRow), pick = pickedGrade(grades);
  /* 前に全学年を取り込んだデータでは「2年1組」の名前のまま合わせる。同じ生徒を二重に入れないため */
  const multi = grades.length > 1 && (pick === 'all' || (!data.isSample && data.classes.some(c => /^\d年\d+組$/.test(c.name))));
  const support = supportRows(everyRow, pick, multi), of = new Map(support.rows.map(r => [r.x, r]));
  const body = everyRow.filter(x => { const r = of.get(x); return r ? r.known || r.choice : pick === 'all' || (pick && rowGrade(x.cls) === pick); });
  return { everyRow, body, multi, support, of };
}
function importPlan() {
  const st = importState, get = cellAt, { everyRow, body, multi, of } = importRows();
  /* 学年の欄がないときは、画面で入れた学年を使う */
  const gradeOf = x => x.cls.g || (st.gradeInput || '');
  const wide = new Set(body.filter(x => Number(x.cls.k) >= 10).map(gradeOf));
  const groups = new Map(), moves = [], numbers = {};
  const plain = v => String(v).normalize('NFKC').replace(/\s/g, '');
  const group = name => { if (!groups.has(name)) groups.set(name, []); return groups.get(name); };
  for (const x of body) {
    const cname = classLabel(x.cls, multi) || (st.klass >= 0 ? '(組なし)' : '1組');
    const item = { no: get(x.r, st.no).normalize('NFKC'), name: x.name };
    const given = get(x.r, st.sid).normalize('NFKC');
    if (st.no < 0) item.no = st.sid < 0 ? String(numbers[cname] = (numbers[cname] || 0) + 1) : noFromSid(given, gradeOf(x), x.cls.k);
    const sid = given || makeSid(gradeOf(x), x.cls.k, item.no, wide.has(gradeOf(x)));
    if (sid) item.sid = sid;
    if (st.moved >= 0) item.moved = !!get(x.r, st.moved);
    /* 前に別の組へ移した生徒は、移した先のままにする(番号も直した番号のまま) */
    const c = data.isSample ? null : data.classes.find(k => k.students.some(s => s.home === cname && plain(s.name) === plain(x.name)));
    if (c) {
      const s = c.students.find(s => s.home === cname && plain(s.name) === plain(x.name));
      moves.push({ to: c.name, item: { ...item, no: s.no, kr: s.kr, home: cname, ...(s.sid ? { sid: s.sid } : {}) } });
      continue;
    }
    const pick = of.has(x) && !of.get(x).known ? of.get(x).choice : '';
    if (pick.startsWith('to:')) moves.push({ to: pick.slice(3), item: { ...item, kr: true, home: cname } });
    else group(cname).push(pick === 'off' ? { ...item, off: true } : item);
  }
  const keep = s => ({ no: s.no, name: s.name, kr: s.kr, ...(s.home ? { home: s.home } : {}) });
  const same = (s, m) => s.home === m.item.home && plain(s.name) === plain(m.item.name);
  const now = name => (data.isSample ? null : data.classes.find(c => c.name === name));
  /* 名簿に行がない学級へ交流の生徒だけを入れるときは、今いる生徒を残す */
  for (const to of new Set(moves.map(m => m.to))) if (!groups.has(to) && now(to)) group(to).push(...now(to).students.filter(s => !moves.some(m => same(s, m))).map(keep));
  /* 特別支援学級が入っていない名簿を読んだときは、交流の生徒を消さない */
  const inFile = new Set(everyRow.map(x => classLabel(x.cls, multi)));
  for (const [name, list] of groups) if (now(name)) for (const s of now(name).students) if (s.kr && !inFile.has(s.home) && !list.some(x => x.kr && x.home === s.home && plain(x.name) === plain(s.name))) place(list, keep(s));
  for (const m of moves) place(group(m.to), m.item);
  return [...groups].map(([name, list]) => {
    const target = data.isSample ? null : data.classes.find(c => c.name === name) || null;
    const m = matchRoster(target ? target.students : [], list);
    const nos = list.filter(x => !x.kr).map(x => x.no);
    const sids = list.map(x => x.sid).filter(Boolean);
    const dupSid = [...new Set(sids.filter((n, i) => sids.indexOf(n) !== i))];
    return { name, list, target, guests: list.filter(x => x.kr).length, match: m, removed: m.removed, kept: m.rows.filter(x => x.old).length, dupSid, dup: [...new Set(nos.filter((n, i) => n && nos.indexOf(n) !== i))] };
  });
}
function runImport() {
  if (!pickedGrade(gradesIn(importBody()))) return toast('「取り込む学年」を選んでください。');
  const plan = importPlan(), subject = (importState.subject || '').trim();
  if (!plan.length) return toast('氏名が入っている行がありません。列の選び方を確かめてください。');
  if (plan.some(p => p.removed.length) && !($('#impOk') || {}).checked) return toast('消える生徒がいます。「消えてよい」にチェックを入れるか、名簿を確かめてください。');
  if (data.isSample) { data.classes = []; data.items = []; data.subject = ''; data.grade = ''; data.isSample = false; }
  if (!data.grade) data.grade = importGrade();
  if (!data.subject.trim()) data.subject = subject;
  for (const p of plan) {
    let c = p.target;
    if (!c) { c = { id: uid('c'), name: p.name, students: [] }; data.classes.push(c); }
    c.students = p.match.rows.map(r => (r.old ? Object.assign(r.old, r.incoming) : Object.assign(newStudent(r.incoming.no, r.incoming.name), r.incoming)));
    classId = c.id;
  }
  sortClasses();
  if (plan.length > 1) classId = gradeView().key || classId;
  importState = null; folds = {}; imported = plan.reduce((a, p) => a + p.list.length, 0); changed(); render(); scrollTo(0, 0);
}

/* 番号の順の位置に入れる(番号が数字でなければ最後)。交流の生徒は、ほかの生徒の後ろに並べる */
function place(list, student) {
  const i = list.findIndex(x => (!!x.kr === !!student.kr ? Number(x.no) > Number(student.no) : x.kr));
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
  const same = no && c && c.students.find(s => s !== self && s.no === no && !s.kr && !(self && self.kr));
  if (same && !confirm(`${cname}には番号 ${no}の生徒がいます(${same.name})。同じ番号のまま入れますか?`)) return null;
  const sid = $(`#${prefix}Sid`).value.normalize('NFKC').trim();
  const other = sid && data.classes.flatMap(k => k.students).find(s => s !== self && s.sid === sid);
  if (other) { toast(`学籍番号 ${sid} は ${other.name} が使っています。`); return null; }
  return { sid, no, name, cname };
}
function buildRosterCsv() {
  /* 交流の生徒は所属の学級で書き、交流学級の列に今の学級を入れる(読み込むと元どおりになる) */
  const any = allStudents(data).some(s => s.kr || s.off);
  const rows = [['学籍番号', '組', '番号', '氏名', '転出', ...(any ? ['交流学級'] : [])]];
  for (const c of data.classes) for (const s of c.students) rows.push([s.sid, s.kr ? s.home : c.name, s.no, s.name, s.moved ? '転出' : '', ...(any ? [s.off ? '授業を受けていない' : s.kr ? c.name : ''] : [])]);
  return '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n');
}

/* ---------- 得点 ---------- */
function viewScores() {
  if (scoreImport) return viewScoreImport();
  const s = data.settings, students = viewStudents().filter(x => !x.off);
  const vpOpts = sel => s.viewpoints.map(v => `<option value="${v.id}"${v.id === sel ? ' selected' : ''}>${esc(v.name)}</option>`).join('');
  const orphan = data.items.some(i => !s.viewpoints.some(v => v.id === i.vp));
  const shown = shownItems(), isTerm = /^\d$/.test(period);
  const otherTerms = [1, 2, 3].filter(t => t <= s.terms && String(t) !== period && data.items.some(i => i.term === t));
  const termOpts = sel => periodList(s).slice(0, s.terms).map(p => `<option value="${p.key}"${Number(p.key) === sel ? ' selected' : ''}>${p.label}</option>`).join('');
  const itemRows = shown.map((i, n) => `<tr>${isTerm ? `<td class="acts"><button data-act="itemMove" data-id="${i.id}" data-d="-1" aria-label="上へ"${n ? '' : ' disabled'}>↑</button> <button data-act="itemMove" data-id="${i.id}" data-d="1" aria-label="下へ"${n < shown.length - 1 ? '' : ' disabled'}>↓</button></td>` : ''}<td><input data-act="itemName" data-id="${i.id}" value="${esc(i.name)}"></td><td><select data-act="itemTerm" data-id="${i.id}">${termOpts(i.term)}</select></td><td><select data-act="itemVp" data-id="${i.id}">${vpOpts(i.vp)}</select></td><td><input type="number" min="1" data-act="itemMax" data-id="${i.id}" value="${i.max}"></td><td><input type="number" min="0" step="0.5" data-act="itemWeight" data-id="${i.id}" value="${i.weight}"></td><td class="num">${i.weight > 0 ? Math.round(i.max * i.weight / fullPoints(i.vp) * 100) + '%' : '<span class="note">参考(数えない)</span>'}</td><td><button class="danger" data-act="itemDel" data-id="${i.id}">削除</button></td></tr>`).join('');
  const itemsTable = `<table class="form"><tr>${isTerm ? '<th>順番</th>' : ''}<th>名前</th><th>学期</th><th>観点</th><th>満点</th><th>重み(ふつうは1)</th><th>観点の中で占める割合</th><th></th></tr>${itemRows}</table>`;
  const copies = isTerm && otherTerms.length ? `<p>${otherTerms.map(t => `<button data-act="itemCopy" data-t="${t}">${periodLabel(String(t))}の${data.items.filter(i => i.term === t).length}件を写す</button>`).join(' ')} <span class="note">名前・観点・満点・重みだけを写します。点は写しません。</span></p>` : '';
  const add = !s.viewpoints.length ? `<p>観点がありません。先に観点を足してください。 ${goButton('settings')}</p>`
    : !isTerm ? '<p class="note">テストや提出物を足すときは、上の「期間」で学期を選んでください。</p>'
    : `<p class="addrow"><b>テスト・提出物を足す</b> <label>名前 <input id="testName" size="13" placeholder="例: 期末テスト"></label> 満点 ${s.viewpoints.map(v => `<label>${esc(vpShort(s.viewpoints, v.id))} <input type="number" min="1" id="testMax-${v.id}" style="width:4.5em"></label>`).join('')}<button data-act="testAdd"${shown.length ? '' : ' class="primary"'}>足す</button> <span class="note">満点を入れた観点だけ作ります</span> <button class="link" data-act="scPick" title="電子採点システム君の採点表(CSV)か、番号と氏名のある Excel・CSV。入れる前に確かめられます">採点結果のファイルから入れる</button></p>`;
  if (!data.classes.length) return noRoster();
  const cols = columnsOfItems(), grid = shown.length && s.viewpoints.length && students.length;
  const opts = sel => cols.map((i, n) => `<option value="${n}"${n === sel ? ' selected' : ''}>${esc(i.name)}</option>`).join('');
  const top = `<h2>${esc(viewName())}の得点(${periodLabel(period)})</h2>${add}${shown.length ? '' : copies}
${shown.length ? `<div class="items"><details id="items"${itemsOpen || orphan ? ' open' : ''}${orphan ? '' : ' data-auto'}><summary>足したものを直す・並べ替える(${shown.length}件)</summary>${itemsTable}${copies}
${orphan ? '<div class="alert bad">観点が決まっていない項目があります。観点を選び直してください。</div>' : ''}</details>
${grid ? `<details><summary>まとめて「免」にする</summary><p>長く休んだ生徒などの空欄を、一度に「免」(満点から外す)にします。</p>
<p><select id="exStudent" aria-label="生徒">${students.map(x => `<option value="${x.id}">${esc(fullName(x))}</option>`).join('')}</select> の
 <select id="exFrom" aria-label="始まり">${opts(0)}</select> から <select id="exTo" aria-label="終わり">${opts(cols.length - 1)}</select> までの空欄を <button data-act="exRange">「免」にする</button></p></details>` : ''}</div>` : ''}`;
  if (!shown.length || !s.viewpoints.length) return `<section>${top}</section>`;
  if (!students.length) return `<section>${top}<p>${viewStudents().length ? 'この学級の生徒は、全員「授業を受けていない」になっています。変えるときは「1 名簿」で選び直してください。' : 'このクラスには生徒がいません。'}</p></section>`;
  const lacking = s.viewpoints.some(v => !fullPoints(v.id));
  return `<section>${top}
${partialNote()}${missingSetup()}${pasteReport()}<div id="cellNote">${cellNote()}</div>
<div class="scroll tall"><table id="grid"><thead><tr><th class="who" rowspan="2">${isAll() ? '組 ' : ''}番号 氏名</th>
${s.viewpoints.map(v => { const n = cols.filter(i => i.vp === v.id).length; return n ? `<th class="end" colspan="${n}">${esc(v.name)}</th>` : ''; }).join('')}<th colspan="${s.viewpoints.length + 1}">評価 <span class="note">${cutsText()}</span> <button class="link" data-act="go" data-to="settings">基準を変える</button></th></tr>
<tr>${cols.map((i, n) => `<th class="${lastOfVp(cols, n)}">${esc(i.name)}<br><span class="note">${isTerm ? '' : periodLabel(String(i.term)) + ' '}/${i.max}<span data-head="${i.id}">${headText(i)}</span></span></th>`).join('')}
${s.viewpoints.map(v => `<th><b>${esc(v.name)}</b>${fullPoints(v.id) ? '' : `<br><span class="note">${cols.some(i => i.vp === v.id) ? '参考だけ' : '項目なし'}</span>`}</th>`).join('')}<th><b>評定案</b>${lacking ? `<br><span class="note">${s.viewpoints.length}観点そろうと出ます</span>` : ''}</th></tr></thead>
${students.map((st, r) => `<tr data-row="${st.id}"><td class="who">${esc(fullName(st))}${stateOf(st).hold ? ' <span class="tag hold">保留</span>' : ''}${st.skip ? ' <span class="tag skip">飛ばす</span>' : ''}${st.moved ? ' <span class="tag skip">転出</span>' : ''}</td>
${cols.map((i, n) => `<td class="in ${lastOfVp(cols, n)} ${cellClass(st, i.id)}"><input class="score" data-r="${r}" data-c="${n}" data-item="${i.id}" data-id="${st.id}" value="${esc(cellText(st, i.id))}"></td>`).join('')}
${gradeCells(st)}</tr>`).join('')}
</table></div>
<p class="note legend"><span class="key blank"></span>まだ入っていない <span class="key ex"></span>「免」(満点から外す) <span class="key gN"></span>評価がまだ出ない。点の数字か「免」を打ち、Enter で次の生徒へ、矢印キーで上下左右へ。Excel の表も貼れます。</p></section>`;
}
/* 得点の表に出す基準の一言 */
function cutsText() {
  const s = data.settings, g = GRADES[s.scale], cuts = cutRates({ ...s, basis: 'rate' }, null, 1);
  if (periodMethod(s, period) === 'average') return '学期の平均で決めます';
  if (s.basis === 'points') return '得点の合計で決めます';
  return cuts ? cuts.map((c, i) => `${g[i]} ${c}%以上`).join('・') : '基準が正しくありません';
}
/* 項目の見出しに出す、入った人数 */
function headText(item) {
  if (!(item.weight > 0)) return '・参考';
  const list = viewClasses().map(c => itemProgress(c, [item])[0]), sum = k => list.reduce((a, x) => a + x[k], 0), n = sum('n'), total = sum('total');
  return n === total ? '' : !n ? '・まだ' : list.some(x => x.doing) ? `・入力中 ${n}/${total}人` : `・あと${total - n}人`;
}
/* 打ち間違えた点。直すか取り消すまで、打った字をマスに残す */
const badCells = () => bads.filter(b => findStudent(b.id) && itemById(b.item));
const badOf = (st, item) => bads.find(b => b.id === st.id && b.item === item);
const dropBad = (id, item) => { bads = bads.filter(b => b.id !== id || b.item !== item); };
const scoreInput = b => $(`input.score[data-id="${b.id}"][data-item="${b.item}"]`);
const cellText = (st, item) => { const b = badOf(st, item); return b ? b.text : st.scores[item] ?? ''; };
const cellClass = (st, item) => { const v = st.scores[item]; return badOf(st, item) ? 'wrong' : v === '免' ? 'ex' : v === undefined || v === '' ? 'blank' : ''; };
const badTitle = b => { const st = findStudent(b.id); return `${classOf(st).name} ${noOf(st)} ${st.name}の「${itemById(b.item).name}」`; };
function cellNote() {
  return badCells().map(b => {
    const st = findStudent(b.id), item = itemById(b.item), old = st.scores[b.item], n = parseScore(b.text);
    return `<div class="wrongLine" role="alert"><b>${esc(isAll() ? badTitle(b) : `${noOf(st)} ${st.name}の「${item.name}」`)}は${typeof n === 'number' ? `満点が${item.max}です。` : `「${esc(b.text)}」では読めません。`}</b>${typeof n === 'number' ? '打ち直してください。' : '点の数字か「免」を入れてください。'}Esc を押すと元の${old === undefined ? '空欄' : `「${esc(old)}」`}に戻ります。 <button class="link" data-act="badDrop" data-id="${b.id}" data-item="${b.item}">元に戻す</button></div>`;
  }).join('') + (exemptNote ? '<div class="note">「欠」は「免」(満点から外す)として入れました。0点なら 0 を入れます。</div>' : '');
}
const lastOfVp = (cols, n) => (!cols[n + 1] || cols[n + 1].vp !== cols[n].vp ? 'end' : '');
function gradeCells(st) {
  const r = ev(st), doing = doingItems(classOf(st));
  return data.settings.viewpoints.map(v => {
    const x = r.vp[v.id];
    const tip = x.stats.rate === null ? '得点なし' : `${x.stats.got}/${x.stats.full}点`;
    const late = x.stats.missing && !stateOf(st).hold && shownItems().some(i => i.vp === v.id && i.weight > 0 && st.scores[i.id] === undefined && !doing.has(i.id));
    const sub = [x.stats.rate === null ? '' : `${rateText(x.stats.rate)}%`, late ? '<span class="tag">未入力</span>' : ''].filter(Boolean).join(' ');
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
    inp.value = cellText(st, inp.dataset.item);
    const td = inp.parentElement;
    td.classList.remove('ex', 'blank', 'wrong');
    const now = cellClass(st, inp.dataset.item); if (now) td.classList.add(now);
  });
  tr.querySelectorAll('td.calc').forEach(td => td.remove());
  tr.insertAdjacentHTML('beforeend', gradeCells(st));
}
/* 打った点を入れる。入れられなければ、マスに残して知らせる */
function typeScore(el) {
  const st = findStudent(el.dataset.id), item = el.dataset.item, c = classOf(st);
  const before = [...doingItems(c)].join();
  const absent = /^欠席?$/.test(el.value.normalize('NFKC').trim());
  const err = setScore(st, item, absent ? '免' : el.value);
  dropBad(st.id, item);
  if (err) bads.push({ id: st.id, item, text: el.value.trim() });
  else { if (absent) exemptNote = true; changed(); }
  if (findStudent(st.id) !== st) return true; /* 別のタブの変更を読み込んだ。画面はこのあと描き直される */
  /* 「入力中」でなくなったら、クラス全員の「未入力」の印を出し直す */
  if ([...doingItems(c)].join() !== before) c.students.forEach(s => { if ($(`tr[data-row="${s.id}"]`)) refreshRow(s); });
  else refreshRow(st);
  refreshNotes();
  return !err;
}
function refreshNotes() {
  const box = $('#cellNote');
  if (box) box.innerHTML = cellNote();
  document.querySelectorAll('[data-head]').forEach(e => { e.textContent = headText(itemById(e.dataset.head)); });
  showTabs(); showNow();
}

/* ---------- 採点結果の取り込み ---------- */
function startScores(rows, file) {
  const table = readScoreTable(rows);
  const fail = badFile(() => { scoreImport = null; });
  if (!table) return fail('生徒を見分ける列が見つかりません。1行目の見出しに「学籍番号」か、「番号」と「氏名」がある表を選んでください。');
  if (!table.rows.length || !table.cols.length) return fail('点の入った列が見つかりません。');
  scoreImport = { file, table, test: testNameOf(file), okNames: {}, exAbsent: false, over: '', cols: table.cols.map(c => ({ ...c, fixed: c.max !== null, vp: guessVp(c.label, data.settings.viewpoints), target: '' })) };
  render();
}
/* 今の選び方で何が入るか。描くたびに作り直すので、ほかのタブで変わった点にも合う */
function scorePlan() {
  const st = scoreImport, vps = data.settings.viewpoints, term = Number(period), isTerm = /^\d$/.test(period);
  const here = isTerm ? data.items.filter(i => i.term === term) : [], seen = [];
  const cols = st.cols.filter(c => vps.some(v => v.id === c.vp)).map(c => {
    let name = st.table.saiten ? `${st.test.trim() || 'テスト'} ${vpShort(vps, c.vp)}` : c.label;
    if (seen.includes(c.vp + name)) name += `(${c.label})`;
    seen.push(c.vp + name);
    const item = c.target === 'new' ? null : here.find(i => i.id === c.target) || here.find(i => i.vp === c.vp && i.name === name) || null;
    const max = c.max || (item && item.max);
    return { c, i: c.i, name, item, itemId: item && item.id, max };
  });
  const bad = [];
  for (const x of cols) {
    if (!x.max) bad.push(`「${x.c.label}」の満点を入れてください。`);
    else if (x.item && x.item.max !== x.max) bad.push(`「${x.c.label}」の満点は${x.max}ですが、入れる先の「${x.item.name}」は${x.item.max}です。「新しい項目を作る」を選ぶか、「やめる」を押して項目の満点を直してください。`);
    if (x.item && cols.some(y => y !== x && y.item === x.item)) bad.push(`「${x.c.label}」の入れる先が、ほかの列と同じです。`);
  }
  if (!isTerm) bad.push('上の「期間」で、点を入れる学期を選んでください。');
  if (!cols.length) bad.push('取り込む列の「観点」を選んでください。');
  const people = data.classes.flatMap(c => c.students.map(s => ({ s, cname: c.name })));
  const all = matchScores(st.table.rows, people).map((m, n) => ({ ...m, n }));
  const ok = all.filter(m => m.student && !m.why);
  const use = ok.filter(m => !m.nameDiff || st.okNames[m.n]).map(m => ({ ...m, ...scoreCells(m, cols, st.exAbsent) }));
  const classes = new Set(ok.map(m => classOf(m.student)));
  const listed = new Set(all.map(m => m.student));
  /* 書きかえる中身。学期や入れる先を変えたら、「書きかえてよい」を付け直してもらう */
  const over = use.flatMap(m => m.cells.filter(x => x.before !== undefined).map(x => [m.student.id, cols[x.n].itemId, x.before, x.after]));
  return {
    cols, bad: [...new Set(bad)], use, out: all.filter(m => m.why), diff: ok.filter(m => m.nameDiff),
    rest: [...classes].flatMap(c => c.students).filter(s => !isAway(s) && !listed.has(s)),
    changes: use.reduce((a, m) => a + m.cells.length, 0), over: over.length, overKey: JSON.stringify(over)
  };
}
function viewScoreImport() {
  const st = scoreImport, s = data.settings, p = scorePlan();
  const here = data.items.filter(i => String(i.term) === period);
  const who = x => `${esc(classOf(x).name)} ${esc(noOf(x))} ${esc(x.name)}`;
  const rowName = r => esc([r.sid || r.no, r.name].filter(Boolean).join(' '));
  const colRows = st.cols.map((c, n) => {
    const x = p.cols.find(y => y.c === c);
    return `<tr><td>${esc(c.label)}</td><td><select data-act="scVp" data-n="${n}"><option value="">取り込まない</option>${s.viewpoints.map(v => `<option value="${v.id}"${v.id === c.vp ? ' selected' : ''}>${esc(v.name)}</option>`).join('')}</select></td>
<td>${c.fixed ? c.max : x ? `<input type="number" min="1" data-act="scMax" data-n="${n}" value="${c.max ?? ''}" placeholder="${x.item ? x.item.max : ''}">` : '—'}</td>
<td>${x ? `<select data-act="scTarget" data-n="${n}"><option value="new">新しい項目を作る: ${esc(x.name)}</option>${here.filter(i => i.vp === c.vp || i === x.item).map(i => `<option value="${i.id}"${i === x.item ? ' selected' : ''}>今ある項目: ${esc(i.name)}(/${i.max})</option>`).join('')}</select>` : '—'}</td></tr>`;
  }).join('');
  const absent = p.use.filter(m => m.absent), errors = p.use.filter(m => m.errors.length), aside = p.use.filter(m => m.row.state === '集計から外す');
  const cell = (m, n) => {
    const x = m.cells.find(y => y.n === n), now = p.cols[n].itemId ? m.student.scores[p.cols[n].itemId] : undefined;
    return x ? `<td class="num">${x.before === undefined ? '' : `<span class="tag">${esc(x.before)} から</span>`}<b>${esc(x.after)}</b></td>` : `<td class="num note">${now === undefined ? '—' : `${esc(now)}(そのまま)`}</td>`;
  };
  const ready = !p.bad.length && p.changes > 0;
  return `<section><h2>採点結果を ${esc(periodLabel(period))} に入れる</h2>
<p class="note">「${esc(st.file)}」を${st.table.saiten ? '電子採点システム君の採点表として' : ''}読みました。まだ何も入れていません。学期が違うときは、上の「期間」で変えてください。</p>
${st.table.saiten ? `<p><label>テスト名 <input data-act="scTest" value="${esc(st.test)}" size="20"></label></p>` : ''}
<div class="scroll"><table><tr><th>ファイルの列</th><th>観点</th><th>満点</th><th>入れる先</th></tr>${colRows}</table></div>
${p.bad.map(x => `<div class="alert bad">${esc(x)}</div>`).join('')}
${st.table.hasName ? '' : '<div class="alert">ファイルに氏名がないので、学籍番号だけで照らし合わせています。下の表で確かめてください。</div>'}
${p.out.length ? `<div class="alert bad"><b>点を入れない行 ${p.out.length}件</b><ul class="list">${p.out.map(m => `<li>${rowName(m.row)}: ${m.why}</li>`).join('')}</ul>${data.classes.some(c => c.students.some(x => x.sid)) ? '' : '名簿に学籍番号がありません。「1 名簿」で、学籍番号か学年の列がある名簿を読み込んでください。'}</div>` : ''}
${p.diff.length ? `<div class="alert bad"><b>番号は合うが氏名が違う生徒 ${p.diff.length}人</b>(字体の違いなど、同じ生徒のときだけ印を付けると入ります)<ul class="list">${p.diff.map(m => `<li><label><input type="checkbox" data-act="scName" data-n="${m.n}"${st.okNames[m.n] ? ' checked' : ''}> ファイル: ${rowName(m.row)} / 名簿: ${who(m.student)}</label></li>`).join('')}</ul></div>` : ''}
${errors.length ? `<div class="alert bad"><b>入れられない点</b><ul class="list">${errors.map(m => `<li>${who(m.student)}: ${esc(m.errors.join('、'))}</li>`).join('')}</ul></div>` : ''}
${absent.length ? `<div class="alert">欠席の生徒 ${absent.length}人: ${absent.map(m => who(m.student)).join('、')}<br><label><input type="checkbox" data-act="scAbsent"${st.exAbsent ? ' checked' : ''}> 空欄に「免」を入れる(付けなければ空欄のまま。あとで点を入れられます)</label></div>` : ''}
${p.rest.length ? `<div class="alert">ファイルにいない生徒 ${p.rest.length}人(点は変わりません): ${p.rest.map(who).join('、')}</div>` : ''}
${aside.length ? `<div class="alert">採点で「集計から外す」にした生徒にも点を入れます: ${aside.map(m => who(m.student)).join('、')}</div>` : ''}
${p.over ? `<div class="alert bad">すでに入っている ${p.over}か所が変わります。 <label><input type="checkbox" data-act="scOver"${st.over === p.overKey ? ' checked' : ''}> 書きかえてよい</label></div>` : ''}
<p><button class="primary" data-act="scRun"${ready ? '' : ' disabled'}>${p.use.filter(m => m.cells.length).length}人の点を取り込む</button> <button data-act="scCancel">やめる</button>${!p.bad.length && !p.changes ? ' <span class="note">新しく入る点がありません。</span>' : ''}</p>
${p.cols.length && p.use.length ? `<div class="scroll" style="max-height:45vh"><table><tr><th>組</th><th>番号</th><th>氏名</th>${p.cols.map(x => `<th>${esc(x.item ? x.item.name : x.name)}${x.max ? `(/${x.max})` : ''}</th>`).join('')}</tr>
${p.use.map(m => `<tr><td>${esc(classOf(m.student).name)}</td><td>${esc(noOf(m.student))}</td><td>${esc(m.student.name)}</td>${p.cols.map((_, n) => cell(m, n)).join('')}</tr>`).join('')}</table></div>` : ''}</section>`;
}
function runScores() {
  const p = scorePlan();
  if (p.bad.length || !p.changes) return false;
  if (p.over && scoreImport.over !== p.overKey) { toast('入力済みの点が変わります。「書きかえてよい」に印を付けるか、入れる先を確かめてください。'); return false; }
  for (const x of p.cols) {
    if (x.item) continue;
    x.itemId = uid('i');
    data.items.push({ id: x.itemId, name: x.name, vp: x.c.vp, max: x.max, weight: 1, term: Number(period) });
  }
  const done = p.use.filter(m => m.cells.length);
  for (const m of done) for (const c of m.cells) m.student.scores[p.cols[c.n].itemId] = c.after;
  if (!done.some(m => viewStudents().includes(m.student))) { classId = classOf(done[0].student).id; classId = gradeView().key || classId; }
  scoreImport = null; pasteLog = null; itemsOpen = false; changed();
  toast(`${done.length}人の点を取り込みました。`);
}

/* ---------- 要確認 ---------- */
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

/* ---------- データと控え ---------- */
const GUARDED = { impRun: '名簿の取り込み', stDel: '生徒の削除', classDel: 'クラスの削除', itemDel: '評価項目の削除', itemCopy: '項目を写す操作', scRun: '採点結果の取り込み', vpDel: '観点の削除', exRange: 'まとめて「免」にする操作', resetPoints: '基準点を自動に戻す操作', trialApply: '基準の変更', lsDel: '授業の日の削除', atRange: 'まとめて出欠を入れる操作', mgRun: 'ファイルをまとめる操作' };
const timeText = at => new Date(at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' });
/* 消した内容はこのタブの中だけに持つ。共用のPCで、閉じたあとに残さないため */
function eraseKeys(keys, msg, current) {
  const id = data.id, json = JSON.stringify(data), out = takeOut(keys);
  if (current) { startData(emptyData(), false); tab = 'roster'; }
  undo = { msg: `${msg}このタブを閉じるか、次の変更をすると、戻せなくなります。`, run: () => {
    try { for (const [k, v] of out) localStorage.setItem(k, v); } catch (e) { storageBroken = true; }
    if (current && !openBook(id)) startData(Object.assign(normalize(JSON.parse(json)), { id }), true);
    toast('元に戻しました。');
  } };
}
function viewData() {
  const books = listBooks(), snaps = kept ? snapKeys(data.id).map(readEntry).filter(Boolean) : [];
  const count = m => `<td class="num">${m.n}人</td><td class="num">${m.m}個</td>`;
  return `<section><h2>ふだんは「ファイルに保存」だけ</h2>
<p>入れた内容は、このブラウザに自動で残ります。区切りごとに、右上の「ファイルに保存」を押してください。</p>
${fold('about', 'くわしい説明', '自動保存・ファイル・控え・パスワードの違い', `<table class="form explain">
<tr><th>自動保存</th><td>変えるたびに、このブラウザに残ります。次に開くと続きから使えます。ブラウザの履歴やデータを消すと、控えも一緒に消えます。</td></tr>
<tr><th>ファイルに保存</th><td>パソコンや USB などに残します。別のPCでは「ファイルを開く」で読み込みます。同じファイルに上書きし、分けて残すときは「別名で保存」を使います。</td></tr>
<tr><th>控え</th><td>間違えたときに前の状態へ戻すためのものです。変更している間は約10分ごとに、大きな操作では直前に、自動で残ります。残るのは新しい20回分と、それより前は1日1回分(10日分)までです。容量が足りないときは、古い控えから消えます。</td></tr>
<tr><th>パスワード</th><td>「ファイルに保存」を初めて押したときに、付けるか付けないかを選びます。2回目からは同じ選び方で上書きします。変えるときや外すときは「別名で保存」を押してください。前に保存したファイルは、前のパスワードのまま残ります。ページを開き直したあとは、もう一度聞きます。守られるのは保存したファイルだけで、このブラウザに残る控え、CSV、印刷したものは守られません。ブラウザに「パスワードを保存しますか」と出たら、共用のPCでは保存しないでください。</td></tr>
<tr><th>データの切り替え</th><td>1つのデータに、1つの年度・学年・教科の全クラスが入ります。年度・学年・教科は、画面のいちばん上で直せます。下の「開く」で切り替えても、今のデータは一覧に残ります。</td></tr></table>`)}</section>
<section><h2>年度・学年ごとのデータ</h2>
${books.length ? `<div class="scroll"><table><tr><th>データ</th><th>生徒</th><th>得点</th><th>最後の変更</th><th>ファイル</th><th></th></tr>
${books.map(b => `<tr${b.id === data.id ? ' class="now"' : ''}><td><b>${esc(b.meta.title || '名前なし')}</b>${b.meta.sample ? ' <span class="tag">見本</span>' : ''}</td>${count(b.meta)}<td>${timeText(b.meta.at)}</td><td>${b.meta.unsaved ? '未保存の変更あり' : b.meta.fileName ? '保存済み' : '—'}</td><td class="acts">${b.id === data.id ? '開いています' : `<button data-act="bookOpen" data-id="${esc(b.id)}">開く</button>`} <button class="danger" data-act="bookDel" data-id="${esc(b.id)}">消す</button></td></tr>`).join('')}</table></div>` : '<p>まだデータがありません。</p>'}
<p><button data-act="bookNew">別の学年・教科のデータを作る(設定だけ写す)</button> <button data-act="newYear"${data.classes.length ? '' : ' disabled'}>新しい年度のデータを作る(設定と名簿だけ写す)</button></p></section>
${viewMerge()}
<section>${fold('snaps', '前の状態に戻す', snaps.length ? `控え ${snaps.length}回分。押すと選べます` : 'まだ控えがありません', `<p class="note">「${esc(titleParts(data).join(' ') || '今のデータ')}」の控えです。戻したあとでも、戻す前の状態にまた戻せます。</p>
${snaps.length ? `<div class="scroll" style="max-height:50vh"><table><tr><th>日時</th><th>控えの内容</th><th>生徒</th><th>得点</th><th></th></tr>
${snaps.map(s => `<tr><td>${timeText(s.meta.at)}</td><td>${esc(s.meta.label)}</td>${count(s.meta)}<td><button data-act="snapOpen" data-key="${esc(s.key)}">この状態に戻す</button></td></tr>`).join('')}</table></div>` : '<p>まだ控えがありません。</p>'}`)}</section>
<section><h2>このブラウザから消す</h2>
<p class="note">共用のPCでは、ファイルに保存してから下のボタンを押し、タブを閉じてください。</p>
<p><button class="danger" data-act="wipe">すべて消して最初から</button></p></section>`;
}

/* ---------- 見本データ ---------- */
function sampleData() {
  const d = emptyData();
  d.isSample = true; d.grade = '3年'; d.subject = '数学';
  d.items = [['i1', '中間テスト 知識', 'v1', 50], ['i2', '期末テスト 知識', 'v1', 50], ['i3', '中間テスト 思考', 'v2', 50], ['i4', '期末テスト 思考', 'v2', 50], ['i5', 'ノート', 'v3', 20], ['i6', 'レポート', 'v3', 20]]
    .map(([id, name, vp, max]) => ({ id, name, vp, max, weight: 1 }));
  d.items.forEach(i => { i.term = 1; });
  d.items.push(...d.items.map(i => ({ ...i, id: i.id + 'b', term: 2, name: i.name.replace('中間テスト', '2学期中間').replace('期末テスト', '2学期期末') })));
  /* 1組の8人の学籍番号と氏名は、電子採点システム君の練習用の生徒と同じ。その採点結果を見本に取り込んで試せる */
  const names = [
    ['青木 さくら', '石井 はると', '上田 ゆい', '江口 そうた', '大野 みお', '加藤 れん', '木村 あおい', '小林 ひなた', '月岡 そら', '花森 みなと', '星野原 かえで', '若葉 りく'],
    ['青空 みなと', '泉 ひなた', '海原 かえで', '楓 りく', '霧島 こはる', '木立 そら', '汐見 みなと', '白波 ひなた', '月岡 かえで', '花森 りく', '星野原 こはる', '若葉 そら']];
  /* 生徒ごとの、観点別のだいたいの得点率。評定が5から1まで出るようにする */
  const levels = [[92, 88, 94], [88, 86, 70], [66, 62, 74], [72, 58, 88], [58, 42, 66], [44, 38, 62], [86, 72, 90], [95, 90, 88], [70, 64, 76], [36, 30, 42], [62, 68, 56], [74, 90, 86]];
  names.forEach((list, ci) => {
    const students = list.map((name, i) => {
      const st = newStudent(String(i + 1), name);
      st.sid = makeSid('3', `${ci + 1}組`, st.no);
      d.items.forEach((it, j) => { st.scores[it.id] = Math.round(it.max * (levels[(i + ci * 5) % 12][Math.floor(j % 6 / 2)] + (i * 7 + j * 5 + ci * 3) % 9 - 4) / 100); });
      return st;
    });
    d.classes.push({ id: uid('c'), name: `${ci + 1}組`, students });
  });
  const s = d.classes[0].students;
  s[2].periods[1] = { hold: true, override: {}, reason: '', checked: '' }; s[2].memo = '長欠(見本)'; s[2].scores = {};
  s[4].skip = true; s[4].memo = '校務には入力しない(見本)';
  s[6].flag = true; s[6].memo = '出席の状況を確認(見本)';
  s[8].scores.i1 = '免'; s[8].scores.i2 = '免';
  delete s[10].scores.i6;
  d.classes[0].lessons = ['04-14', '04-21', '04-28', '05-12', '05-19', '05-26'].map((x, i) => ({ id: `l${i + 1}`, date: `${d.year}-${x}`, koma: 0, term: 1 }));
  s[2].attend = { l2: '欠', l3: '欠', l4: '欠', l5: '欠', l6: '欠' }; s[3].attend = { l4: '停' }; s[6].attend = { l2: '欠', l5: '欠' }; s[8].attend = { l3: '公' };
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
  rateCut: el => { data.settings.rateCuts[data.settings.scale][el.dataset.i] = numberOr(el.value, null); data.settings.cutsOk = true; },
  pointCut: el => {
    const s = data.settings, byVp = s.pointCuts[period] || (s.pointCuts[period] = {});
    const p = byVp[el.dataset.vp] || (byVp[el.dataset.vp] = {});
    (p[s.scale] || (p[s.scale] = Array(GRADES[s.scale].length - 1).fill(null)))[el.dataset.i] = numberOr(el.value, null);
    s.cutsOk = true;
  },
  gradePoint: el => { data.settings.gradePoints[data.settings.scale][el.dataset.g] = numberOr(el.value, 0); data.settings.cutsOk = true; },
  hCut: el => { const h = data.settings.hyotei[data.settings.scale]; h.cuts[el.dataset.i] = numberOr(el.value, null); h.count = data.settings.viewpoints.length; data.settings.cutsOk = true; },
  near: el => { data.settings.near = Math.max(0, numberOr(el.value, 1)); },
  low: el => { data.settings.low = Math.max(0, numberOr(el.value, 50)); },
  terms: el => {
    if (el.value === '2' && data.items.some(i => i.term === 3)) { toast('3学期の評価項目があります。先に学期を変えるか削除してください。'); return 'view'; }
    if (el.value === '2' && data.classes.some(c => lessonsOf(c, [3]).length)) { toast('3学期の授業の日があります。先に「出欠」で学期を変えるか削除してください。'); return 'view'; }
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
    /* 満点を直して入るようになった点は、打ち直さなくても入れる */
    for (const b of badCells()) if (b.item === it.id && !setScore(findStudent(b.id), b.item, b.text)) dropBad(b.id, b.item);
  },
  itemWeight: el => { itemById(el.dataset.id).weight = Math.max(0, numberOr(el.value, 1)); },
  impHeader: el => { importState.headerRow = Number(el.value); guessColumns(importState); return 'view'; },
  impNo: el => { importState.no = Number(el.value); return 'view'; },
  impName: el => { importState.name = Number(el.value); return 'view'; },
  impName2: el => { importState.name2 = Number(el.value); return 'view'; },
  impClass: el => { importState.klass = Number(el.value); return 'view'; },
  impGradeCol: el => { importState.grade = Number(el.value); return 'view'; },
  impSupport: el => { importState.support[el.dataset.n] = el.value; return 'view'; },
  exchange: el => {
    const s = findStudent(el.dataset.id); setExchange(s, el.value);
    toast(s.off ? `${s.name}: 授業を受けていない生徒として、成績の対象から外しました。` : s.kr ? `${s.name}: ${classOf(s).name} に交流で入れました。` : `${s.name}: ${classOf(s).name} に戻しました。`);
  },
  special: el => { cls().special = el.checked; },
  guestAt: el => { const s = findStudent(el.dataset.id); if (el.value) s.after = el.value; else delete s.after; },
  impSubject: el => { importState.subject = el.value; return 'view'; },
  impPick: el => { importState.pick = el.value; return 'view'; },
  impSid: el => { importState.sid = Number(el.value); return 'view'; },
  impGrade: el => { importState.gradeInput = el.value.normalize('NFKC').trim(); return 'view'; },
  impClassName: el => { importState.className = el.value; return 'view'; },
  scVp: el => { Object.assign(scoreImport.cols[el.dataset.n], { vp: el.value, target: '' }); return 'view'; },
  scTarget: el => { scoreImport.cols[el.dataset.n].target = el.value; return 'view'; },
  scMax: el => { const v = numberOr(el.value, 0); scoreImport.cols[el.dataset.n].max = v > 0 ? v : null; return 'view'; },
  scTest: el => { scoreImport.test = el.value; return 'view'; },
  scName: el => { scoreImport.okNames[el.dataset.n] = el.checked; return 'view'; },
  scAbsent: el => { scoreImport.exAbsent = el.checked; return 'view'; },
  scOver: el => { scoreImport.over = el.checked ? scorePlan().overKey : ''; return 'view'; },
  copyCol: el => { (copyCols || (copyCols = {}))[el.dataset.key] = el.checked; return 'view'; },
  csvNotes: el => { csvNotes = el.checked; return 'view'; },
  ...attendChanges,
  ...reportChanges,
  ...mergeChanges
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
  cutsOk: () => { data.settings.cutsOk = true; changed(); },
  rosterPick: () => { $('#rosterFile').click(); return false; },
  fileOpen: () => { $('#btnOpen').click(); return false; },
  badDrop: el => { dropBad(el.dataset.id, el.dataset.item); },
  pasteRead: () => startImport($('#paste').value),
  impRun: () => runImport(),
  impCancel: () => { importState = null; },
  sample: () => {
    /* 実際のデータを開いているときは、別のデータとして見本を開く */
    const next = sampleData(), old = data.isSample ? { id: data.id } : listBooks().find(b => b.meta.sample);
    if (old) next.id = old.id;
    startData(next, true); unsaved = false; writeBook();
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
      if (moveTo) {
        s.home = s.home || from.name;
        if (s.home === to.name) delete s.home;
        /* 特別支援学級からほかの学級へ移したら、交流の生徒として扱う */
        s.kr = !!s.home && !isSupport(to) && (s.kr || isSupport(from)); delete s.after;
        if (!isSupport(to)) s.off = false;
        if (!from.students.length && !from.lessons) data.classes = data.classes.filter(c => c !== from);
        if (!isAll()) classId = to.id;
      }
      place(to.students, s);
    }
    editId = null; changed();
  },
  stDel: el => {
    const s = findStudent(el.dataset.id), c = classOf(s);
    if (!confirm(`${c.name} ${s.no} ${s.name} を名簿から消しますか?得点・出欠・設定も消えます(直後の「元に戻す」か「データと控え」で戻せます)。転出した生徒は「転出」を使うと残せます。`)) return false;
    c.students = c.students.filter(x => x !== s); changed();
  },
  stAdd: () => {
    const v = studentInput('add');
    if (!v) return false;
    const c = classNamed(v.cname);
    place(c.students, Object.assign(newStudent(v.no, v.name), { sid: v.sid }));
    if (!isAll()) classId = c.id;
    changed(); toast(`${c.name} ${v.no} ${v.name} を足しました。`);
  },
  rosterSave: () => download(fileLabel('名簿', today()) + '.csv', buildRosterCsv(), 'text/csv'),
  template: () => download('名簿のひな形.xlsx', rosterTemplate(), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
  classRename: () => {
    const name = prompt('クラス名', cls().name);
    if (name && name.trim()) { if (data.classes.some(c => c !== cls() && c.name === name.trim())) return toast('同じ名前のクラスがあります。'); cls().name = name.trim(); sortClasses(); changed(); }
  },
  classDel: () => {
    const guests = cls().students.filter(s => s.kr).length;
    if (!confirm(`「${cls().name}」の名簿・得点・出欠を削除しますか?${guests ? `交流の生徒${guests}人の分も消えます。` : ''}(直後の「元に戻す」か「データと控え」で戻せます)`)) return;
    data.classes = data.classes.filter(c => c !== cls()); classId = null; changed();
  },
  undo: () => { const u = undo; undo = null; u.run(); },
  undoClose: () => { undo = null; },
  bookOpen: el => { if (openBook(el.dataset.id)) toast(`「${titleParts(data).join(' ') || '名前なし'}」を開きました。`); },
  bookNew: () => {
    const d = emptyData();
    if (!data.isSample) { d.settings = JSON.parse(JSON.stringify(data.settings)); d.settings.pointCuts = {}; d.year = data.year || d.year; d.subject = data.subject; }
    startData(d, true); tab = 'roster';
    toast('新しいデータを作りました。上の「学年」を選び、名簿を読み込んでください。');
  },
  newYear: () => {
    if (!confirm('設定と名簿だけを写した、新しい年度のデータを作ります。「転出」の生徒は写しません。今のデータは「データと控え」の一覧に残ります。')) return;
    const d = JSON.parse(JSON.stringify(data));
    d.id = uid('d'); d.year = data.year ? String(Number(data.year) + 1) : schoolYear(new Date()); d.grade = ''; d.isSample = false;
    d.items = []; d.settings.pointCuts = {};
    for (const c of d.classes) delete c.lessons;
    for (const c of d.classes) c.students = c.students.filter(s => !s.moved).map(s => Object.assign(newStudent(s.no, s.name), { sid: s.sid, skip: s.skip, off: s.off, kr: s.kr }, s.home ? { home: s.home } : {}));
    startData(d, true); tab = 'roster';
    toast('新しい年度のデータを作りました。上の「年度」と「学年」を確かめてください。');
  },
  bookDel: el => {
    const id = el.dataset.id, book = readEntry(BOOK + id);
    if (!confirm(`「${(book && book.meta.title) || '名前なし'}」を、控えも含めてこのブラウザから消しますか?保存したファイルは残ります。`)) return;
    eraseKeys([BOOK + id, ...snapKeys(id)], 'データを消しました。', id === data.id);
  },
  wipe: () => {
    if (!confirm('このブラウザにある、すべての年度・学年のデータと控えを消しますか?保存したファイルは残ります。')) return;
    eraseKeys([...storeKeys(BOOK), ...storeKeys(SNAP), LAST, LEGACY], 'すべて消しました。', true);
    locks.clear(); knownPass.clear();
  },
  snapOpen: el => { const s = readEntry(el.dataset.key); if (s) restore(s.json); },
  itemMove: el => {
    /* 画面で隣り合う項目と入れ替える */
    const shown = shownItems(), it = itemById(el.dataset.id), other = shown[shown.indexOf(it) + Number(el.dataset.d)];
    if (!other) return;
    const a = data.items.indexOf(it), b = data.items.indexOf(other);
    data.items[a] = other; data.items[b] = it; changed();
  },
  itemCopy: el => {
    const labels = Object.fromEntries(periodList(data.settings).map(p => [p.key, p.label]));
    const list = copyItems(data.items, Number(el.dataset.t), Number(period), labels, () => uid('i'));
    if (!list.length) return toast('同じ項目がもうあります。');
    data.items.push(...list); changed(); toast(`${list.length}項目を写しました。`);
  },
  testAdd: () => {
    const name = $('#testName').value.trim(), vps = data.settings.viewpoints;
    const list = vps.map(v => ({ id: uid('i'), name: `${name} ${vpShort(vps, v.id)}`, vp: v.id, max: numberOr($(`#testMax-${v.id}`).value, 0), weight: 1, term: Number(period) })).filter(i => i.max > 0);
    if (list.length === 1) list[0].name = name; /* 提出物など、観点1つだけのもの */
    if (!name) { toast('名前を入れてください。'); $('#testName').focus(); return false; }
    if (!list.length) { toast('満点を1つ以上入れてください。'); $(`#testMax-${vps[0].id}`).focus(); return false; }
    if (list.some(n => shownItems().some(i => i.vp === n.vp && i.name === n.name))) { toast('同じ名前のものがもうあります。名前を変えてください。'); return false; }
    data.items.push(...list); changed();
    setTimeout(() => { const e = $('#testName'); if (e) e.focus(); }, 0);
  },
  scPick: () => { $('#scoreFile').click(); return false; },
  scRun: () => runScores(),
  scCancel: () => { scoreImport = null; },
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
  copyAll: el => { const c = data.classes.find(x => x.id === el.dataset.class); copyRows(transferOrder(c.students).list.filter(s => !isOut(s)), classAfter(c)); },
  copyBlock: el => { const b = transferBlocks(transferOrder(data.classes.find(c => c.id === el.dataset.class).students).list)[el.dataset.i]; copyRows(b.list); },
  copyGuest: el => copyRows([findStudent(el.dataset.id)]),
  csv: () => download(fileLabel(periodLabel(period)) + '.csv', buildCsv(csvNotes), 'text/csv'),
  csvAll: () => download(fileLabel('評定一覧') + '.csv', buildRatingsCsv(), 'text/csv'),
  ...nowClicks,
  ...attendClicks,
  ...reportClicks,
  ...mergeClicks
};

document.addEventListener('toggle', e => { if (e.target.id === 'items') itemsOpen = e.target.open; }, true);
document.addEventListener('click', e => {
  const head = e.target.closest('summary'), box = head && head.parentElement;
  if (box && box.dataset.fold) folds[box.dataset.fold] = !box.open; /* 開け閉めはこのあとに起きる */
  const t = e.target.closest('button');
  if (!t) return;
  if (copied && !/^copy/.test(t.dataset.act)) { copied = null; showNow(); }
  if (t.dataset.tab) { goTab(t.dataset.tab); render(); return; }
  const fn = clickActions[t.dataset.act];
  if (!fn) return;
  const label = GUARDED[t.dataset.act];
  if ((label ? guard(label, () => fn(t)) : fn(t)) === false) return;
  if (!/^(copy|csv|print)/.test(t.dataset.act) && t.dataset.act !== 'pasteRead' && t.dataset.act !== 'impRun') render();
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
  setTimeout(() => {
    if (!pressed) return f();
    const before = waiting;
    waiting = before ? () => { before(); f(); } : f;
  }, 0);
}
/* 画面の上の帯と、固定した見出しと氏名の下に、点のマスが隠れないようにする */
function padGrid() {
  const grid = $('#grid'), head = grid.tHead;
  grid.parentElement.style.scrollPadding = `${head.offsetHeight}px 0 0 ${head.querySelector('.who').offsetWidth}px`;
  document.documentElement.style.scrollPaddingTop = `${$('header').offsetHeight}px`;
}
/* 点を入れ始めたら評価項目の欄をたたみ、表を広く見せる */
document.addEventListener('focusin', e => {
  if (!e.target.classList.contains('score') || !itemsOpen) return;
  whenReleased(() => {
    const box = $('#items'), el = document.activeElement;
    if (!box || !('auto' in box.dataset) || !el.classList.contains('score')) return;
    itemsOpen = false; box.open = false;
    padGrid(); el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
});

document.addEventListener('change', e => {
  const el = e.target;
  copied = null;
  if (el.classList.contains('score')) {
    /* Tab やクリックで離れたときも、打ち間違えたマスに戻す(ボタンなどを押したときは、そのまま) */
    if (!typeScore(el)) whenReleased(() => {
      const a = document.activeElement;
      if (el.isConnected && a !== el && (a === document.body || a.classList.contains('score'))) { el.focus(); el.select(); }
    });
    return;
  }
  if (el.id === 'subject') { data.subject = el.value; changed(); whenReleased(render); return; }
  if (el.id === 'year') {
    const y = el.value.trim();
    if (y && !/^\d{4}$/.test(y)) { toast('年度は西暦4けたで入れてください(例: 2026)。'); render(); return; }
    data.year = y; changed(); render(); return;
  }
  if (el.id === 'grade') { if (isAll()) classId = 'all'; data.grade = el.value; changed(); render(); return; }
  if (el.id === 'classSel') { classId = el.value; autosave(); render(); return; }
  if (el.id === 'periodSel') { period = el.value; autosave(); render(); return; }
  if (el.id === 'rosterFile' && el.files[0]) { readRosterFile(el.files[0]).finally(() => { el.value = ''; }); return; }
  if (el.id === 'scoreFile' && el.files[0]) {
    const f = el.files[0];
    readTableFile(f, rows => startScores(rows, f.name), badFile(() => { scoreImport = null; }), 'Excel で開いて得点の表に貼').finally(() => { el.value = ''; });
    return;
  }
  if (el.id === 'mergeFiles' && el.files.length) { readMergeFiles([...el.files]).finally(() => { el.value = ''; }); return; }
  if (el.id === 'fileOpen' && el.files[0]) {
    openData(el.files[0], null).finally(() => { el.value = ''; });
    return;
  }
  const fn = changeActions[el.dataset.act];
  if (!fn) return;
  if (/^imp/.test(el.dataset.act) && $('[data-fold=cols]')) folds.cols = $('[data-fold=cols]').open;
  if (fn(el) !== 'view') changed();
  /* Tab キーで次の欄へ移れるように、描き直しは後で行い、位置を戻す */
  whenReleased(() => {
    const a = document.activeElement, key = a && a.dataset && a.dataset.act;
    const score = a && a.classList.contains('score') ? `input.score[data-id="${a.dataset.id}"][data-item="${a.dataset.item}"]` : '';
    const same = key ? [...document.querySelectorAll(`[data-act="${key}"]`)].indexOf(a) : -1;
    render();
    if (same >= 0) { const n = document.querySelectorAll(`[data-act="${key}"]`)[same]; if (n) n.focus(); }
    if (score && $(score)) $(score).focus();
  });
});

document.addEventListener('keydown', e => {
  const el = e.target;
  if (el.classList.contains('att')) return attendKey(e);
  if (e.isComposing) return;
  if (e.key === 'Enter' && /^test(Name|Max-)/.test(el.id)) { e.preventDefault(); $('[data-act=testAdd]').click(); return; }
  if (!el.classList.contains('score')) return;
  const wrong = badOf({ id: el.dataset.id }, el.dataset.item);
  if (e.key === 'Escape') { dropBad(el.dataset.id, el.dataset.item); refreshRow(findStudent(el.dataset.id)); refreshNotes(); el.select(); return; }
  if (wrong && e.key.startsWith('Arrow')) return; // 打ち間違えたマスの中では、字を直すために使う
  const enter = e.key === 'Enter';
  /* Alt+← は「前のページへ戻る」なので、ほかのキーと一緒に押した矢印はブラウザに任せる */
  if (!enter && (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey)) return;
  const move = { Enter: [e.shiftKey ? -1 : 1, 0], ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1] }[e.key];
  if (!move) return;
  e.preventDefault();
  const r = Number(el.dataset.r), c = Number(el.dataset.c);
  const cellIn = (row, col) => $(`input.score[data-r="${row}"][data-c="${col}"]`);
  let next = cellIn(r + move[0], c + move[1]);
  /* Enter は、下の端から次の列のいちばん上へ続ける(Shift+Enter は逆向き)。矢印は表の端で止まる */
  if (!next && enter) next = move[0] > 0 ? cellIn(0, c + 1) : cellIn(document.querySelectorAll('#grid tr[data-row]').length - 1, c - 1);
  padGrid();
  el.blur(); // 入れた点をここで確定する
  const to = badOf({ id: el.dataset.id }, el.dataset.item) || !next ? el : next;
  to.focus(); to.select();
});

document.addEventListener('paste', e => {
  const el = e.target;
  if (!el.classList.contains('score')) return;
  const text = e.clipboardData.getData('text');
  if (!/[\t\n]/.test(text)) return;
  e.preventDefault();
  const lines = text.replace(/\r/g, '').replace(/\n$/, '').split('\n').map(l => l.split('\t'));
  const errors = [], changes = [];
  /* 「欠」を「免」と読むかは、先生に聞いてから決める */
  const absent = lines.flat().filter(v => /^欠席?$/.test(v.trim())).length;
  const asExempt = absent > 0 && confirm(`「欠」が${absent}か所あります。「免」(満点からも外す)として入れますか?\n\nOK: 「免」を入れる\nキャンセル: 「欠」の所には何も入れない`);
  let outside = 0, overwrite = 0;
  lines.forEach((line, dr) => line.forEach((value, dc) => {
    const cell = document.querySelector(`input.score[data-r="${Number(el.dataset.r) + dr}"][data-c="${Number(el.dataset.c) + dc}"]`);
    if (!cell) { if (value.trim()) outside++; return; }
    const st = findStudent(cell.dataset.id), item = cell.dataset.item;
    const before = st.scores[item];
    const trial = { scores: { ...st.scores } };
    const err = setScore(trial, item, asExempt && /^欠席?$/.test(value.trim()) ? '免' : value);
    if (err) { errors.push(`${fullName(st)}・${data.items.find(i => i.id === item).name}: ${err}`); return; }
    const after = trial.scores[item];
    if (after === before) return;
    if (before !== undefined) overwrite++;
    changes.push({ id: st.id, item, before, after });
  }));
  if (outside) errors.push(`表からはみ出した値が${outside}個あります`);
  if ((overwrite || errors.length) && !confirm(`${overwrite ? `入力済みの${overwrite}か所を書き換えます。` : ''}${errors.length ? `入れられない値が${errors.length}件あります。列や行がずれていないか確かめてください。\n\n${errors.slice(0, 5).map(x => '・' + x).join('\n')}${errors.length > 5 ? `\n・ほか${errors.length - 5}件` : ''}\n` : ''}\n貼り付けますか?`)) return;
  /* 戻すのは表の上の「貼り付けを元に戻す」。控えだけ残す */
  guard('得点の貼り付け', () => {
    for (const c of changes) putScore(findStudent(c.id), c.item, c.after);
    if (changes.length) changed();
  }, false);
  pasteLog = { changes, errors };
  render();
});
function putScore(st, item, value) {
  if (value === undefined) delete st.scores[item]; else st.scores[item] = value;
}

/* Edge と Chrome では同じファイルに上書きする。使えないブラウザではダウンロードになる */
/* 保存は専用の .seiseki(中身は JSON。パスワードつきは lock.js の形)。ver 0.14 までの .json も開ける。種類を application/json にすると、保存の候補に .json が混ざる */
const FILE_EXT = '.seiseki', FILE_MIME = 'application/x-seiseki';
const SAVE_TYPES = [{ description: '成績データ', accept: { [FILE_MIME]: [FILE_EXT] } }];
const OPEN_TYPES = [{ description: '成績データ', accept: { [FILE_MIME]: [FILE_EXT], 'application/json': ['.json'] } }];
const baseName = name => name.replace(/\.(json|seiseki)$/i, '');
const fileLabel = (...rest) => [...(titleParts(data).length ? titleParts(data) : ['成績']), ...rest].join('_').replace(/[\\/:*?"<>|]/g, '_');
const suggestedName = () => fileLabel(today()) + FILE_EXT;
async function saveFile(asNew) {
  const blank = [['year', '年度'], ['grade', '学年'], ['subject', '教科']].filter(([k]) => !data[k].trim());
  if (blank.length && !confirm(`${blank.map(x => x[1]).join('・')}が空欄です。ファイル名に入らないので、他のデータと取り違えるかもしれません。このまま保存しますか?`)) return $('#' + blank[0][0]).focus();
  const id = data.id, old = handles.get(id);
  let pass = locks.get(id);
  if (pass === undefined || asNew) {
    if (!canLock()) { if (!confirm('このブラウザでは、ファイルにパスワードを付けられません。パスワードなしで保存しますか?')) return; pass = ''; }
    else pass = await askNewPass(pass);
    if (pass === null) return;
    if (data.id !== id) return toast('別のデータに変わったので、保存しませんでした。もう一度押してください。');
  }
  const json = JSON.stringify(data);
  let name = '', text = json;
  /* 暗号化できなかったときに、パスワードなしのまま書き出さない */
  if (pass) try { text = await lockText(json, pass); } catch (e) { return toast('パスワードを付けられなかったので、保存しませんでした。'); }
  if (window.showSaveFilePicker) {
    try {
      const handle = !asNew && old ? old : await window.showSaveFilePicker({ suggestedName: fileName ? baseName(fileName) + FILE_EXT : suggestedName(), types: SAVE_TYPES });
      const w = await handle.createWritable();
      await w.write(text); await w.close();
      handles.set(id, handle); name = handle.name;
    } catch (e) {
      if (e.name === 'AbortError') return;
      handles.delete(id);
    }
  }
  if (!name) { name = suggestedName(); download(name, text, FILE_MIME); }
  locks.set(id, pass); if (pass) knownPass.add(pass);
  if (data.id === id) { fileName = name; unsaved = json !== JSON.stringify(data); autosave(); }
  toast(`「${name}」に${pass ? 'パスワードを付けて' : 'パスワードなしで'}保存しました。`);
}
async function openData(file, handle) {
  try {
    const got = await readSaved(file);
    if (!got) return;
    if (unsaved && storageBroken && !confirm('ファイルに保存していない変更は失われます。開きますか?')) return;
    if (!adopt(got.next, file.name, handle, true, 'ファイルを開く操作')) return;
    if (got.pass) locks.set(data.id, got.pass); else locks.delete(data.id);
    render(); toast('ファイルを開きました。');
  } catch (err) { toast('開けませんでした: ' + err.message); }
}
$('#btnSave').addEventListener('click', () => saveFile(false));
$('#btnSaveAs').addEventListener('click', () => saveFile(true));
$('#btnOpen').addEventListener('click', async () => {
  if (!window.showOpenFilePicker) return $('#fileOpen').click();
  try {
    const [handle] = await window.showOpenFilePicker({ types: OPEN_TYPES });
    await openData(await handle.getFile(), handle);
  } catch (e) { if (e.name !== 'AbortError') $('#fileOpen').click(); }
});
window.addEventListener('beforeunload', e => { if (unsaved && storageBroken) e.preventDefault(); });

try {
  const last = sessionStorage.getItem(LAST) || localStorage.getItem(LAST);
  if (!openBook(last)) { const b = listBooks()[0]; if (b) openBook(b.id); }
  /* ver 0.8 までの控え(1件だけ)を、新しい形に移す。移せたことを確かめてから元を消す */
  const old = JSON.parse(localStorage.getItem(LEGACY) || 'null');
  if (old) {
    adopt(normalize(old.data), String(old.fileName || ''), null, !old.unsaved, '前の版の控えを読み込む操作');
    classId = old.classId; period = String(old.period || '1'); autosave();
    if (!storageBroken && readEntry(BOOK + data.id)) localStorage.removeItem(LEGACY);
  }
} catch (e) { toast('控えを読めませんでした。保存したファイルを開いてください。'); }
tab = data.classes.length ? 'scores' : 'roster';
render();
