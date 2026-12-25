/* 保存ファイルの書き出しと読み込み */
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
