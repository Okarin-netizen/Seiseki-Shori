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
const komaOptions = now => KOMA.map(k => `<option value="${k}"${k === now ? ' selected' : ''}>${k ? `${k}校時` : '—'}</option>`).join('');
const COUNT_HEAD = '<th>欠席</th><th>公欠</th><th>出席<br>停止</th><th class="end">参加 / 授業</th>';
function countCells(st) {
  const r = attendOf(st), old = r.before, n = k => `<td class="num cnt">${r[k] ? `<b>${r[k]}</b>` : '0'}${old[k] ? ` <span class="note" title="組が変わる前の学級での回数">前${old[k]}</span>` : ''}</td>`;
  return n('欠') + n('公') + n('停') + `<td class="num cnt end">${r.here} / ${r.total}</td>`;
}
const attendName = (st, l, mark) => `${st.name} ${lessonText(l)} ${ATTEND[mark] || '参加'}`;

function viewAttend() {
  if (!data.classes.length) return '<section>先に「2 名簿」で名簿を読み込んでください。</section>';
  const c = cls(), isTerm = /^\d$/.test(period), students = viewStudents().filter(s => !s.off);
  const title = `${esc(viewName())}の出欠(${periodLabel(period)})`;
  const who = st => `<td class="who">${esc(fullName(st))}${st.moved ? ' <span class="tag skip">転出</span>' : ''}</td>`;
  const body = (cols, cells) => `<div class="scroll tall" style="margin-top:8px"><table id="grid" class="attend"><thead><tr><th class="who">${isAll() ? '組 ' : ''}番号 氏名</th>${COUNT_HEAD}${cols}</tr></thead>
${students.map((st, r) => `<tr data-row="${st.id}">${who(st)}${countCells(st)}${cells(st, r)}</tr>`).join('')}</table></div>`;
  /* 学年全体や、学年・調査書では、回数だけを見せる */
  if (!c || !isTerm) return `<section><h2>${title}</h2>
<p class="note">回数の一覧です。出欠を入れるときは、上の「クラス」で学級を、「期間」で学期を選んでください。</p>
${hasLessons(viewClasses()) ? body('', () => '') : '<p>授業の日がまだありません。</p>'}</section>`;
  const list = lessonsOf(c, [Number(period)]);
  const add = `<p class="addrow"><b>授業の日を足す</b> <label>日付 <input type="date" id="lsDate" value="${today()}"></label> <label>校時 <select id="lsKoma">${komaOptions(0)}</select></label><button class="primary" data-act="lsAdd">この日を足す</button> <span class="note">校時は、同じ日に2時間あるときだけ選びます。</span></p>`;
  if (!list.length) return `<section><h2>${title}</h2>${add}<p class="note">日を足すと、全員が「参加」になります。欠席などの生徒にだけ印を付けます。</p></section>`;
  const terms = sel => periodList(data.settings).slice(0, data.settings.terms).map(p => `<option value="${p.key}"${Number(p.key) === sel ? ' selected' : ''}>${p.label}</option>`).join('');
  const pick = sel => list.map((l, i) => `<option value="${l.id}"${i === sel ? ' selected' : ''}>${lessonText(l)}</option>`).join('');
  return `<section><h2>${title}</h2>${add}
<p class="note">空欄は「参加」です。マスを押すたびに、欠(欠席)→ 公(公欠)→ 停(出席停止)→ 外(転入前など、数えない)→ 空欄と変わります。キーでは 1 欠・2 公・3 停・4 外・0 参加、矢印で移動。評価の計算には使いません。</p>
${body(list.map(l => `<th>${lessonText({ ...l, koma: 0 })}${l.koma ? `<br><span class="note">${l.koma}校時</span>` : ''}</th>`).join(''),
    (st, r) => list.map((l, n) => { const m = (st.attend || {})[l.id] || ''; return `<td class="at"><button class="att" data-act="att" data-r="${r}" data-c="${n}" data-id="${st.id}" data-lesson="${l.id}" data-m="${m}" aria-label="${esc(attendName(st, l, m))}">${m}</button></td>`; }).join(''))}
${students.length ? fold('atRange', '1人の分をまとめて入れる', '長く休んだ生徒や、転入前の「対象外」に', `<p><select id="atStudent" aria-label="生徒">${students.map(s => `<option value="${s.id}">${esc(fullName(s))}</option>`).join('')}</select> の <select id="atFrom" aria-label="始まりの日">${pick(0)}</select> から <select id="atTo" aria-label="終わりの日">${pick(list.length - 1)}</select> までを <select id="atMark" aria-label="出欠">${Object.entries(ATTEND).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}<option value="">参加</option></select> <button data-act="atRange">にする</button></p>`) : ''}
${fold('lessons', '授業の日を直す・消す', `${list.length}回`, `<table class="form"><tr><th>日付</th><th>校時</th><th>学期</th><th></th></tr>${list.map(l => `<tr><td><input type="date" data-act="lsDate" data-id="${l.id}" value="${l.date}"></td><td><select data-act="lsKoma" data-id="${l.id}">${komaOptions(l.koma)}</select></td><td><select data-act="lsTerm" data-id="${l.id}">${terms(l.term)}</select></td><td><button class="danger" data-act="lsDel" data-id="${l.id}">削除</button></td></tr>`).join('')}</table>`)}</section>`;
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
  const el = e.target, move = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1] }[e.key];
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
  att: el => { const order = ['', ...Object.keys(ATTEND)]; putMark(el, order[(order.indexOf(el.dataset.m) + 1) % order.length]); return false; },
  lsAdd: () => {
    const date = $('#lsDate').value, koma = Number($('#lsKoma').value), c = cls();
    if (!/^\d{4}-\d\d-\d\d$/.test(date)) { toast('日付を入れてください。'); return false; }
    const same = sameLesson(date, koma);
    if (same) { toast(same.term === Number(period) ? SAME_DAY : `同じ日の授業が、${periodLabel(String(same.term))}にもうあります。`); return false; }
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
