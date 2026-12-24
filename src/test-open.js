// たたんである欄を、見出しを押して開く(もう開いているか、欄がなければ何もしない)
module.exports = (page, key) => page.evaluate(k => { const d = document.querySelector(`[data-fold="${k}"]`); if (d && !d.open) d.querySelector('summary').click(); }, key);
