/* 特別支援学級と交流学級 */
const isSupport = c => c.special ?? isSupportName(c.name);
const plainClasses = () => data.classes.filter(c => !isSupport(c));
/* 交流学級と、授業を受けているかを選べる生徒 */
const isSupportStudent = (s, c = classOf(s)) => !!(s.kr || s.off || isSupport(c));
/* 授業を受けているか、いないかの2つの札。attrs は、どの生徒の札かを表す data-… */
const takesChips = (name, off, attrs) => `<span class="takes" role="radiogroup" aria-label="交流学級での授業">授業 ${[['1', '受けている', !off], ['', '受けていない', off]].map(([v, label, on]) => `<label class="chip"><input type="radio" name="${name}" value="${v}" ${attrs}${on ? ' checked' : ''}>${label}</label>`).join('')}</span>`;
/* 交流学級の組と番号から作った学籍番号。その学級の生徒と同じ作り方にし、作れないときは '' */
const guestSid = (s, c = classOf(s)) => (s.kr && s.krNo ? nextSid(c.students, gradeOfClass(c.name) || data.grade[0], c.name.replace(/^\d年/, ''), s.krNo) : '');
/* 交流学級での番号の欄。attrs は、どの生徒の欄かを表す data-… */
const guestNoInput = (name, value, attrs) => `<label class="guestNo"><input ${attrs} value="${esc(value)}" size="2" maxlength="3" inputmode="numeric" placeholder="番号" aria-label="${esc(name)}の交流学級での番号">番</label>`;
/* 欄に入れた番号。空は ''、番号でなければ null */
function readGuestNo(text) {
  const t = text.normalize('NFKC').trim().replace(/番$/, '');
  if (!t) return '';
  if (/^\d+$/.test(t) && Number(t) > 0) return String(Number(t));
  toast(`「${text}」は番号として読めません。1、2、3 のような数字を入れてください。`);
  return null;
}
/* 1人分の選ぶ欄。同じ生徒が名簿の表と「まとめて選ぶ」の両方に出るので、where で札の組を分ける */
function exchangeControls(s, where) {
  const c = classOf(s), now = s.kr || !isSupport(c) ? c.id : 'own', home = homeOf(s);
  const twin = s.kr ? sameNo(c.students, s, s.krNo) : null;
  return `<div class="exchange"><label>交流学級 <select data-act="exchange" data-id="${s.id}" data-where="${where}" aria-label="${esc(s.name)}の交流学級">${option('own', `入れない(${home}のまま)`, now)}${plainClasses().filter(x => x.name !== home).map(x => option(x.id, `${x.name}に入れる`, now)).join('')}</select></label>${s.kr ? guestNoInput(s.name, s.krNo || '', `data-act="exchangeNo" data-id="${s.id}" data-where="${where}"`) : ''}${takesChips(`takes-${where}-${s.id}`, s.off, `data-act="takes" data-id="${s.id}" data-where="${where}"`)}</div>${twin ? `<div class="needText">${esc(c.name)}の${esc(s.krNo)}番は ${esc(twin.name)} と同じです。番号を確かめてください。</div>` : ''}${s.off ? '<div class="note">授業を受けていない: 名簿に残し、得点・要確認・校務に貼る表から外します</div>' : ''}`;
}
function viewSupport() {
  const list = data.classes.flatMap(c => c.students.filter(s => isSupportStudent(s, c)));
  if (!list.length) return '';
  list.sort((a, b) => compareNames(homeOf(a), homeOf(b)) || Number(a.no) - Number(b.no));
  return `<section id="support">${fold('support', `特別支援学級の生徒をまとめて選ぶ(${list.length}人)`, '交流学級の組と番号、授業を受けているかを選びます。下の名簿の表でも1人ずつ選べます', `
<p class="note">交流学級に入れると、その学級の生徒と一緒に得点と成績を付けられます。番号を入れると番号の順に並び、入れるまでは最後に「交流」と付けて並びます。入れた得点は、選び直しても消えません。</p>
<div class="scroll" style="max-height:50vh"><table class="ledger"><tr><th>所属</th><th>番号</th><th>氏名</th><th>交流学級と授業</th></tr>
${list.map(s => `<tr><td>${esc(homeOf(s))}</td><td>${esc(s.no)}</td><td>${esc(s.name)}</td><td>${exchangeControls(s, 'all')}</td></tr>`).join('')}</table></div>`)}</section>`;
}
const homeOf = (s, c = classOf(s)) => s.home || c.name;
/* value は 'own'(特別支援学級のまま)か、交流学級の id。授業を受けているかと得点は変えない */
function setExchange(s, value) {
  const from = classOf(s), home = homeOf(s), to = data.classes.find(c => c.id === value);
  s.kr = !!to;
  delete s.after; delete s.krNo;
  if (to) s.home = home; else delete s.home;
  from.students = from.students.filter(x => x !== s);
  const target = to || (from.name === home ? from : classNamed(home));
  if (target !== from && !to && !isSupport(target)) target.special = true;
  place(target.students, s);
  if (!from.students.length && !from.lessons) {
    data.classes = data.classes.filter(c => c !== from);
    if (classId === from.id) classId = 'all';
  }
}

/* 交流学級での番号を変え、番号の順の位置に並べ直す */
function setGuestNo(s, no) {
  const c = classOf(s);
  if (no) s.krNo = no; else { delete s.krNo; if (s.after === 'no') delete s.after; }
  c.students = c.students.filter(x => x !== s);
  place(c.students, s);
}

/* ---------- 操作 ---------- */
const exchangeChanges = {
  exchange: el => {
    const s = findStudent(el.dataset.id); setExchange(s, el.value);
    toast(s.kr ? `${s.name}: ${classOf(s).name} に交流で入れました。` : `${s.name}: ${classOf(s).name} に戻しました。`);
  },
  exchangeNo: el => {
    const no = readGuestNo(el.value);
    if (no === null) return 'view';
    setGuestNo(findStudent(el.dataset.id), no);
  },
  takes: el => { findStudent(el.dataset.id).off = !el.value; }
};
