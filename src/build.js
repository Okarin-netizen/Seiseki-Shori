const fs = require('fs'), path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
const build = () => read('template.html')
  .replace('//@@CORE', () => read('core.js'))
  .replace('//@@XLSX', () => read('xlsx.js'))
  .replace('//@@STORE', () => read('store.js'))
  .replace('//@@LOCK', () => read('lock.js'))
  .replace('//@@ATTEND', () => read('attend.js'))
  .replace('//@@NOW', () => read('now.js'))
  .replace('//@@REPORT', () => read('report.js'))
  .replace('//@@MERGE', () => read('merge.js'))
  .replace('//@@UI', () => read('ui.js'));
if (require.main === module) fs.writeFileSync(path.join(__dirname, '..', 'index.html'), build());
module.exports = build;
