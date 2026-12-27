/* 画面のどこからも使う、今の状態と小さな道具(今のデータ、選んでいるクラス・期間・生徒の名前の出し方) */
const $ = s => document.querySelector(s);
/* 画面の見出し。sub は期間や人数で、小さく添える */
const heading = (title, sub) => `<h2>${title}${sub ? ` <span class="sub">${sub}</span>` : ''}</h2>`;
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let seq = 0;
const uid = p => p + Date.now().toString(36) + (seq++).toString(36);
/* 番号の札は、左から順にたどる。番号のない札は、必要なときだけ開く */
const TABS = [['roster', '1 名簿'], ['scores', '2 得点'], ['check', '3 要確認'], ['result', '4 結果・書き出し'], ['attend', '出欠'], ['settings', '基準の設定'], ['data', 'データと控え']];

let data = emptyData();
let tab = 'settings';
let classId = null;
let unsaved = false;
let importState = null;
let scoreImport = null;
let period = '1';
let fileName = '';
let pasteLog = null;
let checkFilter = '';
let editId = null;
let typed = {}; /* 生徒を直す欄(ed…)と1人足す欄(add…)に打ちかけの字。描き直しても、画面を移っても残す */
let bads = []; /* 打ち間違えて、まだ入っていない点 { id, item, text } */
let folds = {}; /* 先生が自分で開け閉めした欄。画面を移ると初めの形に戻る */
const gradeClass = g => (!g ? 'gN' : g[0] === 'A' ? 'gA' : g[0] === 'C' ? 'gC' : '');
let storageBroken = false;
let titleOpen = false; /* いちばん上の年度・学年・教科を直している間だけ、欄を開く */
/* 途中の作業をやめる(読み込み・取り込みの途中、直しかけの生徒、打ち間違えた点)。データが入れかわったときに使う */
function clearWork() {
  importState = null; scoreImport = null; pasteLog = null; editId = null; typed = {}; bads = []; titleOpen = false;
}

/* 表示の対象。classId が 'all'(学年が混ざったデータでは 'all2' など)なら全クラス(cls() は null) */
const wholes = () => wholeViews(data.classes, data.grade);
function whole() {
  if (!/^all\d?$/.test(classId || '')) return null;
  const list = wholes();
  return list.find(w => w.key === classId) || list.find(w => w.key === 'all' + data.grade[0]) || list[0] || null;
}
const isAll = () => !!whole();
/* 今見ているクラスの学年の全クラス(分布と CSV に使う) */
const gradeView = () => whole() || wholes().find(w => w.classes.includes(cls())) || { label: cls().name, classes: [cls()] };
const cls = () => (isAll() ? null : data.classes.find(c => c.id === classId) || data.classes[0] || null);
const viewClasses = () => (isAll() ? whole().classes : cls() ? [cls()] : []);
const viewStudents = () => viewClasses().flatMap(c => c.students);
const viewName = () => (isAll() ? whole().label : cls().name);
const classOf = st => data.classes.find(c => c.students.includes(st));
const classHead = () => (isAll() ? '<th>組</th>' : '');
const classCell = st => (isAll() ? `<td>${esc(classOf(st).name)}</td>` : '');
/* 交流の生徒の番号は元の学級のものなので、「交流1」のように出す */
const noOf = st => (st.kr ? '交流' : '') + st.no;
const awayText = st => (st.moved ? '転出' : st.off ? '授業を受けていない' : '');
const fullName = st => `${isAll() ? classOf(st).name + ' ' : ''}${noOf(st)} ${st.name}`;
/* 授業を受けていない生徒だけの学級は、結果に出さない */
const liveClasses = list => { const live = list.filter(c => !c.students.length || c.students.some(s => !s.off)); return live.length ? live : list; };
const sortClasses = () => data.classes.sort((a, b) => compareNames(a.name, b.name));
const dataTitle = (d = data) => titleParts(d).join(' ');
/* その学期だけの判定(学年末と調査書の参考に出す) */
const evTerm = (s, t) => evaluatePeriod(s, data.items, data.settings, String(t));
const ev = s => evaluatePeriod(s, data.items, data.settings, period);
const stateOf = s => periodState(s, period);
const editState = s => s.periods[period] || (s.periods[period] = newPeriodState());
const periodLabel = key => (periodList(data.settings).find(p => p.key === key) || {}).label || '';
/* 学年末と調査書を除いた、学期だけの一覧 */
const termList = () => periodList(data.settings).slice(0, data.settings.terms);
/* 学期の番号(1・2・3)から名前 */
const termLabel = t => periodLabel(String(t));
const termsText = terms => terms.map(termLabel).join('・');
const shownItems = () => data.items.filter(i => periodTerms(data.settings, period).includes(i.term));
const columnsOfItems = () => data.settings.viewpoints.flatMap(v => shownItems().filter(i => i.vp === v.id).sort((a, b) => a.term - b.term));
const findStudent = id => allStudents(data).find(s => s.id === id);
const vpName = id => (data.settings.viewpoints.find(v => v.id === id) || {}).name || '';

/* 押すと開く欄。描き直しても、先生が開け閉めしたままにする */
const fold = (key, title, note, body, open = false) => `<details data-fold="${key}"${folds[key] ?? open ? ' open' : ''}><summary><b>${title}</b><span class="note">${note}</span></summary>${body}</details>`;

const TOAST_MS = 5000;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.style.display = 'block';
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.style.display = 'none'; }, TOAST_MS);
}
/* 選ぶ欄の1行。now は今選んでいる値 */
const option = (v, t, now) => `<option value="${esc(v)}"${v === now ? ' selected' : ''}>${esc(t)}</option>`;
const options = (pairs, now) => pairs.map(([v, t]) => option(v, t, now)).join('');
const studentOptions = (list, now) => options(list.map(s => [s.id, fullName(s)]), now);
const viewpointOptions = now => options(data.settings.viewpoints.map(v => [v.id, v.name]), now);
/* 学期を選ぶ欄。term は 1・2・3 */
const termOptions = term => options(termList().map(p => [p.key, p.label]), String(term));

const today = () => new Date().toLocaleDateString('sv');

const fullPoints = vpId => shownItems().filter(i => i.vp === vpId).reduce((a, i) => a + i.max * i.weight, 0);

const numberOr = (v, d) => (v === '' || !isFinite(Number(v)) ? d : Number(v));
/* 「欠」「欠席」と打った点は「免」として扱う */
const isAbsentWord = text => /^欠席?$/.test(text.trim());
const ARROWS = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1] }; /* 矢印キーで動く [行, 列] */
const itemById = id => data.items.find(i => i.id === id);
const hasScores = itemId => data.classes.some(c => c.students.some(s => s.scores[itemId] !== undefined));
