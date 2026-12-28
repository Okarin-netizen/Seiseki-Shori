/* 「データと控え」の画面 */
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
<tr><th>データの切り替え</th><td>1つのデータに、1つの年度・学年・教科の全クラスが入ります。年度・学年・教科は、画面のいちばん上の「直す」で変えられます。下の「開く」で切り替えても、今のデータは一覧に残ります。</td></tr></table>`)}</section>
<section><h2>年度・学年ごとのデータ</h2>
${books.length ? `<div class="scroll"><table><tr><th>データ</th><th class="num">生徒</th><th class="num">得点</th><th>最後の変更</th><th>ファイル</th><th></th></tr>
${books.map(b => `<tr${b.id === data.id ? ' class="now"' : ''}><td><b>${esc(b.meta.title || '名前なし')}</b>${b.meta.sample ? ' <span class="tag hold">見本</span>' : ''}</td>${count(b.meta)}<td>${timeText(b.meta.at)}</td><td>${b.meta.unsaved ? '未保存の変更あり' : b.meta.fileName ? '保存済み' : '—'}</td><td class="acts">${b.id === data.id ? '開いています' : `<button data-act="bookOpen" data-id="${esc(b.id)}">開く</button>`} <button class="danger" data-act="bookDel" data-id="${esc(b.id)}">消す</button></td></tr>`).join('')}</table></div>` : '<p>まだデータがありません。</p>'}
<p><button data-act="bookNew">別の学年・教科のデータを作る(設定だけ写す)</button> <button data-act="newYear"${data.classes.length ? '' : ' disabled'}>新しい年度のデータを作る(設定と名簿だけ写す)</button></p></section>
${viewMerge()}
<section>${fold('snaps', '前の状態に戻す', snaps.length ? `控え ${snaps.length}回分。押すと選べます` : 'まだ控えがありません', `<p class="note">「${esc(dataTitle() || '今のデータ')}」の控えです。戻したあとでも、戻す前の状態にまた戻せます。</p>
${snaps.length ? `<div class="scroll" style="max-height:50vh"><table><tr><th>日時</th><th>控えの内容</th><th class="num">生徒</th><th class="num">得点</th><th></th></tr>
${snaps.map(s => `<tr><td>${timeText(s.meta.at)}</td><td>${esc(s.meta.label)}</td>${count(s.meta)}<td><button data-act="snapOpen" data-key="${esc(s.key)}">この状態に戻す</button></td></tr>`).join('')}</table></div>` : '<p>まだ控えがありません。</p>'}`)}</section>
<section><h2>このブラウザから消す</h2>
<p class="note">共用のPCでは、ファイルに保存してから下のボタンを押し、タブを閉じてください。</p>
<p><button class="danger" data-act="wipe">すべて消して最初から</button></p></section>`;
}

/* ---------- 操作 ---------- */
const dataClicks = {
  undo: () => { const u = undo; undo = null; u.run(); },
  undoClose: () => { undo = null; },
  bookOpen: el => { if (openBook(el.dataset.id)) toast(`「${dataTitle() || '名前なし'}」を開きました。`); },
  bookNew: () => {
    const d = emptyData();
    if (!data.isSample) { d.settings = deepCopy(data.settings); d.settings.pointCuts = {}; d.year = data.year || d.year; d.subject = data.subject; }
    startData(d, true); tab = 'roster'; openTitle('grade');
    toast('新しいデータを作りました。上の「学年」を選び、名簿を読み込んでください。');
  },
  newYear: () => {
    if (!confirm('設定と名簿だけを写した、新しい年度のデータを作ります。「転出」の生徒は写しません。今のデータは「データと控え」の一覧に残ります。')) return;
    const d = deepCopy(data);
    d.id = uid('d'); d.year = data.year ? String(Number(data.year) + 1) : schoolYear(new Date()); d.grade = ''; d.isSample = false;
    d.items = []; d.settings.pointCuts = {};
    for (const c of d.classes) delete c.lessons;
    for (const c of d.classes) c.students = c.students.filter(s => !s.moved).map(s => Object.assign(newStudent(s.no, s.name), { sid: s.sid, skip: s.skip, off: s.off, kr: s.kr, ...(s.krNo ? { krNo: s.krNo } : {}) }, s.home ? { home: s.home } : {}));
    startData(d, true); tab = 'roster'; openTitle('grade');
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
  fileOpen: () => { $('#btnOpen').click(); return false; },
  sample: () => {
    /* 実際のデータを開いているときは、別のデータとして見本を開く */
    const next = sampleData(), old = data.isSample ? { id: data.id } : listBooks().find(b => b.meta.sample);
    if (old) next.id = old.id;
    startData(next, true); unsaved = false; writeBook();
  }
};
