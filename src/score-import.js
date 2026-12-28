/* 採点結果のファイルから点を入れる */
function startScores(rows, file) {
  const table = readScoreTable(rows);
  const fail = badFile(() => { scoreImport = null; });
  if (!table) return fail('生徒を見分ける列が見つかりません。1行目の見出しに「学籍番号」か、「番号」と「氏名」がある表を選んでください。');
  if (!table.rows.length || !table.cols.length) return fail('点の入った列が見つかりません。');
  scoreImport = { file, table, test: testNameOf(file), okNames: {}, exAbsent: false, over: '', cols: table.cols.map(c => ({ ...c, fixed: c.max !== null, vp: guessVp(c.label, data.settings.viewpoints), target: '' })) };
  render();
}
/* 取り込む列ごとの、入れる先の項目(今ある項目か、新しく作る項目の名前)と満点 */
function scoreColumns() {
  const st = scoreImport, vps = data.settings.viewpoints, seen = [];
  const here = isTermKey(period) ? data.items.filter(i => i.term === Number(period)) : [];
  return st.cols.filter(c => vps.some(v => v.id === c.vp)).map(c => {
    let name = st.table.saiten ? `${st.test.trim() || 'テスト'} ${vpShort(vps, c.vp)}` : c.label;
    if (seen.includes(c.vp + name)) name += `(${c.label})`;
    seen.push(c.vp + name);
    const item = c.target === 'new' ? null : here.find(i => i.id === c.target) || here.find(i => i.vp === c.vp && i.name === name) || null;
    const max = c.max || (item && item.max);
    return { c, i: c.i, name, item, itemId: item && item.id, max };
  });
}
/* 直すまで取り込めない理由 */
function scoreProblems(cols) {
  const bad = [];
  for (const x of cols) {
    if (!x.max) bad.push(`「${x.c.label}」の満点を入れてください。`);
    else if (x.item && x.item.max !== x.max) bad.push(`「${x.c.label}」の満点は${x.max}ですが、入れる先の「${x.item.name}」は${x.item.max}です。「新しい項目を作る」を選ぶか、「やめる」を押して項目の満点を直してください。`);
    if (x.item && cols.some(y => y !== x && y.item === x.item)) bad.push(`「${x.c.label}」の入れる先が、ほかの列と同じです。`);
  }
  if (!isTermKey(period)) bad.push('上の「期間」で、点を入れる学期を選んでください。');
  if (!cols.length) bad.push('取り込む列の「観点」を選んでください。');
  return uniq(bad);
}
/* 今の選び方で何が入るか。描くたびに作り直すので、ほかのタブで変わった点にも合う */
function scorePlan() {
  const st = scoreImport, cols = scoreColumns();
  const people = data.classes.flatMap(c => c.students.map(s => ({ s, cname: c.name, guestSid: guestSid(s, c) })));
  const all = matchScores(st.table.rows, people).map((m, n) => ({ ...m, n }));
  const ok = all.filter(m => m.student && !m.why);
  const use = ok.filter(m => !m.nameDiff || st.okNames[m.n]).map(m => ({ ...m, ...scoreCells(m, cols, st.exAbsent) }));
  const classes = uniq(ok.map(m => classOf(m.student))), listed = new Set(all.map(m => m.student));
  /* 書きかえる中身。学期や入れる先を変えたら、「書きかえてよい」を付け直してもらう */
  const over = use.flatMap(m => m.cells.filter(x => x.before !== undefined).map(x => [m.student.id, cols[x.n].itemId, x.before, x.after]));
  return {
    cols, bad: scoreProblems(cols), use, out: all.filter(m => m.why), diff: ok.filter(m => m.nameDiff),
    rest: classes.flatMap(c => c.students).filter(s => !isAway(s) && !listed.has(s)),
    changes: use.reduce((a, m) => a + m.cells.length, 0), over: over.length, overKey: JSON.stringify(over)
  };
}
function viewScoreImport() {
  const st = scoreImport, p = scorePlan();
  const here = data.items.filter(i => String(i.term) === period);
  const who = x => `${esc(classOf(x).name)} ${esc(noOf(x))} ${esc(x.name)}`;
  const rowName = r => esc([r.sid || r.no, r.name].filter(Boolean).join(' '));
  const colRows = st.cols.map((c, n) => {
    const x = p.cols.find(y => y.c === c);
    return `<tr><td>${esc(c.label)}</td><td><select data-act="scVp" data-n="${n}"><option value="">取り込まない</option>${viewpointOptions(c.vp)}</select></td>
<td>${c.fixed ? c.max : x ? `<input type="number" min="1"${x.max ? '' : ' class="need"'} data-act="scMax" data-n="${n}" value="${c.max ?? ''}" placeholder="${x.item ? x.item.max : ''}">` : '—'}</td>
<td>${x ? `<select data-act="scTarget" data-n="${n}"><option value="new">新しい項目を作る: ${esc(x.name)}</option>${options(here.filter(i => i.vp === c.vp || i === x.item).map(i => [i.id, `今ある項目: ${i.name}(/${i.max})`]), x.itemId)}</select>` : '—'}</td></tr>`;
  }).join('');
  const absent = p.use.filter(m => m.absent), errors = p.use.filter(m => m.errors.length), aside = p.use.filter(m => m.row.state === '集計から外す');
  const cell = (m, n) => {
    const x = m.cells.find(y => y.n === n), now = p.cols[n].itemId ? m.student.scores[p.cols[n].itemId] : undefined;
    return x ? `<td class="num">${x.before === undefined ? '' : `<span class="tag">${esc(x.before)} から</span>`}<b>${esc(x.after)}</b></td>` : `<td class="num note">${now === undefined ? '—' : `${esc(now)}(そのまま)`}</td>`;
  };
  const ready = !p.bad.length && p.changes > 0;
  return `<section><h2>採点結果を ${esc(periodLabel(period))} に入れる</h2>
<p class="note">「${esc(st.file)}」を${st.table.saiten ? '電子採点システム君の採点表として' : ''}読みました。まだ何も入れていません。学期が違うときは、上の「期間」で変えてください。</p>
${st.table.saiten ? `<p><label>テスト名 <input data-act="scTest" value="${esc(st.test)}" size="20"></label></p>` : ''}
<div class="scroll"><table><tr><th>ファイルの列</th><th>観点</th><th>満点</th><th>入れる先</th></tr>${colRows}</table></div>
${p.bad.length ? `<div class="alert bad">${p.bad.map(esc).join('<br>')}</div>` : ''}
${st.table.hasName ? '' : '<div class="alert">ファイルに氏名がないので、学籍番号だけで照らし合わせています。下の表で確かめてください。</div>'}
${p.out.length ? `<div class="alert bad"><b>点を入れない行 ${p.out.length}件</b><ul class="list">${p.out.map(m => `<li>${rowName(m.row)}: ${m.why}</li>`).join('')}</ul>${data.classes.some(c => c.students.some(x => x.sid)) ? '' : '名簿に学籍番号がありません。「1 名簿」で、学籍番号か学年の列がある名簿を読み込んでください。'}</div>` : ''}
${p.diff.length ? `<div class="alert bad"><b>番号は合うが氏名が違う生徒 ${p.diff.length}人</b>(字体の違いなど、同じ生徒のときだけ印を付けると入ります)<ul class="list">${p.diff.map(m => `<li><label><input type="checkbox" data-act="scName" data-n="${m.n}"${st.okNames[m.n] ? ' checked' : ''}> ファイル: ${rowName(m.row)} / 名簿: ${who(m.student)}</label></li>`).join('')}</ul></div>` : ''}
${errors.length ? `<div class="alert bad"><b>入れられない点</b><ul class="list">${errors.map(m => `<li>${who(m.student)}: ${esc(m.errors.join('、'))}</li>`).join('')}</ul></div>` : ''}
${absent.length ? `<div class="alert">欠席の生徒 ${absent.length}人: ${absent.map(m => who(m.student)).join('、')}<br><label><input type="checkbox" data-act="scAbsent"${st.exAbsent ? ' checked' : ''}> 空欄に「免」を入れる(付けなければ空欄のまま。あとで点を入れられます)</label></div>` : ''}
${p.rest.length ? `<div class="alert">ファイルにいない生徒 ${p.rest.length}人(点は変わりません): ${p.rest.map(who).join('、')}</div>` : ''}
${aside.length ? `<div class="alert">採点で「集計から外す」にした生徒にも点を入れます: ${aside.map(m => who(m.student)).join('、')}</div>` : ''}
${p.over ? `<div class="alert bad">すでに入っている ${p.over}か所が変わります。 <label><input type="checkbox" data-act="scOver"${st.over === p.overKey ? ' checked' : ''}> 書きかえてよい</label></div>` : ''}
<p><button class="primary" data-act="scRun"${ready ? '' : ' disabled'}>${p.use.filter(m => m.cells.length).length}人の点を取り込む</button> <button data-act="scCancel">やめる</button>${!p.bad.length && !p.changes ? ' <span class="note">新しく入る点がありません。</span>' : ''}</p>
${p.cols.length && p.use.length ? `<div class="scroll" style="max-height:45vh"><table><tr><th>組</th><th>番号</th><th>氏名</th>${p.cols.map(x => `<th class="num">${esc(x.item ? x.item.name : x.name)}${x.max ? `(/${x.max})` : ''}</th>`).join('')}</tr>
${p.use.map(m => `<tr><td>${esc(classOf(m.student).name)}</td><td>${esc(noOf(m.student))}</td><td>${esc(m.student.name)}</td>${p.cols.map((_, n) => cell(m, n)).join('')}</tr>`).join('')}</table></div>` : ''}</section>`;
}
function runScores() {
  const p = scorePlan();
  if (p.bad.length || !p.changes) return false;
  if (p.over && scoreImport.over !== p.overKey) { toast('入力済みの点が変わります。「書きかえてよい」に印を付けるか、入れる先を確かめてください。'); return false; }
  for (const x of p.cols) {
    if (x.item) continue;
    x.itemId = uid('i');
    data.items.push({ id: x.itemId, name: x.name, vp: x.c.vp, max: x.max, weight: 1, term: Number(period) });
  }
  const done = p.use.filter(m => m.cells.length);
  for (const m of done) for (const c of m.cells) m.student.scores[p.cols[c.n].itemId] = c.after;
  if (!done.some(m => viewStudents().includes(m.student))) { classId = classOf(done[0].student).id; classId = gradeView().key || classId; }
  scoreImport = null; pasteLog = null; itemsOpen = false; changed();
  toast(`${done.length}人の点を取り込みました。`);
}

/* ---------- 操作 ---------- */
const scoreImportChanges = {
  scVp: el => { Object.assign(scoreImport.cols[el.dataset.n], { vp: el.value, target: '' }); return 'view'; },
  scTarget: el => { scoreImport.cols[el.dataset.n].target = el.value; return 'view'; },
  scMax: el => { const v = numberOr(el.value, 0); scoreImport.cols[el.dataset.n].max = v > 0 ? v : null; return 'view'; },
  scTest: el => { scoreImport.test = el.value; return 'view'; },
  scName: el => { scoreImport.okNames[el.dataset.n] = el.checked; return 'view'; },
  scAbsent: el => { scoreImport.exAbsent = el.checked; return 'view'; },
  scOver: el => { scoreImport.over = el.checked ? scorePlan().overKey : ''; return 'view'; }
};
const scoreImportClicks = {
  scPick: () => { $('#scoreFile').click(); return false; },
  scRun: () => runScores(),
  scCancel: () => { scoreImport = null; }
};
