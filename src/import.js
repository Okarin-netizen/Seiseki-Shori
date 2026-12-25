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
function viewImport() {
  const st = importState, { rows } = st, width = Math.max(...rows.map(r => r.length));
  const header = st.headerRow >= 0 ? rows[st.headerRow] : [], columns = [...Array(width).keys()];
  const opts = (sel, none) => (none ? `<option value="-1">${none}</option>` : '') + columns.map(i => `<option value="${i}"${i === sel ? ' selected' : ''}>${i + 1}列目 ${esc(header[i] || '')}</option>`).join('');
  const plan = importPlan(), total = plan.reduce((a, p) => a + p.list.length, 0), doubt = importDoubt();
  const names = plan.map(p => p.name).sort((a, b) => a.localeCompare(b, 'ja', { numeric: true }));
  const roles = [[st.grade, '学年'], [st.klass, '組'], [st.sid, '学籍番号'], [st.no, '出席番号'], [st.name, st.name2 >= 0 ? '姓' : '氏名'], [st.name2, '名'], [st.moved, '転出'], [st.exchange, '交流学級']];
  const roleOf = i => roles.filter(([n]) => n === i).map(x => x[1]).join('・');
  const plain = plan.every(p => !p.target && !p.guests && !p.dup.length && !p.dupSid.length);
  const summary = plain ? plan.map(p => `${esc(p.name)} ${p.list.length}人`).join('・') + (plan.length ? '。' : '')
    : '';
  const detail = plain ? '' : `<ul>${plan.map(p => `<li>${esc(p.name)}: ${p.list.length}人${p.guests ? `・うち交流 ${p.guests}人` : ''}${p.target ? `(引き継ぎ ${p.kept}人、追加 ${p.list.length - p.kept}人)` : '(新しいクラス)'}${p.dup.length ? ` <span class="tag">番号の重複: ${esc(p.dup.join(', '))}</span>` : ''}${p.dupSid.length ? ` <span class="tag">学籍番号の重複: ${esc(p.dupSid.join(', '))}</span>` : ''}</li>`).join('')}</ul>`;
  const fix = fold('cols', '読み取り方が違うときは直す', '見出しの行、学年・組・番号・氏名の列、学籍番号', `<p class="cols"><label>見出しの行 <select data-act="impHeader"><option value="-1">なし</option>${rows.slice(0, 10).map((r, i) => `<option value="${i}"${i === st.headerRow ? ' selected' : ''}>${i + 1}行目 ${esc(r.filter(Boolean).slice(0, 3).join(' '))}</option>`).join('')}</select></label>
 <label>学年の列 <select data-act="impGradeCol">${opts(st.grade, 'なし')}</select></label>
 <label>学籍番号の列 <select data-act="impSid">${opts(st.sid, 'なし(学年・組・番号から作る)')}</select></label>
 <label>番号(出席番号) <select data-act="impNo">${opts(st.no, st.sid >= 0 ? 'なし' : 'なし(上から 1、2、3 と付ける)')}</select></label>
 ${st.grade < 0 && st.sid < 0 ? `<label>学年(学籍番号を作るとき) <input data-act="impGrade" value="${esc(st.gradeInput || '')}" size="2"></label>` : ''}
 <label>氏名(姓) <select data-act="impName">${opts(st.name)}</select></label>
 <label>名が別の列なら <select data-act="impName2">${opts(st.name2, 'なし')}</select></label>
 <label>組の列 <select data-act="impClass">${opts(st.klass, 'なし')}</select></label>
 ${st.klass < 0 ? `<label>クラス名 <input data-act="impClassName" value="${esc(st.className)}" size="8"></label>` : ''}</p>`, !!(doubt.bad || doubt.note));
  const title = doubt.bad ? '名簿ではないかもしれません' : !total ? '名簿を読み取りました' : `名簿を読み取りました: ${importGrade() === '複数学年' ? '' : esc(importGrade()) + ' '}${esc(classesText(names))}、${total}人`;
  const needSubject = data.isSample || !data.subject.trim();
  return `<section id="import"><h2>${title}</h2>
${doubt.bad ? `<div class="alert bad"><b>${doubt.bad}</b>下で読み取り方を直すか、「やめる」を押して別のファイルを選んでください。</div>` : doubt.note ? `<div class="alert">${doubt.note}</div>` : ''}${gradePicker()}
<p class="note">${summary}はじめの5人を出しています。青い見出しが、アプリの読み取り方です。</p>
<div class="scroll" style="max-height:230px"><table id="impTable"><tr>${columns.map(i => `<td class="role${roleOf(i) ? '' : ' none'}">${roleOf(i) || '使わない'}</td>`).join('')}</tr>${st.headerRow >= 0 ? `<tr>${columns.map(i => `<td class="head">${esc(header[i] || '')}</td>`).join('')}</tr>` : ''}${rows.slice(st.headerRow + 1, st.headerRow + 6).map(r => `<tr>${columns.map(i => `<td>${esc(r[i] || '')}</td>`).join('')}</tr>`).join('')}</table></div>
${doubt.bad || doubt.note ? fix : ''}${supportPicker()}${detail}
${wrongGrade()}${plan.some(p => p.removed.length) ? `<div class="alert bad">次の生徒は新しい名簿にないため、得点・出欠・設定ごと消えます: ${plan.flatMap(p => p.removed.map(s => esc(p.name + ' ' + s.no + ' ' + s.name))).join('、')}<br><label><input type="checkbox" id="impOk"> 消えてよい</label></div>` : ''}
${needSubject ? `<p><label>教科 <input data-act="impSubject" class="${(st.subject || '').trim() ? '' : 'need'}" value="${esc(st.subject || '')}" size="10" placeholder="例: 数学"></label>${(st.subject || '').trim() ? '' : '<span class="needText">教科がまだ入っていません。保存するファイルの名前に使います。</span>'}</p>` : ''}
<p class="runbar"><button${doubt.bad ? '' : ' class="primary"'} data-act="impRun">${total ? `この${total}人を取り込む` : '取り込む'}</button> <button data-act="impCancel">やめる</button></p>
${doubt.bad || doubt.note ? '' : fix}</section>`;
}
/* 取り込む名簿にある、特別支援学級の生徒。lost は学年が分からない行。known は前に取り込んだ生徒で、今の学級のままにする */
function supportRows(everyRow, pick, multi) {
  const flagged = data.isSample ? [] : data.classes.filter(c => c.special).map(c => c.name);
  const plain = v => String(v).normalize('NFKC').replace(/\s/g, '');
  const rows = [];
  for (const x of everyRow) {
    const cname = classLabel(x.cls, multi), g = rowGrade(x.cls), lost = pick !== 'all' && !g;
    if (!pick || (g && pick !== 'all' && g !== pick) || !(lost || isSupportName(cname) || flagged.includes(cname))) continue;
    const known = !data.isSample && data.classes.some(c => c.students.some(s => (s.home || c.name) === cname && plain(s.name) === plain(x.name)));
    rows.push({ x, cname, lost, known });
  }
  const skip = new Set(rows.map(r => r.x));
  const names = everyRow.filter(x => !skip.has(x) && (pick === 'all' || rowGrade(x.cls) === pick)).map(x => classLabel(x.cls, multi)).filter(Boolean);
  const places = [...new Set([...names, ...(data.isSample ? [] : plainClasses().map(c => c.name))])].sort((a, b) => a.localeCompare(b, 'ja', { numeric: true }));
  for (const r of rows) {
    const v = cellAt(r.x.r, importState.exchange), k = splitClass('', v), to = classLabel(k, multi);
    const preset = /受けていない|入れない/.test(v) ? 'off' : v && places.includes(to) && !(k.g && pick !== 'all' && k.g !== pick) ? 'to:' + to : r.lost ? '' : 'own';
    r.choice = importState.support[r.x.n] ?? preset;
  }
  return { rows, places };
}
function supportPicker() {
  const { rows, places } = importRows().support, fresh = rows.filter(r => !r.known);
  if (!rows.length) return '';
  const left = fresh.filter(r => !r.choice), names = [...new Set(left.map(r => r.cname || '(組なし)'))];
  return `<h3>特別支援学級などの生徒 ${rows.length}人</h3>
${rows.length > fresh.length ? `<p class="note">前に取り込んだ ${rows.length - fresh.length}人は、今の学級のままです。変えるときは、取り込んだあとに「特別支援学級の生徒の交流学級」で選びます。</p>` : ''}
${fresh.length ? `<p class="note">交流学級で授業を受けている生徒は、その学級を選びます。取り込んだあとでも変えられます。</p>
<div class="scroll" style="max-height:40vh"><table id="supportPick"><tr><th>所属</th><th>番号</th><th>氏名</th><th>成績を付ける学級</th></tr>
${fresh.map(r => `<tr><td>${esc(r.cname)}</td><td>${esc(cellAt(r.x.r, importState.no))}</td><td>${esc(r.x.name)}</td><td><select data-act="impSupport" data-n="${r.x.n}" aria-label="${esc(r.x.name)}の成績を付ける学級">${r.lost ? option('', '取り込まない(ほかの学年など)', r.choice) : ''}${option('own', '特別支援学級のまま', r.choice)}${places.map(p => option('to:' + p, `${p} で交流`, r.choice)).join('')}${option('off', OFF_LABEL, r.choice)}</select></td></tr>`).join('')}</table></div>` : ''}
${left.length ? `<div class="alert bad">学年が分からない${left.length}人(${esc(names.join('、'))})は取り込みません。この学年の生徒は、上の表で学級を選んでください。</div>` : ''}`;
}
/* 名簿の行の学年('2' など)。分からなければ '' */
const rowGrade = c => (/^\d+$/.test(c.g) ? String(Number(c.g)) : gradeOfClass(c.k));
const gradesIn = body => [...new Set(body.map(x => rowGrade(x.cls)).filter(Boolean))].sort();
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
  return `<div class="alert"><b>この名簿には${grades.map(g => g + '年').join('・')}の生徒が入っています。</b><br><label>取り込む学年 <select data-act="impPick"><option value="">選んでください</option>${[...grades.map(g => [g, `${g}年だけ`]), ['all', 'すべての学年(複数学年で1つのデータ)']].map(([v, t]) => `<option value="${v}"${v === pick ? ' selected' : ''}>${t}</option>`).join('')}</select></label></div>`;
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
  st.sid = find(/^(学籍番号|生徒番号)$/, -1);
  const nameHead = /氏名|名前|生徒名$|^姓$/;
  st.no = find(/出席番号/, head.findIndex((x, i) => i !== st.sid && /番号/.test(x)));
  if (st.no < 0) st.no = find(/^(No\.?|№|番)$/i, -1);
  /* 見出しに番号がない名簿と、氏名だけの名簿は、番号を上から付ける */
  if (st.no < 0 && st.sid < 0 && st.rows.some(r => r.length > 1) && !head.some(x => nameHead.test(x))) st.no = 0;
  st.name = find(nameHead, Math.min(1, st.rows[0].length - 1));
  st.name2 = find(/^名$/, -1);
  st.klass = find(/^(組|クラス|学級|学級名|クラス名|所属学級|在籍学級)$/, -1);
  st.grade = find(/^(学年|年)$/, -1);
  st.moved = find(/^(転出|転出日|転出した日)$/, -1);
  st.exchange = find(/^(交流学級|交流学級名|交流クラス|交流先|交流|運用学級|運用学級名|運用組|運用クラス)$/, -1);
  st.support = {}; /* 特別支援学級の生徒ごとに選んだ学級 */
}
function startImport(text) { startRows(parseTable(text)); }
function startRows(rows) {
  if (!rows.length) return toast('読み取れる行がありません。');
  const alone = rows.some(r => r.length > 1) ? -1 : rows.slice(0, 10).findIndex(r => /^(氏名|名前|生徒名)$/.test(r[0].replace(/\s/g, '')));
  folds = {};
  importState = { rows, headerRow: Math.max(alone, findHeaderRow(rows)), className: cls() && !data.isSample ? cls().name : '1組', gradeInput: data.isSample ? '' : (data.grade.match(/^\d/) || [''])[0] };
  guessColumns(importState);
  render(); scrollTo(0, 0);
}
const badFile = back => msg => { back(); render(); alert(msg); };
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
function importRows() {
  const everyRow = importBody(), grades = gradesIn(everyRow), pick = pickedGrade(grades);
  /* 前に全学年を取り込んだデータでは「2年1組」の名前のまま合わせる。同じ生徒を二重に入れないため */
  const multi = grades.length > 1 && (pick === 'all' || (!data.isSample && data.classes.some(c => /^\d年\d+組$/.test(c.name))));
  const support = supportRows(everyRow, pick, multi), of = new Map(support.rows.map(r => [r.x, r]));
  const body = everyRow.filter(x => { const r = of.get(x); return r ? r.known || r.choice : pick === 'all' || (pick && rowGrade(x.cls) === pick); });
  return { everyRow, body, multi, support, of };
}
function importPlan() {
  const st = importState, get = cellAt, { everyRow, body, multi, of } = importRows();
  /* 学年の欄がないときは、画面で入れた学年を使う */
  const gradeOf = x => x.cls.g || (st.gradeInput || '');
  const wide = new Set(body.filter(x => Number(x.cls.k) >= 10).map(gradeOf));
  const groups = new Map(), moves = [], numbers = {};
  const plain = v => String(v).normalize('NFKC').replace(/\s/g, '');
  const group = name => { if (!groups.has(name)) groups.set(name, []); return groups.get(name); };
  for (const x of body) {
    const cname = classLabel(x.cls, multi) || (st.klass >= 0 ? '(組なし)' : '1組');
    const item = { no: get(x.r, st.no).normalize('NFKC'), name: x.name };
    const given = get(x.r, st.sid).normalize('NFKC');
    if (st.no < 0) item.no = st.sid < 0 ? String(numbers[cname] = (numbers[cname] || 0) + 1) : noFromSid(given, gradeOf(x), x.cls.k);
    const sid = given || makeSid(gradeOf(x), x.cls.k, item.no, wide.has(gradeOf(x)));
    if (sid) item.sid = sid;
    if (st.moved >= 0) item.moved = !!get(x.r, st.moved);
    /* 前に別の組へ移した生徒は、移した先のままにする(番号も直した番号のまま) */
    const c = data.isSample ? null : data.classes.find(k => k.students.some(s => s.home === cname && plain(s.name) === plain(x.name)));
    if (c) {
      const s = c.students.find(s => s.home === cname && plain(s.name) === plain(x.name));
      moves.push({ to: c.name, item: { ...item, no: s.no, kr: s.kr, home: cname, ...(s.sid ? { sid: s.sid } : {}) } });
      continue;
    }
    const pick = of.has(x) && !of.get(x).known ? of.get(x).choice : '';
    if (pick.startsWith('to:')) moves.push({ to: pick.slice(3), item: { ...item, kr: true, home: cname } });
    else group(cname).push(pick === 'off' ? { ...item, off: true } : item);
  }
  const keep = s => ({ no: s.no, name: s.name, kr: s.kr, ...(s.home ? { home: s.home } : {}) });
  const same = (s, m) => s.home === m.item.home && plain(s.name) === plain(m.item.name);
  const now = name => (data.isSample ? null : data.classes.find(c => c.name === name));
  /* 名簿に行がない学級へ交流の生徒だけを入れるときは、今いる生徒を残す */
  for (const to of new Set(moves.map(m => m.to))) if (!groups.has(to) && now(to)) group(to).push(...now(to).students.filter(s => !moves.some(m => same(s, m))).map(keep));
  /* 特別支援学級が入っていない名簿を読んだときは、交流の生徒を消さない */
  const inFile = new Set(everyRow.map(x => classLabel(x.cls, multi)));
  for (const [name, list] of groups) if (now(name)) for (const s of now(name).students) if (s.kr && !inFile.has(s.home) && !list.some(x => x.kr && x.home === s.home && plain(x.name) === plain(s.name))) place(list, keep(s));
  for (const m of moves) place(group(m.to), m.item);
  return [...groups].map(([name, list]) => {
    const target = data.isSample ? null : data.classes.find(c => c.name === name) || null;
    const m = matchRoster(target ? target.students : [], list);
    const nos = list.filter(x => !x.kr).map(x => x.no);
    const sids = list.map(x => x.sid).filter(Boolean);
    const dupSid = [...new Set(sids.filter((n, i) => sids.indexOf(n) !== i))];
    return { name, list, target, guests: list.filter(x => x.kr).length, match: m, removed: m.removed, kept: m.rows.filter(x => x.old).length, dupSid, dup: [...new Set(nos.filter((n, i) => n && nos.indexOf(n) !== i))] };
  });
}
function runImport() {
  if (!pickedGrade(gradesIn(importBody()))) return toast('「取り込む学年」を選んでください。');
  const plan = importPlan(), subject = (importState.subject || '').trim();
  if (!plan.length) return toast('氏名が入っている行がありません。列の選び方を確かめてください。');
  if (plan.some(p => p.removed.length) && !($('#impOk') || {}).checked) return toast('消える生徒がいます。「消えてよい」にチェックを入れるか、名簿を確かめてください。');
  if (data.isSample) { data.classes = []; data.items = []; data.subject = ''; data.grade = ''; data.isSample = false; }
  if (!data.grade) data.grade = importGrade();
  if (!data.subject.trim()) data.subject = subject;
  for (const p of plan) {
    let c = p.target;
    if (!c) { c = { id: uid('c'), name: p.name, students: [] }; data.classes.push(c); }
    c.students = p.match.rows.map(r => (r.old ? Object.assign(r.old, r.incoming) : Object.assign(newStudent(r.incoming.no, r.incoming.name), r.incoming)));
    classId = c.id;
  }
  sortClasses();
  if (plan.length > 1) classId = gradeView().key || classId;
  importState = null; folds = {}; imported = plan.reduce((a, p) => a + p.list.length, 0); changed(); render(); scrollTo(0, 0);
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
  impSubject: el => { importState.subject = el.value; return 'view'; }
};
const importClicks = {
  pasteRead: () => startImport($('#paste').value),
  impRun: () => runImport(),
  impCancel: () => { importState = null; }
};
