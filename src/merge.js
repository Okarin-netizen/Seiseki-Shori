/* 先生ごとのファイルを、今のデータ(土台)にまとめる。
   片方だけに入っているものは足し、食い違うものは自動で決めずに先生が選ぶ */

/* キーの順番に左右されない比べ方をするための文字 */
const sortedJson = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
const slotGet = (o, path) => path.reduce((a, k) => (a == null ? undefined : a[k]), o);
function slotPut(st, path, value) {
  if (path[0] === 'periods' && !st.periods[path[1]]) st.periods[path[1]] = newPeriodState();
  let o = st;
  for (const k of path.slice(0, -1)) o = o[k] || (o[k] = {});
  o[path[path.length - 1]] = value;
}
const isEmpty = v => v === undefined || v === null || v === '' || v === false;
const deepCopy = v => JSON.parse(JSON.stringify(v));
/* 年度・学年・教科。まとめるときと保存するときに確かめる */
const DATA_KEYS = [['year', '年度'], ['grade', '学年'], ['subject', '教科']];
const MINE = '今のデータ';

/* mine に files([{ label, d }])をまとめた結果を作る。mine は変えない。
   ok = 先生が「同じ」「加える」と認めた印、choice = 食い違いで選んだ値(どちらも画面の印の名前がキー)。
   ファイルごとに「項目 → 生徒 → 組 → 授業の日 → 生徒の中身」の順に照らし合わせ、最後に使う値を決める */
function planMerge(mine, files, { ok = {}, choice = {} } = {}) {
  const out = deepCopy(mine);
  const plan = { data: out, rejected: [], used: [], asks: [], lost: [], notes: [], newItems: [], newClasses: [], conflicts: [], extras: [], counts: {}, settings: [], changes: 0 };
  const periods = periodList(out.settings), newLessons = new Map();
  /* まとめる間、下の関数で一緒に使うもの。cells は入れる欄ごとの値の候補、checks は「確認済み」の目印 */
  const job = {
    mine, out, plan, choice, periods, newLessons, cells: new Map(), checks: [],
    termName: t => (periods.find(p => p.key === String(t)) || { label: `${t}学期` }).label,
    /* 確かめてもらう点。認めていなければ false */
    ask: (key, text) => { plan.asks.push({ key, text, on: !!ok[key] }); return !!ok[key]; }
  };
  for (const { label, d } of files) {
    const why = rejectReason(mine, d);
    if (why) plan.rejected.push({ label, why }); else mergeFile(job, label, d);
  }
  plan.newLessons = [...newLessons].map(([name, n]) => `${name} の授業の日 ${n}回`);
  out.classes.sort((a, b) => compareNames(a.name, b.name));
  settleCells(job);
  settleChecks(job);
  plan.changes += plan.newClasses.length;
  plan.left = plan.conflicts.filter(c => !c.chosen).length;
  return plan;
}
/* まとめてはいけないファイルなら理由を返す */
function rejectReason(mine, d) {
  if (d.isSample) return '架空の見本データです';
  const bad = DATA_KEYS.filter(([k]) => plainText(d[k]) && plainText(mine[k]) && plainText(d[k]) !== plainText(mine[k]));
  return bad.length ? `${bad.map(([k, n]) => `${n}(${MINE}: ${mine[k]}、ファイル: ${d[k]})`).join('、')}が違います` : '';
}
const mergeWho = (st, cname) => `${cname} ${st.kr ? '交流' : ''}${st.no} ${st.name}`;
const vpNameIn = (viewpoints, id) => (viewpoints.find(v => v.id === id) || { name: '観点なし' }).name;

function mergeFile(job, label, d) {
  const { mine, out, plan } = job;
  plan.used.push(label);
  if (sortedJson({ ...d.settings, cutsOk: 0 }) !== sortedJson({ ...mine.settings, cutsOk: 0 })) plan.settings.push(label);
  /* 観点は名前で合わせる */
  const vps = new Map(d.settings.viewpoints.map(v => [v.id, (out.settings.viewpoints.find(x => plainText(x.name) === plainText(v.name)) || {}).id]));
  const file = { label, d, vps, people: peopleOf(d), vpName: id => vpNameIn(d.settings.viewpoints, id) };
  const items = matchItems(job, file);
  const { pairs, rest } = matchPeople(job, file);
  pairs.push(...addClasses(job, file, rest));
  const lessons = matchLessons(job, file);
  for (const pair of pairs) collectCells(job, file, pair, items, lessons);
}
const peopleOf = d => d.classes.flatMap(c => c.students.map(st => ({ st, cname: c.name })));

/* 評価項目。配ったファイルから作ったものは id で、別々に作ったものは学期・観点・項目名で合わせる。
   返すのは、点を入れる項目だけの Map(ファイルの項目の id → 今のデータの項目) */
function matchItems({ out, plan, termName, ask }, { label, d, vps, people, vpName }) {
  const items = new Map(), taken = new Set();
  const use = (i, hit) => { items.set(i.id, hit); taken.add(hit); };
  const live = d.items.filter(i => people.some(p => !isBlankScore(p.st.scores[i.id])));
  for (const i of live) { const hit = out.items.find(x => x.id === i.id); if (hit) use(i, hit); }
  for (const i of live) {
    const name = `${termName(i.term)}の「${i.name}」`, vp = vps.get(i.vp);
    if (!items.has(i.id)) {
      const same = out.items.find(x => !taken.has(x) && x.term === i.term && x.vp === vp && plainText(x.name) === plainText(i.name));
      if (same) use(i, same);
    }
    const hit = items.get(i.id);
    if (!hit) {
      if (!vp || i.term > out.settings.terms) { plan.lost.push(`${label}: ${name}は、${vp ? '学期' : `観点「${vpName(i.vp)}」`}が今のデータにないので、点を入れません`); continue; }
      const item = { ...i, vp };
      out.items.push(item); use(i, item);
      plan.newItems.push(`${name}(${vpName(i.vp)}、満点${i.max}、${label} から)`);
    } else if (hit.max !== i.max) {
      items.delete(i.id);
      plan.lost.push(`${label}: ${name}の満点は${i.max}ですが、今のデータでは${hit.max}です。この項目の点は入れません`);
    } else if (plainText(hit.name) !== plainText(i.name) || hit.term !== i.term || hit.vp !== vp) {
      if (!ask(`item:${label}:${i.id}`, `${label} の${name}(${vpName(i.vp)})を、今のデータの${termName(hit.term)}の「${hit.name}」(${vpNameIn(out.settings.viewpoints, hit.vp)})と同じ項目として入れる`)) items.delete(i.id);
    } else if (hit.weight !== i.weight) plan.notes.push(`${label}: ${name}の重みは${i.weight}ですが、今のデータの${hit.weight}を使います`);
  }
  return items;
}

/* 生徒。id、学籍番号と氏名、組と番号と氏名の順で合わせる。rest は合う生徒がいなかった人 */
function matchPeople({ out, plan, ask }, { label, people }) {
  const now = peopleOf(out), used = new Set(), pairs = [], noId = [], rest = [];
  const only = list => (list.length === 1 ? list[0] : null);
  const find = p => {
    const same = now.filter(x => !used.has(x.st) && plainText(x.st.name) === plainText(p.st.name) && !(x.st.sid && p.st.sid && x.st.sid !== p.st.sid));
    return only(same.filter(x => p.st.sid && x.st.sid === p.st.sid)) || only(same.filter(x => plainText(x.cname) === plainText(p.cname) && plainText(x.st.no) === plainText(p.st.no)));
  };
  const pair = (p, hit) => {
    used.add(hit.st);
    const who = mergeWho(p.st, p.cname);
    if (plainText(hit.st.name) !== plainText(p.st.name) && !ask(`name:${label}:${p.st.id}`, `${label} の ${who} を、今のデータの ${mergeWho(hit.st, hit.cname)} と同じ生徒として入れる`)) return;
    pairs.push({ from: p.st, to: hit.st });
    if (hit.cname !== p.cname || !!hit.st.off !== !!p.st.off) plan.notes.push(`${label}: ${who}${p.st.off ? '(授業を受けていない)' : ''}は、今のデータの扱い(${hit.cname}${hit.st.off ? '・授業を受けていない' : ''})のままにします`);
  };
  /* id が合う生徒を先に決める */
  for (const p of people) { const hit = now.find(x => x.st.id === p.st.id); if (hit) pair(p, hit); else noId.push(p); }
  for (const p of noId) { const hit = find(p); if (hit) pair(p, hit); else rest.push(p); }
  return { pairs, rest };
}
/* 今のデータにない組は、組ごと加える。加えた生徒の組み合わせを返す */
function addClasses({ out, plan, ask }, { label, d }, rest) {
  const pairs = [], before = new Set(out.classes.map(c => c.name)), names = new Set(allStudents(out).map(s => plainText(s.name)));
  for (const c of d.classes) {
    const list = rest.filter(p => p.cname === c.name);
    if (!list.length) continue;
    if (before.has(c.name)) { plan.lost.push(`${label}: ${list.map(p => mergeWho(p.st, c.name)).join('、')} は、今のデータの名簿にいないので入れません`); continue; }
    const dup = list.filter(p => names.has(plainText(p.st.name)));
    if (dup.length && !ask(`class:${label}:${c.name}`, `${label} の ${c.name}(${list.length}人)を新しい組として加える。同じ氏名の生徒がもういます: ${dup.map(p => p.st.name).join('、')}`)) continue;
    const students = list.map(p => {
      const st = { ...deepCopy(p.st), scores: {}, periods: {}, memo: '', skip: false, flag: false, moved: false };
      delete st.attend;
      pairs.push({ from: p.st, to: st });
      return st;
    });
    out.classes.push({ ...c, id: out.classes.some(x => x.id === c.id) ? `${c.id}-${out.classes.length}` : c.id, students });
    plan.newClasses.push(`${c.name}(${students.length}人、${label} から)`);
  }
  return pairs;
}
/* 授業の日。配ったファイルから入れたものは id で、別々に入れたものは日付と校時で合わせる */
function matchLessons({ out, plan, newLessons }, { label, d }) {
  const lessons = new Map();
  for (const c of d.classes) {
    if (!(c.lessons || []).length) continue;
    const to = out.classes.find(x => plainText(x.name) === plainText(c.name)) || out.classes.find(x => x.id === c.id);
    if (!to) { plan.lost.push(`${label}: ${c.name} の授業の日(${c.lessons.length}回)は、今のデータにこの組がないので入れません`); continue; }
    for (const l of c.lessons) {
      const list = to.lessons || [];
      let hit = list.find(x => x.id === l.id) || list.find(x => x.date === l.date && x.koma === l.koma);
      if (hit && lessonText(hit) !== lessonText(l)) plan.notes.push(`${label}: ${to.name} の ${lessonText(l)} の授業は、今のデータの日付(${lessonText(hit)})のままにします`);
      if (!hit && l.term > out.settings.terms) { plan.lost.push(`${label}: ${to.name} の ${lessonText(l)} の授業は、学期が今のデータにないので入れません`); continue; }
      if (!hit) {
        hit = { ...l };
        to.lessons = [...list, hit].sort(lessonOrder);
        newLessons.set(to.name, (newLessons.get(to.name) || 0) + 1); plan.changes++;
      }
      lessons.set(l.id, { to: hit.id, text: `${to.name} ${lessonText(hit)} の授業` });
    }
  }
  return lessons;
}

/* 1人分の中身を、入れる欄ごとの候補(job.cells)に足す */
function collectCells(job, file, { from, to }, items, lessons) {
  const { plan, cells, termName } = job, { label } = file;
  const put = (path, value, text) => {
    if (isEmpty(value)) return;
    const key = JSON.stringify([to.id, ...path]);
    if (!cells.has(key)) {
      const old = slotGet(to, path);
      cells.set(key, { key, st: to, path, text, values: isEmpty(old) ? [] : [{ v: old, from: [MINE] }] });
    }
    const { values } = cells.get(key), hit = values.find(x => x.v === value);
    if (hit) hit.from.push(label); else values.push({ v: value, from: [label] });
  };
  for (const [id, item] of items) {
    const v = from.scores[id];
    if (isBlankScore(v)) continue;
    if (v !== '免' && !(typeof v === 'number' && v >= 0 && v <= item.max)) { plan.lost.push(`${label}: ${from.name} の「${item.name}」の点「${v}」は読めないので入れません`); continue; }
    put(['scores', item.id], v, `${termName(item.term)} ${item.name}`);
  }
  for (const [id, mark] of Object.entries(from.attend || {})) if (lessons.has(id)) put(['attend', lessons.get(id).to], ATTEND[mark] && mark, `${lessons.get(id).text} 出欠`);
  put(['memo'], String(from.memo || ''), 'メモ');
  for (const [k, text] of [['skip', '飛ばす'], ['flag', '気になる'], ['moved', '転出']]) put([k], !!from[k], text);
  for (const period of job.periods) if ((from.periods || {})[period.key]) collectPeriod(job, file, { from, to }, period, put);
}
/* 期間ごとの保留・理由・手直し */
function collectPeriod({ plan, checks }, { label, vps, vpName }, { from, to }, { key: p, label: text }, put) {
  const state = from.periods[p];
  put(['periods', p, 'hold'], !!state.hold, `${text} 保留`);
  put(['periods', p, 'reason'], String(state.reason || ''), `${text} 理由`);
  for (const scale of [3, 5]) for (const [k, v] of Object.entries(overridesOf(state, scale))) {
    if (!(k === 'h' ? HYOTEI : GRADES[scale]).includes(v)) continue;
    const vp = k === 'h' ? 'h' : vps.get(k);
    if (vp) put(['periods', p, 'override', scale, vp], v, `${text} ${k === 'h' ? '評定' : vpName(k)}の手直し`);
    else plan.lost.push(`${label}: ${from.name} の${text}「${vpName(k)}」の手直しは、観点が今のデータにないので入れません`);
  }
  if (state.checked) checks.push({ st: to, p, sign: state.checked });
}
/* 候補が1つの欄はその値を入れ、食い違う欄は先生が選んだ値だけを入れる */
function settleCells({ out, plan, cells, choice }) {
  for (const { key, st, path, text, values } of cells.values()) {
    const cname = out.classes.find(c => c.students.includes(st)).name, conflict = values.length > 1;
    const pick = conflict ? values.find(x => JSON.stringify(x.v) === choice[key]) : values[0];
    if (conflict) plan.conflicts.push({ key, who: mergeWho(st, cname), text, values, chosen: pick ? choice[key] : '' });
    if (!pick || pick.from[0] === MINE) continue;
    slotPut(st, path, pick.v); plan.changes++;
    if (path[0] !== 'scores') plan.extras.push(`${mergeWho(st, cname)}: ${text}${typeof pick.v === 'boolean' ? '' : `「${pick.v}」`}(${pick.from[0]})`);
    else if (!conflict) { const n = plan.counts[cname] || (plan.counts[cname] = {}); n[pick.from[0]] = (n[pick.from[0]] || 0) + 1; }
  }
}
/* 「確認済み」は、まとめた後の中身が確認したときと同じ生徒にだけ付く */
function settleChecks({ out, plan, checks }) {
  for (const { st, p, sign } of checks) {
    if (periodState(st, p).checked === sign) continue;
    if (signature(st, periodState(st, p), evaluatePeriod(st, out.items, out.settings, p)) === sign) { slotPut(st, ['periods', p, 'checked'], sign); plan.changes++; }
  }
}

const isBlankScore = v => v === undefined || v === '';
/* 成績を付ける生徒の、点の入っていない欄の数(重み0の項目は数えない) */
const blankCount = (students, items) => students.filter(st => !isAway(st)).reduce((a, st) => a + items.filter(i => i.weight > 0 && isBlankScore(st.scores[i.id])).length, 0);
const scoreCount = (students, items) => students.reduce((a, st) => a + items.filter(i => !isBlankScore(st.scores[i.id])).length, 0);

/* ---------- 画面(「データと控え」の中) ---------- */
let mergeState = null; /* { book, files, bad, ok, choice }。控えにもファイルにも残さない */
const mergeNow = () => { if (mergeState && mergeState.book !== data.id) mergeState = null; return mergeState; };
const mergePlan = () => planMerge(data, mergeState.files, mergeState);

async function readMergeFiles(list) {
  const state = { book: data.id, files: [], bad: [], ok: {}, choice: {} };
  for (const f of list) {
    try {
      const got = await readSaved(f);
      if (!got) { state.bad.push({ label: f.name, why: 'パスワードを入れなかったので、開いていません' }); continue; }
      const d = got.next, same = state.files.filter(x => x.name === f.name).length;
      state.files.push({ name: f.name, label: baseName(f.name) + (same ? `(${same + 1})` : ''), d });
    } catch (e) { state.bad.push({ label: f.name, why: 'このアプリの保存ファイルとして読めません' }); }
  }
  if (state.book !== data.id) return;
  mergeState = state; tab = 'data'; render();
  /* 画面の上の帯に見出しが隠れないようにする */
  $('#merge').style.scrollMarginTop = `${$('header').offsetHeight + 8}px`;
  $('#merge').scrollIntoView();
}
function viewMerge() {
  const ready = data.classes.length && !data.isSample;
  if (!mergeNow()) return `<section id="merge">${fold('merge', '先生ごとのファイルを1つにまとめる', '担当クラスを分けて入れたときに使います', `<ol><li>名簿・評価項目・基準を入れたファイルを1つ作り、ほかの先生に配る</li><li>それぞれの先生が「ファイルを開く」で開き、担当の分を入れて「別名で保存」する(例: 2年_技術_1組2組.seiseki)</li><li>まとめる先生が、もとのデータを開いた状態で、集めたファイルを下のボタンからまとめて選ぶ</li></ol>
<p><button class="primary" data-act="mgPick"${ready ? '' : ' disabled'}>集めたファイルを選ぶ(いくつでも)</button> <span class="note">${ready ? '入れる前に、何が入るかを確かめられます。' : '先に、もとになるデータを開いてください。'}</span></p>`)}</section>`;
  const p = mergePlan(), out = p.data, rejected = [...mergeState.bad, ...p.rejected];
  const list = a => `<ul class="list">${a.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
  const show = v => (typeof v === 'string' ? `「${v}」` : v);
  const sources = uniq(p.conflicts.flatMap(c => c.values.flatMap(v => v.from)));
  const rows = out.classes.map(c => {
    const old = data.classes.find(x => x.id === c.id), blank = blankCount(c.students, out.items);
    return `<tr><td>${esc(c.name)}</td><td class="num">${old ? scoreCount(old.students, data.items) : '—'}</td>${p.used.map(l => { const n = (p.counts[c.name] || {})[l]; return `<td class="num">${n ? `<b>+${n}</b>` : '—'}</td>`; }).join('')}<td class="num">${scoreCount(c.students, out.items)}</td><td class="num">${blank ? `<span class="tag">${blank}</span>` : '0'}</td></tr>`;
  }).join('');
  return `<section id="merge"><h2>先生ごとのファイルを1つにまとめる</h2>
<p class="note">まだ何も入れていません。今のデータ(${esc(dataTitle() || '名前なし')})に、下の内容を足します。片方だけに入っている点は、入っている方を使います。先生が点を消して空欄にしたことは伝わらないので、今のデータでも消してください。</p>
${rejected.length ? `<div class="alert bad"><b>まとめないファイル ${rejected.length}件</b>${list(rejected.map(x => `${x.label}: ${x.why}`))}</div>` : ''}
${p.used.length ? `<div class="scroll"><table id="mgTable"><tr><th>クラス</th><th class="num">今ある点の数</th>${p.used.map(l => `<th class="num">${esc(l)}</th>`).join('')}<th class="num">まとめた後の数</th><th class="num">空欄</th></tr>${rows}</table></div>` : ''}
${p.lost.length ? `<div class="alert bad"><b>入れられないもの ${p.lost.length}件</b>${list(p.lost)}</div>` : ''}
${p.asks.length ? `<div class="alert bad"><b>確かめるもの ${p.asks.length}件</b>(正しいときだけ印を付けると入ります)<ul class="list">${p.asks.map(a => `<li><label><input type="checkbox" data-act="mgOk" data-key="${esc(a.key)}"${a.on ? ' checked' : ''}> ${esc(a.text)}</label></li>`).join('')}</ul></div>` : ''}
${p.settings.length ? `<div class="alert">基準などの設定が、今のデータと違うファイルがあります: ${esc(p.settings.join('、'))}。評価は、今のデータの設定で計算し直します。</div>` : ''}
${p.newClasses.length || p.newItems.length || p.newLessons.length ? `<div class="alert">新しく加わるもの${list([...p.newClasses, ...p.newItems, ...p.newLessons])}</div>` : ''}
${p.notes.length ? `<details><summary>今のデータの方を使うもの ${p.notes.length}件</summary>${list(p.notes)}</details>` : ''}
${p.extras.length ? `<details><summary>点のほかに入るもの(出欠・保留・手直し・メモなど) ${p.extras.length}件</summary>${list(p.extras)}</details>` : ''}
${p.conflicts.length ? `<h3>食い違い ${p.conflicts.length}か所 <span class="sub">${p.left ? `まだ選んでいない ${p.left}か所` : 'すべて選びました'}</span></h3>
<p>どちらを使うか選んでください。<span class="lead" style="margin-left:16px">まとめて選ぶ</span>${sources.map(l => `<button data-act="mgAll" data-from="${esc(l)}">すべて「${esc(l)}」</button>`).join(' ')}</p>
<div class="scroll" style="max-height:45vh"><table id="mgDiff"><tr><th>生徒</th><th>内容</th><th>使う方</th></tr>${p.conflicts.map(c => `<tr><td>${esc(c.who)}</td><td>${esc(c.text)}</td><td><select data-act="mgChoice" data-key="${esc(c.key)}"><option value="">選んでください</option>${c.values.map(v => { const j = JSON.stringify(v.v); return `<option value="${esc(j)}"${j === c.chosen ? ' selected' : ''}>${esc(show(v.v))} ← ${esc(v.from.join('、'))}</option>`; }).join('')}</select></td></tr>`).join('')}</table></div>` : ''}
<p><button class="primary" data-act="mgRun"${p.left || !p.changes ? ' disabled' : ''}>この内容でまとめる</button> <button data-act="mgCancel">やめる</button>${p.left ? ' <span class="note">食い違いをすべて選ぶと押せます。</span>' : !p.changes ? ' <span class="note">新しく入るものがありません。</span>' : ''}</p></section>`;
}
const mergeChanges = {
  mgOk: el => { mergeState.ok[el.dataset.key] = el.checked; return 'view'; },
  mgChoice: el => { mergeState.choice[el.dataset.key] = el.value; return 'view'; }
};
const mergeClicks = {
  mgPick: () => { $('#mergeFiles').click(); return false; },
  mgAll: el => { for (const c of mergePlan().conflicts) { const v = c.values.find(x => x.from.includes(el.dataset.from)); if (v) mergeState.choice[c.key] = JSON.stringify(v.v); } },
  mgRun: () => {
    const p = mergePlan();
    if (p.left || !p.changes) return false;
    data = p.data; mergeState = null; pasteLog = null; scoreImport = null; importState = null; editId = null; changed();
    toast(`${p.used.length}つのファイルをまとめました。「ファイルに保存」で残してください。`);
  },
  mgCancel: () => { mergeState = null; }
};
