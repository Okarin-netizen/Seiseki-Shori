/* 見本データ(架空の生徒) */
function sampleData() {
  const d = emptyData();
  d.isSample = true; d.grade = '3年'; d.subject = '数学';
  d.items = [['i1', '中間テスト 知識', 'v1', 50], ['i2', '期末テスト 知識', 'v1', 50], ['i3', '中間テスト 思考', 'v2', 50], ['i4', '期末テスト 思考', 'v2', 50], ['i5', 'ノート', 'v3', 20], ['i6', 'レポート', 'v3', 20]]
    .map(([id, name, vp, max]) => ({ id, name, vp, max, weight: 1 }));
  d.items.forEach(i => { i.term = 1; });
  d.items.push(...d.items.map(i => ({ ...i, id: i.id + 'b', term: 2, name: i.name.replace('中間テスト', '2学期中間').replace('期末テスト', '2学期期末') })));
  /* 1組の8人の学籍番号と氏名は、電子採点システム君の練習用の生徒と同じ。その採点結果を見本に取り込んで試せる */
  const names = [
    ['青木 さくら', '石井 はると', '上田 ゆい', '江口 そうた', '大野 みお', '加藤 れん', '木村 あおい', '小林 ひなた', '月岡 そら', '花森 みなと', '星野原 かえで', '若葉 りく'],
    ['青空 みなと', '泉 ひなた', '海原 かえで', '楓 りく', '霧島 こはる', '木立 そら', '汐見 みなと', '白波 ひなた', '月岡 かえで', '花森 りく', '星野原 こはる', '若葉 そら']];
  /* 生徒ごとの、観点別のだいたいの得点率。評定が5から1まで出るようにする */
  const levels = [[92, 88, 94], [88, 86, 70], [66, 62, 74], [72, 58, 88], [58, 42, 66], [44, 38, 62], [86, 72, 90], [95, 90, 88], [70, 64, 76], [36, 30, 42], [62, 68, 56], [74, 90, 86]];
  names.forEach((list, ci) => {
    const students = list.map((name, i) => {
      const st = newStudent(String(i + 1), name);
      st.sid = makeSid('3', `${ci + 1}組`, st.no);
      d.items.forEach((it, j) => { st.scores[it.id] = Math.round(it.max * (levels[(i + ci * 5) % 12][Math.floor(j % 6 / 2)] + (i * 7 + j * 5 + ci * 3) % 9 - 4) / 100); });
      return st;
    });
    d.classes.push({ id: uid('c'), name: `${ci + 1}組`, students });
  });
  const s = d.classes[0].students;
  s[2].periods[1] = { hold: true, override: {}, reason: '', checked: '' }; s[2].memo = '長欠(見本)'; s[2].scores = {};
  s[4].skip = true; s[4].memo = '校務には入力しない(見本)';
  s[6].flag = true; s[6].memo = '出席の状況を確認(見本)';
  s[8].scores.i1 = '免'; s[8].scores.i2 = '免';
  delete s[10].scores.i6;
  d.classes[0].lessons = ['04-14', '04-21', '04-28', '05-12', '05-19', '05-26'].map((x, i) => ({ id: `l${i + 1}`, date: `${d.year}-${x}`, koma: 0, term: 1 }));
  s[2].attend = { l2: '欠', l3: '欠', l4: '欠', l5: '欠', l6: '欠' }; s[3].attend = { l4: '停' }; s[6].attend = { l2: '欠', l5: '欠' }; s[8].attend = { l3: '公' };
  return d;
}
