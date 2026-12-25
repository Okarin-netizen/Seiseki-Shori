/* ブラウザの控えと画面のデータをつなぐ: 自動保存、「元に戻す」、データの切り替え、ほかのタブとのやり取り */
const AUTO_SNAP_MS = 10 * 60 * 1000;
const tabId = uid('t') + Math.random().toString(36).slice(2);
const handles = new Map(); /* データごとの、上書き保存する先 */
const twins = new Set(); /* 同じデータを開いている、ほかのタブ */
let kept = false; /* 今のデータがブラウザの控えに入っているか */
let stamp = ''; /* このタブが最後に読み書きした控えの印 */
let lastSnapAt = 0;
let loads = 0;
let undo = null;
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
