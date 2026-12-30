// src の部品を template.html の目印(//@@名前)の所に入れて、index.html を作る
const fs = require('fs'), path = require('path');
const PARTS = {
  CORE: ['core.js'], XLSX: ['xlsx.js'], STORE: ['store.js'], LOCK: ['lock.js'], ATTEND: ['attend.js'], NOW: ['now.js'], REPORT: ['report.js'], MERGE: ['merge.js'],
  /* 画面の部品。この順につながる(actions.js は操作の表を集めるので、各画面のあと) */
  UI: ['state.js', 'data.js', 'book.js', 'screen.js', 'settings.js', 'roster.js', 'exchange.js', 'import.js', 'scores.js', 'score-import.js', 'check.js', 'transfer.js', 'data-view.js', 'sample.js', 'help.js', 'actions.js', 'events.js', 'file.js', 'start.js']
};
const read = file => fs.readFileSync(path.join(__dirname, file), 'utf8');
const build = () => Object.entries(PARTS).reduce((html, [mark, files]) => html.replace(`//@@${mark}`, () => files.map(read).join('\n')), read('template.html'));
if (require.main === module) fs.writeFileSync(path.join(__dirname, '..', 'index.html'), build());
module.exports = Object.assign(build, { files: Object.values(PARTS).flat() });
