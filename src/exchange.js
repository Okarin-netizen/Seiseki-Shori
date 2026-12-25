/* 特別支援学級と交流学級 */
const isSupport = c => c.special ?? isSupportName(c.name);
const plainClasses = () => data.classes.filter(c => !isSupport(c));
const OFF_LABEL = '授業を受けていない(成績を付けない)';
function viewSupport() {
  const list = data.classes.flatMap(c => c.students.filter(s => s.kr || s.off || isSupport(c)).map(s => ({ s, c })));
  if (!list.length) return '';
  list.sort((a, b) => homeOf(a.s).localeCompare(homeOf(b.s), 'ja', { numeric: true }) || Number(a.s.no) - Number(b.s.no));
  return `<section id="support"><h2>特別支援学級の生徒の交流学級(${list.length}人)</h2>
<p class="note">交流学級を選ぶと、その学級の最後に「交流」と付けて並び、一緒に得点と成績を付けられます。授業を受けていない生徒は、得点の表・要確認・人数・校務に貼る表から外れます。入れた得点は、選び直しても消えません。</p>
<div class="scroll" style="max-height:50vh"><table><tr><th>所属</th><th>番号</th><th>氏名</th><th>成績を付ける学級</th></tr>
${list.map(({ s, c }) => { const now = s.off ? 'off' : s.kr || !isSupport(c) ? c.id : 'own'; return `<tr><td>${esc(homeOf(s))}</td><td>${esc(s.no)}</td><td>${esc(s.name)}</td><td><select data-act="exchange" data-id="${s.id}" aria-label="${esc(s.name)}の成績を付ける学級">${option('own', '特別支援学級のまま', now)}${plainClasses().map(x => option(x.id, `${x.name} で交流`, now)).join('')}${option('off', OFF_LABEL, now)}</select></td></tr>`; }).join('')}</table></div></section>`;
}
const homeOf = s => s.home || classOf(s).name;
/* value は 'own'(特別支援学級のまま)、'off'(授業を受けていない)、交流学級の id */
function setExchange(s, value) {
  const from = classOf(s), home = homeOf(s), to = data.classes.find(c => c.id === value);
  s.off = value === 'off'; s.kr = !!to;
  delete s.after;
  if (to) s.home = home; else delete s.home;
  from.students = from.students.filter(x => x !== s);
  const target = to || (from.name === home ? from : classNamed(home));
  if (!to && !isSupport(target)) target.special = true;
  place(target.students, s);
  if (!from.students.length && !from.lessons) {
    data.classes = data.classes.filter(c => c !== from);
    if (classId === from.id) classId = 'all';
  }
}

/* ---------- 操作 ---------- */
const exchangeChanges = {
  exchange: el => {
    const s = findStudent(el.dataset.id); setExchange(s, el.value);
    toast(s.off ? `${s.name}: 授業を受けていない生徒として、成績の対象から外しました。` : s.kr ? `${s.name}: ${classOf(s).name} に交流で入れました。` : `${s.name}: ${classOf(s).name} に戻しました。`);
  }
};
