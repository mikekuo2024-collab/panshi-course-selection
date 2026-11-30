/**
 * 檔案解析（純 JavaScript，不使用外部程式庫）
 * parseImportFile(file) → Promise<string[][]>（二維陣列，第一列為欄位名稱）
 * 支援：.xlsx（讀第一個工作表）、.csv、.txt（逗號或 Tab 分隔；UTF-8 或 Big5）
 */

async function parseImportFile(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith('.xls')) throw new Error('不支援舊版 .xls，請在 Excel 另存為 .xlsx 或 CSV');
  const buf = await file.arrayBuffer();
  if (name.endsWith('.xlsx')) return readXlsx(buf);
  if (name.endsWith('.csv') || name.endsWith('.txt')) {
    const text = decodeText(buf);
    const first = text.split(/\r?\n/, 1)[0];
    return parseDelimited(text, first.indexOf('\t') >= 0 ? '\t' : ',');
  }
  throw new Error('只支援 .xlsx、.csv、.txt 檔');
}

/** 先試 UTF-8，失敗改用 Big5（台灣版 Excel 存的 CSV 常是 Big5） */
function decodeText(buf) {
  let t;
  try { t = new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch (e) { t = new TextDecoder('big5').decode(buf); }
  return t.replace(/^﻿/, '');
}

/** CSV / TSV 解析，支援雙引號包住的欄位、"" 跳脫、欄位內換行 */
function parseDelimited(text, delim) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else q = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') q = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/* ---------- .xlsx（zip + XML） ---------- */

async function unzip(buf, wanted) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf), out = {};
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('檔案不是有效的 .xlsx');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const fname = dec.decode(u8.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!wanted(fname)) continue;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const data = u8.slice(start, start + size);
    if (method === 0) out[fname] = dec.decode(data);
    else if (method === 8) {
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      out[fname] = dec.decode(await new Response(stream).arrayBuffer());
    } else throw new Error('不支援的 .xlsx 壓縮格式');
  }
  return out;
}

function xmlEls(node, tag) { return Array.from(node.getElementsByTagNameNS('*', tag)); }

function colIndex(ref) {
  const letters = ref.replace(/\d+/g, '');
  let n = 0;
  for (const c of letters) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

async function readXlsx(buf) {
  const files = await unzip(buf, n => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/.test(n));
  const parse = s => new DOMParser().parseFromString(s, 'application/xml');

  // 找第一個工作表的實際檔名
  let sheetPath = null;
  if (files['xl/workbook.xml'] && files['xl/_rels/workbook.xml.rels']) {
    const first = xmlEls(parse(files['xl/workbook.xml']), 'sheet')[0];
    const rid = first && (first.getAttribute('r:id') ||
      first.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'));
    const rel = xmlEls(parse(files['xl/_rels/workbook.xml.rels']), 'Relationship').find(r => r.getAttribute('Id') === rid);
    if (rel) {
      const target = rel.getAttribute('Target').replace(/^\//, '');
      sheetPath = target.startsWith('xl/') ? target : 'xl/' + target;
    }
  }
  if (!sheetPath || !files[sheetPath]) {
    sheetPath = Object.keys(files).filter(n => n.indexOf('worksheets/') > 0).sort()[0];
  }
  if (!sheetPath) throw new Error('.xlsx 中找不到工作表');

  const shared = files['xl/sharedStrings.xml']
    ? xmlEls(parse(files['xl/sharedStrings.xml']), 'si').map(si => xmlEls(si, 't').map(t => t.textContent).join(''))
    : [];

  const rows = [];
  xmlEls(parse(files[sheetPath]), 'row').forEach(r => {
    const rowNum = parseInt(r.getAttribute('r'), 10) - 1;
    const arr = [];
    xmlEls(r, 'c').forEach((c, i) => {
      const ref = c.getAttribute('r');
      const idx = ref ? colIndex(ref) : i;
      const t = c.getAttribute('t');
      const v = xmlEls(c, 'v')[0];
      let val = '';
      if (t === 's') val = v ? (shared[parseInt(v.textContent, 10)] || '') : '';
      else if (t === 'inlineStr') val = xmlEls(c, 't').map(x => x.textContent).join('');
      else if (t === 'b') val = v && v.textContent === '1' ? 'TRUE' : 'FALSE';
      else val = v ? v.textContent : '';
      arr[idx] = val;
    });
    for (let i = 0; i < arr.length; i++) if (arr[i] === undefined) arr[i] = '';
    rows[isNaN(rowNum) ? rows.length : rowNum] = arr;
  });
  for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
  return rows;
}
