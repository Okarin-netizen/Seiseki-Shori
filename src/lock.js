/* 保存ファイルのパスワード。中身を AES-GCM で暗号化し、鍵はパスワードから作る。
   パスワードはこのタブのメモリにだけ持ち、ファイルにもブラウザの控えにも残さない */
const LOCK_APP = 'seiseki-lock', LOCK_ITER = 600000, LOCK_MAX_ITER = 5000000, PASS_MIN = 8;
const locks = new Map(); /* データごとのパスワード。'' は「付けずに保存」を選んだ印。まだ決めていなければ入っていない */
const knownPass = new Set(); /* このタブで使ったパスワード。同じパスワードのファイルを続けて開くときに聞かない */

const canLock = () => !!(window.crypto && crypto.subtle);
/* 全角で入れても半角で入れても同じパスワードになるようにする */
const cleanPass = s => s.normalize('NFKC').trim();
function toB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
}
const fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function lockKey(pass, salt, iterations, use) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, [use]);
}
async function lockText(text, pass) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await lockKey(pass, salt, LOCK_ITER, 'encrypt'), new TextEncoder().encode(text));
  return JSON.stringify({ app: LOCK_APP, version: 1, iter: LOCK_ITER, salt: toB64(salt), iv: toB64(iv), body: toB64(new Uint8Array(body)) });
}
/* パスワードが違うときは null */
async function unlockText(box, pass) {
  let salt, iv, body;
  try { salt = fromB64(box.salt); iv = fromB64(box.iv); body = fromB64(box.body); } catch (e) { throw new Error('ファイルがこわれています。'); }
  if (box.version !== 1 || !Number.isInteger(box.iter) || box.iter < 1 || box.iter > LOCK_MAX_ITER) throw new Error('このファイルは、この版では開けません。');
  const key = await lockKey(pass, salt, box.iter, 'decrypt');
  try { return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, body)); } catch (e) { return null; }
}

/* 保存ファイルを読む。パスワードつきなら聞く。やめたら null。pass はそのファイルのパスワード(なければ '') */
async function readSaved(file) {
  let raw;
  try { raw = JSON.parse(await file.text()); } catch (e) { throw new Error('このアプリの保存ファイルではありません。'); }
  if (!raw || raw.app !== LOCK_APP) return { next: normalize(raw), pass: '' };
  if (!canLock()) throw new Error('このブラウザでは、パスワードつきのファイルを開けません。Edge か Chrome で開いてください。');
  for (const pass of knownPass) {
    const text = await unlockText(raw, pass);
    if (text !== null) return { next: normalize(JSON.parse(text)), pass };
  }
  let found = null;
  const pass = await askPass({
    title: 'パスワードを入れてください', note: `<p>「${esc(file.name)}」はパスワードつきのファイルです。</p>`, ok: '開く',
    check: async p => { found = await unlockText(raw, p); return found === null ? 'パスワードが違います。' : ''; }
  });
  if (pass === null) return null;
  const next = normalize(JSON.parse(found));
  knownPass.add(pass);
  return { next, pass };
}

/* 保存する前に、パスワードを付けるかを聞く。付けないなら ''、やめたら null */
function askNewPass(current) {
  return askPass({
    title: 'ファイルにパスワードを付けますか', twice: true, ok: 'パスワードを付けて保存', plain: 'パスワードなしで保存', keep: current,
    note: `<p>付けると、このアプリでパスワードを入れないと開けないファイルになります。${PASS_MIN}文字以上で、人に当てられにくいものにしてください。</p>
<div class="alert">パスワードを忘れると、作った人にも開けません。忘れない方法を決めてから付けてください。</div>`,
    check: async p => (p.length < PASS_MIN ? `${PASS_MIN}文字以上で入れてください。` : '')
  });
}
function askPass({ title, note, ok, plain, keep, twice, check }) {
  return new Promise(resolve => {
    const box = document.createElement('dialog');
    const field = (id, label) => `<p><label for="${id}">${label}</label><br><input type="password" id="${id}" autocomplete="off" size="30"></p>`;
    box.id = 'passBox'; box.setAttribute('aria-labelledby', 'passTitle');
    box.innerHTML = `<h2 id="passTitle">${title}</h2>${note}
${keep ? '<p><button id="passKeep">今と同じパスワードで保存</button></p>' : ''}
${field('pass1', keep ? '新しいパスワード' : 'パスワード')}${twice ? field('pass2', '確かめるため、もう一度') : ''}
<p><label><input type="checkbox" id="passShow"> 文字を見せる</label></p>
<p id="passErr" class="alert bad" role="alert" hidden></p>
<p class="bar"><button id="passOk" class="primary">${ok}</button>${plain ? `<button id="passPlain">${plain}</button>` : ''}<button id="passCancel">やめる</button></p>`;
    document.body.appendChild(box);
    const q = s => box.querySelector(s), inputs = [...box.querySelectorAll('#pass1,#pass2')];
    let answer = null, busy = false;
    const done = v => { answer = v; box.close(); };
    const fail = msg => { q('#passErr').textContent = msg; q('#passErr').hidden = false; q('#pass1').focus(); q('#pass1').select(); };
    const submit = async () => {
      if (busy) return;
      const pass = cleanPass(q('#pass1').value);
      if (!pass) return fail('パスワードを入れてください。');
      if (twice && pass !== cleanPass(q('#pass2').value)) return fail('2つのパスワードが違います。');
      busy = true; q('#passOk').disabled = true;
      let err;
      try { err = await check(pass); } catch (e) { err = e.message; }
      busy = false; q('#passOk').disabled = false;
      if (!box.open) return;
      if (err) fail(err); else done(pass);
    };
    q('#passOk').addEventListener('click', submit);
    q('#passCancel').addEventListener('click', () => done(null));
    if (plain) q('#passPlain').addEventListener('click', () => done(''));
    if (keep) q('#passKeep').addEventListener('click', () => done(keep));
    q('#passShow').addEventListener('change', e => { for (const i of inputs) i.type = e.target.checked ? 'text' : 'password'; });
    for (const i of inputs) i.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      if (i.id === 'pass1' && twice) q('#pass2').focus(); else submit();
    });
    /* 画面全体の操作(入力の確定と描き直し)に、この箱の操作を渡さない */
    for (const type of ['click', 'change', 'paste']) box.addEventListener(type, e => e.stopPropagation());
    box.addEventListener('close', () => { box.remove(); resolve(answer); });
    box.showModal(); (keep ? q('#passKeep') : q('#pass1')).focus();
  });
}
