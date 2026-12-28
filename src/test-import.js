// 名簿の「取り込む」を押す。教科が空のときは「あとで入れる」で進む
module.exports = async page => { const later = page.locator('[data-act=impLater]'); await ((await later.count()) ? later : page.locator('[data-act=impRun]')).click(); };
