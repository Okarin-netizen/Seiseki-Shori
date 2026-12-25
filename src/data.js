/* データの形。新しいデータを作り、読み込んだデータは形を確かめて足りない所を初期値で埋める */
function emptyData() { return { app: 'seiseki', version: 1, id: uid('d'), year: schoolYear(new Date()), grade: '', subject: '', settings: defaultSettings(), items: [], classes: [], isSample: false }; }
function newStudent(no, name) { return { id: uid('s'), no, name, sid: '', skip: false, moved: false, off: false, kr: false, flag: false, memo: '', scores: {}, periods: {} }; }

/* 読み込むデータは形を確かめ、足りない所を初期値で埋める */
function normalize(raw) {
  if (!raw || raw.app !== 'seiseki' || !Array.isArray(raw.classes) || !Array.isArray(raw.items)) throw new Error('このアプリの保存ファイルではありません。');
  const d = emptyData(), def = defaultSettings();
  const okId = x => typeof x === 'string' && /^[\w-]+$/.test(x);
  const s = Object.assign(def, raw.settings || {});
  s.scale = s.scale === 5 ? 5 : 3;
  s.basis = s.basis === 'points' ? 'points' : 'rate';
  s.viewpoints = s.viewpoints.filter(v => okId(v.id)).map(v => ({ id: v.id, name: String(v.name) }));
  const num = v => (typeof v === 'number' && isFinite(v) ? v : null);
  const nums = a => (Array.isArray(a) ? a.map(num) : []);
  for (const k of [3, 5]) {
    s.rateCuts[k] = nums(s.rateCuts[k]);
    s.hyotei[k] = { count: num(s.hyotei[k].count), cuts: nums(s.hyotei[k].cuts) };
    for (const g of GRADES[k]) s.gradePoints[k][g] = num(s.gradePoints[k][g]) || 0;
  }
  /* ver 0.4 までの基準点は期間の区別がないので、1学期の分として引き継ぐ */
  const cutsByPeriod = {};
  for (const [key, value] of Object.entries(s.pointCuts || {})) {
    const isPeriod = ['1', '2', '3', 'year', 'report'].includes(key);
    for (const [vp, byScale] of Object.entries(isPeriod ? value : { [key]: value })) {
      const target = cutsByPeriod[isPeriod ? key : '1'] || (cutsByPeriod[isPeriod ? key : '1'] = {});
      target[vp] = Object.fromEntries(Object.entries(byScale).map(([k, a]) => [k, nums(a)]));
    }
  }
  s.pointCuts = cutsByPeriod;
  s.terms = s.terms === 2 ? 2 : 3;
  s.termWeights = Object.fromEntries([1, 2, 3].map(t => [t, Math.max(0, num((s.termWeights || {})[t]) ?? 1)]));
  s.yearMethod = s.yearMethod === 'average' ? 'average' : 'scores';
  const rp = s.report || {};
  s.report = { terms: Object.fromEntries([1, 2, 3].map(t => [t, !!(rp.terms || { 1: 1, 2: 1 })[t]])), method: rp.method === 'average' ? 'average' : 'scores' };
  /* ver 0.19 までのデータには印がない。使っている基準なので、確かめ済みとして読む */
  s.cutsOk = (raw.settings || {}).cutsOk !== false;
  s.near = num(s.near) ?? 1;
  s.low = num(s.low) ?? 50;
  d.settings = s;
  d.subject = String(raw.subject || '');
  /* ver 0.8 までのデータには年度と学年がない。空欄のままにして、先生に入れてもらう */
  d.id = okId(raw.id) ? raw.id : '';
  d.year = /^\d{4}$/.test(raw.year) ? String(raw.year) : '';
  d.grade = GRADE_NAMES.includes(raw.grade) ? raw.grade : '';
  d.isSample = !!raw.isSample;
  d.items = raw.items.filter(i => okId(i.id)).map(i => ({ id: i.id, name: String(i.name), vp: String(i.vp), max: Number(i.max) || 0, weight: Number(i.weight) || 0, term: [1, 2, 3].includes(i.term) ? i.term : 1 }));
  /* ver 0.18 までのデータには授業の日がない。ないときは欄を作らない */
  const lessonsIn = list => {
    const ok = (Array.isArray(list) ? list : []).filter(l => l && okId(l.id) && /^\d{4}-\d\d-\d\d$/.test(l.date)).map(l => ({ id: l.id, date: l.date, koma: Number(l.koma) || 0, term: [1, 2, 3].includes(l.term) ? l.term : 1 }));
    return ok.length ? { lessons: ok } : {};
  };
  d.classes = raw.classes.filter(c => okId(c.id)).map(c => ({ id: c.id, name: String(c.name), ...(typeof c.special === 'boolean' ? { special: c.special } : {}), students: (c.students || []).filter(x => okId(x.id)).map(x => {
    const st = Object.assign(newStudent('', ''), x);
    st.no = String(st.no); st.name = String(st.name); st.sid = String(st.sid || '');
    /* ver 0.3 までの保存内容は、1学期の分として引き継ぐ */
    if (!x.periods && (x.hold || x.override || x.reason || x.checked)) st.periods = { 1: { hold: !!x.hold, override: x.override || {}, reason: x.reason || '', checked: x.checked || '' } };
    st.kr = !!(st.kr && st.home); st.off = !!st.off;
    const marks = Object.entries(st.attend || {}).filter(([id, m]) => okId(id) && ATTEND[m]);
    if (marks.length) st.attend = Object.fromEntries(marks); else delete st.attend;
    delete st.hold; delete st.override; delete st.reason; delete st.checked;
    return st;
  }), ...lessonsIn(c.lessons) }));
  return d;
}
