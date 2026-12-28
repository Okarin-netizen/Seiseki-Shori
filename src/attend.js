/* 「出欠」の画面。授業の日を足し、参加しなかった生徒にだけ印を付ける(計算は core.js の attendStats) */
const shownTerms = () => periodTerms(data.settings, period);
const hasLessons = classes => classes.some(c => lessonsOf(c, shownTerms()).length);
const attendOf = st => attendStats(st, classOf(st), data.classes, shownTerms());
/* 要確認と1人分の内訳に出す、欠席などの回数 */
function attendNote(st) {
  const text = attendText(attendOf(st));
  return text && `<div class="note">${text}</div>`;
}
function attendLine(st) {
  const r = attendOf(st), before = attendText({ ...r, 欠: 0, 公: 0, 停: 0 });
  return r.total || before ? `<p id="sheetAttend">授業 ${r.total}回: 参加 ${r.here}、欠席 ${r.欠}、公欠 ${r.公}、出席停止 ${r.停}${before ? `(${before})` : ''}</p>` : '';
}

const KOMA = [0, 1, 2, 3, 4, 5, 6, 7];
const komaOptions = now => options(KOMA.map(k => [k, k ? `${k}校時` : '—']), now);
const COUNT_HEAD = '<th>欠席</th><th>公欠</th><th>出席<br>停止</th><th class="end">参加 / 授業</th>';
function countCells(st) {
  const r = attendOf(st), old = r.before, n = k => `<td class="num cnt">${r[k] ? `<b>${r[k]}</b>` : '<span class="zero">0</span>'}${old[k] ? ` <span class="note" title="組が変わる前の学級での回数">前${old[k]}</span>` : ''}</td>`;
  return n('欠') + n('公') + n('停') + `<td class="num cnt end">${r.here} / ${r.total}</td>`;
}
const attendName = (st, l, mark) => `${st.name} ${lessonText(l)} ${ATTEND[mark] || '参加'}`;

function viewAttend() {
  if (!data.classes.length) return noRoster();
  const c = cls(), isTerm = isTermKey(period), students = viewStudents().filter(s => !s.off);
  const title = heading(`${esc(viewName())}の出欠`, periodLabel(period));
  const who = st => `<td class="who">${esc(fullName(st))}${st.moved ? ' <span class="tag skip">転出</span>' : ''}</td>`;
  const body = (cols, cells) => `<div class="scroll tall" style="margin-top:8px"><table id="grid" class="attend"><thead><tr><th class="who">${isAll() ? '組 ' : ''}番号 氏名</th>${COUNT_HEAD}${cols}</tr></thead>
${students.map((st, r) => `<tr data-row="${st.id}">${who(st)}${countCells(st)}${cells(st, r)}</tr>`).join('')}</table></div>`;
  /* 全クラスや、学年末・調査書では、回数だけを見せる */
  if (!c || !isTerm) return `<section>${title}
${c ? '' : `<p class="pick"><span class="lead">出欠を入れる組</span>${viewClasses().map(x => `<button data-act="attClass" data-id="${x.id}">${esc(x.name)}</button>`).join(' ')}</p>`}
${isTerm ? '' : `<p class="pick"><span class="lead">出欠を入れる学期</span>${termList().map(p => `<button data-act="attTerm" data-t="${p.key}">${p.label}</button>`).join(' ')}</p>`}
${hasLessons(viewClasses()) ? body('', () => '') : '<p>授業の日がまだありません。</p>'}</section>`;
  const list = lessonsOf(c, [Number(period)]);
  const add = `<p class="addrow"><b>授業の日を足す</b> <label>日付 <input type="date" id="lsDate" value="${today()}"></label> <label>校時 <select id="lsKoma">${komaOptions(0)}</select></label><button class="primary" data-act="lsAdd">この日を足す</button> <span class="note">校時は、同じ日に2時間あるときだけ選びます。</span></p>`;
  if (!list.length) return `<section>${title}${add}<p class="note">日を足すと、全員が「参加」になります。欠席などの生徒にだけ印を付けます。</p></section>`;
  const pick = sel => options(list.map(l => [l.id, lessonText(l)]), list[sel].id);
  return `<section>${title}${add}
<p class="note">マスを押すたびに、下の順で変わります。かっこの中の数字のキーでも入り、矢印で移れます。評価の計算には使いません。</p>
<p class="note keys"><span><b>空欄</b>参加(0)</span><span><b>欠</b>欠席(1)</span><span><b>公</b>公欠(2)</span><span><b>停</b>出席停止(3)</span><span><b>外</b>転入前など、数えない(4)</span></p>
${body(list.map(l => `<th>${lessonText({ ...l, koma: 0 })}${l.koma ? `<br><span class="note">${l.koma}校時</span>` : ''}</th>`).join(''),
    (st, r) => list.map((l, n) => { const m = (st.attend || {})[l.id] || ''; return `<td class="at"><button class="att" data-act="att" data-r="${r}" data-c="${n}" data-id="${st.id}" data-lesson="${l.id}" data-m="${m}" aria-label="${esc(attendName(st, l, m))}">${m}</button></td>`; }).join(''))}
${students.length ? fold('atRange', '1人の分をまとめて入れる', '長く休んだ生徒や、転入前の「対象外」に', `<p><select id="atStudent" aria-label="生徒">${studentOptions(students)}</select> の <select id="atFrom" aria-label="始まりの日">${pick(0)}</select> から <select id="atTo" aria-label="終わりの日">${pick(list.length - 1)}</select> までを <select id="atMark" aria-label="出欠">${Object.entries(ATTEND).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}<option value="">参加</option></select> <button data-act="atRange">にする</button></p>`) : ''}
${fold('lessons', '授業の日を直す・消す', `${list.length}回`, `<table class="form"><tr><th>日付</th><th>校時</th><th>学期</th><th></th></tr>${list.map(l => `<tr><td><input type="date" data-act="lsDate" data-id="${l.id}" value="${l.date}"></td><td><select data-act="lsKoma" data-id="${l.id}">${komaOptions(l.koma)}</select></td><td><select data-act="lsTerm" data-id="${l.id}">${termOptions(l.term)}</select></td><td><button class="danger" data-act="lsDel" data-id="${l.id}">削除</button></td></tr>`).join('')}</table>`)}</section>`;
}

const lessonById = id => cls().lessons.find(l => l.id === id);
const sameLesson = (date, koma, self) => (cls().lessons || []).find(l => l !== self && l.date === date && l.koma === koma);
const SAME_DAY = '同じ日の授業がもうあります。1日に2時間あるときは、校時を選んで分けてください。';
function setMark(st, lessonId, mark) {
  const marks = { ...st.attend };
  if (mark) marks[lessonId] = mark; else delete marks[lessonId];
  if (Object.keys(marks).length) st.attend = marks; else delete st.attend;
}
/* 押したマスだけを書き直す。全体を描き直すと、表の位置と選んだマスが動くため */
function putMark(el, mark) {
  const { id, lesson } = el.dataset;
  setMark(findStudent(id), lesson, mark); changed();
  const st = findStudent(id), l = cls() && (cls().lessons || []).find(x => x.id === lesson);
  if (!st || !l || !el.isConnected) return;
  const now = (st.attend || {})[lesson] || '';
  el.dataset.m = now; el.textContent = now; el.setAttribute('aria-label', attendName(st, l, now));
  const tr = el.closest('tr');
  tr.querySelectorAll('.cnt').forEach(td => td.remove());
  tr.querySelector('.who').insertAdjacentHTML('afterend', countCells(st));
}
const MARK_KEYS = { 0: '', Delete: '', Backspace: '', 1: '欠', 2: '公', 3: '停', 4: '外' };
function attendKey(e) {
  if (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
  const el = e.target, move = ARROWS[e.key];
  if (move) {
    e.preventDefault();
    const next = document.querySelector(`button.att[data-r="${Number(el.dataset.r) + move[0]}"][data-c="${Number(el.dataset.c) + move[1]}"]`);
    if (next) { padGrid(); next.focus(); }
  } else if (e.key in MARK_KEYS) { e.preventDefault(); putMark(el, MARK_KEYS[e.key]); }
}

const attendChanges = {
  lsDate: el => {
    const l = lessonById(el.dataset.id);
    if (!/^\d{4}-\d\d-\d\d$/.test(el.value)) { toast('日付を入れてください。'); return 'view'; }
    if (sameLesson(el.value, l.koma, l)) { toast(SAME_DAY); return 'view'; }
    l.date = el.value;
  },
  lsKoma: el => {
    const l = lessonById(el.dataset.id);
    if (sameLesson(l.date, Number(el.value), l)) { toast(SAME_DAY); return 'view'; }
    l.koma = Number(el.value);
  },
  lsTerm: el => { lessonById(el.dataset.id).term = Number(el.value); }
};
const attendClicks = {
  attClass: el => { classId = el.dataset.id; autosave(); },
  attTerm: el => { period = el.dataset.t; autosave(); },
  att: el => { const order = ['', ...Object.keys(ATTEND)]; putMark(el, order[(order.indexOf(el.dataset.m) + 1) % order.length]); return false; },
  lsAdd: () => {
    const date = $('#lsDate').value, koma = Number($('#lsKoma').value), c = cls();
    if (!/^\d{4}-\d\d-\d\d$/.test(date)) { toast('日付を入れてください。'); return false; }
    const same = sameLesson(date, koma);
    if (same) { toast(same.term === Number(period) ? SAME_DAY : `同じ日の授業が、${termLabel(same.term)}にもうあります。`); return false; }
    const l = { id: uid('l'), date, koma, term: Number(period) };
    c.lessons = [...(c.lessons || []), l].sort(lessonOrder);
    /* 転出した生徒は、足した日の授業を受けていない */
    for (const s of c.students) if (s.moved) setMark(s, l.id, '外');
    changed();
    setTimeout(() => { const b = $(`button.att[data-lesson="${l.id}"]`); if (b) { padGrid(); b.focus(); } }, 0);
  },
  lsDel: el => {
    const l = lessonById(el.dataset.id), c = cls(), n = allStudents(data).filter(s => (s.attend || {})[l.id]).length;
    if (!confirm(`${c.name} の ${lessonText(l)} の授業を消しますか?${n ? `${n}人の印も消えます。` : ''}(直後の「元に戻す」か「データと控え」で戻せます)`)) return false;
    c.lessons = c.lessons.filter(x => x !== l); if (!c.lessons.length) delete c.lessons;
    for (const s of allStudents(data)) if (s.attend) setMark(s, l.id, '');
    changed();
  },
  atRange: () => {
    const st = findStudent($('#atStudent').value), list = lessonsOf(cls(), [Number(period)]), mark = $('#atMark').value;
    const at = id => list.findIndex(l => l.id === $(id).value), [a, b] = [at('#atFrom'), at('#atTo')].sort((x, y) => x - y);
    for (const l of list.slice(a, b + 1)) setMark(st, l.id, mark);
    changed(); toast(`${st.name}: ${lessonText(list[a])} から ${lessonText(list[b])} までの${b - a + 1}回を「${ATTEND[mark] || '参加'}」にしました。`);
  }
};
