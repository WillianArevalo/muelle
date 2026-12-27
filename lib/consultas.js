'use strict';
// Consultas SQL de solo lectura y exportar a Excel.
const fs = require('fs'), path = require('path'), { deflateRawSync } = require('zlib');
const DB = require('./db'), T = require('./tables'), { run } = require('./run'), { AppError } = require('./git');
const { tick, ask, filter, show, pack, read } = T.sql;
const LIMIT = 1000, MOST = 100000, CELL = 32767;

const bare = (s) => s.replace(/'(?:[^'\\]|''|\\[\s\S])*'|"(?:[^"\\]|""|\\[\s\S])*"|`[^`]*`/g, "''").replace(/\/\*[\s\S]*?\*\//g, (x) => (/^\/\*[!M]/.test(x) ? x : ' ')).replace(/(--\s|#)[^\n]*/g, ' ').trim();
function clean(sql) {
  sql = String(sql || '').trim().replace(/[;\s]+$/, ''); if (!sql) throw new AppError('Escribe una consulta.'); if (sql.length > 100000) throw new AppError('Esa consulta es demasiado larga.');
  const b = bare(sql); if (!/^\(*\s*(select|with|show|describe|desc|explain|values|table)\b/i.test(b)) throw new AppError('Aquí solo se puede consultar: empieza con SELECT, SHOW, DESCRIBE o EXPLAIN. Para cambiar datos usa los formularios.');
  if (/\binto\s+(outfile|dumpfile|@)/i.test(b)) throw new AppError('Las consultas no pueden escribir archivos. Usa el botón Excel para guardar el resultado.'); return sql;
}
const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }, un = (s) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (m, d, x, n) => (d ? String.fromCodePoint(+d) : x ? String.fromCodePoint(parseInt(x, 16)) : ENT[n] ?? m));
function parse(xml) {
  const cols = [], rows = [];
  for (const [, r] of xml.matchAll(/<row>([\s\S]*?)<\/row>/g)) { const v = []; let i = 0; for (const [, name, nil, t] of r.matchAll(/<field name="([^"]*)"(?:( xsi:nil="true") \/>|>([\s\S]*?)<\/field>)/g)) { if (!rows.length) cols.push(un(name)); v[i++] = nil ? null : un(t); } rows.push(v); }
  return { cols, rows };
}
// La consulta viaja en hexadecimal y dentro de una transacción de solo lectura: el servidor rechaza cualquier cambio, y no acepta dos instrucciones.
async function query(c, db, sql, limit = LIMIT) {
  sql = clean(sql); const k = await T.link(c), t0 = Date.now(), r = await run(path.join(k.bin, 'mysql.exe'), [...DB.args(k), '--xml', '--', T.own(db)], { env: DB.pass(k), timeout: 60000, max: 3e8,
    input: `set session sql_select_limit = ${limit + 1};\nset @muelle = convert(x'${Buffer.from(sql).toString('hex')}' using utf8mb4);\nprepare muelle from @muelle;\nstart transaction read only;\nexecute muelle;\nrollback;\n` });
  if (r.code !== 0) { if (r.timedOut) throw new AppError('La consulta pasó de un minuto y la detuve. Agrega un filtro o un LIMIT.'); const m = (r.err.match(/ERROR (\d+)[^:]*: ([^\n]*)/) || []); throw new AppError(m[1] === '1792' ? 'Esa consulta intenta cambiar datos, y aquí solo se puede leer.' : m[1] === '1064' ? 'La consulta tiene un error de escritura.' : m[2] ? `MySQL respondió: ${m[2].slice(0, 300)}` : 'MySQL no pudo hacer la consulta.', r.err.trim()); }
  const x = parse(r.out), more = x.rows.length > limit; return { cols: x.cols, rows: more ? x.rows.slice(0, limit) : x.rows, more, ms: Date.now() - t0 };
}
// La tabla completa con el buscador y los filtros que estén puestos.
async function table(c, db, name, o = {}) {
  const k = await T.link(c), m = await T.meta(c, db, name), w = filter(m, o), by = [...(o.sort && m.cols.some((x) => x.name === o.sort) ? [[o.sort, !!o.desc]] : []), ...m.key.filter((n) => n !== o.sort).map((n) => [n, false])], from = `${tick(db)}.${tick(name)} t`;
  const [[n]] = await ask(k, `select count(*) from ${from}${w};`); if (+n > MOST) throw new AppError(`Son ${(+n).toLocaleString('es')} filas y el máximo para Excel es ${MOST.toLocaleString('es')}. Agrega un filtro.`);
  const refs = m.cols.filter((x) => x.ref && x.ref.label), val = (x) => (x.kind === 'bin' ? `if(t.${tick(x.name)} is null, '-', concat('=', hex(concat(length(t.${tick(x.name)}), ' bytes'))))` : pack(`left(${show(x, 't.' + tick(x.name))}, ${CELL})`));
  const cols = m.cols.flatMap((x) => [{ name: x.name, kind: x.kind, get: val(x) }, ...(refs.includes(x) ? [{ name: `${x.name} (${x.ref.label})`, kind: 'str', get: `(select ${pack(`left(cast(r.${tick(x.ref.label)} as char), 200)`)} from ${tick(db)}.${tick(x.ref.table)} r where r.${tick(x.ref.col)} = t.${tick(x.name)} limit 1)` }] : [])]);
  const l = await ask(k, `select ${cols.map((x) => x.get).join(', ')} from ${from}${w}${by.length ? ' order by ' + by.map(([x, d]) => `t.${tick(x)}${d ? ' desc' : ''}`).join(', ') : ''};`, { max: 1e9, timeout: 180000 });
  if (l.length < +n) throw new AppError('La tabla es demasiado pesada para Excel. Agrega un filtro.'); return { cols: cols.map((x) => x.name), kinds: cols.map((x) => x.kind), rows: l.map((r) => r.map(read)) };
}

// ---------- Excel ----------
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (b) => { let c = ~0; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
function zip(files) {
  const out = [], dir = []; let at = 0;
  for (const [name, body] of files) { const n = Buffer.from(name), z = deflateRawSync(body, { level: 6 }), h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8); h.writeUInt16LE(0x5a21, 12); h.writeUInt32LE(crc(body), 14); h.writeUInt32LE(z.length, 18); h.writeUInt32LE(body.length, 22); h.writeUInt16LE(n.length, 26);
    const d = Buffer.alloc(46); d.writeUInt32LE(0x02014b50, 0); d.writeUInt16LE(20, 4); h.copy(d, 6, 4, 30); d.writeUInt32LE(at, 42); out.push(h, n, z); dir.push(d, n); at += 30 + n.length + z.length; }
  const D = Buffer.concat(dir), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(D.length, 12); e.writeUInt32LE(at, 16); return Buffer.concat([...out, D, e]);
}
const x = (s) => String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\r/g, '&#13;');
const letter = (n) => { let s = ''; for (n++; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const day = (v) => { const m = v.match(/^(\d{4})-(\d\d)-(\d\d)(?: (\d\d):(\d\d):(\d\d))?/); if (!m || +m[1] < 1901) return null; const t = Date.UTC(+m[1], m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)); return Number.isNaN(t) ? null : t / 864e5 + 25569; };
// Un número largo o con ceros delante es un código (DUI, teléfono): se deja como texto para que Excel no lo cambie.
const plain = (v) => /^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(v) && v.replace(/\D/g, '').length <= 15;
function xlsx({ cols, rows, kinds = [] }, title) {
  const cell = (v, r, c) => { if (v === null || v === undefined || v === '') return ''; const at = `${letter(c)}${r}`, k = kinds[c]; if (k === 'bool') return `<c r="${at}" t="inlineStr"><is><t>${v === '0' ? 'No' : 'Sí'}</t></is></c>`; if (k === 'date' || k === 'datetime') { const d = day(v); if (d !== null) return `<c r="${at}" s="${k === 'date' ? 2 : 3}"><v>${d}</v></c>`; } if ((k === 'num' || !k) && plain(v)) return `<c r="${at}"><v>${v}</v></c>`; return `<c r="${at}" t="inlineStr"><is><t xml:space="preserve">${x(v.slice(0, CELL))}</t></is></c>`; };
  const wide = cols.map((n, i) => Math.min(60, Math.max(9, n.length + 3, ...rows.slice(0, 200).map((r) => String(r[i] ?? '').split('\n')[0].length + 2)))), sheet = [`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${wide.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData><row r="1">${cols.map((n, i) => `<c r="${letter(i)}1" s="1" t="inlineStr"><is><t xml:space="preserve">${x(n)}</t></is></c>`).join('')}</row>`];
  rows.forEach((r, i) => sheet.push(`<row r="${i + 2}">${r.map((v, c) => cell(v, i + 2, c)).join('')}</row>`)); sheet.push(`</sheetData>${cols.length ? `<autoFilter ref="A1:${letter(cols.length - 1)}${rows.length + 1}"/>` : ''}</worksheet>`);
  const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', P = 'http://schemas.openxmlformats.org/package/2006', O = 'http://schemas.openxmlformats.org/officeDocument/2006', M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', name = (String(title || 'Datos').replace(/[\\/?*[\]:']/g, ' ').trim().slice(0, 31)) || 'Datos';
  return zip([['[Content_Types].xml', `${H}<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ['_rels/.rels', `${H}<Relationships xmlns="${P}/relationships"><Relationship Id="r1" Type="${O}/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`], ['xl/workbook.xml', `${H}<workbook xmlns="${M}" xmlns:r="${O}/relationships"><sheets><sheet name="${x(name)}" sheetId="1" r:id="r1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${H}<Relationships xmlns="${P}/relationships"><Relationship Id="r1" Type="${O}/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Type="${O}/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${H}<styleSheet xmlns="${M}"><numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/><numFmt numFmtId="165" formatCode="yyyy\\-mm\\-dd\\ hh:mm:ss"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf/><xf fontId="1" applyFont="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="165" applyNumberFormat="1"/></cellXfs></styleSheet>`],
    ['xl/worksheets/sheet1.xml', sheet.join('')]].map(([n, b]) => [n, Buffer.from(b)]));
}
module.exports = { query, table, xlsx, clean, parse, LIMIT, MOST };
