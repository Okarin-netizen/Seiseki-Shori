/* 「1 名簿」の画面と、生徒を1人ずつ直す・足す操作 */
const HOWTO = `<details><summary>よくある場面での操作(「保留」「校務に入力しない」「気になる」の使い分け)</summary><table>
<tr><th>場面</th><th>操作</th></tr>
<tr><td>長欠でほとんど受けていない</td><td>「保留」を押す。得点の入力は不要</td></tr>
<tr><td>長欠だが一部は受けている</td><td>「2 得点」の「まとめて「免」にする」で、受けていない項目を「免」にする</td></tr>
<tr><td>特別支援の生徒が、交流学級で授業を受けている</td><td>「1 名簿」の生徒の行で、交流学級の組を選び、番号を入れる。その学級の生徒と一緒に成績を付けられる</td></tr>
<tr><td>特別支援の生徒が、交流学級で授業を受けていない</td><td>「1 名簿」の生徒の行で、授業を「受けていない」にする。交流学級の名簿に残したまま、成績の対象から外れる</td></tr>
<tr><td>特別支援などで、校務には成績を入力しない</td><td>「校務に入力しない」を押す。評価は同じ基準で出て、校務に貼る表からだけ外れる</td></tr>
<tr><td>出席数が気になる</td><td>「気になる」を押して、メモを書く</td></tr>
<tr><td>1回だけ欠席した</td><td>「2 得点」の表で、そのマスに「免」と入れる</td></tr></table></details>`;
/* 生徒に付ける印。名前と、付けると何が起きるか(名簿の表の見出しに、2行に分けて出す) */
const FLAGS = {
  hold: { label: '保留', note: () => [`${periodLabel(period)}の評価を`, '自動で出さない'] },
  skip: { label: '校務に入力しない', note: () => ['評価は出し、', '貼る表から外す'] },
  flag: { label: '気になる', note: () => ['「3 要確認」', 'に出す'] },
  moved: { label: '転出', note: () => ['名簿に残し、', '表から外す'] }
};
const flagOn = (s, key) => (key === 'hold' ? stateOf(s).hold : s[key]);
const flagBox = (s, key) => `<input type="checkbox" data-act="flagSel" data-key="${key}" data-id="${s.id}"${flagOn(s, key) ? ' checked' : ''}`;
const flagHeads = () => Object.values(FLAGS).map(f => `<th class="flag">${f.label}<span class="note">${f.note().map(t => `<span>${t}</span>`).join('')}</span></th>`).join('');
const flagCells = s => Object.entries(FLAGS).map(([key, f]) => `<td class="flag"><label>${flagBox(s, key)} aria-label="${esc(s.name)}: ${f.label}"></label></td>`).join('');
/* 直す欄(ed)と足す欄(add)の今の中身。打ちかけの字がなければ、初めの値 */
const className = raw => { const t = raw.normalize('NFKC').trim(); return /^\d+$/.test(t) ? `${Number(t)}組` : t; };
function fieldText(prefix, key) {
  const now = typed[prefix + key];
  if (now !== undefined) return now;
  if (prefix === 'ed') { const s = findStudent(editId); return { Sid: s.sid, No: s.no, Name: s.name, Class: classOf(s).name }[key]; }
  if (key === 'Class') return cls() ? cls().name : '';
  if (key !== 'No') return '';
  const c = data.classes.find(x => x.name === className(fieldText('add', 'Class')));
  return c ? nextNo(c.students) : '';
}
const clearTyped = prefix => { for (const k of Object.keys(typed)) if (k.startsWith(prefix)) delete typed[k]; };
function viewRoster() {
  const c = cls(), here = viewStudents();
  /* 特別支援学級の名簿には、ここから交流学級に入れた生徒も続けて出す。続けて選べるように */
  const guests = c && isSupport(c) ? allStudents(data).filter(s => s.kr && s.home === c.name) : [], students = [...here, ...guests];
  const classList = `<datalist id="classNames">${data.classes.map(x => `<option value="${esc(x.name)}">`).join('')}</datalist>`;
  const classBox = editId ? `<input id="edClass" list="classNames" value="${esc(fieldText('ed', 'Class'))}" size="5" aria-label="組">` : '';
  const row = s => s.id === editId
    ? `<tr class="editing">${isAll() ? `<td>${classBox}</td>` : ''}<td><input id="edSid" value="${esc(fieldText('ed', 'Sid'))}" size="6" aria-label="学籍番号"></td><td>${s.kr ? '<span class="note">所属の番号</span> ' : ''}<input id="edNo" value="${esc(fieldText('ed', 'No'))}" size="4" aria-label="番号"></td><td><input id="edName" value="${esc(fieldText('ed', 'Name'))}" size="14" aria-label="氏名"></td><td colspan="5">${isAll() ? '' : `組 ${classBox}`}</td><td class="acts"><button class="primary" data-act="stSave" data-id="${s.id}">保存</button> <button data-act="stCancel">やめる</button></td></tr>`
    : `<tr${isSupportStudent(s) ? ' class="more"' : ''}>${classCell(s)}<td>${esc(s.sid || guestSid(s))}</td><td>${esc(noOf(s))}</td><td>${esc(s.name)}${isAway(s) ? ` <span class="tag skip">${awayText(s)}</span>` : ''}${s.kr ? ` <span class="note from">交流 ${esc(s.home)} ${esc(s.no)}番</span>` : ''}</td>${flagCells(s)}<td class="memo"><input data-act="memo" data-id="${s.id}" value="${esc(s.memo)}" aria-label="${esc(s.name)}のメモ"></td><td class="acts"><button class="link" data-act="stEdit" data-id="${s.id}">直す</button> <button class="danger" data-act="stDel" data-id="${s.id}">消す</button></td></tr>${isSupportStudent(s) ? `<tr class="ex">${isAll() ? '<td></td>' : ''}<td colspan="2"></td><td colspan="7">${exchangeControls(s, 'row')}</td></tr>` : ''}`;
  const moved = here.filter(s => s.moved).length;
  /* 「1組」のような名前でない学級は、特別支援学級かどうかを表の上で聞く */
  const special = c ? `<label><input type="checkbox" data-act="special"${isSupport(c) ? ' checked' : ''}> この学級は特別支援学級(生徒ごとに交流学級を選べます)</label>` : '', ask = c && !/^(\d年)?\d+組$/.test(c.name);
  const table = students.length || c ? `<section>${heading(`${esc(viewName())}の生徒`, `${here.length}人${moved ? `、うち転出 ${moved}人` : ''}${guests.length ? `、ほかに交流学級に入れた生徒 ${guests.length}人` : ''}`)}
${ask ? `<p>${special}</p>` : ''}
<div class="scroll"><table class="ledger people"><thead><tr>${classHead()}<th>学籍番号</th><th>番号</th><th>氏名</th>${flagHeads()}<th>メモ</th><th></th></tr></thead>
${students.map(s => `<tbody data-student="${s.id}">${row(s)}</tbody>`).join('')}
</table></div>
<p class="addrow"><b>転入などで1人足す</b> <label>学籍番号 <input id="addSid" value="${esc(fieldText('add', 'Sid'))}" size="6" placeholder="自動"></label> <label>番号 <input id="addNo" value="${esc(fieldText('add', 'No'))}" size="4"></label> <label>氏名 <input id="addName" value="${esc(fieldText('add', 'Name'))}" size="14"></label> <label>組 <input id="addClass" list="classNames" value="${esc(fieldText('add', 'Class'))}" size="8"></label> <button data-act="stAdd">足す</button></p>${classList}
<p><button data-act="rosterSave">名簿を CSV で保存(ほかの先生に配る)</button>${c ? ' <button data-act="classRename">クラス名を変える</button> <button class="danger" data-act="classDel">このクラスを削除</button>' + (ask ? '' : ' ' + special) : ''}</p></section>` : '';
  const mixed = data.grade !== '複数学年' && wholes().length > 1 ? '<div class="alert">このデータには2つ以上の学年が入っています。「全体」は学年ごとに分けて出しますが、評価項目はすべての学年で共通です。学年ごとに別のテストを入れるときは、「データと控え」の「別の学年・教科のデータを作る」を押してから名簿を読み込み、取り込む学年を選んでください。</div>' : '';
  if (importState) return viewImport() + table;
  const start = !data.classes.length;
  const read = `<div class="ways"><div><h3>名簿のファイルがある</h3><p class="note">校務から出した CSV か Excel(.xlsx)。組の列があれば、全クラスを一度に読み込めます</p><p><button class="primary" data-act="rosterPick">名簿のファイルを選ぶ</button></p></div>
<div><h3>Excel の表をコピーしてある</h3><textarea id="paste" placeholder="ここに貼り付けます(番号と氏名の列)"></textarea>${pasteFailed ? `<p class="needText" id="pasteFailed" role="alert">${pasteFailed}</p>` : ''}<p><button data-act="pasteRead">貼り付けた内容を読む</button></p></div>
${start ? '<div><h3>前の続きをする</h3><p class="note">保存した「.seiseki」のファイル</p><p><button data-act="fileOpen">保存したファイルを開く</button></p></div>' : ''}</div>
<p class="small"><span class="note">使う前に試す</span> <button data-act="sample">架空の見本データで試す</button> <span class="note">名簿を作るとき</span> <button data-act="template">名簿のひな形(Excel)をダウンロード</button></p>`;
  return `<section>${start ? '<h2>名簿を読み込んで始めます</h2>' + read : fold('read', '名簿を読み込む', data.isSample ? '実際の名簿は、ここを押して読み込みます' : '入れ直すときや、クラスを足すときに押します', read)}
${mixed}</section>${viewSupport()}${table}`;
}
/* 「3 要確認」で使う、押して切り替える印 */
const settingSelects = s => `<span class="chips">${['hold', 'skip', 'flag'].map(key => `<label class="chip" title="${FLAGS[key].note().join('')}">${flagBox(s, key)}>${FLAGS[key].label}</label>`).join('')}</span>`;

/* 番号の順の位置に入れる(番号が数字でなければ最後)。
   交流学級での番号が決まっていない交流の生徒は、ほかの生徒の後ろに、所属の番号の順で並べる */
function place(list, student) {
  const last = x => !!x.kr && !x.krNo, no = Number(classNo(student) || student.no) || Infinity;
  const i = list.findIndex(x => (last(x) === last(student) ? Number(classNo(x) || x.no) > no : last(x)));
  list.splice(i < 0 ? list.length : i, 0, student);
}
function classNamed(name) {
  let c = data.classes.find(x => x.name === name);
  if (!c) { c = { id: uid('c'), name, students: [] }; data.classes.push(c); sortClasses(); }
  return c;
}
/* 「直す」「1人足す」の入力。おかしいときは知らせて null */
function studentInput(prefix, self) {
  const no = fieldText(prefix, 'No').normalize('NFKC').trim(), name = fieldText(prefix, 'Name').trim(), cname = className(fieldText(prefix, 'Class'));
  if (!name) { toast('氏名を入れてください。'); return null; }
  if (!cname) { toast('組を入れてください。'); return null; }
  const c = data.classes.find(x => x.name === cname);
  const same = no && c && !(self && self.kr) && c.students.find(s => s !== self && classNo(s) === no);
  if (same && !confirm(`${cname}には番号 ${no}の生徒がいます(${same.name})。同じ番号のまま入れますか?`)) return null;
  const sid = fieldText(prefix, 'Sid').normalize('NFKC').trim();
  const other = sid && allStudents(data).find(s => s !== self && s.sid === sid);
  if (other) { toast(`学籍番号 ${sid} は ${other.name} が使っています。`); return null; }
  return { sid, no, name, cname };
}
/* 直しかけの生徒の行を、名簿に入れる。入れられないときは false */
function saveEdit() {
  const s = findStudent(editId), v = studentInput('ed', s);
  if (!v) return false;
  const from = classOf(s), moveTo = v.cname !== from.name, renumber = v.no !== s.no;
  s.name = v.name; s.no = v.no; s.sid = v.sid;
  if (moveTo || renumber) {
    from.students = from.students.filter(x => x !== s);
    const to = classNamed(v.cname);
    if (moveTo) {
      s.home = s.home || from.name;
      if (s.home === to.name) delete s.home;
      /* 特別支援学級からほかの学級へ移したら、交流の生徒として扱う */
      s.kr = !!s.home && !isSupport(to) && (s.kr || isSupport(from)); delete s.after; delete s.krNo;
      if (!from.students.length && !from.lessons) data.classes = data.classes.filter(c => c !== from);
      if (!isAll()) classId = to.id;
    }
    place(to.students, s);
  }
  editId = null; clearTyped('ed'); changed();
  return true;
}
function buildRosterCsv() {
  /* 交流の生徒は所属の学級で書き、交流学級の列に今の学級と番号、その隣に授業を受けているかを入れる(読み込むと元どおりになる) */
  const any = allStudents(data).some(s => s.kr || s.off);
  const rows = [['学籍番号', '組', '番号', '氏名', '転出', ...(any ? ['交流学級', '交流学級の番号', '交流学級の授業'] : [])]];
  for (const c of data.classes) for (const s of c.students) rows.push([s.sid, s.kr ? s.home : c.name, s.no, s.name, s.moved ? '転出' : '', ...(any ? [s.kr ? c.name : '', s.krNo || '', s.off ? '受けていない' : ''] : [])]);
  return toCsv(rows);
}

/* ---------- 操作 ---------- */
const rosterChanges = {
  memo: el => { findStudent(el.dataset.id).memo = el.value; },
  flagSel: el => {
    const st = findStudent(el.dataset.id), on = el.checked;
    if (el.dataset.key === 'hold') editState(st).hold = on; else st[el.dataset.key] = on;
  },
  special: el => { cls().special = el.checked; }
};
const rosterClicks = {
  rosterPick: () => { $('#rosterFile').click(); return false; },
  stEdit: el => {
    /* 直しかけの生徒がいれば、先に保存する。保存できないときは、その生徒の行を見せる */
    const s = findStudent(editId), changing = s && ['Sid', 'No', 'Name', 'Class'].some(k => fieldText('ed', k) !== { Sid: s.sid, No: s.no, Name: s.name, Class: classOf(s).name }[k]);
    if (changing) {
      const view = classId;
      if (!saveEdit()) { if (!isAll()) classId = classOf(s).id; return; }
      classId = view; toast(`${s.name}の直しを保存しました。`);
    }
    clearTyped('ed'); editId = el.dataset.id;
  },
  stCancel: () => { editId = null; clearTyped('ed'); },
  stSave: () => saveEdit(),
  stDel: el => {
    const s = findStudent(el.dataset.id), c = classOf(s);
    if (!confirm(`${c.name} ${noOf(s)} ${s.name} を名簿から消しますか?得点・出欠・設定も消えます(直後の「元に戻す」か「データと控え」で戻せます)。転出した生徒は「転出」を使うと残せます。`)) return false;
    c.students = c.students.filter(x => x !== s); changed();
  },
  stAdd: () => {
    const v = studentInput('add');
    if (!v) return false;
    const c = classNamed(v.cname), auto = nextSid(c.students, gradeOfClass(c.name) || data.grade[0], c.name.replace(/^\d年/, ''), v.no);
    /* 学籍番号が空なら、同じ組の生徒と同じ作り方で付ける。もう使われていれば空のまま */
    const sid = v.sid || (allStudents(data).some(s => s.sid === auto) ? '' : auto);
    place(c.students, Object.assign(newStudent(v.no, v.name), { sid }));
    clearTyped('add');
    if (!isAll()) classId = c.id;
    changed(); toast(`${c.name} ${v.no} ${v.name} を足しました。`);
  },
  rosterSave: () => download(fileLabel('名簿', today()) + '.csv', buildRosterCsv(), 'text/csv'),
  template: () => download('名簿のひな形.xlsx', rosterTemplate(), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
  classRename: () => {
    const name = prompt('クラス名', cls().name);
    if (name && name.trim()) { if (data.classes.some(c => c !== cls() && c.name === name.trim())) return toast('同じ名前のクラスがあります。'); cls().name = name.trim(); sortClasses(); changed(); }
  },
  classDel: () => {
    const guests = cls().students.filter(s => s.kr).length;
    if (!confirm(`「${cls().name}」の名簿・得点・出欠を削除しますか?${guests ? `交流の生徒${guests}人の分も消えます。` : ''}(直後の「元に戻す」か「データと控え」で戻せます)`)) return;
    data.classes = data.classes.filter(c => c !== cls()); classId = null; changed();
  }
};
