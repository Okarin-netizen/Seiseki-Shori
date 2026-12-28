/* 画面全体のクリック・入力・キー・貼り付けを受け取り、操作の表へ渡す */
document.addEventListener('toggle', e => { if (e.target.id === 'items') itemsOpen = e.target.open; }, true);
document.addEventListener('click', e => {
  const head = e.target.closest('summary'), box = head && head.parentElement;
  if (box && box.dataset.fold) folds[box.dataset.fold] = !box.open; /* 開け閉めはこのあとに起きる */
  const t = e.target.closest('button');
  if (!t) return;
  if (failed || (copied && !/^copy/.test(t.dataset.act))) { failed = ''; copied = null; showNow(); }
  if (t.dataset.tab) { goTab(t.dataset.tab); render(); return; }
  const fn = clickActions[t.dataset.act];
  if (!fn) return;
  const label = GUARDED[t.dataset.act];
  if ((label ? guard(label, () => fn(t)) : fn(t)) === false) return;
  if (!/^(copy|csv|print)/.test(t.dataset.act) && t.dataset.act !== 'pasteRead' && !/^imp(Run|Later)$/.test(t.dataset.act)) render();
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

/* ---------- 入力欄が変わったとき ---------- */
/* ファイルを選んだとき。同じファイルをもう一度選べるように、読んだあとで空にする */
const takeFiles = read => el => { if (el.files.length) read(el.files).finally(() => { el.value = ''; }); };
/* 画面の上の欄と、ファイルを選ぶ欄(id ごと) */
const fieldChanges = {
  subject: el => { data.subject = el.value; changed(); whenReleased(render); },
  year: el => {
    const y = el.value.trim();
    if (y && !/^\d{4}$/.test(y)) toast('年度は西暦4けたで入れてください(例: 2026)。'); else { data.year = y; changed(); }
    render();
  },
  grade: el => { if (isAll()) classId = 'all'; data.grade = el.value; changed(); render(); },
  classSel: el => { classId = el.value; autosave(); render(); },
  periodSel: el => { period = el.value; autosave(); render(); },
  rosterFile: takeFiles(([f]) => readRosterFile(f)),
  scoreFile: takeFiles(([f]) => readTableFile(f, rows => startScores(rows, f.name), badFile(() => { scoreImport = null; }), 'Excel で開いて得点の表に貼')),
  mergeFiles: takeFiles(files => readMergeFiles([...files])),
  fileOpen: takeFiles(([f]) => openData(f, null))
};
/* 点のマス。Tab やクリックで離れたときも、打ち間違えたマスに戻す(ボタンなどを押したときは、そのまま) */
function scoreChanged(el) {
  if (typeScore(el)) return;
  whenReleased(() => {
    const a = document.activeElement;
    if (el.isConnected && a !== el && (a === document.body || a.classList.contains('score'))) { el.focus(); el.select(); }
  });
}
document.addEventListener('input', e => {
  if (!/^(ed|add)(Sid|No|Name|Class)$/.test(e.target.id)) return;
  typed[e.target.id] = e.target.value;
  if (e.target.id === 'addClass' && typed.addNo === undefined) $('#addNo').value = fieldText('add', 'No');
});
/* 描き直しても、Tab キーで移った先の欄を選んだままにする */
function renderKeepingFocus() {
  const a = document.activeElement, key = a && a.dataset && a.dataset.act;
  const score = a && a.classList.contains('score') ? `input.score[data-id="${a.dataset.id}"][data-item="${a.dataset.item}"]` : '';
  const all = () => [...document.querySelectorAll(`[data-act="${key}"]`)];
  const same = key ? all().indexOf(a) : -1;
  /* 生徒が別の学級へ動いて並びが変わったときは、位置ではなく同じ生徒の欄を選ぶ */
  const twin = e => e.dataset.id && e.dataset.id === a.dataset.id && e.dataset.key === a.dataset.key && e.dataset.where === a.dataset.where && (e.type !== 'radio' || e.value === a.value);
  render();
  if (same >= 0) { const n = all().find(twin) || all()[same]; if (n) n.focus(); }
  if (score && $(score)) $(score).focus();
}
document.addEventListener('change', e => {
  const el = e.target, act = el.dataset.act;
  copied = null; failed = '';
  if (el.classList.contains('score')) return scoreChanged(el);
  if (fieldChanges[el.id]) return fieldChanges[el.id](el);
  if (!changeActions[act]) return;
  if (/^imp/.test(act) && $('[data-fold=cols]')) folds.cols = $('[data-fold=cols]').open;
  if (changeActions[act](el) !== 'view') changed();
  whenReleased(renderKeepingFocus);
});

/* ---------- キー ---------- */
const cellAtGrid = (row, col) => $(`input.score[data-r="${row}"][data-c="${col}"]`);
document.addEventListener('keydown', e => {
  const el = e.target;
  if (el.classList.contains('att')) return attendKey(e);
  if (e.isComposing) return;
  if (e.key === 'Enter' && /^test(Name|Max-)/.test(el.id)) { e.preventDefault(); $('[data-act=testAdd]').click(); return; }
  if (el.tagName === 'INPUT' && el.closest('#titleForm')) titleKey(e, el);
  if (el.classList.contains('score')) scoreKey(e, el);
});
/* 年度・教科の欄。Enter で決めて閉じ、Escape は打ちかけの字を捨てて閉じる */
function titleKey(e, el) {
  if (e.key === 'Escape') { el.value = data[el.id]; closeTitle(); }
  if (e.key !== 'Enter') return;
  const typed = el.value.trim();
  e.preventDefault(); el.blur(); /* ここで change が起き、使える値なら data に入る */
  if (typed === data[el.id].trim()) closeTitle(); else el.focus();
}
function scoreKey(e, el) {
  const { id, item } = el.dataset, isWrong = () => !!badOf({ id }, item);
  if (e.key === 'Escape') { dropBad(id, item); refreshRow(findStudent(id)); refreshNotes(); el.select(); return; }
  if (isWrong() && e.key.startsWith('Arrow')) return; // 打ち間違えたマスの中では、字を直すために使う
  const enter = e.key === 'Enter';
  /* Alt+← は「前のページへ戻る」なので、ほかのキーと一緒に押した矢印はブラウザに任せる */
  if (!enter && (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey)) return;
  const move = enter ? [e.shiftKey ? -1 : 1, 0] : ARROWS[e.key];
  if (!move) return;
  e.preventDefault();
  const r = Number(el.dataset.r), c = Number(el.dataset.c);
  let next = cellAtGrid(r + move[0], c + move[1]);
  /* Enter は、下の端から次の列のいちばん上へ続ける(Shift+Enter は逆向き)。矢印は表の端で止まる */
  if (!next && enter) next = move[0] > 0 ? cellAtGrid(0, c + 1) : cellAtGrid(document.querySelectorAll('#grid tr[data-row]').length - 1, c - 1);
  padGrid();
  el.blur(); // 入れた点をここで確定する
  const to = isWrong() || !next ? el : next;
  to.focus(); to.select();
}

/* ---------- 得点の表への貼り付け ---------- */
const PASTE_ERRORS_SHOWN = 5;
/* 貼る表の中身を1マスずつ確かめ、変わる所と入れられない値を集める。まだ何も入れない */
function planPaste(lines, el, asExempt) {
  const plan = { errors: [], changes: [], overwrite: 0 }, top = Number(el.dataset.r), left = Number(el.dataset.c);
  let outside = 0;
  lines.forEach((line, dr) => line.forEach((value, dc) => {
    const cell = cellAtGrid(top + dr, left + dc);
    if (!cell) { if (value.trim()) outside++; return; }
    const st = findStudent(cell.dataset.id), { item } = cell.dataset, before = st.scores[item];
    const copy = { scores: { ...st.scores } };
    const err = setScore(copy, item, asExempt && isAbsentWord(value) ? '免' : value);
    if (err) { plan.errors.push(`${fullName(st)}・${itemById(item).name}: ${err}`); return; }
    const after = copy.scores[item];
    if (after === before) return;
    if (before !== undefined) plan.overwrite++;
    plan.changes.push({ id: st.id, item, before, after });
  }));
  if (outside) plan.errors.push(`表からはみ出した値が${outside}個あります`);
  return plan;
}
function confirmPaste({ errors, overwrite }) {
  if (!overwrite && !errors.length) return true;
  const more = errors.length > PASTE_ERRORS_SHOWN ? `\n・ほか${errors.length - PASTE_ERRORS_SHOWN}件` : '';
  const wrong = errors.length ? `入れられない値が${errors.length}件あります。列や行がずれていないか確かめてください。\n\n${errors.slice(0, PASTE_ERRORS_SHOWN).map(x => '・' + x).join('\n')}${more}\n` : '';
  return confirm(`${overwrite ? `入力済みの${overwrite}か所を書き換えます。` : ''}${wrong}\n貼り付けますか?`);
}
document.addEventListener('paste', e => {
  const el = e.target;
  if (!el.classList.contains('score')) return;
  const text = e.clipboardData.getData('text');
  if (!/[\t\n]/.test(text)) return;
  e.preventDefault();
  const lines = text.replace(/\r/g, '').replace(/\n$/, '').split('\n').map(l => l.split('\t'));
  /* 「欠」を「免」と読むかは、先生に聞いてから決める */
  const absent = lines.flat().filter(isAbsentWord).length;
  const asExempt = absent > 0 && confirm(`「欠」が${absent}か所あります。「免」(満点からも外す)として入れますか?\n\nOK: 「免」を入れる\nキャンセル: 「欠」の所には何も入れない`);
  const plan = planPaste(lines, el, asExempt), { changes, errors } = plan;
  if (!confirmPaste(plan)) return;
  /* 戻すのは表の上の「貼り付けを元に戻す」。控えだけ残す */
  guard('得点の貼り付け', () => {
    for (const c of changes) putScore(findStudent(c.id), c.item, c.after);
    if (changes.length) changed();
  }, false);
  pasteLog = { changes, errors };
  render();
});
