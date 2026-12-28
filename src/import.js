/* 名簿のファイルを読み込む: 列の見分け、確かめる画面、取り込み */
/* 氏名に見えるか。文章・記号・数字で始まるものは、名簿ではないか、番号と同じ列に入っている */
const nameLike = s => s.length <= 20 && !/^\d|[。、!?:;=「」{}@]/.test(s.normalize('NFKC'));
/* 読み取り方に迷うときの知らせ。bad は名簿に見えないとき、note は取り込めるが確かめてほしいとき */
function importDoubt() {
  const st = importState, body = importBody(), width = Math.max(...st.rows.map(r => r.length));
  const mostly = (list, ok) => list.filter(ok).length * 2 > list.length;
  const nos = body.map(x => cellAt(x.r, st.no).normalize('NFKC')).filter(Boolean);
  if (!body.length) return { bad: '氏名が入っている行がありません。' };
  if (st.no === st.name) return { bad: '番号と氏名が同じ列になっています。' };
  if (!mostly(body, x => nameLike(x.name))) return { bad: '氏名の列に、氏名ではなさそうな内容が入っています。' };
  if (nos.length && !mostly(nos, v => /^\d+$/.test(v))) return { bad: '番号の列が数字ではありません。' };
  if (width === 1 && st.headerRow < 0 && body.length < 3) return { bad: '列が1つしかありません。' };
  if (st.no < 0 && st.sid < 0) return { note: '番号の列がないので、番号を上から 1、2、3 と付けます。' };
  return {};
}
/* 「1組〜3組」「1組・3組」。多くて並べられないときは数だけ */
function classesText(names) {
  const n = names.map(x => (/^\d+組$/.test(x) ? parseInt(x, 10) : NaN));
  if (names.length > 2 && n.every((x, i) => !i || x === n[i - 1] + 1)) return `${names[0]}〜${names[names.length - 1]}`;
  return names.length > 4 ? `${names.length}クラス` : names.join('・');
}
/* 見出しと、はじめの何人かを画面に出す */
const PREVIEW_ROWS = 5;
const importHeader = () => (importState.headerRow >= 0 ? importState.rows[importState.headerRow] : []);
const importColumns = () => [...Array(Math.max(...importState.rows.map(r => r.length))).keys()];
/* 読み取った列の見本。上の段に、アプリがどの列と読んだかを出す */
function importPreview() {
  const st = importState, header = importHeader(), indexes = importColumns();
  const roles = [[st.grade, '学年'], [st.klass, '組'], [st.sid, '学籍番号'], [st.no, '出席番号'], [st.name, st.name2 >= 0 ? '姓' : '氏名'], [st.name2, '名'], [st.moved, '転出'], [st.exchange, '交流学級'], [st.guestNo, '交流学級の番号'], [st.takes, '交流学級の授業']];
  const roleOf = i => roles.filter(([n]) => n === i).map(x => x[1]).join('・');
  const roleRow = `<tr>${indexes.map(i => `<td class="role${roleOf(i) ? '' : ' none'}">${roleOf(i) || '使わない'}</td>`).join('')}</tr>`;
  const headRow = st.headerRow >= 0 ? `<tr>${indexes.map(i => `<td class="head">${esc(header[i] || '')}</td>`).join('')}</tr>` : '';
  /* 学年を選んだら、取り込む学年の生徒を出す */
  const pick = pickedGrade(gradesIn(importBody())), picked = pick && pick !== 'all' ? importRows().body.map(x => x.r) : [];
  const body = (picked.length ? picked : st.rows.slice(st.headerRow + 1)).slice(0, PREVIEW_ROWS).map(r => `<tr>${indexes.map(i => `<td>${esc(r[i] || '')}</td>`).join('')}</tr>`).join('');
  return `<div class="scroll" style="max-height:230px"><table id="impTable">${roleRow}${headRow}${body}</table></div>`;
}
/* 列の選び方を直す欄 */
function importFix(open) {
  const st = importState, header = importHeader(), indexes = importColumns();
  const opts = (sel, none) => (none ? `<option value="-1">${none}</option>` : '') + indexes.map(i => option(i, `${i + 1}列目 ${header[i] || ''}`, sel)).join('');
  return fold('cols', '読み取り方が違うときは直す', '見出しの行、学年・組・番号・氏名の列、学籍番号', `<p class="cols"><label>見出しの行 <select data-act="impHeader"><option value="-1">なし</option>${st.rows.slice(0, HEAD_ROWS).map((r, i) => option(i, `${i + 1}行目 ${r.filter(Boolean).slice(0, 3).join(' ')}`, st.headerRow)).join('')}</select></label>
 <label>学年の列 <select data-act="impGradeCol">${opts(st.grade, 'なし')}</select></label>
 <label>学籍番号の列 <select data-act="impSid">${opts(st.sid, 'なし(学年・組・番号から作る)')}</select></label>
 <label>番号(出席番号) <select data-act="impNo">${opts(st.no, st.sid >= 0 ? 'なし' : 'なし(上から 1、2、3 と付ける)')}</select></label>
 ${st.grade < 0 && st.sid < 0 ? `<label>学年(学籍番号を作るとき) <input data-act="impGrade" value="${esc(st.gradeInput || '')}" size="2"></label>` : ''}
 <label>氏名(姓) <select data-act="impName">${opts(st.name)}</select></label>
 <label>名が別の列なら <select data-act="impName2">${opts(st.name2, 'なし')}</select></label>
 <label>組の列 <select data-act="impClass">${opts(st.klass, 'なし')}</select></label>
 ${st.klass < 0 ? `<label>クラス名 <input data-act="impClassName" value="${esc(st.className)}" size="8"></label>` : ''}</p>`, open);
}
/* クラスごとの人数。引き継ぎや番号の重複がなければ1行で、あれば一覧で出す */
function importCounts(plan) {
  if (plan.every(p => !p.target && !p.guests && !p.dup.length && !p.dupSid.length)) return { line: plan.length ? plan.map(p => `${esc(p.name)} ${p.list.length}人`).join('・') + '。' : '', list: '' };
  return { line: '', list: `<ul>${plan.map(p => `<li>${esc(p.name)}: ${p.list.length}人${p.guests ? `・うち交流 ${p.guests}人` : ''}${p.target ? `(引き継ぎ ${p.kept}人、追加 ${p.list.length - p.kept}人)` : '(新しいクラス)'}${p.dup.length ? ` <span class="tag">番号の重複: ${esc(p.dup.join(', '))}</span>` : ''}${p.dupSid.length ? ` <span class="tag">学籍番号の重複: ${esc(p.dupSid.join(', '))}</span>` : ''}</li>`).join('')}</ul>` };
}
function viewImport() {
  const st = importState, plan = importPlan(), total = plan.reduce((a, p) => a + p.list.length, 0);
  const doubt = importDoubt(), doubtful = !!(doubt.bad || doubt.note), fix = importFix(doubtful), counts = importCounts(plan);
  const names = plan.map(p => p.name).sort(compareNames), subject = (st.subject || '').trim();
  const title = doubt.bad ? '名簿ではないかもしれません' : !total ? '名簿を読み取りました' : `名簿を読み取りました: ${importGrade() === '複数学年' ? '' : esc(importGrade()) + ' '}${esc(classesText(names))}、${total}人`;
  const alert = doubt.bad ? `<div class="alert bad"><b>${doubt.bad}</b>下で読み取り方を直すか、「やめる」を押して別のファイルを選んでください。</div>` : doubt.note ? `<div class="alert">${doubt.note}</div>` : '';
  const removed = plan.flatMap(p => p.removed.map(s => esc(p.name + ' ' + noOf(s) + ' ' + s.name)));
  const removedNote = removed.length ? `<div class="alert bad">次の生徒は新しい名簿にないため、得点・出欠・設定ごと消えます: ${removed.join('、')}<br><label><input type="checkbox" id="impOk"> 消えてよい</label></div>` : '';
  const stay = plan.flatMap(p => p.stay.map(s => esc(p.name + ' ' + noOf(s) + ' ' + s.name)));
  const stayNote = stay.length ? `<p class="note">転出の生徒${stay.length}人(${stay.join('、')})は、新しい名簿になくても、得点ごと残します。</p>` : '';
  const subjectBox = data.isSample || !data.subject.trim() ? `<p><label>教科 <input data-act="impSubject" class="${!subject && st.asked ? 'need' : ''}" value="${esc(st.subject || '')}" size="10" placeholder="例: 数学"></label>${subject ? '' : `<span class="note${st.asked ? ' needText' : ''}">${st.asked ? '教科を入れてください。まだ決まっていなければ「あとで入れる」を押します。' : '教科がまだ入っていません。保存するファイルの名前に使います。'}</span> <button data-act="impLater">あとで入れる</button>`}</p>` : '';
  return `<section id="import"><h2>${title}</h2>
${alert}${gradePicker()}${renamedPicker()}
<p class="note">${counts.line}はじめの5人を出しています。青い見出しが、アプリの読み取り方です。</p>
${importPreview()}
${doubtful ? fix : ''}${smallPicker()}${supportPicker()}${counts.list}
${wrongGrade()}${removedNote}${stayNote}
${subjectBox}
<p class="runbar"><button${doubt.bad ? '' : ' class="primary"'} data-act="impRun">${total ? `この${total}人を取り込む` : '取り込む'}</button> <button data-act="impCancel">やめる</button></p>
${doubtful ? '' : fix}</section>`;
}
/* 番号が同じで氏名が違う生徒を、1人ずつ聞く */
const MANY_RENAMED = 4; /* これ以上いるときは、残りをまとめて「別の生徒」にするボタンを出す */
function renamedPicker() {
  const { renamed } = importRows(), left = renamed.filter(r => !r.answer).length;
  if (!renamed.length) return '';
  const chips = r => [['same', '同じ生徒'], ['other', '別の生徒']].map(([v, label]) => `<label class="chip"><input type="radio" name="impRenamed-${r.x.n}" value="${v}" data-act="impRenamed" data-n="${r.x.n}"${r.answer === v ? ' checked' : ''}>${label}</label>`).join('');
  return `<div class="alert${left ? ' bad' : ''}" id="renamed"><b>番号が同じで、氏名が違う生徒が${renamed.length}人います。</b>名字が変わったときなどは「同じ生徒」を選ぶと、得点・出欠・設定を引き継ぎます。
<div class="scroll" style="max-height:40vh"><table><tr><th>組</th><th>番号</th><th>今の名簿</th><th>新しい名簿</th><th>どちらですか</th></tr>
${renamed.map(r => `<tr><td>${esc(r.home)}</td><td>${esc(r.no)}</td><td>${esc(r.s.name)}</td><td>${esc(r.x.name)}</td><td><span role="radiogroup" aria-label="${esc(r.x.name)}は同じ生徒か">${chips(r)}</span></td></tr>`).join('')}</table></div>${left >= MANY_RENAMED ? `<p><button data-act="impOthers">残りの${left}人は、すべて別の生徒</button></p>` : ''}</div>`;
}
/* 8人以下の組。名前では分からない特別支援学級かもしれないので聞く。
   「1組」のような名前の組は、ほかに大きい組があるときだけ聞く(小さい学校で、全部の組を聞かないように) */
const SMALL_CLASS = 8;
function smallClasses() {
  const { everyRow, multi } = importRows(), pick = pickedGrade(gradesIn(everyRow)), counts = new Map();
  for (const x of everyRow) {
    const name = classLabel(x.cls, multi);
    if (name && (pick === 'all' || (pick && rowGrade(x.cls) === pick))) counts.set(name, (counts.get(name) || 0) + 1);
  }
  const big = Math.max(...counts.values()) > SMALL_CLASS;
  return [...counts].filter(([name, n]) => n <= SMALL_CLASS && !isSupportName(name) && !importTarget(name) && (big || !/^(\d年)?\d+組$/.test(name)) && counts.size > 1).map(([name, n]) => ({ name, n }));
}
function smallPicker() {
  const list = smallClasses(), { special } = importState;
  return !list.length ? '' : `<div class="ask" id="smallClass">${list.map(({ name, n }, i) => `<p><b>${esc(name)}(${n}人)は特別支援学級ですか</b> <span role="radiogroup" aria-label="${esc(name)}は特別支援学級か">${[['1', 'はい'], ['', 'いいえ']].map(([v, label]) => `<label class="chip"><input type="radio" name="impSpecial-${i}" value="${v}" data-act="impSpecial" data-name="${esc(name)}"${special[name] === !!v ? ' checked' : ''}>${label}</label>`).join('')}</span></p>`).join('')}</div>`;
}
/* 取り込む名簿にある、特別支援学級の生徒。lost は学年が分からない行。known は前に取り込んだ生徒で、今の学級のままにする */
function supportRows(everyRow, pick, multi, sameOld) {
  const { special } = importState;
  const flagged = [...Object.keys(special).filter(name => special[name]), ...(data.isSample ? [] : data.classes.filter(c => c.special).map(c => c.name))];
  const rows = [];
  for (const x of everyRow) {
    const cname = classLabel(x.cls, multi), g = rowGrade(x.cls), lost = pick !== 'all' && !g;
    if (!pick || (g && pick !== 'all' && g !== pick) || !(lost || isSupportName(cname) || flagged.includes(cname))) continue;
    const known = sameOld.has(x) || !data.isSample && data.classes.some(c => c.students.some(s => (s.home || c.name) === cname && plainText(s.name) === plainText(x.name)));
    rows.push({ x, cname, lost, known });
  }
  const skip = new Set(rows.map(r => r.x));
  const names = everyRow.filter(x => !skip.has(x) && (pick === 'all' || rowGrade(x.cls) === pick)).map(x => classLabel(x.cls, multi)).filter(Boolean);
  const places = uniq([...names, ...(data.isSample ? [] : plainClasses().map(c => c.name))]).sort(compareNames);
  for (const r of rows) {
    const v = cellAt(r.x.r, importState.exchange), k = splitClass('', v), to = classLabel(k, multi);
    /* ver 0.21 までの名簿の CSV では、交流学級の列に「授業を受けていない」と入っている */
    const offText = /受けていない|入れない/, wasOff = offText.test(v);
    const preset = wasOff ? 'own' : v && places.includes(to) && !(k.g && pick !== 'all' && k.g !== pick) ? 'to:' + to : r.lost ? '' : 'own';
    r.choice = importState.support[r.x.n] ?? preset;
    r.guestNo = importState.supportNo[r.x.n] ?? (cellAt(r.x.r, importState.guestNo).normalize('NFKC').match(/^0*([1-9]\d*)番?$/) || ['', ''])[1];
    r.off = importState.supportOff[r.x.n] ?? (wasOff || offText.test(cellAt(r.x.r, importState.takes)));
  }
  return { rows, places };
}
function supportPicker() {
  const { rows, places } = importRows().support, fresh = rows.filter(r => !r.known);
  if (!rows.length) return '';
  const left = fresh.filter(r => !r.choice), names = uniq(left.map(r => r.cname || '(組なし)'));
  return `<h3>特別支援学級などの生徒 ${rows.length}人</h3>
${rows.length > fresh.length ? `<p class="note">前に取り込んだ ${rows.length - fresh.length}人は、今の学級のままです。変えるときは、取り込んだあとに、名簿の表のその生徒の行で選びます。</p>` : ''}
${fresh.length ? `<p class="note">生徒ごとに、交流学級の組と番号、そこで授業を受けているかを選びます。取り込んだあとでも、名簿の表で変えられます。</p>
<div class="scroll" style="max-height:40vh"><table id="supportPick"><tr><th>所属</th><th>番号</th><th>氏名</th><th>交流学級と授業</th></tr>
${fresh.map(r => `<tr><td>${esc(r.cname)}</td><td>${esc(cellAt(r.x.r, importState.no))}</td><td>${esc(r.x.name)}</td><td><select data-act="impSupport" data-n="${r.x.n}" aria-label="${esc(r.x.name)}の交流学級">${r.lost ? option('', '取り込まない(ほかの学年など)', r.choice) : ''}${option('own', `入れない(${r.cname || '組なし'}のまま)`, r.choice)}${places.map(p => option('to:' + p, `${p}に入れる`, r.choice)).join('')}</select>${r.choice.startsWith('to:') ? guestNoInput(r.x.name, r.guestNo, `data-act="impGuestNo" data-n="${r.x.n}"`) : ''}${r.choice ? takesChips(`impTakes-${r.x.n}`, r.off, `data-act="impTakes" data-n="${r.x.n}"`) : ''}</td></tr>`).join('')}</table></div>` : ''}
${left.length ? `<div class="alert bad">学年が分からない${left.length}人(${esc(names.join('、'))})は取り込みません。この学年の生徒は、上の表で学級を選んでください。</div>` : ''}`;
}
/* 名簿の行の学年('2' など)。分からなければ '' */
const rowGrade = c => (/^\d+$/.test(c.g) ? String(Number(c.g)) : gradeOfClass(c.k));
const gradesIn = body => uniq(body.map(x => rowGrade(x.cls)).filter(Boolean)).sort();
/* 取り込む学年。'all' は全部、'' は先生がまだ選んでいない */
function pickedGrade(grades) {
  if (grades.length < 2) return 'all';
  if (importState.pick === 'all' || grades.includes(importState.pick)) return importState.pick;
  if (data.isSample) return '';
  return data.grade === '複数学年' ? 'all' : grades.find(g => `${g}年` === data.grade) || '';
}
/* 学年が2つ以上ある名簿で、どの学年を取り込むかを選ぶ */
function gradePicker() {
  const body = importBody(), grades = gradesIn(body);
  if (grades.length < 2) return '';
  const pick = pickedGrade(grades);
  return `<div class="alert"><b>この名簿には${grades.map(g => g + '年').join('・')}の生徒が入っています。</b><br><label>取り込む学年 <select data-act="impPick"><option value="">選んでください</option>${options([...grades.map(g => [g, `${g}年だけ`]), ['all', 'すべての学年(複数学年で1つのデータ)']], pick)}</select></label></div>`;
}
/* 名簿の学年が1つに決まるときだけ返す('2年' など)。すべての学年を選んだら '複数学年' */
function importGrade() {
  const grades = gradesIn(importBody()), pick = pickedGrade(grades);
  if (grades.length > 1) return pick === 'all' ? '複数学年' : pick && `${pick}年`;
  const only = `${grades[0] || importState.gradeInput}年`;
  return GRADE_NAMES.includes(only) ? only : '';
}
function wrongGrade() {
  const g = importGrade();
  return g && data.grade && !data.isSample && g !== data.grade ? `<div class="alert bad">この名簿は${g}ですが、今開いているのは${data.grade}のデータです。別の学年を入れるときは、「データと控え」で新しいデータを作ってから読み込んでください。</div>` : '';
}

function guessColumns(st) {
  const head = st.headerRow >= 0 ? st.rows[st.headerRow].map(x => x.replace(/\s/g, '')) : [];
  const find = (re, d) => { const i = head.findIndex(x => re.test(x)); return i < 0 ? d : i; };
  st.sid = find(HEAD_SID, -1);
  const nameHead = /氏名|名前|生徒名$|^姓$/;
  /* 交流学級での番号の列を、所属の出席番号と取り違えない */
  st.guestNo = find(/^(交流学級の(出席)?番号|交流(出席)?番号|運用(出席)?番号)$/, -1);
  const isNo = re => head.findIndex((x, i) => i !== st.sid && i !== st.guestNo && re.test(x));
  st.no = isNo(/出席番号/);
  if (st.no < 0) st.no = isNo(/番号/);
  if (st.no < 0) st.no = find(/^(No\.?|№|番)$/i, -1);
  /* 見出しに番号がない名簿と、氏名だけの名簿は、番号を上から付ける */
  if (st.no < 0 && st.sid < 0 && st.rows.some(r => r.length > 1) && !head.some(x => nameHead.test(x))) st.no = 0;
  st.name = find(nameHead, Math.min(1, st.rows[0].length - 1));
  st.name2 = find(/^名$/, -1);
  st.klass = find(HEAD_CLASS, -1);
  st.grade = find(/^(学年|年)$/, -1);
  st.moved = find(/^(転出|転出日|転出した日)$/, -1);
  st.exchange = find(/^(交流学級|交流学級名|交流クラス|交流先|交流|運用学級|運用学級名|運用組|運用クラス)$/, -1);
  st.takes = find(/^交流学級の授業$/, -1);
  st.renamed = {}; /* 氏名が変わった生徒かどうかの答え。行ごとに 'same' か 'other' */
  st.support = {}; st.supportNo = {}; st.supportOff = {}; /* 特別支援学級の生徒ごとに選んだ学級と番号、授業を受けていない印 */
}
let pasteFailed = ''; /* 貼り付けた名簿が読めなかったことの知らせ。貼る欄の下に残す */
function startImport(text) {
  const rows = parseTable(text);
  pasteFailed = rows.length ? '' : '読み取れる行がありません。Excel で番号と氏名の列を選んでコピーし、ここに貼り付けてください。';
  if (!pasteFailed) return startRows(rows);
  render(); $('#paste').focus();
}
function startRows(rows) {
  if (!rows.length) return showFailure('名簿を読めませんでした。読み取れる行がありません。');
  const alone = rows.some(r => r.length > 1) ? -1 : rows.slice(0, HEAD_ROWS).findIndex(r => /^(氏名|名前|生徒名)$/.test(r[0].replace(/\s/g, '')));
  folds = {};
  importState = { special: {}, /* 特別支援学級かどうかの答え。組の名前ごと */ rows, headerRow: Math.max(alone, findHeaderRow(rows)), className: cls() && !data.isSample ? cls().name : '1組', gradeInput: data.isSample ? '' : (data.grade.match(/^\d/) || [''])[0] };
  guessColumns(importState);
  render(); scrollTo(0, 0);
}
/* 読めなかったファイルの知らせは、「いまここ」に残す */
const badFile = back => msg => { back(); render(); showFailure(msg); };
function readRosterFile(file) {
  return readTableFile(file, startRows, badFile(() => { importState = null; }), '表をコピーして下の欄に貼');
}
/* CSV か Excel のファイルを行と列にして渡す。other は読めないときの別の方法 */
function readTableFile(file, done, fail, other) {
  return file.arrayBuffer().then(async buf => {
    const b = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
    /* xlsx は zip(PK)、古い xls は D0 CF で始まる */
    if (b[0] === 0xd0 && b[1] === 0xcf) return fail(`古い形の Excel(.xls)や、パスワード付きのファイルは読めません。${other}るか、CSV で保存してください。`);
    if (b[0] === 0x50 && b[1] === 0x4b) {
      let rows;
      try { rows = await xlsxRows(buf); }
      catch (e) { return fail(`Excel のファイルを読めませんでした(${e.message})。${other}ってください。`); }
      return done(rows);
    }
    done(parseTable(decodeBytes(buf)));
  });
}
const cellAt = (r, i) => (i >= 0 ? (r[i] || '').trim() : '');
function importBody() {
  const st = importState, get = cellAt;
  return st.rows.slice(st.headerRow + 1).map((r, n) => ({
    r, n, name: [get(r, st.name), get(r, st.name2)].filter(Boolean).join(' '),
    cls: splitClass(get(r, st.grade), st.klass >= 0 ? get(r, st.klass) : st.className)
  })).filter(x => x.name);
}
/* 取り込む行と、特別支援学級の生徒の選び方 */
/* 今の名簿と番号が同じで、氏名だけが違う行。名字が変わったのか別の生徒かは分からないので、先生に聞く。
   氏名が新しい名簿のどこかにある生徒と、転出の生徒は、別の生徒なので聞かない */
function renamedRows(everyRow, pick, multi) {
  if (data.isSample || !pick) return [];
  const st = importState, inGrade = everyRow.filter(x => { const g = rowGrade(x.cls); return !g || pick === 'all' || g === pick; });
  const names = new Set(inGrade.map(x => plainText(x.name))), people = data.classes.flatMap(c => c.students.map(s => ({ s, home: homeOf(s, c) })));
  const asked = new Set(), out = [];
  for (const x of inGrade) {
    const home = classLabel(x.cls, multi) || (st.klass >= 0 ? '(組なし)' : '1組');
    const no = st.no >= 0 ? cellAt(x.r, st.no) : st.sid >= 0 ? noFromSid(cellAt(x.r, st.sid).normalize('NFKC'), x.cls.g || st.gradeInput || '', x.cls.k) : '';
    if (!no || people.some(p => p.home === home && plainText(p.s.name) === plainText(x.name))) continue;
    const hit = people.find(p => p.home === home && !p.s.moved && !asked.has(p.s) && plainText(p.s.no) === plainText(no) && !names.has(plainText(p.s.name)));
    if (hit) { asked.add(hit.s); out.push({ x, s: hit.s, home, no: hit.s.no, answer: st.renamed[x.n] || '' }); }
  }
  return out;
}
function importRows() {
  const everyRow = importBody(), grades = gradesIn(everyRow), pick = pickedGrade(grades);
  /* 前に全学年を取り込んだデータでは「2年1組」の名前のまま合わせる。同じ生徒を二重に入れないため */
  const multi = grades.length > 1 && (pick === 'all' || (!data.isSample && data.classes.some(c => /^\d年\d+組$/.test(c.name))));
  const renamed = renamedRows(everyRow, pick, multi), sameOld = new Map(renamed.filter(r => r.answer === 'same').map(r => [r.x, r.s]));
  const support = supportRows(everyRow, pick, multi, sameOld), of = new Map(support.rows.map(r => [r.x, r]));
  const body = everyRow.filter(x => { const r = of.get(x); return r ? r.known || r.choice : pick === 'all' || (pick && rowGrade(x.cls) === pick); });
  return { everyRow, body, multi, support, of, renamed, sameOld };
}
/* 名簿を取り込む先のクラス。見本データは入れかえるので、引き継ぐクラスはない */
const importTarget = name => (data.isSample ? null : data.classes.find(c => c.name === name) || null);
/* 前に別の組へ移した生徒を、もとの所属の組と氏名で探す */
function movedStudent(home, name) {
  if (data.isSample) return null;
  for (const c of data.classes) { const s = c.students.find(x => x.home === home && plainText(x.name) === plainText(name)); if (s) return { c, s }; }
  return null;
}
/* 行ごとに、番号と学籍番号を決めて組に分ける。moves は、所属と違う組で成績を付ける生徒 */
function groupImport({ body, multi, of, sameOld }) {
  const st = importState, groups = new Map(), moves = [], numbers = {}, renamed = new Map();
  const known = (x, item) => { if (sameOld.has(x)) renamed.set(item, sameOld.get(x)); return item; };
  /* 学年の欄がないときは、画面で入れた学年を使う */
  const gradeOf = x => x.cls.g || (st.gradeInput || '');
  const wide = new Set(body.filter(x => Number(x.cls.k) >= 10).map(gradeOf));
  for (const x of body) {
    const cname = classLabel(x.cls, multi) || (st.klass >= 0 ? '(組なし)' : '1組');
    const item = { no: cellAt(x.r, st.no).normalize('NFKC'), name: x.name };
    const given = cellAt(x.r, st.sid).normalize('NFKC');
    if (st.no < 0) item.no = st.sid < 0 ? String(numbers[cname] = (numbers[cname] || 0) + 1) : noFromSid(given, gradeOf(x), x.cls.k);
    const sid = given || makeSid(gradeOf(x), x.cls.k, item.no, wide.has(gradeOf(x)));
    if (sid) item.sid = sid;
    if (st.moved >= 0) item.moved = !!cellAt(x.r, st.moved);
    /* 前に別の組へ移した生徒は、移した先のままにする(番号も直した番号のまま) */
    const old = sameOld.get(x), moved = old ? old.home && { c: classOf(old), s: old } : movedStudent(cname, x.name);
    if (moved) {
      const { c, s } = moved;
      moves.push({ to: c.name, item: known(x, { ...item, no: s.no, kr: s.kr, ...(s.krNo ? { krNo: s.krNo } : {}), home: cname, ...(s.sid ? { sid: s.sid } : {}) }) });
      continue;
    }
    const fresh = of.has(x) && !of.get(x).known ? of.get(x) : null, pick = fresh ? fresh.choice : '';
    if (fresh && fresh.off) item.off = true;
    if (pick.startsWith('to:')) moves.push({ to: pick.slice(3), item: { ...item, kr: true, ...(fresh.guestNo ? { krNo: fresh.guestNo } : {}), home: cname } });
    else groupOf(groups, cname).push(known(x, item));
  }
  return { groups, moves, renamed };
}
function groupOf(groups, name) {
  if (!groups.has(name)) groups.set(name, []);
  return groups.get(name);
}
/* 名簿に行がない生徒のうち、消してはいけない生徒を足し、moves の生徒を行き先の組へ入れる */
function placeGuests(groups, moves, inFile, renamed) {
  const keep = s => ({ no: s.no, name: s.name, kr: s.kr, ...(s.krNo ? { krNo: s.krNo } : {}), ...(s.home ? { home: s.home } : {}) });
  const same = (s, x) => s.home === x.home && plainText(s.name) === plainText(x.name);
  /* 名簿に行がない学級へ交流の生徒だけを入れるときは、今いる生徒を残す */
  for (const to of new Set(moves.map(m => m.to))) {
    const target = importTarget(to);
    if (target && !groups.has(to)) groupOf(groups, to).push(...target.students.filter(s => !moves.some(m => same(s, m.item) || renamed.get(m.item) === s)).map(keep));
  }
  /* 特別支援学級が入っていない名簿を読んだときは、交流の生徒を消さない */
  for (const [name, list] of groups) {
    const target = importTarget(name);
    if (target) for (const s of target.students) if (s.kr && !inFile.has(s.home) && !list.some(x => x.kr && same(s, x))) place(list, keep(s));
  }
  for (const m of moves) place(groupOf(groups, m.to), m.item);
}
const repeated = list => uniq(list.filter((x, i) => x && list.indexOf(x) !== i));
/* 取り込むと、クラスごとに何が起きるか */
function importPlan() {
  const rows = importRows(), { groups, moves, renamed } = groupImport(rows);
  placeGuests(groups, moves, new Set(rows.everyRow.map(x => classLabel(x.cls, rows.multi))), renamed);
  const asking = new Set(rows.renamed.filter(r => !r.answer).map(r => r.s));
  return [...groups].map(([name, list]) => {
    const target = importTarget(name), match = matchRoster(target ? target.students : [], list, renamed);
    return {
      name, list, target, match, guests: list.filter(x => x.kr).length, 
      /* 転出の生徒は、新しい名簿になくても残す。同じ生徒かを聞いている間は、消える生徒に数えない */
      stay: match.removed.filter(s => s.moved), removed: match.removed.filter(s => !s.moved && !asking.has(s)), kept: match.rows.filter(x => x.old).length,
      dupSid: repeated(list.map(x => x.sid)), dup: repeated(list.map(classNo))
    };
  });
}
function runImport() {
  if (!pickedGrade(gradesIn(importBody()))) return toast('「取り込む学年」を選んでください。');
  const plan = importPlan(), subject = (importState.subject || '').trim();
  if (importRows().renamed.some(r => !r.answer)) return toast('番号が同じで氏名が違う生徒がいます。同じ生徒か、別の生徒かを選んでください。');
  if (!plan.length) return toast('氏名が入っている行がありません。列の選び方を確かめてください。');
  if (plan.some(p => p.removed.length) && !($('#impOk') || {}).checked) return toast('消える生徒がいます。「消えてよい」にチェックを入れるか、名簿を確かめてください。');
  if (!subject && !importState.later && (data.isSample || !data.subject.trim())) {
    importState.asked = true; render();
    const box = $('[data-act=impSubject]'); box.focus(); box.scrollIntoView({ block: 'center' });
    return;
  }
  if (data.isSample) { data.classes = []; data.items = []; data.subject = ''; data.grade = ''; data.isSample = false; }
  if (!data.grade) data.grade = importGrade();
  if (!data.subject.trim()) data.subject = subject;
  for (const p of plan) {
    let c = p.target;
    if (!c) { c = { id: uid('c'), name: p.name, students: [] }; data.classes.push(c); }
    c.students = p.match.rows.map(r => (r.old ? Object.assign(r.old, r.incoming) : Object.assign(newStudent(r.incoming.no, r.incoming.name), r.incoming)));
    for (const s of p.stay) place(c.students, s);
    classId = c.id;
  }
  for (const c of data.classes) if (importState.special[c.name]) c.special = true;
  sortClasses();
  if (plan.length > 1) classId = gradeView().key || classId;
  importState = null; folds = {}; titleOpen = false; imported = plan.reduce((a, p) => a + p.list.length, 0); changed(); render(); scrollTo(0, 0);
}

/* ---------- 操作 ---------- */
const importChanges = {
  impHeader: el => { importState.headerRow = Number(el.value); guessColumns(importState); return 'view'; },
  impNo: el => { importState.no = Number(el.value); return 'view'; },
  impName: el => { importState.name = Number(el.value); return 'view'; },
  impName2: el => { importState.name2 = Number(el.value); return 'view'; },
  impClass: el => { importState.klass = Number(el.value); return 'view'; },
  impGradeCol: el => { importState.grade = Number(el.value); return 'view'; },
  impSid: el => { importState.sid = Number(el.value); return 'view'; },
  impGrade: el => { importState.gradeInput = el.value.normalize('NFKC').trim(); return 'view'; },
  impClassName: el => { importState.className = el.value; return 'view'; },
  impPick: el => { importState.pick = el.value; return 'view'; },
  impSupport: el => { importState.support[el.dataset.n] = el.value; return 'view'; },
  impRenamed: el => { importState.renamed[el.dataset.n] = el.value; return 'view'; },
  impGuestNo: el => { const no = readGuestNo(el.value); if (no !== null) importState.supportNo[el.dataset.n] = no; return 'view'; },
  impTakes: el => { importState.supportOff[el.dataset.n] = !el.value; return 'view'; },
  impSpecial: el => { importState.special[el.dataset.name] = !!el.value; return 'view'; },
  impSubject: el => { importState.subject = el.value; return 'view'; }
};
const importClicks = {
  impOthers: () => { for (const r of importRows().renamed) if (!r.answer) importState.renamed[r.x.n] = 'other'; },
  pasteRead: () => startImport($('#paste').value),
  impRun: () => runImport(),
  impLater: () => { importState.later = true; runImport(); },
  impCancel: () => { importState = null; }
};
