/* 「4 結果・書き出し」の画面: 分布と平均、1人分の内訳、成績一覧、校務との照らし合わせ */
let resultView = 'transfer';
let sheetId = null;
let trial = null; /* 試している基準 { book, scale, rate, h } */
let verify = null; /* 校務から貼った表 { book, classId, text, picked }。控えにもファイルにも残さない */

const resultTabs = () => `<div class="views noprint">${[['transfer', '校務に貼る・CSV'], ['stats', '分布と平均'], ['sheet', '1人分の内訳'], ['list', '成績一覧(印刷用)']].map(([k, label]) => `<button data-act="resView" data-v="${k}" class="${k === resultView ? 'on' : ''}" aria-pressed="${k === resultView}">${label}</button>`).join('')}</div>`;
const sheetLink = (st, text) => `<button class="link" data-act="sheetOpen" data-id="${st.id}" title="1人分の内訳を見る">${esc(text)}</button>`;
const tidy = v => String(Number(v.toFixed(2))); /* 重みを掛けた点の表示 */
/* 平均の表示は切り捨て。2.4967 を「2.5」と出すと、四捨五入して2になる理由が分からなくなる */
const meanText = m => String(Math.floor(m * 100 + 1e-6) / 100);

/* ---------- 分布と平均 ---------- */
const gradeKeys = key => (key === 'h' ? HYOTEI : GRADES[data.settings.scale]);
function trialNow() {
  const s = data.settings;
  if (trial && trial.book === data.id && trial.scale === s.scale) return trial;
  return { book: data.id, scale: s.scale, rate: [...s.rateCuts[s.scale]], h: [...s.hyotei[s.scale].cuts] };
}
function trialSettings() {
  const s = data.settings, t = trialNow();
  return { ...s, rateCuts: { ...s.rateCuts, [s.scale]: t.rate }, hyotei: { ...s.hyotei, [s.scale]: { ...s.hyotei[s.scale], cuts: t.h } } };
}
function viewStats() {
  const s = data.settings, dist = (list, settings = s) => distribution(list, data.items, settings, period);
  const view = gradeView(), everyone = view.classes.flatMap(c => c.students);
  const groups = [...liveClasses(view.classes).map(c => ({ name: c.name, list: c.students })), ...(view.classes.length > 1 ? [{ name: view.label, list: everyone, sum: true }] : [])].map(g => ({ ...g, d: dist(g.list) }));
  const table = col => {
    const keys = gradeKeys(col.key);
    return `<div><h3>${esc(col.label)}</h3><table data-dist="${col.key}"><tr><th>クラス</th>${keys.map(k => `<th class="num">${k}</th>`).join('')}<th class="num">空欄</th></tr>${groups.map(g => {
      const d = g.d[col.key], n = g.d.n - d[''];
      return `<tr${g.sum ? ' class="sum"' : ''}><td>${esc(g.name)}</td>${keys.map(k => `<td class="pct">${d[k]}人<span class="note">${n ? Math.round(d[k] / n * 100) + '%' : '—'}</span></td>`).join('')}<td class="num">${d[''] ? d[''] + '人' : ''}</td></tr>`;
    }).join('')}</table></div>`;
  };
  const mean = (g, i) => { const m = itemMean(g.list, i.id); return m.n ? `<td class="num" title="${m.n}人の平均"><b>${rateText(m.mean)}</b> <span class="note">${rateText(m.mean / i.max * 100)}%</span></td>` : '<td class="num">—</td>'; };
  const items = columnsOfItems();
  return `<section><h2>${periodLabel(period)}の評価と評定の人数</h2>${partialNote()}${missingSetup()}
<p class="note">転出の生徒と、授業を受けていない生徒は数えません。「校務に入力しない」の生徒と、交流の生徒(交流学級に入れます)は数えます。割合は、空欄(保留など)を除いた人数に対するものです。</p>
<div class="cards">${columns().map(table).join('')}</div></section>
${viewTrial(everyone, dist)}
<section><h2>${periodLabel(period)}の項目ごとの平均点</h2>
${items.length ? `<p class="note">点が入っている生徒だけの平均です(「免」・空欄・転出・授業を受けていない生徒は除く)。小数第2位から下は切り捨てです。</p>
<div class="scroll"><table data-means><tr><th>観点</th><th>項目</th><th class="num">満点</th>${groups.map(g => `<th class="num">${esc(g.name)}</th>`).join('')}</tr>
${items.map(i => `<tr><td>${esc(vpShort(s.viewpoints, i.vp))}</td><td>${isTermKey(period) ? '' : `<span class="note">${termLabel(i.term)}</span> `}${esc(i.name)}${i.weight > 0 ? '' : ' <span class="note">(参考)</span>'}</td><td class="num">${i.max}</td>${groups.map(g => mean(g, i)).join('')}</tr>`).join('')}</table></div>` : '<p>この期間の評価項目がありません。</p>'}</section>`;
}
function viewTrial(everyone, dist) {
  const s = data.settings, t = trialNow(), next = trialSettings(), g = GRADES[s.scale], byRate = s.basis === 'rate';
  const bad = (byRate && !cutRates(next, null, 1)) || !hyoteiReady(next);
  const same = JSON.stringify([next.rateCuts, next.hyotei]) === JSON.stringify([s.rateCuts, s.hyotei]);
  const input = (key, i) => `<input type="number" data-act="trial" data-key="${key}" data-i="${i}" value="${t[key][i] ?? ''}" style="width:4.5em">`;
  const now = dist(everyone), then = bad || same ? null : dist(everyone, next);
  const row = c => `<tr><td>${esc(c.label)}</td>${[...gradeKeys(c.key), ''].map(k => { const a = now[c.key][k], b = then[c.key][k]; return `<td class="num">${k === '' ? '空欄' : k}: ${a === b ? `${a}人` : `${a} → <b>${b}人</b>`}</td>`; }).join('')}</tr>`;
  return `<section><details id="trial"${same ? '' : ' open'}><summary><b>基準を変えると人数がどう変わるか試す</b><span class="note">試すだけなら、評価は変わりません</span></summary>
<p>${byRate ? g.slice(0, -1).map((x, i) => `<label>${x} の下限 ${input('rate', i)} %</label>`).join('') : '<span class="note">得点の合計で決める設定なので、ここで試せるのは評定の範囲だけです。基準点は「基準の設定」で変えます。</span>'}</p>
<p>評定の下限(評価の点の合計): ${HYOTEI.slice(0, 4).map((x, i) => `<label>${x} ${input('h', i)}</label>`).join('')}</p>
${bad ? '<div class="alert bad">左から順に小さくなる数値を入れてください。観点の数を変えたときは、先に「基準の設定」で評定の範囲を直してください。</div>' : ''}
${then ? `<div class="scroll"><table id="trialResult">${columns().map(row).join('')}</table></div><p class="note">${data.classes.length > 1 ? esc(gradeView().label) : '全員'}の人数です。手で直した評価は変わりません。</p>` : ''}
${same ? '' : `<p>${then ? '<button data-act="trialApply">この基準に変える</button> ' : ''}<button data-act="trialReset">今の基準に戻す</button>${then ? ' <span class="note">すべての期間の評価に効きます。</span>' : ''}</p>`}</details></section>`;
}

/* ---------- 1人分の内訳 ---------- */
const paperTitle = name => `${esc([...titleParts(data), periodLabel(period)].join(' '))} ${name}`;
const cutText = (cuts, unit, scale) => GRADES[scale].map((g, i) => (i < cuts.length ? `${g}: ${unit(cuts[i])}以上` : `${g}: それより下`)).join('、');
function viewSheet() {
  const list = viewStudents();
  if (!list.length) return '<section>このクラスには生徒がいません。</section>';
  const at = Math.max(0, list.findIndex(s => s.id === sheetId)), st = list[at];
  sheetId = st.id;
  const r = ev(st), s = data.settings, state = stateOf(st);
  const fixes = [...s.viewpoints.map(v => ({ name: v.name, from: r.vp[v.id].auto, to: r.vp[v.id].override })), { name: '評定', from: r.hyoteiAuto, to: r.hyoteiOverride }].filter(x => x.to);
  return `<section class="noprint"><div class="bar"><button data-act="sheetMove" data-d="-1"${at ? '' : ' disabled'}>← 前</button>
<label>生徒 <select data-act="sheetPick">${studentOptions(list, st.id)}</select></label>
<button data-act="sheetMove" data-d="1"${at < list.length - 1 ? '' : ' disabled'}>次 →</button><button class="primary" data-act="print">この1枚を印刷</button>
<span class="note">期間は上の「期間」で変えます。メモは載りませんが、直した理由は載ります。</span></div></section>
<section class="paper" id="sheet"><h2>${paperTitle('評価の内訳')}</h2>
<p><b>${esc(classOf(st).name)} ${esc(noOf(st))}番 ${esc(st.name)}</b>${st.sid ? ` (学籍番号 ${esc(st.sid)})` : ''}${st.kr ? ` 所属 ${esc(st.home)}` : ''} ${awayText(st)}</p>${attendLine(st)}
${state.hold ? '<div class="alert">保留のため、自動では判定していません。</div>' : r.marks.includes('保留の学期あり') ? '<div class="alert">保留の学期があるため、自動では判定していません。</div>' : ''}${partialNote()}
<table class="wide marks"><tr>${s.viewpoints.map(v => `<th>${esc(v.name)}</th>`).join('')}<th>評定</th></tr><tr>${s.viewpoints.map(v => `<td class="g ${gradeClass(r.vp[v.id].grade)}">${r.vp[v.id].grade || '—'}</td>`).join('')}<td class="g">${r.hyotei || '—'}</td></tr></table>
${s.viewpoints.map(v => (r.parts ? averagePart(v, r) : scorePart(st, v, r))).join('')}
<div class="part"><h3>評定</h3>${hyoteiText(r)}</div>
${fixes.length ? `<div class="part"><h3>手で直した所</h3><p>${fixes.map(x => `${esc(x.name)}: ${x.from || '空欄'} → <b>${x.to}</b>`).join('、')}<br>理由: ${esc(state.reason) || '(書かれていません)'}</p></div>` : ''}</section>`;
}
const verdict = x => `<b>${x.grade || '—'}</b>${x.override ? `(手で直した。自動では ${x.auto || '空欄'})` : ''}`;
function scorePart(st, v, r) {
  const x = r.vp[v.id], q = x.stats, s = data.settings, isTerm = isTermKey(period);
  const rows = columnsOfItems().filter(i => i.vp === v.id).map(i => {
    const p = st.scores[i.id], has = typeof p === 'number', used = has && i.weight > 0;
    return `<tr>${isTerm ? '' : `<td>${termLabel(i.term)}</td>`}<td>${esc(i.name)}</td><td class="num">${p === '免' ? '免' : has ? p : '未入力'}</td><td class="num">${i.max}</td><td class="num">${i.weight > 0 ? i.weight : '参考'}</td><td class="num">${used ? `${tidy(p * i.weight)} / ${tidy(i.max * i.weight)}` : '—'}</td><td class="num">${has ? rateText(p / i.max * 100) + '%' : '—'}</td></tr>`;
  }).join('');
  const points = s.basis === 'points' && x.cuts;
  const cuts = !x.cuts ? '' : points ? cutText(x.cuts, c => Number((c * q.allFull / 100).toFixed(4)) + '点', s.scale) + `(${tidy(q.allFull)}点満点)` : cutText(x.cuts, c => c + '%', s.scale);
  return `<div class="part"><h3>${esc(v.name)}</h3>${rows ? `<table class="wide parts"><tr>${isTerm ? '' : '<th class="term">学期</th>'}<th>項目</th><th class="num">点</th><th class="num">満点</th><th class="num">重み</th><th class="num w">重みを掛けた点</th><th class="num">得点率</th></tr>${rows}
<tr class="sum"><td colspan="${isTerm ? 4 : 5}">合計(「免」と未入力は、点からも満点からも外す)</td><td class="num">${q.rate === null ? '—' : `${tidy(q.got)} / ${tidy(q.full)}`}</td><td class="num">${q.rate === null ? '—' : rateText(q.rate) + '%'}</td></tr></table>` : '<p>この期間の項目がありません。</p>'}
<p class="verdict">評価 ${verdict(x)}${cuts ? ` <span class="note">基準 ${cuts}${points && q.rate !== null && q.full < q.allFull ? `。${tidy(q.full)}点満点に、同じ比率で換算` : ''}</span>` : ''}</p></div>`;
}
/* 「学期の平均」で決めるとき。項目ごとの点は各学期の内訳で見る */
function averageTable(parts, value, points) {
  return `<table><tr><th>学期</th><th>${points ? '評価' : '評定'}</th>${points ? '<th>点</th>' : ''}<th>重み</th></tr>${parts.map(p => { const g = value(p.r); return `<tr><td>${termLabel(p.term)}</td><td class="num">${g || '—'}</td>${points ? `<td class="num">${g ? points[g] : '—'}</td>` : ''}<td class="num">${p.w}</td></tr>`; }).join('')}</table>`;
}
function averagePart(v, r) {
  const x = r.vp[v.id], points = data.settings.gradePoints[data.settings.scale];
  return `<div class="part"><h3>${esc(v.name)}</h3>${averageTable(r.parts, p => p.vp[v.id].grade, points)}
<p class="verdict">評価 ${verdict(x)} <span class="note">${x.mean == null ? '' : `点の平均 ${meanText(x.mean)} にいちばん近い評価(${GRADES[data.settings.scale].map(g => `${g}=${points[g]}`).join('、')})。`}</span><span class="note noprint">項目ごとの点は、上の「期間」で学期を選ぶと見られます</span></p></div>`;
}
function hyoteiText(r) {
  const s = data.settings, h = s.hyotei[s.scale].cuts, points = s.gradePoints[s.scale];
  const end = `評定 ${verdict({ grade: r.hyotei, auto: r.hyoteiAuto, override: r.hyoteiOverride })}`;
  if (r.parts) return averageTable(r.parts, p => p.hyotei) + `<p class="verdict">${end}${r.hyoteiMean == null ? '' : ` <span class="note">平均 ${meanText(r.hyoteiMean)} を四捨五入</span>`}</p>`;
  if (r.sum == null) return `<p class="verdict">${end} <span class="note">評価がそろわないため、自動の案は出ていません</span></p>`;
  return `<p class="verdict">${end} <span class="note">評価の点の合計 ${s.viewpoints.map(v => `${r.vp[v.id].grade}(${points[r.vp[v.id].grade]})`).join(' + ')} = ${tidy(r.sum)}。基準 ${HYOTEI.slice(0, 4).map((x, i) => `${x}: ${h[i]}以上`).join('、')}、1: それより下</span></p>`;
}

/* ---------- 成績一覧(印刷用) ---------- */
function viewList() {
  const s = data.settings, refs = refTerms();
  return `<section class="noprint"><button class="primary" data-act="print">${isAll() && wholes().length < 2 ? '全クラスを印刷' : `${esc(viewName())}を印刷`}</button> <span class="note">A4の縦で、クラスごとに分かれます。* は手で直した評価です。メモは載りません。</span>${missingSetup()}</section>
${liveClasses(viewClasses()).map(c => `<section class="paper"><h2>${paperTitle('成績一覧')} ${esc(c.name)}</h2>${partialNote()}
<table class="wide ledger marklist"><thead><tr><th class="num no">番号</th><th class="name">氏名</th>${s.viewpoints.map(v => `<th class="mid" colspan="2">${esc(v.name)}</th>`).join('')}${refs.map(t => `<th class="mid">${termLabel(t)}<br>評定</th>`).join('')}<th class="mid">${refs.length ? periodLabel(period) + '<br>' : ''}評定</th><th class="remark">備考</th></tr></thead>
${c.students.map(st => {
    const r = ev(st), away = isAway(st), note = [awayText(st), !away && stateOf(st).hold ? '保留' : '', !away && st.skip ? '校務に入力しない' : '', !away && r.missing ? '未入力あり' : ''].filter(Boolean).join('、');
    const cells = away ? '<td></td>'.repeat(s.viewpoints.length * 2 + refs.length + 1)
      : s.viewpoints.map(v => { const x = r.vp[v.id]; return `<td class="num">${x.stats.rate === null ? '' : rateText(x.stats.rate) + '%'}</td><td class="g ${gradeClass(x.grade)}">${x.grade || '—'}${x.override ? '*' : ''}</td>`; }).join('') +
        refs.map(t => `<td class="g" style="font-weight:400">${evTerm(st, t).hyotei || '—'}</td>`).join('') + `<td class="g">${r.hyotei || '—'}${r.hyoteiOverride ? '*' : ''}</td>`;
    return `<tr><td class="num">${esc(noOf(st))}</td><td>${esc(st.name)}</td>${cells}<td>${note}</td></tr>`;
  }).join('')}</table></section>`).join('')}`;
}

/* ---------- 校務に貼ったあとの照らし合わせ ---------- */
function viewVerify(c) {
  const on = verify && verify.book === data.id && verify.classId === c.id;
  return `<details class="verify"${on ? ' open' : ''} style="margin-top:12px"><summary><b>校務に貼ったあとの照らし合わせ</b><span class="note">貼り間違いを見つけます</span></summary>
<p class="note">校務の画面で、このクラスの全員分をコピーして、ここに貼ります。番号か氏名の列も入れると、生徒ごとに比べます。貼った内容は保存しません。</p>
<textarea style="min-height:70px" aria-label="校務からコピーした表">${on ? esc(verify.text) : ''}</textarea><p class="needText" role="alert" hidden></p>
<p><button data-act="verifyRun" data-class="${c.id}">照らし合わせる</button>${on ? ' <button data-act="verifyClear">消す</button>' : ''}</p>${on ? verifyResult(c) : ''}</details>`;
}
function verifyResult(c) {
  const cols = chosenColumns(), t = readSchoolTable(verify.text, c.students, data.settings.viewpoints, cols, verify.picked);
  if (!cols.length) return '<div class="alert bad">「コピーする列」を1つ以上選んでください。</div>';
  const who = list => list.map(s => esc(`${noOf(s)} ${s.name}`)).join('、');
  const picks = `<p>校務の表の列: ${cols.map(k => `<label>${esc(k.label)} <select data-act="verifyCol" data-key="${k.key}"><option value="-1">比べない</option>${options([...Array(t.width).keys()].map(i => [i, `${i + 1}列目 ${t.head[i] || ''}`]), t.map[k.key])}</select></label>`).join('')}</p>`;
  if (t.count) return `${picks}<div class="alert bad" data-verdict="count">行の数が合わないため、比べられません。貼った表は${t.count.got}行、アプリの転記の表は${t.count.want}行です。全員分を選んだか確かめるか、番号か氏名の列も一緒にコピーしてください。</div>`;
  const results = new Map(c.students.map(s => [s, ev(s)]));
  const d = compareSchool(t, (s, key) => cellValue(results.get(s), key));
  const off = cols.filter(k => !d.keys.includes(k.key));
  const fine = !d.diffs.length && !off.length && !t.missing.length && !t.unknown.length && !t.nameDiff.length && !d.outFilled.length && d.n > 0;
  const label = Object.fromEntries(cols.map(k => [k.key, k.label]));
  const show = v => (v === '' ? '(空欄)' : esc(v));
  return `${picks}
${fine ? `<div class="info" data-verdict="ok"><b>${d.n}人の${cols.length}列が、すべてアプリの結果と同じです。</b>${t.byRow ? '番号と氏名がないので、行の順で比べました。校務の生徒の並びが、アプリと同じかも確かめてください。' : ''}</div>` : ''}
${off.length ? `<div class="alert bad">比べていない列があります: ${off.map(k => esc(k.label)).join('、')}。上の「校務の表の列」で選んでください。</div>` : ''}
${d.shift ? `<div class="alert bad" data-verdict="shift"><b>${who([d.shift.student])} から、1行${d.shift.step > 0 ? '下' : '上'}にずれて入っているようです。</b></div>` : ''}
${t.apart.length ? `<div class="info">交流の生徒 ${who(t.apart)} は、${t.byRow ? '番号と氏名の列がないため比べていません' : '貼った表にいません'}。別に貼ったときは、そちらの画面で確かめてください。</div>` : ''}
${t.missing.length ? `<div class="alert bad">貼った表に見つからない生徒: ${who(t.missing)}</div>` : ''}
${t.unknown.length ? `<div class="alert bad">アプリの名簿と結べない行: ${esc(t.unknown.join('、'))}</div>` : ''}
${t.nameDiff.length ? `<div class="alert bad">番号は合うが氏名が違う生徒: ${t.nameDiff.map(x => `${who([x.student])}(校務: ${esc(x.name)})`).join('、')}。同じ生徒か確かめてください。</div>` : ''}
${d.outFilled.length ? `<div class="alert bad">「校務に入力しない」か「転出」の生徒の欄に、値が入っています: ${who(d.outFilled)}。別の生徒の成績ではないか確かめてください。</div>` : ''}
${d.diffs.length ? `<div class="alert bad" data-verdict="diff"><b>違うマスが ${d.diffs.length}か所あります。</b></div><div class="scroll" style="max-height:40vh"><table><tr><th>番号</th><th>氏名</th><th>列</th><th>アプリ</th><th>校務</th></tr>${d.diffs.map(x => `<tr><td>${esc(x.student.no)}</td><td>${esc(x.student.name)}</td><td>${esc(label[x.key])}</td><td class="g">${show(x.app)}</td><td class="g">${show(x.school)}</td></tr>`).join('')}</table></div>` : ''}`;
}

/* ---------- 操作 ---------- */
const reportChanges = {
  trial: el => { trial = trialNow(); trial[el.dataset.key][el.dataset.i] = numberOr(el.value, null); return 'view'; },
  sheetPick: el => { sheetId = el.value; return 'view'; },
  verifyCol: el => { verify.picked[el.dataset.key] = Number(el.value); return 'view'; }
};
const reportClicks = {
  resView: el => { resultView = el.dataset.v; },
  trialReset: () => { trial = null; },
  trialApply: () => {
    const next = trialSettings();
    data.settings.rateCuts = next.rateCuts; data.settings.hyotei = next.hyotei; data.settings.cutsOk = true;
    trial = null; changed();
  },
  sheetOpen: el => { tab = 'result'; resultView = 'sheet'; sheetId = el.dataset.id; window.scrollTo(0, 0); },
  sheetMove: el => { const list = viewStudents(), i = list.findIndex(s => s.id === sheetId) + Number(el.dataset.d); if (list[i]) sheetId = list[i].id; },
  print: () => window.print(),
  verifyRun: el => {
    const box = el.closest('details'), text = box.querySelector('textarea').value;
    if (!text.trim()) { const note = box.querySelector('.needText'); note.hidden = false; note.textContent = '校務からコピーした表を、上の欄に貼ってください。'; return false; }
    verify = { book: data.id, classId: el.dataset.class, text, picked: {} };
  },
  verifyClear: () => { verify = null; }
};
