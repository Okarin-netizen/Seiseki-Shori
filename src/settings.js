/* 「基準の設定」の画面と、基準がそろっていないときの知らせ */
function viewSettings() {
  const s = data.settings, g = GRADES[s.scale];
  const vpRows = s.viewpoints.map(v => `<tr><td><input data-act="vpName" data-id="${v.id}" value="${esc(v.name)}" size="28"></td><td><button class="danger" data-act="vpDel" data-id="${v.id}">削除</button></td></tr>`).join('');
  const h = s.hyotei[s.scale];
  return `<div class="sheet"><div>
<section><h2>観点</h2><table class="form">${vpRows}</table><p><button data-act="vpAdd">観点を追加</button></p></section>
<section><h2>段階と基準</h2>
  ${s.cutsOk ? '' : '<p class="info" id="cutsNote">基準の数値と評定の換算は、アプリの初めの値です。学校の基準に合わせて直してください。このままでよければ「この基準で使う」を押します。 <button data-act="cutsOk">この基準で使う</button></p>'}
  <p><label><input type="radio" name="scale" data-act="scale" value="3"${s.scale === 3 ? ' checked' : ''}> 3段階(A・B・C)</label>
     <label><input type="radio" name="scale" data-act="scale" value="5"${s.scale === 5 ? ' checked' : ''}> 5段階(A○・A・B・C○・C)</label> <span class="note">C○は、Cより良く、Bに届かない段階です。</span></p>
  <p><label><input type="radio" name="basis" data-act="basis" value="rate"${s.basis === 'rate' ? ' checked' : ''}> 得点率で決める</label>
     <label><input type="radio" name="basis" data-act="basis" value="points"${s.basis === 'points' ? ' checked' : ''}> 得点の合計で決める</label></p>
  ${s.basis === 'rate' ? rateCutTable() : pointCutTable()}
</section></div><div>
<section><h2>評定の案</h2>
  <p class="note">観点ごとの評価を点に換えて合計し、合計の範囲で決めます。</p>
  <p><span class="lead">評価の点</span>${g.map(x => `<label>${x} <input type="number" data-act="gradePoint" data-g="${x}" value="${s.gradePoints[s.scale][x]}" style="width:4em"></label>`).join('')}</p>
  <table class="form"><tr><th>評定5の下限</th><th>4の下限</th><th>3の下限</th><th>2の下限</th></tr><tr>${h.cuts.map((c, i) => `<td><input type="number" data-act="hCut" data-i="${i}" value="${c ?? ''}"></td>`).join('')}</tr></table>
  <p class="note">2の下限に届かなければ1です。</p>
  ${h.count !== s.viewpoints.length ? `<div class="alert bad">観点の数が変わりました(範囲は${h.count}観点用)。範囲を直すまで評定の案は出ません。<button data-act="hScale">${s.viewpoints.length}観点用に比率で作り直す</button></div>` : !hyoteiReady(s) ? '<div class="alert bad">左から順に小さくなる数値を入れてください。</div>' : ''}
</section>
<section><h2>学期・学年末・調査書</h2>
  <p><label><input type="radio" name="terms" data-act="terms" value="3"${s.terms === 3 ? ' checked' : ''}> 3学期制</label>
     <label><input type="radio" name="terms" data-act="terms" value="2"${s.terms === 2 ? ' checked' : ''}> 2学期制(前期・後期)</label></p>
  <table class="form terms"><tr><th>学年末の評定の出し方</th><td>${methodSelect('yearMethod', s.yearMethod)}</td></tr>
  <tr><th>調査書の評定の出し方</th><td>${methodSelect('reportMethod', s.report.method)}</td></tr>
  <tr><th>調査書に使う学期</th><td>${termList().map(p => `<label><input type="checkbox" data-act="reportTerm" data-t="${p.key}"${s.report.terms[p.key] ? ' checked' : ''}> ${p.label}</label>`).join('')}</td></tr>
  <tr><th>学期の重み</th><td>${termList().map(p => `<label>${p.label} <input type="number" min="0" step="0.5" data-act="termWeight" data-t="${p.key}" value="${s.termWeights[p.key]}" style="width:4em"></label>`).join('')}</td></tr></table>
  ${periodTerms(s, 'report').length ? '' : '<div class="alert bad">調査書に使う学期を1つ以上選んでください。</div>'}
  <p class="note">「得点をまとめて判定」は、対象の学期の得点を合わせて、上の基準で判定します。「学期の平均」は、学期の評価と評定を平均して四捨五入します。学期の重みはこのときだけ使い、重み0の学期は平均に入れません。</p>
</section>
<section><h2>「要確認」の条件</h2>
  <p><label>境界まで <input type="number" data-act="near" value="${s.near}" style="width:4em"> % 以内</label>
     <label>得点のある項目が観点内の <input type="number" data-act="low" value="${s.low}" style="width:4em"> % 未満</label></p>
</section></div></div>`;
}

const cutHead = () => GRADES[data.settings.scale].slice(0, -1).map(x => `<th>${x} の下限</th>`).join('');
/* 得点率の下限を入れる表(全観点で共通) */
function rateCutTable() {
  const s = data.settings, g = GRADES[s.scale];
  return `<table class="form"><tr>${cutHead()}</tr><tr>${s.rateCuts[s.scale].map((c, i) => `<td><input type="number" data-act="rateCut" data-i="${i}" value="${c ?? ''}"> %</td>`).join('')}</tr></table>` +
    (cutRates(s, null, 1) ? `<p class="note">下限ちょうどは上の段階です。どれにも届かなければ ${g[g.length - 1]}。全観点で共通です。</p>` : '<div class="alert bad">左から順に小さくなる数値を入れてください。今は判定できません。</div>');
}
/* 得点の合計の下限を入れる表(期間と観点ごと) */
function pointCutTable() {
  const s = data.settings;
  const rows = s.viewpoints.map(v => {
    const full = fullPoints(v.id), points = ((s.pointCuts[period] || {})[v.id] || {})[s.scale] || [];
    const warn = !full ? 'この期間の項目がありません' : !cutRates(s, v.id, full, period) ? '順序が違うため判定できません' : points.some(x => x > full) ? '満点を超えています' : '';
    /* 空の欄に薄く出す、得点率から計算した点(小数第1位まで) */
    const auto = i => (full ? Math.round(full * s.rateCuts[s.scale][i] / 10) / 10 : '');
    return `<tr><td>${esc(v.name)}${warn ? `<br><span class="tag">${warn}</span>` : ''}</td><td class="num">${full}</td>${GRADES[s.scale].slice(0, -1).map((_, i) => `<td><input type="number" data-act="pointCut" data-vp="${v.id}" data-i="${i}" value="${points[i] ?? ''}" placeholder="${auto(i)}"> 点</td>`).join('')}</tr>`;
  }).join('');
  return `<h3>${periodLabel(period)}の基準点</h3><div class="scroll"><table class="form cuts"><tr><th>観点</th><th>満点(重み込み)</th>${cutHead()}</tr>${rows}</table></div><p><button data-act="resetPoints">この期間を自動に戻す</button> <span class="note">基準点は期間ごとです(上の「期間」で切り替え)。空の欄は、その期間の満点に得点率の割合を掛けた点(薄い数字)を使います。「免」や空欄がある生徒は、同じ比率に換算します。</span></p>`;
}

function methodSelect(act, value) {
  return `<select data-act="${act}"><option value="scores">得点をまとめて判定</option><option value="average"${value === 'average' ? ' selected' : ''}>学期の平均</option></select>`;
}
/* 得点の画面と結果の画面に出す、判定の前提の知らせ */
function missingSetup() {
  const s = data.settings, out = [], lack = [];
  if (!shownItems().length) return '';
  for (const v of s.viewpoints) {
    const full = fullPoints(v.id);
    if (!full) lack.push(`「${v.name}」`);
    else if (!cutRates(s, v.id, full, period)) out.push(`「${v.name}」の基準が正しくないため判定できません。「基準の設定」を確かめてください。`);
  }
  if (!hyoteiReady(s)) out.push('評定の範囲が観点の数に合っていないか、順序が違います。「基準の設定」を確かめてください。');
  /* 得点の表では、項目のない観点を見出しに出す */
  return out.map(x => `<div class="alert bad">${esc(x)}</div>`).join('') + (lack.length && tab !== 'scores' ? `<div class="alert">${esc(lack.join('・'))}のテストや提出物が、${periodLabel(period)}にまだありません。評定は出ません。</div>` : '');
}
/* 学年末・調査書で、まだ誰にも得点がない学期 */
function emptyTerms(key = period) {
  if (isTermKey(key)) return [];
  return periodTerms(data.settings, key).filter(t => !data.items.some(i => i.term === t && hasScores(i.id)));
}
function partialNote() {
  const t = emptyTerms();
  if (!t.length) return '';
  const names = termsText(t);
  const average = periodMethod(data.settings, period) === 'average';
  return `<div class="alert bad"><b>途中の結果です。</b>${names}の得点がまだありません。${average ? '「学期の平均」では、そろうまで空欄になります。' : '入力のある学期だけで出しています。'}</div>`;
}

/* ---------- 操作 ---------- */
const settingsChanges = {
  vpName: el => { data.settings.viewpoints.find(v => v.id === el.dataset.id).name = el.value; },
  scale: el => { data.settings.scale = Number(el.value); },
  basis: el => { data.settings.basis = el.value; },
  rateCut: el => { data.settings.rateCuts[data.settings.scale][el.dataset.i] = numberOr(el.value, null); data.settings.cutsOk = true; },
  pointCut: el => {
    const s = data.settings, byVp = s.pointCuts[period] || (s.pointCuts[period] = {});
    const p = byVp[el.dataset.vp] || (byVp[el.dataset.vp] = {});
    (p[s.scale] || (p[s.scale] = Array(GRADES[s.scale].length - 1).fill(null)))[el.dataset.i] = numberOr(el.value, null);
    s.cutsOk = true;
  },
  gradePoint: el => { data.settings.gradePoints[data.settings.scale][el.dataset.g] = numberOr(el.value, 0); data.settings.cutsOk = true; },
  hCut: el => { const h = data.settings.hyotei[data.settings.scale]; h.cuts[el.dataset.i] = numberOr(el.value, null); h.count = data.settings.viewpoints.length; data.settings.cutsOk = true; },
  near: el => { data.settings.near = Math.max(0, numberOr(el.value, 1)); },
  low: el => { data.settings.low = Math.max(0, numberOr(el.value, 50)); },
  terms: el => {
    if (el.value === '2' && data.items.some(i => i.term === 3)) { toast('3学期の評価項目があります。先に学期を変えるか削除してください。'); return 'view'; }
    if (el.value === '2' && data.classes.some(c => lessonsOf(c, [3]).length)) { toast('3学期の授業の日があります。先に「出欠」で学期を変えるか削除してください。'); return 'view'; }
    data.settings.terms = Number(el.value);
  },
  yearMethod: el => { data.settings.yearMethod = el.value; },
  reportMethod: el => { data.settings.report.method = el.value; },
  reportTerm: el => { data.settings.report.terms[el.dataset.t] = el.checked; },
  termWeight: el => { data.settings.termWeights[el.dataset.t] = Math.max(0, numberOr(el.value, 1)); }
};
const settingsClicks = {
  vpAdd: () => { data.settings.viewpoints.push({ id: uid('v'), name: '新しい観点' }); changed(); },
  vpDel: el => {
    const id = el.dataset.id;
    if (data.items.some(i => i.vp === id)) return toast('この観点を使っている評価項目があります。先に項目の観点を変えるか削除してください。');
    if (!confirm(`観点「${vpName(id)}」を削除しますか?`)) return;
    data.settings.viewpoints = data.settings.viewpoints.filter(v => v.id !== id); changed();
  },
  hScale: () => {
    const s = data.settings, h = s.hyotei[s.scale], n = s.viewpoints.length;
    h.cuts = h.cuts.map(c => Math.round(c / h.count * n)); h.count = n; changed();
    toast('範囲を作り直しました。数値を確かめてください。');
  },
  cutsOk: () => { data.settings.cutsOk = true; changed(); },
  resetPoints: () => { delete data.settings.pointCuts[period]; changed(); }
};
