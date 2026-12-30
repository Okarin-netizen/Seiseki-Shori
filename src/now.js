/* 札の下の「いまここ」: どこまで終わったかを1行で出し、次へ進むボタンを1つだけ付ける。
   クラスごとの点の入り具合も、ここで数える */
let copied = null; /* 校務へのコピーの直後 { rows, first, next: 次のクラスの id, rest: まだコピーしていない人数, restFirst: その1人目 } */
let failed = ''; /* うまくいかなかったことの知らせ。次の操作まで残す */
let imported = 0; /* 名簿を取り込んだ直後の人数 */

const tabName = key => TABS.find(t => t[0] === key)[1];
function showFailure(text) { failed = text; showNow(); }
const goButton = to => `<button class="next" data-act="go" data-to="${to}">${tabName(to)}へ</button>`;
function goTab(to) {
  tab = to; folds = {}; itemsOpen = false; imported = 0; titleOpen = false; exemptNote = false; pasteFailed = '';
  if (to === 'help') focusSearch();
}

/* 点を入れる生徒。転出・授業を受けていない・保留の生徒は数えない */
const scoringStudents = c => c.students.filter(s => !isAway(s) && !stateOf(s).hold);
/* 項目ごとに、点(か「免」)が入った人数。半分より少ない項目は「入力中」とし、未入力として知らせない */
function itemProgress(c, items = shownItems().filter(i => i.weight > 0)) {
  const list = scoringStudents(c), total = list.length;
  return items.map(item => {
    const n = list.filter(s => s.scores[item.id] !== undefined).length;
    return { item, n, total, doing: n * 2 < total };
  });
}
const doingItems = c => new Set(itemProgress(c).filter(x => x.doing).map(x => x.item.id));
/* 点も評価もまだ1つもないクラス。空の表やコピーのボタンを出さない */
function isEmptyClass(c) {
  const items = shownItems();
  return !c.students.some(s => {
    if (isAway(s)) return false;
    if (items.some(i => s.scores[i.id] !== undefined)) return true;
    const r = ev(s);
    return !!r.hyotei || data.settings.viewpoints.some(v => r.vp[v.id].grade);
  });
}
const noPoints = () => viewClasses().every(isEmptyClass);

/* 先に進めない画面。理由と、行き先のボタンだけを出す */
const emptyPage = (title, to) => `<section class="empty"><h2>${esc(title)}</h2><p><button class="primary" data-act="go" data-to="${to}">${tabName(to)}へ</button></p></section>`;
const noRoster = () => emptyPage('まだ名簿がありません', 'roster');
const noPointsPage = () => (periodTerms(data.settings, period).length ? emptyPage(`${viewName()}の${periodLabel(period)}は、まだ点が入っていません`, 'scores') : emptyPage('調査書に使う学期が選ばれていません', 'settings'));

/* クラスの進み具合。kind は none(まだ) / doing(入力中) / gap(少し空いている) / full(全員入った) / done(確かめ終わった) */
function classState(c) {
  const list = itemProgress(c), open = list.filter(x => x.n < x.total);
  const left = checkOfClass(c).filter(x => !isChecked(x)).length;
  const kind = open.length && list.every(x => !x.n) ? 'none' : open.some(x => x.doing) ? 'doing' : !left ? 'done' : open.length ? 'gap' : 'full';
  return { c, kind, open, left, gaps: open.reduce((a, x) => a + x.total - x.n, 0) };
}
function openText(open) {
  return open.slice(0, 2).map(x => `「${x.item.name}」${x.n}/${x.total}人`).join('、') + (open.length > 2 ? `、ほか${open.length - 2}件` : '');
}
function stateWord(s) {
  const at = s.open.find(x => x.n) || s.open[0];
  return { none: 'まだ', doing: at && at.n ? `入力中 ${at.n}/${at.total}人` : `入力中(まだの項目 ${s.open.length}件)`, gap: `空き${s.gaps}か所`, full: `確かめる生徒 ${s.left}人`, done: '済み' }[s.kind];
}

/* 「いまここ」に出すこと { text, button, aside: 小さく添える言葉, bad: 赤, stick: 目立たせる }。出さないときは null。
   失敗の知らせ、コピーの直後、打ち間違い、足りない準備、点の進み具合の順に見て、最初に当てはまったものを出す */
function nowState() {
  if (failed) return { bad: true, text: failed };
  if (copied) return nowCopied();
  if (!data.classes.length || (tab === 'roster' && importState) || (tab === 'scores' && scoreImport)) return null;
  const bad = badCells()[0];
  if (bad && tab !== 'scores') return { bad: true, text: `まだ入っていない点があります: ${badTitle(bad)}に「${bad.text}」`, button: '<button class="next" data-act="badGo">打ち直す</button>' };
  if (tab === 'check') { const s = nowChecking(); if (s) return s; }
  const checking = tab === 'check' || tab === 'result';
  if (checking && noPoints() && !(tab === 'check' && checkList().length)) return null;
  const got = imported ? `${imported}人を取り込みました。` : '';
  if (!shownItems().length) return nowNoItems(got);
  const sent = !imported && nowSent();
  if (sent) return sent;
  const empty = emptyTerms();
  if (empty.length) return { text: `${periodLabel(period)}は途中の結果です。${termsText(empty)}の点がまだありません` };
  const list = liveClasses(viewClasses()).filter(c => c.students.length).map(classState);
  return !list.length ? null : list.length > 1 ? nowClasses(list, got) : nowClass(list[0], got);
}
function nowCopied() {
  const next = data.classes.find(c => c.id === copied.next);
  const end = copied.rest ? `貼ったら、残りの${copied.rest}人(${copied.restFirst}から)もコピーします` : '終わったら「ファイルに保存」';
  return { stick: true, text: `${copied.rows}行をコピーしました。校務の表で1人目(${copied.first})のマスを選び、貼り付けます。${end}`, button: next ? `<button class="next" data-act="nextClass" data-id="${next.id}">次のクラス(${esc(next.name)})へ</button>` : '' };
}
/* 「3 要確認」を見ている間は、ここで何をするか */
function nowChecking() {
  const left = checkList().filter(x => !isChecked(x)).length;
  if (!left) return null;
  const early = shownItems().length && !emptyTerms().length && viewClasses().some(c => itemProgress(c).some(x => x.doing));
  return { text: `${viewName()}は、あと${left}人を確かめます。評価を見て、よければ左の□に✓を付けます`, aside: early ? '点の入力は、まだ途中です' : '', button: early ? goButton('scores') : '' };
}
const dayText = day => `${Number(day.slice(5, 7))}月${Number(day.slice(8))}日`;
/* 校務にコピーした組と、まだの組。1つもコピーしていなければ null */
function nowSent() {
  const all = copyClasses(), onPage = tab === 'result' && resultView === 'transfer', names = list => list.map(s => s.c.name).join('・');
  if (!all.some(copyRecord)) return null;
  const here = isAll() ? all : all.filter(c => c === cls());
  /* 点を入れている間は、入力の進み具合を出す */
  if (tab !== 'result' && here.some(c => itemProgress(c).some(x => x.doing))) return null;
  const states = all.map(copyState), mine = states.filter(s => here.includes(s.c));
  const go = (s, label) => `<button class="next" data-act="nextClass" data-id="${s.c.id}">${esc(label)}</button>`;
  const redo = mine.find(s => s.kind === 'old') || mine.find(s => s.kind === 'part');
  if (redo) {
    const who = redo.who.slice(0, 3).map(s => `${noOf(s)} ${s.name}`).join('、') + (redo.who.length > 3 ? `、ほか${redo.who.length - 3}人` : '');
    const text = redo.kind === 'old' ? `${redo.c.name}は、コピーのあとで${redo.what}が変わりました(${who})。もう一度コピーして貼ります` : `${redo.c.name}は、あと${redo.who.length}人をコピーしていません(${who})`;
    return { text, button: onPage && !isAll() ? '' : go(redo, `${redo.c.name}のコピーへ`) };
  }
  const done = mine.filter(s => s.kind === 'done'), left = states.filter(s => s.kind !== 'done');
  if (!done.length) return null;
  const day = dayText(done.map(s => s.day).sort().pop());
  if (!left.length) return { text: all.length > 1 ? `${all.length}クラスともコピー済みです(${day})` : `${names(done)}はコピー済みです(${day})` };
  const none = left.filter(s => s.kind === 'none'), part = left.filter(s => s.kind === 'part'), old = left.filter(s => s.kind === 'old');
  const rest = [none.length && `${names(none)}がまだです`, part.length && `${names(part)}は途中です`, old.length && `${names(old)}は、コピーのあとで変わりました`].filter(Boolean).join('。');
  const next = nextToCopy(done[done.length - 1].c);
  return { text: `${names(done)}はコピー済みです(${day})。${rest}`, button: go({ c: next }, `次のクラス(${next.name})へ`) };
}
function nowNoItems(got) {
  if (!isTermKey(period)) return { text: `${periodLabel(period)}に使うテストや提出物が、まだありません。上の「期間」で学期を選ぶと足せます` };
  if (tab === 'scores') return { text: 'テストや提出物を1つ足すと、点を入れる表が出ます' };
  return { text: `${got || `${allStudents(data).length}人の名簿が入っています。`}次は、テストや提出物を足して点を入れます`, button: goButton('scores') };
}
/* 今いる画面へのボタンは出さない */
const goElsewhere = to => (to === tab ? '' : goButton(to));
/* 全クラスを見ているとき */
function nowClasses(list, got) {
  const to = list.some(s => s.kind === 'none' || s.kind === 'doing') ? 'scores' : list.some(s => s.kind !== 'done') ? 'check' : 'result';
  return { text: got + list.map(s => `${s.c.name} ${stateWord(s)}`).join('、'), button: goElsewhere(to) };
}
/* 1つのクラスを見ているとき */
function nowClass(s, got) {
  const who = got + s.c.name;
  if (s.kind === 'none') return tab === 'scores' ? { text: `${who}の点を入れます。点を打って Enter を押すと、次の生徒へ進みます` } : { text: `${who}は、まだ点が入っていません`, button: goButton('scores') };
  if (s.kind === 'doing') return { text: `${who}の点を入れています。${openText(s.open)}`, aside: tab === 'scores' ? '全員入れると、次は「3 要確認」です' : '', button: goElsewhere('scores') };
  if (s.kind === 'done') return { text: `${who}は確かめ終わりました。校務に貼れます`, button: goElsewhere('result') };
  return { text: `${who}は${s.kind === 'gap' ? `、あと${s.gaps}か所が空いています(${openText(s.open)})` : '全員入りました'}。確かめる生徒が${s.left}人います`, button: goElsewhere('check') };
}
function showNow() {
  const s = nowState(), box = $('#now');
  box.className = s ? (s.stick ? 'stick' : s.bad ? 'bad' : '') : '';
  document.documentElement.style.setProperty('--top', `${$('header').offsetHeight}px`);
  box.innerHTML = s ? `<b>いまここ</b><span>${esc(s.text)}</span>${s.aside ? `<span class="note">${esc(s.aside)}</span>` : ''}${s.button || ''}` : '';
}

const nowClicks = {
  go: el => { goTab(el.dataset.to); scrollTo(0, 0); },
  nextClass: el => {
    const id = el.dataset.id;
    if (tab !== 'result') goTab('result');
    resultView = 'transfer';
    if (!isAll()) { classId = id; autosave(); scrollTo(0, 0); return; }
    setTimeout(() => { const e = $(`section[data-class="${id}"]`); if (e) { e.style.scrollMarginTop = `${$('header').offsetHeight}px`; e.scrollIntoView(); } }, 0);
  },
  badGo: () => goScore(badCells()[0]),
  scoreGo: el => goScore(el.dataset)
};
/* 「2 得点」の、その生徒のそのマスへ移る */
function goScore({ id, item }) {
  goTab('scores'); period = String(itemById(item).term); classId = classOf(findStudent(id)).id;
  setTimeout(() => focusScore({ id, item }), 0);
}
function focusScore(b) {
  const e = scoreInput(b);
  if (e) { padGrid(); e.focus(); e.select(); }
}
