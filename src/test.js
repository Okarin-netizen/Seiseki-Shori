// 15個のテストを同時に流す。1つでも落ちたら終了コード 1
const { spawn } = require('child_process');
for (const name of ['test-core.js', 'test-ui.js', 'test-data.js', 'test-scores.js', 'test-report.js', 'test-exchange.js', 'test-merge.js', 'test-lock.js', 'test-ease.js', 'test-now.js', 'test-attend.js', 'test-roster.js', 'test-guide.js', 'test-look.js', 'test-help.js']) {
  spawn(process.execPath, [require('path').join(__dirname, name)], { stdio: 'inherit' })
    .on('exit', code => { if (code !== 0) { console.error(`${name}: 不合格`); process.exitCode = 1; } });
}
