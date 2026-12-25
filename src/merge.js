/* 先生ごとのファイルを、今のデータ(土台)にまとめる。
   片方だけに入っているものは足し、食い違うものは自動で決めずに先生が選ぶ */

/* キーの順番に左右されない比べ方をするための文字 */
const sortedJson = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
const slotGet = (o, path) => path.reduce((a, k) => (a == null ? undefined : a[k]), o);
function slotPut(st, path, value) {
  if (path[0] === 'periods' && !st.periods[path[1]]) st.periods[path[1]] = { hold: false, override: {}, reason: '', checked: '' };
  let o = st;
  for (const k of path.slice(0, -1)) o = o[k] || (o[k] = {});
  o[path[path.length - 1]] = value;
}

/* mine に files([{ label, d }])をまとめた結果を作る。mine は変えない。
   ok = 先生が「同じ」「加える」と認めた印、choice = 食い違いで選んだ値(どちらも画面の印の名前がキー) */
function planMerge(mine, files, { ok = {}, choice = {} } = {}) {
  const out = JSON.parse(JSON.stringify(mine)), s = out.settings;
  const plan = { data: out, rejected: [], used: [], asks: [], lost: [], notes: [], newItems: [], newClasses: [], conflicts: [], extras: [], counts: {}, settings: [], changes: 0 };
  const periods = periodList(s), termName = t => (periods.find(p => p.key === String(t)) || { label: `${t}学期` }).label;
  const newLessons = new Map(), cells = new Map(), checks = [], added = new Set();
  const classNow = st => out.classes.find(c => c.students.includes(st));
  const who = (st, cname) => `${cname} ${st.kr ? '交流' : ''}${st.no} ${st.name}`;
  /* 確かめてもらう点。認めていなければ false */
  const ask = (key, text) => { plan.asks.push({ key, text, on: !!ok[key] }); return !!ok[key]; };

  for (const { label, d } of files) {
    const bad = [['year', '年度'], ['grade', '学年'], ['subject', '教科']].filter(([k]) => plainText(d[k]) && plainText(mine[k]) && plainText(d[k]) !== plainText(mine[k]));
    if (d.isSample) { plan.rejected.push({ label, why: '架空の見本データです' }); continue; }
    if (bad.length) { plan.rejected.push({ label, why: `${bad.map(([k, n]) => `${n}(今のデータ: ${mine[k]}、ファイル: ${d[k]})`).join('、')}が違います` }); continue; }
    plan.used.push(label);
    if (sortedJson({ ...d.settings, cutsOk: 0 }) !== sortedJson({ ...mine.settings, cutsOk: 0 })) plan.settings.push(label);
    const people = d.classes.flatMap(c => c.students.map(st => ({ st, cname: c.name })));

    /* 観点は名前で合わせる */
    const vps = new Map(d.settings.viewpoints.map(v => [v.id, (s.viewpoints.find(x => plainText(x.name) === plainText(v.name)) || {}).id]));
    const vpName = id => (d.settings.viewpoints.find(v => v.id === id) || { name: '観点なし' }).name;

    /* 評価項目。配ったファイルから作ったものは id で、別々に作ったものは学期・観点・項目名で合わせる */
    const items = new Map(), taken = new Set();
    const filled = i => people.some(p => p.st.scores[i.id] !== undefined && p.st.scores[i.id] !== '');
    const live = d.items.filter(filled);
    for (const i of live) { const hit = out.items.find(x => x.id === i.id); if (hit) { items.set(i.id, hit); taken.add(hit); } }
    for (const i of live) {
      let hit = items.get(i.id);
      const name = `${termName(i.term)}の「${i.name}」`;
      if (!hit) {
        hit = out.items.find(x => !taken.has(x) && x.term === i.term && x.vp === vps.get(i.vp) && plainText(x.name) === plainText(i.name));
        if (hit) { items.set(i.id, hit); taken.add(hit); }
      }
      if (!hit) {
        if (!vps.get(i.vp) || i.term > s.terms) { plan.lost.push(`${label}: ${name}は、${vps.get(i.vp) ? '学期' : `観点「${vpName(i.vp)}」`}が今のデータにないので、点を入れません`); continue; }
        const item = { ...i, vp: vps.get(i.vp) };
        out.items.push(item); items.set(i.id, item); taken.add(item);
        plan.newItems.push(`${name}(${vpName(i.vp)}、満点${i.max}、${label} から)`);
        continue;
      }
      if (hit.max !== i.max) {
        items.delete(i.id);
        plan.lost.push(`${label}: ${name}の満点は${i.max}ですが、今のデータでは${hit.max}です。この項目の点は入れません`);
      } else if (plainText(hit.name) !== plainText(i.name) || hit.term !== i.term || hit.vp !== vps.get(i.vp)) {
        const mineVp = (s.viewpoints.find(v => v.id === hit.vp) || { name: '観点なし' }).name;
        if (!ask(`item:${label}:${i.id}`, `${label} の${name}(${vpName(i.vp)})を、今のデータの${termName(hit.term)}の「${hit.name}」(${mineVp})と同じ項目として入れる`)) items.delete(i.id);
      } else if (hit.weight !== i.weight) plan.notes.push(`${label}: ${name}の重みは${i.weight}ですが、今のデータの${hit.weight}を使います`);
    }

    /* 生徒。id、学籍番号と氏名、組と番号と氏名の順で合わせる */
    const now = out.classes.flatMap(c => c.students.map(st => ({ st, cname: c.name }))), pairs = [], used = new Set();
    const only = list => (list.length === 1 ? list[0] : null);
    const find = p => {
      const free = now.filter(x => !used.has(x.st)), byId = free.find(x => x.st.id === p.st.id);
      if (byId) return byId;
      const same = free.filter(x => plainText(x.st.name) === plainText(p.st.name) && !(x.st.sid && p.st.sid && x.st.sid !== p.st.sid));
      return only(same.filter(x => p.st.sid && x.st.sid === p.st.sid)) || only(same.filter(x => plainText(x.cname) === plainText(p.cname) && plainText(x.st.no) === plainText(p.st.no)));
    };
    const rest = [];
    /* id が合う生徒を先に決める */
    for (const byId of [true, false]) for (const p of byId ? people : rest.splice(0)) {
      const hit = byId ? now.find(x => x.st.id === p.st.id) : find(p);
      if (!hit) { rest.push(p); continue; }
      used.add(hit.st);
      const nameOk = plainText(hit.st.name) === plainText(p.st.name) || ask(`name:${label}:${p.st.id}`, `${label} の ${who(p.st, p.cname)} を、今のデータの ${who(hit.st, hit.cname)} と同じ生徒として入れる`);
      if (nameOk) pairs.push({ from: p.st, to: hit.st });
      if (nameOk && (hit.cname !== p.cname || !!hit.st.off !== !!p.st.off)) plan.notes.push(`${label}: ${who(p.st, p.cname)}${p.st.off ? '(授業を受けていない)' : ''}は、今のデータの扱い(${hit.cname}${hit.st.off ? '・授業を受けていない' : ''})のままにします`);
    }
    /* 今のデータにない組は、組ごと加える */
    const before = new Set(out.classes.map(c => c.name)), names = new Set(now.map(x => plainText(x.st.name)));
    for (const c of d.classes) {
      const list = rest.filter(p => p.cname === c.name);
      if (!list.length) continue;
      if (before.has(c.name)) { plan.lost.push(`${label}: ${list.map(p => who(p.st, c.name)).join('、')} は、今のデータの名簿にいないので入れません`); continue; }
      const dup = list.filter(p => names.has(plainText(p.st.name)));
      if (dup.length && !ask(`class:${label}:${c.name}`, `${label} の ${c.name}(${list.length}人)を新しい組として加える。同じ氏名の生徒がもういます: ${dup.map(p => p.st.name).join('、')}`)) continue;
      const students = list.map(p => {
        const st = { ...JSON.parse(JSON.stringify(p.st)), scores: {}, periods: {}, memo: '', skip: false, flag: false, moved: false };
        delete st.attend;
        pairs.push({ from: p.st, to: st }); added.add(st);
        return st;
      });
      out.classes.push({ ...c, id: out.classes.some(x => x.id === c.id) ? `${c.id}-${out.classes.length}` : c.id, students });
      plan.newClasses.push(`${c.name}(${students.length}人、${label} から)`);
    }

    /* 授業の日。配ったファイルから入れたものは id で、別々に入れたものは日付と校時で合わせる */
    const lessons = new Map();
    for (const c of d.classes) {
      if (!(c.lessons || []).length) continue;
      const to = out.classes.find(x => plainText(x.name) === plainText(c.name)) || out.classes.find(x => x.id === c.id);
      if (!to) { plan.lost.push(`${label}: ${c.name} の授業の日(${c.lessons.length}回)は、今のデータにこの組がないので入れません`); continue; }
      for (const l of c.lessons) {
        const list = to.lessons || [];
        let hit = list.find(x => x.id === l.id) || list.find(x => x.date === l.date && x.koma === l.koma);
        if (hit && lessonText(hit) !== lessonText(l)) plan.notes.push(`${label}: ${to.name} の ${lessonText(l)} の授業は、今のデータの日付(${lessonText(hit)})のままにします`);
        if (!hit) {
          if (l.term > s.terms) { plan.lost.push(`${label}: ${to.name} の ${lessonText(l)} の授業は、学期が今のデータにないので入れません`); continue; }
          hit = { ...l };
          to.lessons = [...list, hit].sort(lessonOrder);
          newLessons.set(to.name, (newLessons.get(to.name) || 0) + 1); plan.changes++;
        }
        lessons.set(l.id, { to: hit.id, text: `${to.name} ${lessonText(hit)} の授業` });
      }
    }

    /* 生徒ごとの中身 */
    for (const { from, to } of pairs) {
      const put = (path, value, text, item) => {
        if (value === undefined || value === null || value === '' || value === false) return;
        const key = JSON.stringify([to.id, ...path]);
        if (!cells.has(key)) {
          const old = slotGet(to, path);
          cells.set(key, { key, st: to, path, text, item, values: old === undefined || old === null || old === '' || old === false ? [] : [{ v: old, from: ['今のデータ'] }] });
        }
        const cell = cells.get(key), hit = cell.values.find(x => x.v === value);
        if (hit) hit.from.push(label); else cell.values.push({ v: value, from: [label] });
      };
      for (const [id, item] of items) {
        const v = from.scores[id];
        if (v === undefined || v === '') continue;
        if (v !== '免' && !(typeof v === 'number' && v >= 0 && v <= item.max)) { plan.lost.push(`${label}: ${from.name} の「${item.name}」の点「${v}」は読めないので入れません`); continue; }
        put(['scores', item.id], v, `${termName(item.term)} ${item.name}`, item);
      }
      for (const [id, mark] of Object.entries(from.attend || {})) if (lessons.has(id)) put(['attend', lessons.get(id).to], ATTEND[mark] && mark, `${lessons.get(id).text} 出欠`);
      put(['memo'], String(from.memo || ''), 'メモ');
      for (const [k, text] of [['skip', '飛ばす'], ['flag', '気になる'], ['moved', '転出']]) put([k], !!from[k], text);
      for (const { key: p, label: text } of periods) {
        const state = (from.periods || {})[p];
        if (!state) continue;
        put(['periods', p, 'hold'], !!state.hold, `${text} 保留`);
        put(['periods', p, 'reason'], String(state.reason || ''), `${text} 理由`);
        for (const scale of [3, 5]) for (const [k, v] of Object.entries((state.override || {})[scale] || {})) {
          if (k === 'h' ? ![1, 2, 3, 4, 5].includes(v) : !GRADES[scale].includes(v)) continue;
          const vp = k === 'h' ? 'h' : vps.get(k);
          if (vp) put(['periods', p, 'override', scale, vp], v, `${text} ${k === 'h' ? '評定' : vpName(k)}の手直し`);
          else plan.lost.push(`${label}: ${from.name} の${text}「${vpName(k)}」の手直しは、観点が今のデータにないので入れません`);
        }
        if (state.checked) checks.push({ st: to, p, sign: state.checked });
      }
    }
  }

  plan.newLessons = [...newLessons].map(([name, n]) => `${name} の授業の日 ${n}回`);
  out.classes.sort((a, b) => a.name.localeCompare(b.name, 'ja', { numeric: true }));
  for (const c of cells.values()) {
    const cname = classNow(c.st).name;
    let pick = c.values[0];
    if (c.values.length > 1) {
      pick = c.values.find(x => JSON.stringify(x.v) === choice[c.key]);
      plan.conflicts.push({ key: c.key, who: who(c.st, cname), text: c.text, values: c.values, chosen: pick ? choice[c.key] : '' });
    }
    if (!pick || pick.from[0] === '今のデータ') continue;
    slotPut(c.st, c.path, pick.v); plan.changes++;
    if (c.path[0] === 'scores') {
      if (c.values.length === 1) { const n = plan.counts[cname] || (plan.counts[cname] = {}); n[pick.from[0]] = (n[pick.from[0]] || 0) + 1; }
    } else plan.extras.push(`${who(c.st, cname)}: ${c.text}${typeof pick.v === 'boolean' ? '' : `「${pick.v}」`}(${pick.from[0]})`);
  }
  /* 「確認済み」は、まとめた後の中身が確認したときと同じ生徒にだけ付く */
  for (const { st, p, sign } of checks) {
    if (periodState(st, p).checked === sign) continue;
    if (signature(st, periodState(st, p), evaluatePeriod(st, out.items, s, p)) === sign) { slotPut(st, ['periods', p, 'checked'], sign); plan.changes++; }
  }
  plan.changes += plan.newClasses.length;
  plan.left = plan.conflicts.filter(c => !c.chosen).length;
  return plan;
}

/* 成績を付ける生徒の、点の入っていない欄の数(重み0の項目は数えない) */
const blankCount = (students, items) => students.filter(st => !isAway(st)).reduce((a, st) => a + items.filter(i => i.weight > 0 && (st.scores[i.id] === undefined || st.scores[i.id] === '')).length, 0);
const scoreCount = (students, items) => students.reduce((a, st) => a + items.filter(i => st.scores[i.id] !== undefined && st.scores[i.id] !== '').length, 0);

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
  const sources = [...new Set(p.conflicts.flatMap(c => c.values.flatMap(v => v.from)))];
  const rows = out.classes.map(c => {
    const old = data.classes.find(x => x.id === c.id), blank = blankCount(c.students, out.items);
    return `<tr><td>${esc(c.name)}</td><td class="num">${old ? scoreCount(old.students, data.items) : '—'}</td>${p.used.map(l => { const n = (p.counts[c.name] || {})[l]; return `<td class="num">${n ? `<b>+${n}</b>` : '—'}</td>`; }).join('')}<td class="num">${scoreCount(c.students, out.items)}</td><td class="num">${blank ? `<span class="tag">${blank}</span>` : '0'}</td></tr>`;
  }).join('');
  return `<section id="merge"><h2>先生ごとのファイルを1つにまとめる</h2>
<p class="note">まだ何も入れていません。今のデータ(${esc(titleParts(data).join(' ') || '名前なし')})に、下の内容を足します。片方だけに入っている点は、入っている方を使います。先生が点を消して空欄にしたことは伝わらないので、今のデータでも消してください。</p>
${rejected.length ? `<div class="alert bad"><b>まとめないファイル ${rejected.length}件</b>${list(rejected.map(x => `${x.label}: ${x.why}`))}</div>` : ''}
${p.used.length ? `<div class="scroll"><table id="mgTable"><tr><th>クラス</th><th>今ある点の数</th>${p.used.map(l => `<th>${esc(l)}</th>`).join('')}<th>まとめた後の数</th><th>空欄</th></tr>${rows}</table></div>` : ''}
${p.lost.length ? `<div class="alert bad"><b>入れられないもの ${p.lost.length}件</b>${list(p.lost)}</div>` : ''}
${p.asks.length ? `<div class="alert bad"><b>確かめるもの ${p.asks.length}件</b>(正しいときだけ印を付けると入ります)<ul class="list">${p.asks.map(a => `<li><label><input type="checkbox" data-act="mgOk" data-key="${esc(a.key)}"${a.on ? ' checked' : ''}> ${esc(a.text)}</label></li>`).join('')}</ul></div>` : ''}
${p.settings.length ? `<div class="alert">基準などの設定が、今のデータと違うファイルがあります: ${esc(p.settings.join('、'))}。評価は、今のデータの設定で計算し直します。</div>` : ''}
${p.newClasses.length || p.newItems.length || p.newLessons.length ? `<div class="alert">新しく加わるもの${list([...p.newClasses, ...p.newItems, ...p.newLessons])}</div>` : ''}
${p.notes.length ? `<details><summary>今のデータの方を使うもの ${p.notes.length}件</summary>${list(p.notes)}</details>` : ''}
${p.extras.length ? `<details><summary>点のほかに入るもの(出欠・保留・手直し・メモなど) ${p.extras.length}件</summary>${list(p.extras)}</details>` : ''}
${p.conflicts.length ? `<h3>食い違い ${p.conflicts.length}か所${p.left ? `(まだ選んでいない ${p.left}か所)` : '(すべて選びました)'}</h3>
<p>どちらを使うか選んでください。まとめて選ぶ: ${sources.map(l => `<button data-act="mgAll" data-from="${esc(l)}">すべて「${esc(l)}」</button>`).join(' ')}</p>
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
