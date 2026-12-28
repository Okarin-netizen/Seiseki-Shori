/* 「2 得点」の画面: 評価項目と得点の表、点の入力、打ち間違いの知らせ */
let itemsOpen = false;
let exemptNote = false; /* 打った「欠」を「免」として入れたことの知らせ */

function viewScores() {
  if (scoreImport) return viewScoreImport();
  if (!data.classes.length) return noRoster();
  const students = viewStudents().filter(x => !x.off), shown = shownItems(), hasVps = data.settings.viewpoints.length > 0;
  const top = `${heading(`${esc(viewName())}の得点`, periodLabel(period))}${testAddForm(!shown.length)}${shown.length ? '' : itemCopyButtons()}
${shown.length ? `<div class="items">${itemsEditor(shown)}
${hasVps && students.length ? exemptRangeForm(students) : ''}</div>` : ''}`;
  if (!shown.length || !hasVps) return `<section>${top}</section>`;
  if (!students.length) return `<section>${top}<p>${viewStudents().length ? 'この学級の生徒は、全員「授業を受けていない」になっています。変えるときは「1 名簿」で選び直してください。' : 'このクラスには生徒がいません。'}</p></section>`;
  return `<section>${top}
${partialNote()}${missingSetup()}${pasteReport()}<div id="cellNote">${cellNote()}</div>
${scoreGrid(students)}
<p class="note legend"><span class="key blank"></span>まだ入っていない <span class="key ex"></span>「免」(満点から外す) <span class="key gN"></span>評価がまだ出ない</p>
<p class="note">点の数字か「免」を打ち、Enter で次の生徒へ、矢印キーで上下左右へ移ります。Excel の表も貼れます。</p></section>`;
}
/* テスト・提出物を足す欄。first は、まだ1つもないとき */
function testAddForm(first) {
  const vps = data.settings.viewpoints;
  if (!vps.length) return `<p>観点がありません。先に観点を足してください。 ${goButton('settings')}</p>`;
  if (!isTermKey(period)) return '<p class="note">テストや提出物を足すときは、上の「期間」で学期を選んでください。</p>';
  return `<p class="addrow"><b>テスト・提出物を足す</b> <label>名前 <input id="testName" size="13" placeholder="例: 期末テスト"></label> <span class="set">満点 ${vps.map(v => `<label>${esc(vpShort(vps, v.id))} <input type="number" min="1" id="testMax-${v.id}" style="width:4.5em"></label>`).join('')}</span> <button data-act="testAdd"${first ? ' class="primary"' : ''}>足す</button> <span class="note">満点を入れた観点だけ作ります</span> <button class="link" data-act="scPick" title="電子採点システム君の採点表(CSV)か、番号と氏名のある Excel・CSV。入れる前に確かめられます">採点結果のファイルから入れる</button></p>`;
}
/* ほかの学期の項目を写すボタン */
function itemCopyButtons() {
  const countOf = t => data.items.filter(i => i.term === t).length;
  const terms = [1, 2, 3].filter(t => t <= data.settings.terms && String(t) !== period && countOf(t));
  if (!isTermKey(period) || !terms.length) return '';
  return `<p>${terms.map(t => `<button data-act="itemCopy" data-t="${t}">${termLabel(t)}の${countOf(t)}件を写す</button>`).join(' ')} <span class="note">名前・観点・満点・重みだけを写します。点は写しません。</span></p>`;
}
/* 足した項目を直す・並べ替える欄 */
function itemsEditor(shown) {
  const isTerm = isTermKey(period), orphan = data.items.some(i => !data.settings.viewpoints.some(v => v.id === i.vp));
  const move = (i, n) => `<td class="acts"><button data-act="itemMove" data-id="${i.id}" data-d="-1" aria-label="上へ"${n ? '' : ' disabled'}>↑</button> <button data-act="itemMove" data-id="${i.id}" data-d="1" aria-label="下へ"${n < shown.length - 1 ? '' : ' disabled'}>↓</button></td>`;
  const share = i => (i.weight > 0 ? Math.round(i.max * i.weight / fullPoints(i.vp) * 100) + '%' : '<span class="note">参考(数えない)</span>');
  const rows = shown.map((i, n) => `<tr>${isTerm ? move(i, n) : ''}<td><input data-act="itemName" data-id="${i.id}" value="${esc(i.name)}"></td><td><select data-act="itemTerm" data-id="${i.id}">${termOptions(i.term)}</select></td><td><select data-act="itemVp" data-id="${i.id}">${viewpointOptions(i.vp)}</select></td><td><input type="number" min="1" data-act="itemMax" data-id="${i.id}" value="${i.max}"></td><td><input type="number" min="0" step="0.5" data-act="itemWeight" data-id="${i.id}" value="${i.weight}"></td><td class="num">${share(i)}</td><td><button class="danger" data-act="itemDel" data-id="${i.id}">削除</button></td></tr>`).join('');
  return `<details id="items"${itemsOpen || orphan ? ' open' : ''}${orphan ? '' : ' data-auto'}><summary>足したものを直す・並べ替える(${shown.length}件)</summary><table class="form"><tr>${isTerm ? '<th>順番</th>' : ''}<th>名前</th><th>学期</th><th>観点</th><th>満点</th><th>重み(ふつうは1)</th><th>観点の中で占める割合</th><th></th></tr>${rows}</table>${itemCopyButtons()}
${orphan ? '<div class="alert bad">観点が決まっていない項目があります。観点を選び直してください。</div>' : ''}</details>`;
}
/* 1人の空欄をまとめて「免」にする欄 */
function exemptRangeForm(students) {
  const pairs = columnsOfItems().map((i, n) => [n, i.name]);
  return `<details><summary>まとめて「免」にする</summary><p>長く休んだ生徒などの空欄を、一度に「免」(満点から外す)にします。</p>
<p><select id="exStudent" aria-label="生徒">${studentOptions(students)}</select> の
 <select id="exFrom" aria-label="始まり">${options(pairs, 0)}</select> から <select id="exTo" aria-label="終わり">${options(pairs, pairs.length - 1)}</select> までの空欄を <button data-act="exRange">「免」にする</button></p></details>`;
}
/* 得点の表。見出しの1段目は観点、2段目は項目 */
function scoreGrid(students) {
  const vps = data.settings.viewpoints, cols = columnsOfItems(), isTerm = isTermKey(period);
  const countOf = v => cols.filter(i => i.vp === v.id).length, tag = (on, kind, text) => (on ? ` <span class="tag ${kind}">${text}</span>` : '');
  const vpHead = vps.map(v => (countOf(v) ? `<th class="end" colspan="${countOf(v)}">${esc(v.name)}</th>` : '')).join('');
  const itemHead = cols.map((i, n) => `<th class="${lastOfVp(cols, n)}">${esc(i.name)}<br><span class="note">${isTerm ? '' : termLabel(i.term) + ' '}/${i.max}<span data-head="${i.id}">${headText(i)}</span></span></th>`).join('');
  const gradeHead = vps.map(v => `<th><b>${esc(v.name)}</b>${fullPoints(v.id) ? '' : `<br><span class="note">${countOf(v) ? '参考だけ' : '項目なし'}</span>`}</th>`).join('');
  const lacking = vps.some(v => !fullPoints(v.id));
  const row = (st, r) => `<tr data-row="${st.id}"><td class="who">${esc(fullName(st))}${tag(stateOf(st).hold, 'hold', '保留')}${tag(st.skip, 'skip', '校務に入力しない')}${tag(st.moved, 'skip', '転出')}</td>
${cols.map((i, n) => `<td class="in ${lastOfVp(cols, n)} ${cellClass(st, i.id)}"><input class="score" data-r="${r}" data-c="${n}" data-item="${i.id}" data-id="${st.id}" value="${esc(cellText(st, i.id))}"></td>`).join('')}
${gradeCells(st)}</tr>`;
  return `<div class="scroll tall"><table id="grid"><thead><tr><th class="who" rowspan="2">${isAll() ? '組 ' : ''}番号 氏名</th>
${vpHead}<th colspan="${vps.length + 1}">評価 <span class="note">${cutsText()}</span> <button class="link" data-act="go" data-to="settings">基準を変える</button></th></tr>
<tr>${itemHead}
${gradeHead}<th><b>評定案</b>${lacking ? `<br><span class="note">${vps.length}観点そろうと出ます</span>` : ''}</th></tr></thead>
${students.map(row).join('')}
</table></div>`;
}
/* 得点の表に出す基準の一言 */
function cutsText() {
  const s = data.settings, g = GRADES[s.scale], cuts = cutRates({ ...s, basis: 'rate' }, null, 1);
  if (periodMethod(s, period) === 'average') return '学期の平均で決めます';
  if (s.basis === 'points') return '得点の合計で決めます';
  return cuts ? cuts.map((c, i) => `${g[i]} ${c}%以上`).join('・') : '基準が正しくありません';
}
/* 項目の見出しに出す、入った人数 */
function headText(item) {
  if (!(item.weight > 0)) return '・参考';
  const list = viewClasses().map(c => itemProgress(c, [item])[0]), sum = k => list.reduce((a, x) => a + x[k], 0), n = sum('n'), total = sum('total');
  return n === total ? '' : !n ? '・まだ' : list.some(x => x.doing) ? `・入力中 ${n}/${total}人` : `・あと${total - n}人`;
}
/* 打ち間違えた点。直すか取り消すまで、打った字をマスに残す */
const badCells = () => bads.filter(b => findStudent(b.id) && itemById(b.item));
const badOf = (st, item) => bads.find(b => b.id === st.id && b.item === item);
const dropBad = (id, item) => { bads = bads.filter(b => b.id !== id || b.item !== item); };
const scoreInput = b => $(`input.score[data-id="${b.id}"][data-item="${b.item}"]`);
const cellText = (st, item) => { const b = badOf(st, item); return b ? b.text : st.scores[item] ?? ''; };
const cellClass = (st, item) => { const v = st.scores[item]; return badOf(st, item) ? 'wrong' : v === '免' ? 'ex' : v === undefined || v === '' ? 'blank' : ''; };
const badTitle = b => { const st = findStudent(b.id); return `${classOf(st).name} ${noOf(st)} ${st.name}の「${itemById(b.item).name}」`; };
function cellNote() {
  return badCells().map(b => {
    const st = findStudent(b.id), item = itemById(b.item), old = st.scores[b.item], n = parseScore(b.text);
    return `<div class="wrongLine" role="alert"><b>${esc(isAll() ? badTitle(b) : `${noOf(st)} ${st.name}の「${item.name}」`)}は${typeof n === 'number' ? `満点が${item.max}です。` : `「${esc(b.text)}」では読めません。`}</b>${typeof n === 'number' ? '打ち直してください。' : '点の数字か「免」を入れてください。'}Esc を押すと元の${old === undefined ? '空欄' : `「${esc(old)}」`}に戻ります。 <button class="link" data-act="badDrop" data-id="${b.id}" data-item="${b.item}">元に戻す</button></div>`;
  }).join('') + (exemptNote ? '<div class="note">「欠」は「免」(満点から外す)として入れました。0点なら 0 を入れます。</div>' : '');
}
const lastOfVp = (cols, n) => (!cols[n + 1] || cols[n + 1].vp !== cols[n].vp ? 'end' : '');
function gradeCells(st) {
  const r = ev(st), doing = doingItems(classOf(st));
  return data.settings.viewpoints.map(v => {
    const x = r.vp[v.id];
    const tip = x.stats.rate === null ? '得点なし' : `${x.stats.got}/${x.stats.full}点`;
    const late = x.stats.missing && !stateOf(st).hold && shownItems().some(i => i.vp === v.id && i.weight > 0 && st.scores[i.id] === undefined && !doing.has(i.id));
    const sub = [x.stats.rate === null ? '' : `${rateText(x.stats.rate)}%`, late ? '<span class="tag">未入力</span>' : ''].filter(Boolean).join(' ');
    return `<td class="g calc ${gradeClass(x.grade)}" title="${tip}">${x.grade || '—'}${x.override ? '*' : ''}<div class="rate">${sub}</div></td>`;
  }).join('') + `<td class="g calc ${r.hyotei ? '' : 'gN'}">${r.hyotei || '—'}${r.hyoteiOverride ? '*' : ''}</td>`;
}
function pasteReport() {
  if (!pasteLog) return '';
  const { changes, errors } = pasteLog;
  return `<div class="alert${errors.length ? ' bad' : ''}">直前の貼り付け: ${changes.length}か所を変更${errors.length ? `、入れられなかった値 ${errors.length}件` : ''}。
${errors.length ? `<ul style="max-height:10em;overflow:auto">${errors.map(e => `<li>${esc(e)}</li>`).join('')}</ul>` : ''}
<button data-act="pasteUndo"${changes.length ? '' : ' disabled'}>貼り付けを元に戻す</button> <button data-act="pasteClose">閉じる</button></div>`;
}

/* 値を入れる。入れられないときは理由を返す */
function setScore(student, itemId, text) {
  const item = data.items.find(i => i.id === itemId);
  const v = parseScore(text);
  if (v === null) return `「${String(text).trim()}」は読み取れません。欠席は「免」、0点にするなら「0」を入れます`;
  if (typeof v === 'number' && v > item.max) return `${item.name}の満点は${item.max}です(入力: ${v})`;
  if (v === '') delete student.scores[itemId]; else student.scores[itemId] = v;
  return null;
}
function refreshRow(st) {
  const tr = document.querySelector(`tr[data-row="${st.id}"]`);
  tr.querySelectorAll('input.score').forEach(inp => {
    inp.value = cellText(st, inp.dataset.item);
    const td = inp.parentElement;
    td.classList.remove('ex', 'blank', 'wrong');
    const now = cellClass(st, inp.dataset.item); if (now) td.classList.add(now);
  });
  tr.querySelectorAll('td.calc').forEach(td => td.remove());
  tr.insertAdjacentHTML('beforeend', gradeCells(st));
}
/* 打った点を入れる。入れられなければ、マスに残して知らせる */
function typeScore(el) {
  const st = findStudent(el.dataset.id), item = el.dataset.item, c = classOf(st);
  const before = [...doingItems(c)].join();
  const absent = isAbsentWord(el.value.normalize('NFKC'));
  const err = setScore(st, item, absent ? '免' : el.value);
  dropBad(st.id, item);
  if (err) bads.push({ id: st.id, item, text: el.value.trim() });
  else { if (absent) exemptNote = true; changed(); }
  if (findStudent(st.id) !== st) return true; /* 別のタブの変更を読み込んだ。画面はこのあと描き直される */
  /* 「入力中」でなくなったら、クラス全員の「未入力」の印を出し直す */
  if ([...doingItems(c)].join() !== before) c.students.forEach(s => { if ($(`tr[data-row="${s.id}"]`)) refreshRow(s); });
  else refreshRow(st);
  refreshNotes();
  return !err;
}
function refreshNotes() {
  const box = $('#cellNote');
  if (box) box.innerHTML = cellNote();
  document.querySelectorAll('[data-head]').forEach(e => { e.textContent = headText(itemById(e.dataset.head)); });
  showTabs(); showNow();
}
function putScore(st, item, value) {
  if (value === undefined) delete st.scores[item]; else st.scores[item] = value;
}

/* ---------- 操作 ---------- */
const scoreChanges = {
  itemName: el => { itemById(el.dataset.id).name = el.value; },
  itemTerm: el => { itemById(el.dataset.id).term = Number(el.value); },
  itemVp: el => { itemById(el.dataset.id).vp = el.value; },
  itemMax: el => {
    const it = itemById(el.dataset.id), v = numberOr(el.value, 0);
    const top = Math.max(0, ...data.classes.flatMap(c => c.students.map(s => (typeof s.scores[it.id] === 'number' ? s.scores[it.id] : 0))));
    if (v <= 0 || v < top) toast(`満点は ${top || 1} 以上にしてください。`); else it.max = v;
    /* 満点を直して入るようになった点は、打ち直さなくても入れる */
    for (const b of badCells()) if (b.item === it.id && !setScore(findStudent(b.id), b.item, b.text)) dropBad(b.id, b.item);
  },
  itemWeight: el => { itemById(el.dataset.id).weight = Math.max(0, numberOr(el.value, 1)); }
};
const scoreClicks = {
  testAdd: () => {
    const name = $('#testName').value.trim(), vps = data.settings.viewpoints;
    const list = vps.map(v => ({ id: uid('i'), name: `${name} ${vpShort(vps, v.id)}`, vp: v.id, max: numberOr($(`#testMax-${v.id}`).value, 0), weight: 1, term: Number(period) })).filter(i => i.max > 0);
    if (list.length === 1) list[0].name = name; /* 提出物など、観点1つだけのもの */
    if (!name) { toast('名前を入れてください。'); $('#testName').focus(); return false; }
    if (!list.length) { toast('満点を1つ以上入れてください。'); $(`#testMax-${vps[0].id}`).focus(); return false; }
    if (list.some(n => shownItems().some(i => i.vp === n.vp && i.name === n.name))) { toast('同じ名前のものがもうあります。名前を変えてください。'); return false; }
    data.items.push(...list); changed();
    /* すぐ点を打てるように、足したテストの、最初の空いたマスへ移る */
    setTimeout(() => { const e = [...document.querySelectorAll('input.score')].find(x => !x.value && list.some(i => i.id === x.dataset.item)) || $('#testName'); if (e) { if (e.id !== 'testName') padGrid(); e.focus(); } }, 0);
  },
  itemMove: el => {
    /* 画面で隣り合う項目と入れ替える */
    const shown = shownItems(), it = itemById(el.dataset.id), other = shown[shown.indexOf(it) + Number(el.dataset.d)];
    if (!other) return;
    const a = data.items.indexOf(it), b = data.items.indexOf(other);
    data.items[a] = other; data.items[b] = it; changed();
  },
  itemCopy: el => {
    const labels = Object.fromEntries(periodList(data.settings).map(p => [p.key, p.label]));
    const list = copyItems(data.items, Number(el.dataset.t), Number(period), labels, () => uid('i'));
    if (!list.length) return toast('同じ項目がもうあります。');
    data.items.push(...list); changed(); toast(`${list.length}項目を写しました。`);
  },
  itemDel: el => {
    const it = itemById(el.dataset.id);
    if (hasScores(it.id) && !confirm(`「${it.name}」には全クラスの得点が入っています。削除しますか?`)) return;
    data.items = data.items.filter(i => i !== it);
    for (const c of data.classes) for (const s of c.students) delete s.scores[it.id];
    changed();
  },
  exRange: () => {
    const st = findStudent($('#exStudent').value);
    const cols = columnsOfItems();
    const [a, b] = [Number($('#exFrom').value), Number($('#exTo').value)].sort((x, y) => x - y);
    let n = 0;
    for (const i of cols.slice(a, b + 1)) if (st.scores[i.id] === undefined) { st.scores[i.id] = '免'; n++; }
    if (n) changed();
    toast(`${st.name}: ${n}項目を「免」にしました(得点がある項目は変えていません)。`);
  },
  badDrop: el => { dropBad(el.dataset.id, el.dataset.item); },
  pasteUndo: () => {
    /* 貼り付けた後に直した欄はそのままにする */
    for (const c of pasteLog.changes) { const st = findStudent(c.id); if (st && st.scores[c.item] === c.after) putScore(st, c.item, c.before); }
    pasteLog = null; changed(); toast('貼り付けを元に戻しました。');
  },
  pasteClose: () => { pasteLog = null; }
};
