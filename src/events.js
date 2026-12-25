/* 画面全体のクリック・入力・キー・貼り付けを受け取り、操作の表へ渡す */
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
