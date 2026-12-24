/* ブラウザの中の控え(localStorage)。1つのデータは「年度・学年・教科」の1組分。
   book = 今の内容、snap = 時刻つきの前の状態。値は1行目が見出し(JSON)、2行目が中身(JSON) */
const LEGACY = 'seiseki-trial-v1';
const BOOK = 'seiseki-book:', SNAP = 'seiseki-snap:', LAST = 'seiseki-last', CALL = 'seiseki-call';
/* localStorage は約500万文字まで。同じ場所を使う他のページの分も空けておく */
const SNAP_BUDGET = 2500000;

const storeKeys = prefix => { try { return Object.keys(localStorage).filter(k => k.startsWith(prefix)); } catch (e) { return []; } };
function readEntry(key) {
  try {
    const text = localStorage.getItem(key), cut = text.indexOf('\n');
    return { key, meta: JSON.parse(text.slice(0, cut)), json: text.slice(cut + 1) };
  } catch (e) { return null; }
}
const listBooks = () => storeKeys(BOOK).map(readEntry).filter(Boolean)
  .map(b => ({ ...b, id: b.key.slice(BOOK.length) })).sort((a, b) => b.meta.at - a.meta.at);
const snapTime = key => Number(key.slice(key.lastIndexOf(':') + 1));
const snapKeys = id => storeKeys(`${SNAP}${id}:`).sort((a, b) => snapTime(b) - snapTime(a));

/* いちばん多く控えを持つデータの、いちばん古い控えを消す */
function dropOldestSnap() {
  const groups = {};
  for (const k of storeKeys(SNAP)) { const id = k.slice(0, k.lastIndexOf(':')); (groups[id] || (groups[id] = [])).push(k); }
  const most = Object.values(groups).sort((a, b) => b.length - a.length)[0];
  if (!most) return false;
  localStorage.removeItem(most.sort((a, b) => snapTime(a) - snapTime(b))[0]);
  return true;
}
/* 入りきらないときは古い控えから消して入れる。それでも入らなければ例外 */
function putEntry(key, meta, json) {
  const text = JSON.stringify(meta) + '\n' + json;
  for (;;) {
    try { localStorage.setItem(key, text); return; }
    catch (e) { if (!dropOldestSnap()) throw e; }
  }
}
function addSnap(id, meta, json) {
  try {
    const newest = snapKeys(id)[0], last = newest && readEntry(newest);
    if (last && last.json === json) {
      if (meta.auto) return;
      localStorage.removeItem(newest);
    }
    let at = meta.at;
    while (localStorage.getItem(`${SNAP}${id}:${at}`) !== null) at++;
    putEntry(`${SNAP}${id}:${at}`, { ...meta, at }, json);
    const keep = new Set(thinSnaps(snapKeys(id).map(snapTime)));
    for (const k of snapKeys(id)) if (!keep.has(snapTime(k))) localStorage.removeItem(k);
    let total = storeKeys(SNAP).reduce((a, k) => a + localStorage.getItem(k).length, 0);
    while (total > SNAP_BUDGET && dropOldestSnap()) total = storeKeys(SNAP).reduce((a, k) => a + localStorage.getItem(k).length, 0);
  } catch (e) { /* 控えが使えない環境。直後の「元に戻す」はメモリから戻せる */ }
}
/* 消した内容を返す。直後の「元に戻す」で使う */
function takeOut(keys) {
  const out = [];
  try { for (const k of keys) { const v = localStorage.getItem(k); if (v !== null) { out.push([k, v]); localStorage.removeItem(k); } } } catch (e) { /* 控えが使えない環境 */ }
  return out;
}
