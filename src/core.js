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
    /* 基準の数値を、先生が確かめたか。初めの値のままなら false */
    cutsOk: false,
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
    r.vp[v.id] = { stats: s, cuts, auto, override: o, grade: o || auto };
  }
  const grades = settings.viewpoints.map(v => r.vp[v.id].grade);
  if (!student.hold && grades.length && grades.every(Boolean) && hyoteiReady(settings)) {
    r.sum = grades.reduce((a, g) => a + settings.gradePoints[scale][g], 0);
    r.hyoteiAuto = hyoteiFromSum(settings, r.sum);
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

/* 期間: '1' '2' '3'(学期)、'year'(学年末)、'report'(調査書) */
function periodList(settings) {
  const names = settings.terms === 2 ? ['前期', '後期'] : ['1学期', '2学期', '3学期'];
  return [...names.map((label, i) => ({ key: String(i + 1), label })), { key: 'year', label: '学年末' }, { key: 'report', label: '調査書' }];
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
    .map(t => ({ term: t, w: settings.termWeights[t], r: evaluatePeriod(student, items, settings, String(t)) }));
  let tie = false, lacking = false, manual = false;
  const mean = values => {
    if (!values.length || values.some(v => v == null)) return null;
    const m = values.reduce((a, v, i) => a + v * parts[i].w, 0) / parts.reduce((a, p) => a + p.w, 0);
    if (Math.abs(m - Math.floor(m) - 0.5) < EPS) tie = true;
    return m;
  };
  const r = { vp: {}, parts, hyotei: null, hyoteiAuto: null, marks: [], missing: parts.reduce((a, p) => a + p.r.missing, 0) };
  const points = settings.gradePoints[scale];
  for (const v of settings.viewpoints) {
    const s = vpStats(student, used, v.id);
    let auto = null, m = null;
    if (!st.hold && !held) {
      m = mean(parts.map(p => (p.r.vp[v.id].grade ? points[p.r.vp[v.id].grade] : null)));
      /* 平均にいちばん近い点の段階。同じ近さなら上の段階 */
      if (m === null) lacking = true;
      else auto = GRADES[scale].reduce((best, g) => (Math.abs(points[g] - m) < Math.abs(points[best] - m) - EPS ? g : best));
    }
    const o = GRADES[scale].includes(ov[v.id]) ? ov[v.id] : null;
    if (o && o !== auto && !st.hold) manual = true;
    r.vp[v.id] = { stats: s, mean: m, auto, override: o, grade: o || auto };
  }
  if (!st.hold && !held) {
    const m = mean(parts.map(p => p.r.hyotei));
    if (m === null) lacking = true; else { r.hyoteiMean = m; r.hyoteiAuto = Math.round(m + EPS); }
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
  if (isAway(student)) return false;
  return state.hold || student.skip || student.flag || result.marks.length > 0;
}

/* 確認済みにした後で内容が変わったら、確認済みを外すための目印 */
function signature(student, state, result) {
  return JSON.stringify([state.hold, student.skip, student.flag, student.memo, result.marks,
    Object.values(result.vp).map(v => [v.grade, v.stats.got, v.stats.full]), result.hyotei]);
}

/* CSV / タブ区切りを行と列に分ける。splitTable は空の行も残す */
function splitTable(text) {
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
  return rows;
}
const parseTable = text => splitTable(text).filter(r => r.some(x => x.trim() !== ''));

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
  let g = String(grade || '').normalize('NFKC').trim().replace(/^(?:第|中)?(\d+)(?:学年|年)?$/, '$1').replace(/年$/, '');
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

/* 組の名前の頭にある学年('2年1組' '2-1' → '2')。なければ '' */
const gradeOfClass = name => (String(name).normalize('NFKC').match(/^(\d)\s*(?:年|-)/) || [])[1] || '';
/* 「全体」で選べるまとまり。学年が2つ以上入ったデータでは学年ごとに分け、「全学年」は学年が「複数学年」のときだけ出す */
function wholeViews(classes, grade) {
  if (classes.length < 2) return [];
  const grades = [...new Set(classes.map(c => gradeOfClass(c.name)).filter(Boolean))].sort();
  if (grades.length < 2) return [{ key: 'all', label: '全クラス', classes }];
  const list = grades.map(g => ({ key: 'all' + g, label: `${g}年全体`, classes: classes.filter(c => gradeOfClass(c.name) === g) }));
  return grade === '複数学年' ? [{ key: 'all', label: '全学年', classes }, ...list] : list;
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

/* 成績を付けない生徒(転出・交流学級で授業を受けていない)と、転記の表に入れない生徒(飛ばすも含む) */
const isAway = student => !!(student.moved || student.off);
const isOut = student => !!(student.skip || isAway(student));

/* ---------- 授業の出欠 ----------
   授業の日は学級ごとに c.lessons = [{ id, date: '2026-05-10', koma: 校時(0は決めない), term }]。
   生徒の印は s.attend = { 授業の id: 印 }。印がなければ「参加」。評価の計算には使わない */
const ATTEND = { 欠: '欠席', 公: '公欠', 停: '出席停止', 外: '対象外' };
const lessonOrder = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.koma - b.koma);
const lessonText = l => `${Number(l.date.slice(5, 7))}/${Number(l.date.slice(8))}${l.koma ? ` ${l.koma}校時` : ''}`;
const lessonsOf = (c, terms) => (c.lessons || []).filter(l => terms.includes(l.term)).sort(lessonOrder);
/* total は「対象外」(転入前など)を除いた授業の数。before は、組が変わる前の学級で付いた印の数 */
function attendStats(student, c, classes, terms) {
  const marks = student.attend || {}, list = lessonsOf(c, terms), r = { total: 0, here: 0, 欠: 0, 公: 0, 停: 0, 外: 0, before: { 欠: 0, 公: 0, 停: 0, 外: 0 } };
  for (const l of list) { if (ATTEND[marks[l.id]]) r[marks[l.id]]++; else r.here++; }
  r.total = list.length - r.外;
  for (const o of classes) if (o !== c) for (const l of lessonsOf(o, terms)) if (ATTEND[marks[l.id]]) r.before[marks[l.id]]++;
  return r;
}
/* 「欠席3・公欠1(授業20回)」。欠席などがなければ '' */
function attendText(r) {
  const words = o => ['欠', '公', '停'].filter(k => o[k]).map(k => `${ATTEND[k]}${o[k]}`).join('・');
  const now = words(r), before = words(r.before);
  return [now && `${now}(授業${r.total}回)`, before && `前の学級で${before}`].filter(Boolean).join('、');
}

/* 特別支援学級らしい名前か。違うときは画面で印を付け直せる */
const isSupportName = name => /支援|特支|知的|情緒|自閉|肢体|病弱|弱視|難聴|言語/.test(name);

/* 校務に貼る順番。交流の生徒(kr)は、先生が校務での位置(after: 'last' か前の生徒の id)を選ぶまで apart に分け、
   ほかの生徒の行をずらさない */
function transferOrder(students) {
  const list = students.filter(s => !s.kr), apart = [], last = [];
  for (const s of students.filter(x => x.kr)) {
    let i = list.findIndex(x => !x.kr && x.id === s.after);
    if (s.after === 'last') last.push(s);
    else if (!s.after || i < 0) apart.push(s);
    else { while (list[i + 1] && list[i + 1].kr) i++; list.splice(i + 1, 0, s); }
  }
  return { list: [...list, ...last], apart };
}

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

/* ---------- 採点結果の取り込み ---------- */
const plainText = v => String(v == null ? '' : v).normalize('NFKC').replace(/\s/g, '');

/* 項目名に付ける観点の短い名前(知識・思考・主体)。頭の2文字が重なるときは名前のまま */
function vpShort(viewpoints, id) {
  const name = (viewpoints.find(v => v.id === id) || { name: '' }).name, two = name.slice(0, 2);
  return viewpoints.filter(v => v.name.slice(0, 2) === two).length > 1 ? name : two;
}
/* 列の見出しから観点を選ぶ。決められなければ '' */
function guessVp(label, viewpoints) {
  const t = plainText(label), same = viewpoints.find(v => plainText(v.name) === t);
  if (same) return same.id;
  if (/率|判定|評価|評定|順位|偏差|正誤|平均/.test(t)) return '';
  for (const [col, vp] of [[/知識|知技|^知$/, /知識/], [/思考|思判|^思$/, /思考/], [/主体|態度|^[態主]$/, /主体|態度/]]) {
    const hit = viewpoints.filter(v => vp.test(v.name));
    if (col.test(t) && hit.length === 1) return hit[0].id;
  }
  return '';
}
/* 「採点結果_中間テスト_20261224.csv」→「中間テスト」 */
const testNameOf = file => String(file).replace(/\.[^.]*$/, '').replace(/\s*\(\d+\)$/, '').replace(/^採点結果_/, '').replace(/_\d{8}$/, '').replace(/_交流の生徒$/, '');

/* 得点の表を読む。電子採点システム君の採点結果(saiten)か、学籍番号または番号と氏名の列がある表。読めなければ null */
function readScoreTable(rows) {
  const h = findHeaderRow(rows);
  if (h < 0) return null;
  const head = rows[h].map(plainText), find = re => head.findIndex(x => re.test(x));
  const at = { sid: find(/^(学籍番号|生徒番号)$/), no: find(/^(番号|出席番号)$/), name: find(/^(氏名|名前|生徒氏名|生徒名|姓)$/), name2: find(/^名$/), grade: find(/^学年$/), klass: find(/^(組|クラス|学級|学級名|クラス名|所属学級|在籍学級)$/), state: find(/^区分$/) };
  if (at.sid < 0 && (at.no < 0 || at.name < 0)) return null;
  const get = (r, i) => (i >= 0 ? String(r[i] || '').trim() : '');
  const saiten = at.sid >= 0 && at.state >= 0 && head.includes('得点');
  let body = rows.slice(h + 1);
  if (saiten) {
    /* 生徒の行の下に続く、問ごとと観点ごとの集計は読まない */
    const end = body.findIndex(r => /^(問|問\(記述\)|区分|観点)$/.test(plainText(r[0])));
    if (end >= 0) body = body.slice(0, end);
  }
  const isFull = r => [at.sid, at.no, at.name].some(i => /満点/.test(get(r, i)));
  const full = body.find(isFull);
  const list = body.filter(r => !isFull(r)).map(r => ({
    sid: get(r, at.sid).normalize('NFKC'), no: get(r, at.no).normalize('NFKC'), name: [get(r, at.name), get(r, at.name2)].filter(Boolean).join(' '),
    cls: splitClass(get(r, at.grade), get(r, at.klass)), state: saiten ? get(r, at.state) : '',
    pending: saiten && r.some(x => String(x).trim() === '未採点'), cells: r
  })).filter(r => r.sid || r.name);
  let picks;
  if (saiten) {
    /* 観点の列は「区分」の後ろにあり、「○○ 得点率(%)」の列が対になっている */
    picks = head.map((_, i) => i).filter(i => i > at.state && head[i] && head.indexOf(head[i], at.state + 1) === i && head.includes(head[i] + '得点率(%)'));
    if (!picks.length) picks = [head.indexOf('得点')];
  } else {
    const ids = Object.values(at);
    picks = head.map((_, i) => i).filter(i => !ids.includes(i) && !/^(転出|転出日|転出した日|ふりがな|フリガナ|性別)$/.test(head[i]) && list.some(r => typeof parseScore(r.cells[i]) === 'number'));
  }
  const cols = picks.map(i => { const m = full ? parseScore(full[i]) : null; return { i, label: get(rows[h], i) || `${i + 1}列目`, max: typeof m === 'number' && m > 0 ? m : null }; });
  return { saiten, hasName: at.name >= 0, rows: list, cols };
}

/* 表の行と名簿の生徒を結ぶ。people は [{ s: 生徒, cname: 組 }]。
   学籍番号で探し、どちらかに学籍番号がないときだけ番号と氏名の両方で探す。決められない行は why に理由を入れる */
function matchScores(rows, people) {
  const out = rows.map(row => {
    const sid = plainText(row.sid);
    let hit = sid ? people.filter(p => plainText(p.s.sid) === sid) : [];
    if (!hit.length && row.no && row.name) {
      const names = [classLabel(row.cls, false), classLabel(row.cls, true)];
      hit = people.filter(p => !(sid && p.s.sid) && plainText(p.s.no) === plainText(row.no) && plainText(p.s.name) === plainText(row.name) && (!row.cls.k || names.includes(p.cname)));
    }
    /* 交流の生徒は、名簿に交流学級での学籍番号がないことが多い。同じ氏名の生徒がほかにいないときだけ氏名で結ぶ */
    if (!hit.length && row.name) {
      const same = people.filter(p => plainText(p.s.name) === plainText(row.name));
      if (same.length === 1 && same[0].s.kr && !(sid && same[0].s.sid)) hit = same;
    }
    if (hit.length === 1) return { row, student: hit[0].s, nameDiff: !!row.name && plainText(row.name) !== plainText(hit[0].s.name), why: '' };
    return { row, student: null, nameDiff: false, why: hit.length ? '名簿に同じ番号の生徒が2人以上います' : sid ? 'この学籍番号の生徒が名簿にいません' : '番号と氏名の合う生徒が名簿にいません' };
  });
  for (const m of out) if (m.student && out.some(x => x !== m && x.student === m.student)) m.why = '同じ生徒の行が2つ以上あります';
  for (const m of out) if (m.student && !m.why && m.student.off) m.why = '名簿で「授業を受けていない」にした生徒です';
  for (const m of out) if (m.student && !m.why && m.row.pending) m.why = '記述に未採点が残っています';
  return out;
}

/* 入れる点を決める。cols は [{ i: 列, max: 満点, itemId: 入れる先(新しい項目は null) }]。空欄では今の点を消さない */
function scoreCells(match, cols, exAbsent) {
  const cells = [], errors = [];
  let absent = false;
  cols.forEach((c, n) => {
    const text = plainText(match.row.cells[c.i]);
    const before = c.itemId ? match.student.scores[c.itemId] : undefined;
    let after = parseScore(text);
    if (match.row.state === '転出' || text === '転出') after = '';
    else if (match.row.state === '欠席' || /^(\*|欠|欠席)$/.test(text)) { absent = true; after = exAbsent && before === undefined ? '免' : ''; }
    else if (after === null) errors.push(`「${text}」は読み取れません`);
    else if (typeof after === 'number' && c.max && after > c.max) { errors.push(`${after}点は満点の${c.max}を超えています`); after = null; }
    if (after !== '' && after !== null && after !== before) cells.push({ n, before, after });
  });
  return { cells, errors, absent };
}

/* 前の学期の項目を写す。同じ名前と観点の項目がもうあれば写さない */
function copyItems(items, from, to, labels, newId) {
  const have = items.filter(i => i.term === to);
  return items.filter(i => i.term === from).map(i => ({ ...i, id: newId(), term: to, name: i.name.split(labels[from]).join(labels[to]) }))
    .filter(n => !have.some(i => i.vp === n.vp && i.name === n.name));
}

/* ---------- 分布と集計 ---------- */
/* 評価と評定の人数。転出と、授業を受けていない生徒は数えない。'' は評価の出ていない人数 */
function distribution(students, items, settings, period) {
  const count = keys => Object.fromEntries([...keys, ''].map(k => [k, 0]));
  const out = { n: 0, h: count([5, 4, 3, 2, 1]) };
  for (const v of settings.viewpoints) out[v.id] = count(GRADES[settings.scale]);
  for (const st of students) {
    if (isAway(st)) continue;
    const r = evaluatePeriod(st, items, settings, period);
    out.n++; out.h[r.hyotei || '']++;
    for (const v of settings.viewpoints) out[v.id][r.vp[v.id].grade || '']++;
  }
  return out;
}
/* 項目の平均点。点が入っている生徒だけで出す(免・空欄・転出・授業を受けていない生徒は除く) */
function itemMean(students, itemId) {
  const list = students.filter(s => !isAway(s)).map(s => s.scores[itemId]).filter(v => typeof v === 'number');
  return { n: list.length, mean: list.length ? list.reduce((a, v) => a + v, 0) / list.length : null };
}

/* ---------- 校務に貼ったあとの照らし合わせ ---------- */
const plainGrade = v => plainText(v).replace(/[〇◯]/g, '○').toUpperCase();

/* 校務からコピーした表を読む。cols は貼り付けた列 [{ key, label }]、picked は先生が選び直した列 { key: 列 }。
   氏名か番号の列があればそれで、なければ行の順で生徒と結ぶ */
function readSchoolTable(text, students, viewpoints, cols, picked = {}) {
  const rows = splitTable(text), isKey = t => /^(番号|出席番号|氏名|生徒氏名|名前|評定)$/.test(t) || viewpoints.some(v => plainText(v.name) === t);
  const h = rows.slice(0, 10).findIndex(r => r.some(x => isKey(plainText(x))));
  const head = h >= 0 ? rows[h].map(plainText) : [], body = rows.slice(h + 1).map(r => r.map(plainText));
  const width = Math.max(0, ...rows.map(r => r.length)), all = [...Array(width).keys()];
  const at = (r, i) => r[i] || '';
  /* 氏名の列(姓と名が別の列のときは2列) */
  const byName = n => (n ? students.filter(s => plainText(s.name) === n) : []);
  let name = null, best = 0;
  for (const c of [...all.map(i => [i]), ...all.slice(1).map(i => [i - 1, i])]) {
    const hits = body.filter(r => byName(c.map(i => at(r, i)).join('')).length).length;
    if (hits > best) { best = hits; name = c; }
  }
  const nameOf = r => (name ? name.map(i => at(r, i)).join('') : '');
  /* 番号の列。評定の 1〜5 と取り違えないよう、氏名の左か、違う番号が6つ以上並ぶ列だけにする */
  /* 交流の生徒の番号は元の学級のものなので、番号だけでは結ばない */
  const { list: order, apart } = transferOrder(students), own = students.filter(s => !s.kr);
  const nos = own.map(s => plainText(s.no));
  let no = head.findIndex(x => /^(番号|出席番号)$/.test(x));
  if (no < 0 && name) no = all.findIndex(i => i < name[0] && body.every(r => { const hit = byName(nameOf(r)); return hit.length !== 1 || hit[0].kr || at(r, i) === plainText(hit[0].no); }));
  if (no < 0 && !name) no = all.findIndex(i => { const v = body.map(r => at(r, i)).filter(Boolean); return v.length > 5 && new Set(v).size === v.length && v.every(x => nos.includes(x)); });
  /* 評価の列 */
  /* 氏名や番号より左の列(学年や組)は、評価の列とみなさない */
  const right = all.filter(i => i > Math.max(no, ...(name || [-1])));
  const rest = right.length ? right : all.filter(i => i !== no && !(name || []).includes(i));
  const byHead = cols.map(c => rest.find(i => head[i] && (head[i] === plainText(c.label) || (c.key !== 'h' && guessVp(head[i], viewpoints) === c.key))) ?? -1);
  let guess = byHead;
  if (byHead.includes(-1)) {
    const like = rest.filter(i => { const v = body.map(r => plainGrade(at(r, i))).filter(Boolean); return v.length && v.filter(x => /^([AC]○?|B|[1-5])$/.test(x)).length * 2 >= v.length; });
    if (rest.length === cols.length) guess = rest; else if (like.length === cols.length) guess = like;
  }
  const map = Object.fromEntries(cols.map((c, n) => [c.key, picked[c.key] ?? guess[n]]));
  const out = { width, head, map, byRow: !name && no < 0, pairs: [], unknown: [], nameDiff: [], missing: [], apart: [], count: null };
  const cells = r => Object.fromEntries(cols.map(c => [c.key, map[c.key] < 0 ? null : plainGrade(at(r, map[c.key]))]));
  if (out.byRow) {
    /* 行の数が、貼った行数か、校務に残る人数か、名簿の全員と合うときだけ比べる */
    const lists = [order.filter(s => !isOut(s)), order.filter(s => !s.moved), order];
    out.apart = apart.filter(s => !isOut(s));
    const blank = r => !r.some(Boolean);
    let n = body.length;
    while (n > 0 && !lists.some(l => l.length === n) && blank(body[n - 1])) n--;
    const list = lists.find(l => l.length === n);
    if (!list || !n) out.count = { got: n, want: lists[0].length };
    else out.pairs = list.map((student, i) => ({ student, cells: cells(body[i]) }));
    return out;
  }
  const used = new Set();
  const add = (r, student) => { used.add(student); out.pairs.push({ student, cells: cells(r), r }); };
  const later = [];
  for (const r of body) {
    const n = no >= 0 ? at(r, no) : '', nm = nameOf(r);
    if (!n && !nm) continue;
    let hit = name ? byName(nm) : own.filter(s => plainText(s.no) === n);
    if (hit.length > 1 && n) hit = hit.filter(s => plainText(s.no) === n);
    hit = hit.filter(s => !used.has(s));
    if (hit.length === 1) add(r, hit[0]); else later.push([r, n, nm]);
  }
  /* 氏名が合わない行は、残った生徒と番号で結び、氏名の違いを知らせる */
  for (const [r, n, nm] of later) {
    const hit = n ? own.filter(s => !used.has(s) && plainText(s.no) === n) : [];
    if (name && hit.length === 1 && !byName(nm).length) { add(r, hit[0]); out.nameDiff.push({ student: hit[0], name: nm }); } else out.unknown.push([n, nm].filter(Boolean).join(' '));
  }
  out.pairs.sort((a, b) => body.indexOf(a.r) - body.indexOf(b.r));
  out.missing = order.filter(s => !isOut(s) && !used.has(s));
  out.apart = apart.filter(s => !isOut(s) && !used.has(s));
  return out;
}

/* 違うマスを出す。expect(生徒, 列) はアプリの結果。1行ずれていそうなら shift に、始まりの生徒と向きを入れる */
function compareSchool(table, expect) {
  const keys = Object.keys(table.map).filter(k => table.map[k] >= 0);
  const want = (p, k) => plainGrade(expect(p.student, k));
  const sent = table.pairs.filter(p => !isOut(p.student));
  const diffs = sent.flatMap(p => keys.filter(k => p.cells[k] !== want(p, k)).map(k => ({ student: p.student, key: k, app: want(p, k), school: p.cells[k] })));
  const outFilled = table.pairs.filter(p => isOut(p.student) && keys.some(k => p.cells[k])).map(p => p.student);
  const app = sent.map(p => keys.map(k => want(p, k)).join('\t')), school = sent.map(p => keys.map(k => p.cells[k]).join('\t'));
  const first = app.findIndex((x, i) => x !== school[i]);
  let shift = null;
  if (app.filter((x, i) => x !== school[i]).length >= 3) {
    for (const step of [1, -1]) {
      const idx = app.map((_, i) => i).filter(i => i >= first && i + step >= first && i + step < app.length);
      if (idx.length >= 3 && idx.filter(i => school[i + step] === app[i]).length >= idx.length * 0.9) { shift = { student: sent[first].student, step }; break; }
    }
  }
  return { n: sent.length, keys, diffs, outFilled, shift };
}
