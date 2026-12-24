/* 判定の計算(画面から切り離した部分) */
const GRADES = { 3: ['A', 'B', 'C'], 5: ['A○', 'A', 'B', 'C○', 'C'] };
const EPS = 1e-9;

function defaultSettings() {
  const vps = [
    { id: 'v1', name: '知識・技能' },
    { id: 'v2', name: '思考・判断・表現' },
    { id: 'v3', name: '主体的に学習に取り組む態度' }
  ];
  return {
    viewpoints: vps,
    scale: 3,
    basis: 'rate',
    rateCuts: { 3: [80, 50], 5: [90, 80, 50, 30] },
    pointCuts: {},
    gradePoints: { 3: { A: 3, B: 2, C: 1 }, 5: { 'A○': 5, A: 4, B: 3, 'C○': 2, C: 1 } },
    /* 評定 5,4,3,2 の下限。count はこの範囲を決めたときの観点の数 */
    hyotei: { 3: { count: 3, cuts: [9, 8, 5, 4] }, 5: { count: 3, cuts: [14, 11, 7, 5] } },
    near: 1,
    low: 50,
    terms: 3,
    termWeights: { 1: 1, 2: 1, 3: 1 },
    yearMethod: 'scores',
    report: { terms: { 1: true, 2: true, 3: false }, method: 'scores' }
  };
}

/* 入力文字を 数字 / '免' / '' にする。読めないときは null */
function parseScore(text) {
  const t = String(text == null ? '' : text).normalize('NFKC').trim();
  if (t === '') return '';
  if (t === '免' || /^ex$/i.test(t)) return '免';
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(t)) return null;
  return Number(t);
}

function vpStats(student, items, vpId) {
  /* 重み0の項目は参考。材料の数にも未入力にも数えない */
  const list = items.filter(i => i.vp === vpId && i.weight > 0);
  const s = { total: list.length, count: 0, missing: 0, exempt: 0, got: 0, full: 0, allFull: 0, rate: null };
  for (const it of list) {
    const w = it.weight;
    s.allFull += it.max * w;
    const v = student.scores[it.id];
    if (v === '免') s.exempt++;
    else if (typeof v === 'number') { s.count++; s.got += v * w; s.full += it.max * w; }
    else s.missing++;
  }
  if (s.full > 0) s.rate = s.got / s.full * 100;
  return s;
}

/* その観点の境界を「得点率」にそろえて返す。決められないときは null。
   合計方式の基準点は期間ごと。入力のない欄は、その期間の満点に得点率の割合を掛けた点を使う */
function cutRates(settings, vpId, allFull, period) {
  const n = GRADES[settings.scale].length - 1;
  let cuts = settings.rateCuts[settings.scale];
  if (settings.basis === 'points') {
    if (!(allFull > 0)) return null;
    const p = ((settings.pointCuts[period] || {})[vpId] || {})[settings.scale] || [];
    cuts = Array.from({ length: n }, (_, i) => (typeof p[i] === 'number' ? p[i] / allFull * 100 : (cuts || [])[i]));
  }
  if (!cuts || cuts.length !== n || cuts.some(c => typeof c !== 'number' || !isFinite(c))) return null;
  for (let i = 1; i < n; i++) if (cuts[i] >= cuts[i - 1]) return null;
  return cuts;
}

function gradeFromRate(scale, rate, cuts) {
  for (let i = 0; i < cuts.length; i++) if (rate >= cuts[i] - EPS) return GRADES[scale][i];
  return GRADES[scale][cuts.length];
}

function hyoteiReady(settings) {
  const h = settings.hyotei[settings.scale];
  return h.count === settings.viewpoints.length && h.cuts.length === 4 &&
    h.cuts.every((c, i) => typeof c === 'number' && (i === 0 || c < h.cuts[i - 1]));
}

function hyoteiFromSum(settings, sum) {
  const cuts = settings.hyotei[settings.scale].cuts;
  for (let i = 0; i < 4; i++) if (sum >= cuts[i]) return 5 - i;
  return 1;
}

function evaluate(student, items, settings, period = '1') {
  const scale = settings.scale;
  const ov = (student.override && student.override[scale]) || {};
  const r = { vp: {}, hyotei: null, hyoteiAuto: null, marks: [], missing: 0 };
  let low = false, near = false, manual = false, converted = false;
  for (const v of settings.viewpoints) {
    const s = vpStats(student, items, v.id);
    const cuts = cutRates(settings, v.id, s.allFull, period);
    let auto = null;
    if (!student.hold && !student.blank && s.rate !== null && cuts) {
      auto = gradeFromRate(scale, s.rate, cuts);
      if (cuts.some(c => Math.abs(s.rate - c) <= settings.near + EPS)) near = true;
      if (settings.basis === 'points' && s.exempt > 0) converted = true;
    }
    if (!student.hold) {
      r.missing += s.missing;
      if (s.total > 0 && s.count / s.total * 100 < settings.low - EPS) low = true;
    }
    const o = GRADES[scale].includes(ov[v.id]) ? ov[v.id] : null;
    if (o && o !== auto && !student.hold) manual = true;
    r.vp[v.id] = { stats: s, auto, override: o, grade: o || auto };
  }
  const grades = settings.viewpoints.map(v => r.vp[v.id].grade);
  if (!student.hold && grades.length && grades.every(Boolean) && hyoteiReady(settings)) {
    r.hyoteiAuto = hyoteiFromSum(settings, grades.reduce((a, g) => a + settings.gradePoints[scale][g], 0));
  }
  const oh = [1, 2, 3, 4, 5].includes(ov.h) ? ov.h : null;
  if (oh && oh !== r.hyoteiAuto && !student.hold) manual = true;
  r.hyoteiOverride = oh;
  r.hyotei = oh || r.hyoteiAuto;
  if (low) r.marks.push('材料が少ない');
  if (near) r.marks.push('境界に近い');
  if (manual) r.marks.push('手で直した');
  if (converted) r.marks.push('合計点を換算');
  if (r.missing > 0) r.marks.push('未入力あり');
  return r;
}

/* 期間: '1' '2' '3'(学期)、'year'(学年)、'report'(調査書) */
function periodList(settings) {
  const names = settings.terms === 2 ? ['前期', '後期'] : ['1学期', '2学期', '3学期'];
  return [...names.map((label, i) => ({ key: String(i + 1), label })), { key: 'year', label: '学年' }, { key: 'report', label: '調査書' }];
}
function periodTerms(settings, period) {
  const all = Array.from({ length: settings.terms }, (_, i) => i + 1);
  if (period === 'year') return all;
  if (period === 'report') return all.filter(t => settings.report.terms[t]);
  return [Number(period)];
}
function periodState(student, period) {
  return (student.periods && student.periods[period]) || { hold: false, override: {}, reason: '', checked: '' };
}
function periodMethod(settings, period) {
  return period === 'year' ? settings.yearMethod : period === 'report' ? settings.report.method : 'scores';
}

/* 期間ごとの判定。'average' は学期の評価と評定を重み付きで平均して四捨五入する */
function evaluatePeriod(student, items, settings, period) {
  const terms = periodTerms(settings, period);
  const st = periodState(student, period);
  const used = items.filter(i => terms.includes(i.term));
  const isTerm = /^\d$/.test(period);
  /* 学期で保留にした生徒は、学年と調査書も空欄から始めて先生が決める */
  const held = !isTerm && terms.some(t => periodState(student, String(t)).hold);
  if (periodMethod(settings, period) !== 'average') {
    const result = evaluate({ scores: student.scores, hold: st.hold, blank: held, override: st.override }, used, settings, period);
    if (held) result.marks.unshift('保留の学期あり');
    const fixed = !isTerm && terms.some(t => Object.keys((periodState(student, String(t)).override || {})[settings.scale] || {}).length);
    if (fixed) result.marks.push('学期の手直しは反映なし');
    return result;
  }
  const scale = settings.scale;
  const ov = (st.override && st.override[scale]) || {};
  const parts = terms.filter(t => settings.termWeights[t] > 0)
    .map(t => ({ w: settings.termWeights[t], r: evaluatePeriod(student, items, settings, String(t)) }));
  let tie = false, lacking = false, manual = false;
  const mean = values => {
    if (!values.length || values.some(v => v == null)) return null;
    const m = values.reduce((a, v, i) => a + v * parts[i].w, 0) / parts.reduce((a, p) => a + p.w, 0);
    if (Math.abs(m - Math.floor(m) - 0.5) < EPS) tie = true;
    return m;
  };
  const r = { vp: {}, hyotei: null, hyoteiAuto: null, marks: [], missing: parts.reduce((a, p) => a + p.r.missing, 0) };
  const points = settings.gradePoints[scale];
  for (const v of settings.viewpoints) {
    const s = vpStats(student, used, v.id);
    let auto = null;
    if (!st.hold && !held) {
      const m = mean(parts.map(p => (p.r.vp[v.id].grade ? points[p.r.vp[v.id].grade] : null)));
      /* 平均にいちばん近い点の段階。同じ近さなら上の段階 */
      if (m === null) lacking = true;
      else auto = GRADES[scale].reduce((best, g) => (Math.abs(points[g] - m) < Math.abs(points[best] - m) - EPS ? g : best));
    }
    const o = GRADES[scale].includes(ov[v.id]) ? ov[v.id] : null;
    if (o && o !== auto && !st.hold) manual = true;
    r.vp[v.id] = { stats: s, auto, override: o, grade: o || auto };
  }
  if (!st.hold && !held) {
    const m = mean(parts.map(p => p.r.hyotei));
    if (m === null) lacking = true; else r.hyoteiAuto = Math.round(m + EPS);
  }
  const oh = [1, 2, 3, 4, 5].includes(ov.h) ? ov.h : null;
  if (oh && oh !== r.hyoteiAuto && !st.hold) manual = true;
  r.hyoteiOverride = oh;
  r.hyotei = oh || r.hyoteiAuto;
  if (lacking) r.marks.push('学期の評価がそろわない');
  if (tie) r.marks.push('平均がちょうど中間');
  if (manual) r.marks.push('手で直した');
  if (held) r.marks.unshift('保留の学期あり');
  if (r.missing > 0) r.marks.push('未入力あり');
  return r;
}

/* 見出しの行を先頭の10行から探す。なければ -1 */
function findHeaderRow(rows) {
  return rows.slice(0, 10).findIndex(r => r.filter(x => x.trim()).length > 1 && r.some(x => /番号|氏名|名前|生徒名$|^姓$/.test(x.replace(/\s/g, ''))));
}

/* 要確認の並び順。先に見るものほど前 */
const REASONS = ['保留', '保留の学期あり', '材料が少ない', '未入力あり', '学期の評価がそろわない', '手で直した', '学期の手直しは反映なし', '平均がちょうど中間', '飛ばす', '気になる', '合計点を換算', '境界に近い'];
function reasonsOf(student, state, result) {
  return [...(state.hold ? ['保留'] : []), ...(student.skip ? ['飛ばす'] : []), ...(student.flag ? ['気になる'] : []), ...result.marks]
    .sort((a, b) => REASONS.indexOf(a) - REASONS.indexOf(b));
}

function needsCheck(student, state, result) {
  if (student.moved) return false;
  return state.hold || student.skip || student.flag || result.marks.length > 0;
}

/* 確認済みにした後で内容が変わったら、確認済みを外すための目印 */
function signature(student, state, result) {
  return JSON.stringify([state.hold, student.skip, student.flag, student.memo, result.marks,
    Object.values(result.vp).map(v => [v.grade, v.stats.got, v.stats.full]), result.hyotei]);
}

/* CSV / タブ区切りを行と列に分ける */
function parseTable(text) {
  const src = String(text).replace(/^\uFEFF/, '');
  /* 1行目が表題のこともあるので、先頭の10行を見て区切りを決める */
  const delim = src.split(/\r?\n/, 10).some(l => l.includes('\t')) ? '\t' : ',';
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim() !== ''));
}

function decodeBytes(buf) {
  const b = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch (e) { return new TextDecoder('shift_jis').decode(buf); }
}

/* 名簿の引き継ぎ。番号と氏名の両方、次に氏名だけ(同姓同名がないとき)で対応づける */
function matchRoster(oldList, incoming) {
  const key = s => String(s).normalize('NFKC').replace(/\s/g, '');
  const used = new Set();
  const result = incoming.map(n => {
    const hit = oldList.find(o => !used.has(o) && key(o.no) === key(n.no) && key(o.name) === key(n.name));
    if (hit) used.add(hit);
    return { incoming: n, old: hit || null };
  });
  for (const r of result) {
    if (r.old) continue;
    const k = key(r.incoming.name);
    const olds = oldList.filter(o => !used.has(o) && key(o.name) === k);
    if (olds.length === 1 && incoming.filter(n => key(n.name) === k).length === 1) { r.old = olds[0]; used.add(olds[0]); }
  }
  return { rows: result, removed: oldList.filter(o => !used.has(o)) };
}

/* 学年と組の欄から組の名前を作る。grade は学年の列(なければ '')、multi は学年が2つ以上あるとき */
function splitClass(grade, klass) {
  let g = String(grade || '').normalize('NFKC').trim().replace(/年$/, '');
  let k = String(klass || '').normalize('NFKC').trim();
  const m = k.match(/^(\d+)\s*年\s*(\d+)\s*組?$/);
  if (m) { g = m[1]; k = m[2]; }
  return { g, k: k.replace(/^(\d+)\s*組$/, '$1') };
}
function classLabel({ g, k }, multi) {
  if (g && !/^\d+$/.test(g)) return k.includes(g) ? k : g + k; /* 特別支援など、学年が数字でない行 */
  if (!/^\d+$/.test(k)) return k;
  return `${multi && g ? `${Number(g)}年` : ''}${Number(k)}組`;
}

/* 学籍番号は 学年+組+出席番号2けた(2年1組5番 → 2105)。10組以上ある学年は組も2けた。作れないときは '' */
function makeSid(grade, klass, no, wide) {
  const g = String(grade || ''), c = String(klass || '').replace(/組$/, ''), n = String(no || '').normalize('NFKC').trim();
  if (!/^\d$/.test(g) || !/^\d{1,2}$/.test(c) || !/^\d{1,2}$/.test(n) || !Number(n)) return '';
  return g + (wide ? c.padStart(2, '0') : String(Number(c))) + n.padStart(2, '0');
}
/* 学籍番号はあるが出席番号の列がないとき。組と合うものだけ下2けたを出席番号にする(合わなければ '') */
function noFromSid(sid, grade, klass) {
  const n = Number(String(sid).slice(-2));
  return n && [false, true].some(wide => makeSid(grade, klass, n, wide) === sid) ? String(n) : '';
}

/* 転記の表に入れない生徒(飛ばす・転出) */
const isOut = student => !!(student.skip || student.moved);

/* 転記を飛ばす生徒の位置で区切る */
function transferBlocks(students) {
  const out = [];
  let cur = null;
  students.forEach((s, index) => {
    if (isOut(s)) { out.push({ skip: true, student: s, index }); cur = null; return; }
    if (!cur) { cur = { skip: false, start: index, list: [] }; out.push(cur); }
    cur.list.push(s);
  });
  return out;
}

function csvCell(v) {
  let t = String(v == null ? '' : v);
  if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
  return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
}

/* 得点率の表示は切り捨て。四捨五入だと、79.95% が「80.0%」と出るのに B になる */
const rateText = rate => (Math.floor(rate * 10 + 1e-6) / 10).toFixed(1);

/* 4月始まりの年度 */
const schoolYear = d => String(d.getFullYear() - (d.getMonth() < 3 ? 1 : 0));
const GRADE_NAMES = ['1年', '2年', '3年', '4年', '5年', '6年', '複数学年'];
const titleParts = d => [d.year ? `${d.year}年度` : '', d.grade, String(d.subject || '').trim()].filter(Boolean);

/* 残す控えの時刻を選ぶ。新しい20回分と、それより前は1日に1回分を10日分 */
function thinSnaps(times) {
  const list = [...times].sort((a, b) => b - a), days = new Set();
  return list.filter((t, i) => {
    if (i < 20) return true;
    const day = new Date(t).toDateString();
    if (days.has(day) || days.size >= 10) return false;
    days.add(day);
    return true;
  });
}

/* 同じデータか。年度・学年・教科がどちらにもあって違えば、別のデータとして扱う */
function sameData(a, b) {
  if (['year', 'grade', 'subject'].some(k => a[k] && b[k] && a[k] !== b[k])) return false;
  if (a.id && a.id === b.id) return true;
  const ids = new Set(a.classes.flatMap(c => c.students.map(s => s.id)));
  return b.classes.some(c => c.students.some(s => ids.has(s.id)));
}
