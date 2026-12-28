/* データの形。新しいデータを作り、読み込んだデータは形を確かめて足りない所を初期値で埋める */
function emptyData() { return { app: 'seiseki', version: 1, id: uid('d'), year: schoolYear(new Date()), grade: '', subject: '', settings: defaultSettings(), items: [], classes: [], isSample: false }; }
function newStudent(no, name) { return { id: uid('s'), no, name, sid: '', skip: false, moved: false, off: false, kr: false, flag: false, memo: '', scores: {}, periods: {} }; }

/* ---------- 読み込むデータの形を確かめる ---------- */
const okId = x => typeof x === 'string' && /^[\w-]+$/.test(x);
const okTerm = t => ([1, 2, 3].includes(t) ? t : 1);
const okNum = v => (typeof v === 'number' && isFinite(v) ? v : null);
const okNums = a => (Array.isArray(a) ? a.map(okNum) : []);
const okMethod = m => (m === 'average' ? 'average' : 'scores');

/* 形を確かめ、足りない所を初期値で埋める。前の版の保存ファイルも、ここで今の形にそろえる */
function normalize(raw) {
  if (!raw || raw.app !== 'seiseki' || !Array.isArray(raw.classes) || !Array.isArray(raw.items)) throw new Error('このアプリの保存ファイルではありません。');
  const d = emptyData();
  d.settings = normalizeSettings(raw.settings || {});
  d.subject = String(raw.subject || '');
  /* ver 0.8 までのデータには年度と学年がない。空欄のままにして、先生に入れてもらう */
  d.id = okId(raw.id) ? raw.id : '';
  d.year = /^\d{4}$/.test(raw.year) ? String(raw.year) : '';
  d.grade = GRADE_NAMES.includes(raw.grade) ? raw.grade : '';
  d.isSample = !!raw.isSample;
  d.items = raw.items.filter(i => okId(i.id)).map(i => ({ id: i.id, name: String(i.name), vp: String(i.vp), max: Number(i.max) || 0, weight: Number(i.weight) || 0, term: okTerm(i.term) }));
  d.classes = raw.classes.filter(c => okId(c.id)).map(c => ({
    id: c.id, name: String(c.name), ...(typeof c.special === 'boolean' ? { special: c.special } : {}),
    students: (c.students || []).filter(x => okId(x.id)).map(normalizeStudent), ...normalizeLessons(c.lessons), ...normalizeCopied(c)
  }));
  return d;
}
function normalizeSettings(raw) {
  const s = Object.assign(defaultSettings(), raw);
  s.scale = s.scale === 5 ? 5 : 3;
  s.basis = s.basis === 'points' ? 'points' : 'rate';
  s.viewpoints = s.viewpoints.filter(v => okId(v.id)).map(v => ({ id: v.id, name: String(v.name) }));
  for (const k of [3, 5]) {
    s.rateCuts[k] = okNums(s.rateCuts[k]);
    s.hyotei[k] = { count: okNum(s.hyotei[k].count), cuts: okNums(s.hyotei[k].cuts) };
    for (const g of GRADES[k]) s.gradePoints[k][g] = okNum(s.gradePoints[k][g]) || 0;
  }
  s.pointCuts = normalizePointCuts(s.pointCuts || {});
  s.terms = s.terms === 2 ? 2 : 3;
  s.termWeights = Object.fromEntries([1, 2, 3].map(t => [t, Math.max(0, okNum((s.termWeights || {})[t]) ?? 1)]));
  s.yearMethod = okMethod(s.yearMethod);
  const report = s.report || {};
  s.report = { terms: Object.fromEntries([1, 2, 3].map(t => [t, !!(report.terms || { 1: 1, 2: 1 })[t]])), method: okMethod(report.method) };
  /* ver 0.19 までのデータには印がない。使っている基準なので、確かめ済みとして読む */
  s.cutsOk = raw.cutsOk !== false;
  s.near = okNum(s.near) ?? 1;
  s.low = okNum(s.low) ?? 50;
  return s;
}
/* ver 0.4 までの基準点は期間の区別がないので、1学期の分として引き継ぐ */
function normalizePointCuts(raw) {
  const out = {};
  for (const [key, value] of Object.entries(raw)) {
    const isPeriod = ['1', '2', '3', 'year', 'report'].includes(key), slot = isPeriod ? key : '1';
    for (const [vp, byScale] of Object.entries(isPeriod ? value : { [key]: value })) {
      const target = out[slot] || (out[slot] = {});
      target[vp] = Object.fromEntries(Object.entries(byScale).map(([k, a]) => [k, okNums(a)]));
    }
  }
  return out;
}
function normalizeStudent(x) {
  const st = Object.assign(newStudent('', ''), x);
  st.no = String(st.no); st.name = String(st.name); st.sid = String(st.sid || '');
  /* ver 0.3 までの保存内容は、1学期の分として引き継ぐ */
  if (!x.periods && (x.hold || x.override || x.reason || x.checked)) st.periods = { 1: { hold: !!x.hold, override: x.override || {}, reason: x.reason || '', checked: x.checked || '' } };
  st.kr = !!(st.kr && st.home); st.off = !!st.off;
  if (st.kr && /^\d+$/.test(st.krNo)) st.krNo = String(st.krNo); else delete st.krNo;
  const marks = Object.entries(st.attend || {}).filter(([id, m]) => okId(id) && ATTEND[m]);
  if (marks.length) st.attend = Object.fromEntries(marks); else delete st.attend;
  delete st.hold; delete st.override; delete st.reason; delete st.checked;
  return st;
}
/* 校務にコピーした日と値、「校務に入力しない」の生徒の行があるかの答え。ver 0.26 までのデータにはない */
function normalizeCopied(c) {
  const out = {};
  for (const [key, x] of Object.entries(c.copied || {})) {
    if (!/^([123]|year|report)$/.test(key) || !x || !/^\d{4}-\d\d-\d\d$/.test(x.day)) continue;
    const rows = Object.entries(x.rows || {}).filter(([id, r]) => okId(id) && r && typeof r === 'object');
    out[key] = { day: x.day, rows: Object.fromEntries(rows.map(([id, r]) => [id, Object.fromEntries(Object.entries(r).filter(([k]) => okId(k)).map(([k, v]) => [k, String(v)]))])) };
  }
  return { ...(Object.keys(out).length ? { copied: out } : {}), ...(['yes', 'no'].includes(c.skipRow) ? { skipRow: c.skipRow } : {}) };
}
/* ver 0.18 までのデータには授業の日がない。ないときは欄を作らない */
function normalizeLessons(list) {
  const ok = (Array.isArray(list) ? list : []).filter(l => l && okId(l.id) && /^\d{4}-\d\d-\d\d$/.test(l.date)).map(l => ({ id: l.id, date: l.date, koma: Number(l.koma) || 0, term: okTerm(l.term) }));
  return ok.length ? { lessons: ok } : {};
}
