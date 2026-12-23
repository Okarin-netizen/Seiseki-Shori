const fs = require('fs'), path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
const out = read('template.html')
  .replace('//@@CORE', () => read('core.js'))
  .replace('//@@XLSX', () => read('xlsx.js'))
  .replace('//@@UI', () => read('ui.js'));
fs.writeFileSync(path.join(__dirname, '..', 'index.html'), out);
