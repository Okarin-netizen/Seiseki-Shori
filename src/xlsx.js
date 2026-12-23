/* Excel(.xlsx)の名簿を読む・ひな形を作る(電子採点システム君の方法)。外の部品は使わない */
async function xlsxRows(buffer) {
  const buf = new Uint8Array(buffer), dv = new DataView(buf.buffer), td = new TextDecoder();
  let e = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 70000); i--)
    if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('Excel のファイルの形ではありません');
  const ents = {};
  let p = dv.getUint32(e + 16, true);
  for (let k = dv.getUint16(e + 10, true); k > 0 && dv.getUint32(p, true) === 0x02014b50; k--) {
    const nl = dv.getUint16(p + 28, true);
    ents[td.decode(buf.subarray(p + 46, p + 46 + nl))] = { m: dv.getUint16(p + 10, true), cs: dv.getUint32(p + 20, true), o: dv.getUint32(p + 42, true) };
    p += 46 + nl + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
  }
  /* 展開しながら量を数え、細工した大きすぎるファイルは止める */
  const inflate = async d => {
    const rd = new Blob([d]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), parts = [];
    let n = 0;
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      n += value.length;
      if (n > 20e6) { rd.cancel().catch(() => {}); throw new Error('ファイルが大きすぎます'); }
      parts.push(value);
    }
    return new Uint8Array(await new Blob(parts).arrayBuffer());
  };
  const get = async name => {
    const x = ents[name];
    if (!x) return null;
    const s = x.o + 30 + dv.getUint16(x.o + 26, true) + dv.getUint16(x.o + 28, true), d = buf.subarray(s, s + x.cs);
    const u = x.m === 0 ? d : x.m === 8 ? await inflate(d) : null;
    if (!u) throw new Error('読めない圧縮の形です');
    return new DOMParser().parseFromString(td.decode(u), 'application/xml');
  };
  const all = (d, n) => [...d.getElementsByTagNameNS('*', n)];
  /* ふりがな(rPh)は文字に入れない */
  const text = el => all(el, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('');
  const wb = await get('xl/workbook.xml'), rels = await get('xl/_rels/workbook.xml.rels');
  let path = 'xl/worksheets/sheet1.xml';
  if (wb && rels) {
    const s = all(wb, 'sheet')[0];
    const id = s && [...s.attributes].find(a => a.localName === 'id')?.value;
    const r = id && all(rels, 'Relationship').find(x => x.getAttribute('Id') === id);
    if (r) { const t = r.getAttribute('Target'); path = t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, ''); }
  }
  const sst = await get('xl/sharedStrings.xml'), shared = sst ? all(sst, 'si').map(text) : [], sheet = await get(path);
  if (!sheet) throw new Error('シートが見つかりません');
  const rows = [];
  for (const row of all(sheet, 'row')) {
    const r = [];
    let x = 0;
    for (const c of all(row, 'c')) {
      const m = /^([A-Z]{1,2})\d/.exec(c.getAttribute('r') || '');
      if (m) x = [...m[1]].reduce((s, ch) => s * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      if (x > 100) break;
      const t = c.getAttribute('t'), v = all(c, 'v')[0];
      r[x++] = t === 's' ? shared[Number(v && v.textContent)] || '' : t === 'inlineStr' ? text(c) : v ? v.textContent : '';
    }
    const cells = Array.from(r, v => v || '');
    if (cells.some(v => v.trim())) rows.push(cells);
  }
  return rows;
}

/* 無圧縮の ZIP */
function zipStore(files) {
  const te = new TextEncoder(), parts = [], central = [];
  const crc = u => {
    let c = 0xffffffff;
    for (const byte of u) { c ^= byte; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; }
    return (c ^ 0xffffffff) >>> 0;
  };
  let off = 0;
  for (const [name, text] of files) {
    const nm = te.encode(name), d = te.encode(text), sum = crc(d);
    const h = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(12, 0x21, true);
    h.setUint32(14, sum, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, nm.length, true);
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(14, 0x21, true);
    c.setUint32(16, sum, true); c.setUint32(20, d.length, true); c.setUint32(24, d.length, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
    parts.push(h.buffer, nm, d);
    central.push(c.buffer, nm);
    off += 30 + nm.length + d.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, files.reduce((s, [n]) => s + 46 + te.encode(n).length, 0), true); end.setUint32(16, off, true);
  return new Blob([...parts, ...central, end.buffer]);
}

/* 見出しだけの名簿(学年・組・番号・氏名) */
function rosterTemplate() {
  const W = 'http://schemas.openxmlformats.org/', R = W + 'officeDocument/2006/relationships', X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
  const head = ['学年', '組', '番号', '氏名'].map((v, i) => `<c r="${'ABCD'[i]}1" t="inlineStr"><is><t>${v}</t></is></c>`).join('');
  return zipStore([
    ['[Content_Types].xml', `${X}<Types xmlns="${W}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${type}worksheet+xml"/></Types>`],
    ['_rels/.rels', `${X}<Relationships xmlns="${W}package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${X}<workbook xmlns="${W}spreadsheetml/2006/main" xmlns:r="${R}"><sheets><sheet name="名簿" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${X}<Relationships xmlns="${W}package/2006/relationships"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`],
    ['xl/worksheets/sheet1.xml', `${X}<worksheet xmlns="${W}spreadsheetml/2006/main"><cols><col min="1" max="3" width="7" customWidth="1"/><col min="4" max="4" width="20" customWidth="1"/></cols><sheetData><row r="1">${head}</row></sheetData></worksheet>`]
  ]);
}
