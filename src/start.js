/* 開いたときの処理。前に開いていたデータを出し、前の版の控えを引き継ぐ */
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
} catch (e) { failed = '控えを読めませんでした。保存したファイルを開いてください。'; }
tab = data.classes.length ? 'scores' : 'roster';
render();
