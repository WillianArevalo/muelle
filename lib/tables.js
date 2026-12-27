'use strict';
// Ver y editar los datos de las bases de esta PC. Todo pasa por el programa mysql: los valores viajan en
// hexadecimal, así ningún texto puede romper la instrucción ni perder tildes, saltos de línea o comillas.
const DB = require('./db');
const { AppError } = require('./git');

const PAGE = 50, SHORT = 160, BIG = 400000;
const tick = (n) => '`' + String(n).replace(/`/g, '``') + '`';
const text = (s) => { const b = Buffer.from(String(s), 'utf8').toString('hex'); return b ? `_utf8mb4 x'${b}'` : "''"; };
const pack = (x) => `if(${x} is null, '-', concat('=', hex(${x})))`;
const read = (s) => (s === undefined || s === '-' || s === 'NULL' ? null : Buffer.from(s.slice(1), 'hex').toString('utf8'));
const MODE = "set session sql_mode = 'STRICT_ALL_TABLES,NO_ENGINE_SUBSTITUTION';\n";
const NUM = /^(tinyint|smallint|mediumint|int|integer|bigint|decimal|numeric|float|double|real|bit)$/, BIN = /^(binary|varbinary|tinyblob|blob|mediumblob|longblob|geometry|point|linestring|polygon|multi\w+|geometrycollection|geomcollection|inet6|uuid|vector)$/;
const LABELS = ['nombre', 'name', 'nombres', 'nombre_completo', 'full_name', 'razon_social', 'nombre_comercial', 'titulo', 'title', 'descripcion', 'description', 'label', 'codigo', 'code', 'numero', 'email', 'correo', 'username', 'usuario', 'slug'];

function explain(e) {
  const t = String(e.detail || ''), one = (r) => (t.match(r) || [])[1];
  let m = '';
  if (/ERROR 1062/.test(t)) m = `Ya existe otra fila con ese valor${one(/for key '([^']+)'/) ? ` (${one(/for key '([^']+)'/)})` : ''}. No se puede repetir.`;
  else if (/ERROR 1451/.test(t)) m = `Otras filas dependen de esta${one(/CONSTRAINT.*?FOREIGN KEY|fails \(`[^`]+`\.`([^`]+)`/) ? `, en la tabla ${one(/fails \(`[^`]+`\.`([^`]+)`/)}` : ''}. Bórralas o cámbialas primero.`;
  else if (/ERROR 1452/.test(t)) m = `El valor de ${one(/FOREIGN KEY \(`([^`]+)`/) || 'una relación'} no existe en la tabla relacionada.`;
  else if (/ERROR 1048|ERROR 1364/.test(t)) m = `Falta llenar ${one(/(?:Column|Field) '([^']+)'/) || 'un campo obligatorio'}.`;
  else if (/ERROR 1406/.test(t)) m = `El texto de ${one(/column '([^']+)'/) || 'un campo'} es más largo de lo que acepta.`;
  else if (/ERROR 1264/.test(t)) m = `El número de ${one(/column '([^']+)'/) || 'un campo'} está fuera de lo que acepta.`;
  else if (/ERROR (1292|1366|1265|1411)/.test(t)) m = `El valor de ${one(/column (?:`[^`]+`\.`[^`]+`\.)?[`']([^`']+)[`']/) || 'un campo'} no es válido.`;
  else if (/ERROR (3819|4025|3140)/.test(t)) m = `La base no acepta ese valor por una regla de la tabla (${one(/(?:constraint|CONSTRAINT) [`']([^`']+)/) || 'validación'}).`;
  else if (/ERROR 1644/.test(t)) m = `La base rechazó el cambio: ${one(/ERROR 1644[^:]*: ([^\n]+)/)}`;
  else if (/ERROR 1153/.test(t)) m = 'El texto es más grande de lo que acepta tu MySQL.';
  else if (/ERROR (1142|1143|1227)/.test(t)) m = 'Tu usuario de MySQL no tiene permiso para hacer eso.';
  return m ? new AppError(m, t) : e;
}
const ask = async (k, sql, o) => { try { return await DB.ask(k, sql, o); } catch (e) { throw explain(e); } };

// ---------- estructura ----------
const links = new Map();
async function link(c) {
  if (!DB.LOCAL.test(c.host || '')) throw new AppError('Muelle solo abre los datos de las bases de esta PC, para no tocar las de un servidor.');
  const id = [c.host, c.port, c.user, c.pass].join('\n'), had = links.get(id);
  if (had && Date.now() - had.at < 120000) return had.k;
  const k = await DB.link(c); links.set(id, { k, at: Date.now() }); return k;
}
const own = (db) => { db = String(db || ''); if (!db || db.length > 64 || /^(mysql|information_schema|performance_schema|sys)$/i.test(db)) throw new AppError('Esa base de datos es de MySQL y no se abre desde aquí.'); return db; };

async function tables(c, db) {
  const k = await link(c), n = text(own(db));
  const l = await ask(k, `select 'T', ${pack('table_name')}, ${pack('table_type')}, coalesce(table_rows, 0), coalesce(data_length + index_length, 0) from information_schema.tables where table_schema = ${n} order by table_name;\nselect 'B', count(*) from information_schema.schemata where schema_name = ${n};`);
  if (!+l.find((r) => r[0] === 'B')[1]) throw new AppError(`La base ${db} no existe en esta PC.`, '', 'gone');
  return l.filter((r) => r[0] === 'T').map(([, name, type, rows, size]) => ({ name: read(name), view: /VIEW/i.test(read(type)), rows: +rows, size: +size }));
}

const kindOf = (type, full) => (/^tinyint\(1\)/i.test(full) ? 'bool' : NUM.test(type) ? 'num' : BIN.test(type) ? 'bin' : type === 'enum' ? 'enum' : type === 'set' ? 'set' : type === 'date' ? 'date' : /^(datetime|timestamp)$/.test(type) ? 'datetime' : type === 'time' ? 'time' : type === 'json' ? 'json' : /text$/.test(type) ? 'text' : 'str');
const options = (full) => { const o = []; for (const m of full.replace(/^\w+\(/, '').matchAll(/'((?:[^'\\]|''|\\.)*)'/g)) o.push(m[1].replace(/''/g, "'").replace(/\\(.)/g, '$1')); return o; };
// MariaDB guarda el valor por defecto como se escribe ('x', NULL); MySQL, sin comillas.
const defOf = (d) => (d === null || /^null$/i.test(d) ? null : d.replace(/^'([\s\S]*)'$/, '$1').replace(/''/g, "'"));

async function meta(c, db, table) {
  const k = await link(c), d = text(own(db)), t = text(table), P = (...x) => x.map(pack).join(', ');
  const l = await ask(k, [
    `select 'K', ${P('table_type')} from information_schema.tables where table_schema = ${d} and table_name = ${t};`,
    `select 'C', ${P('column_name', 'data_type', 'column_type', 'is_nullable', 'column_default', 'extra', 'column_comment', 'collation_name')} from information_schema.columns where table_schema = ${d} and table_name = ${t} order by ordinal_position;`,
    `select 'I', ${P('index_name', 'column_name', 'nullable', 'sub_part')} from information_schema.statistics where table_schema = ${d} and table_name = ${t} and non_unique = 0 order by index_name, seq_in_index;`,
    `select 'F', ${P('constraint_name', 'column_name', 'referenced_table_schema', 'referenced_table_name', 'referenced_column_name')} from information_schema.key_column_usage where table_schema = ${d} and table_name = ${t} and referenced_table_name is not null;`,
    `select 'R', ${P('k.constraint_name', 'k.table_schema', 'k.table_name', 'k.column_name', 'k.referenced_column_name', 'r.delete_rule')} from information_schema.key_column_usage k join information_schema.referential_constraints r on r.constraint_schema = k.constraint_schema and r.constraint_name = k.constraint_name and r.table_name = k.table_name where k.referenced_table_schema = ${d} and k.referenced_table_name = ${t};`,
    `select 'A', ${P('c.table_name', 'c.column_name', 'c.data_type', 'c.column_key')} from information_schema.columns c where c.table_schema = ${d} order by c.table_name, c.ordinal_position;`,
  ].join('\n'));
  const of = (x) => l.filter((r) => r[0] === x).map((r) => r.slice(1).map(read)), kind = of('K')[0];
  if (!kind) throw new AppError(`La tabla ${table} ya no existe.`, '', 'gone');
  const cols = of('C').map(([name, type, full, nul, def, extra, note, coll]) => ({ bin: coll === 'utf8mb4_bin',
    name, type: type.toLowerCase(), full, kind: kindOf(type.toLowerCase(), full), nullable: nul === 'YES', def: defOf(def), auto: /auto_increment/i.test(extra || ''), made: /\b(VIRTUAL|STORED|PERSISTENT)\b/i.test(extra || ''), note: note || '',
    ...(/^(enum|set)$/i.test(type) && { opts: options(full) }), max: +(full.match(/^(?:var)?char\((\d+)\)/i) || [])[1] || 0,
  }));
  // MariaDB guarda los JSON como texto largo con una regla que los valida.
  if (k.maria && cols.some((x) => x.type === 'longtext' && x.bin)) try { for (const [, v] of await DB.ask(k, `select 'J', ${pack('check_clause')} from information_schema.check_constraints where constraint_schema = ${d} and table_name = ${t};`)) { const x = cols.find((y) => read(v) === `json_valid(\`${y.name}\`)`); if (x) x.kind = 'json'; } } catch {}
  // Para saber qué fila se edita hace falta una llave: la primaria o un índice único sin vacíos.
  const keys = {}; for (const [n, col, nul, sub] of of('I')) { const x = (keys[n] ||= { cols: [], bad: false }); x.cols.push(col); if (nul === 'YES' || sub || !col) x.bad = true; }
  const good = Object.entries(keys).filter(([, x]) => !x.bad).sort((a, b) => (b[0] === 'PRIMARY') - (a[0] === 'PRIMARY') || a[1].cols.length - b[1].cols.length)[0];
  const all = {}; for (const [n, col, type, key] of of('A')) (all[n] ||= []).push({ name: col, type: type.toLowerCase(), key });
  const label = (tb) => { const x = (all[tb] || []).filter((y) => !NUM.test(y.type) && !BIN.test(y.type)); for (const n of LABELS) { const y = x.find((z) => z.name.toLowerCase() === n); if (y) return y.name; } const y = x.find((z) => /char|text/.test(z.type) && !/pass|token|secret|hash|uuid/i.test(z.name)); return y ? y.name : ''; };
  const count = {}; for (const [n] of of('F')) count[n] = (count[n] || 0) + 1;
  for (const [n, col, s, tb, ref] of of('F')) { const x = cols.find((y) => y.name === col); if (x && !x.ref && count[n] === 1 && s.toLowerCase() === db.toLowerCase()) x.ref = { table: tb, col: ref, label: label(tb) }; }
  // Sin llave foránea, se deduce por el nombre: cliente_id apunta a clientes.
  for (const x of cols) {
    const m = !x.ref && x.kind === 'num' && x.name.match(/^(.+)_id$/i); if (!m) continue;
    const b = m[1].toLowerCase(), tb = [b, b + 's', b + 'es', b.replace(/y$/, 'ies')].map((n) => Object.keys(all).find((y) => y.toLowerCase() === n)).find(Boolean), pk = tb && all[tb].filter((y) => y.key === 'PRI');
    if (pk && pk.length === 1 && NUM.test(pk[0].type)) x.ref = { table: tb, col: pk[0].name, label: label(tb), guess: true };
  }
  const view = /VIEW/i.test(kind[0]);
  return { db, table, view, cols, key: view || !good ? [] : good[1].cols, back: of('R').filter(([, s]) => s.toLowerCase() === db.toLowerCase()).map(([, , tb, col, ref, rule]) => ({ table: tb, col, ref, rule })) };
}

// ---------- leer ----------
const colOf = (m, n) => { const c = m.cols.find((x) => x.name === n); if (!c) throw new AppError(`La tabla ${m.table} ya no tiene la columna ${n}. Actualiza y vuelve a intentarlo.`); return c; };
const show = (c, q) => (c.type === 'bit' ? `cast(${q} + 0 as char)` : `cast(${q} as char)`);
const short = (c, q) => (c.kind === 'bin' ? `if(${q} is null, '-', concat('=', hex(cast(length(${q}) as char))))` : `if(${q} is null, '-', concat('=', hex(left(${show(c, q)}, ${SHORT + 1}))))`);
const whole = (c, q) => (c.kind === 'bin' ? short(c, q) : `if(${q} is null, '-', if(length(${show(c, q)}) > ${BIG}, '!', concat('=', hex(${show(c, q)}))))`);
const keyOf = (c, q) => (c.kind === 'bin' ? `concat('=', hex(hex(${q})))` : pack(show(c, q)));
function number(c, v) { v = String(v).trim().replace(/^\+/, ''); if (!/^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(v)) throw new AppError(`${c.name} debe ser un número.`); return v; }
const same = (m, key) => m.key.map((n) => { const c = colOf(m, n), v = key && key[n]; if (v === undefined || v === null) throw new AppError('No pude identificar esa fila. Actualiza y vuelve a intentarlo.'); return `${tick(n)} = ${c.kind === 'bin' ? `x'${/^([0-9a-f]{2})*$/i.test(v) ? v : ''}'` : c.kind === 'num' || c.kind === 'bool' ? number(c, v) : text(v)}`; }).join(' and ');
const like = (s, a = '%', b = '%') => `${text(a + String(s).replace(/[|%_]/g, '|$&') + b)} escape '|'`;

function filter(m, { q, where } = {}) {
  const w = [];
  if (q && String(q).trim()) {
    // Una palabra no puede estar en un número o una fecha: saltarlos hace la búsqueda mucho más rápida.
    const s = String(q).trim(), digits = /^[\d\s.,:/-]+$/.test(s), o = m.cols.filter((c) => c.kind !== 'bin' && (digits || /^(str|text|enum|set|json)$/.test(c.kind))).map((c) => `${/^(str|text|enum)$/.test(c.kind) ? 't.' + tick(c.name) : show(c, 't.' + tick(c.name))} like ${like(s)}`);
    // También busca por el nombre de lo relacionado: "Ana" encuentra las ventas de Ana.
    for (const c of m.cols) if (c.ref && c.ref.label) o.push(`t.${tick(c.name)} in (select r.${tick(c.ref.col)} from ${tick(m.db)}.${tick(c.ref.table)} r where r.${tick(c.ref.label)} like ${like(s)})`);
    w.push(`(${o.join(' or ') || 'false'})`);
  }
  for (const f of (where || []).slice(0, 12)) {
    const c = colOf(m, f.col), x = 't.' + tick(c.name), v = f.value ?? '', nums = c.kind === 'num' || c.kind === 'bool';
    const val = () => (nums ? number(c, v) : text(c.kind === 'datetime' ? String(v).replace('T', ' ') : v));
    if (f.op === 'null') w.push(/^(str|text)$/.test(c.kind) ? `(${x} is null or ${x} = '')` : `${x} is null`);
    else if (f.op === 'some') w.push(/^(str|text)$/.test(c.kind) ? `(${x} is not null and ${x} <> '')` : `${x} is not null`);
    else if (c.kind === 'bin') throw new AppError(`${c.name} guarda archivos: solo se puede filtrar por vacío o con datos.`);
    else if (f.op === 'has') w.push(`${show(c, x)} like ${like(v)}`);
    else if (f.op === 'starts') w.push(`${show(c, x)} like ${like(v, '')}`);
    else if (f.op === 'eq') w.push(c.kind === 'datetime' && /^\d{4}-\d\d-\d\d$/.test(v) ? `(${x} >= ${text(v)} and ${x} < ${text(v)} + interval 1 day)` : `${x} = ${val()}`);
    else if (f.op === 'ne') w.push(`not (${x} <=> ${val()})`);
    else if (f.op === 'gt') w.push(`${x} >= ${val()}`);
    else if (f.op === 'lt') w.push(c.kind === 'datetime' && /^\d{4}-\d\d-\d\d$/.test(v) ? `${x} < ${text(v)} + interval 1 day` : `${x} <= ${val()}`);
    else throw new AppError('Ese filtro no existe.');
  }
  return w.length ? ' where ' + w.join(' and ') : '';
}

async function rows(c, db, table, o = {}) {
  const k = await link(c), m = await meta(c, db, table), page = Math.max(0, Math.floor(+o.page || 0)), w = filter(m, o), from = `${tick(db)}.${tick(table)} t`;
  const by = o.sort && m.cols.some((x) => x.name === o.sort) ? [[o.sort, !!o.desc]] : [], auto = m.cols.find((x) => x.auto);
  // Sin orden elegido, lo más nuevo primero. La llave al final evita que una fila salte de página.
  for (const n of m.key) if (!by.some(([x]) => x === n)) by.push([n, by.length ? by[0][1] : !!auto]);
  const refs = m.cols.filter((x) => x.ref && x.ref.label);
  const get = [...m.key.map((n) => keyOf(colOf(m, n), 't.' + tick(n))), ...m.cols.map((x) => short(x, 't.' + tick(x.name))), ...refs.map((x) => `(select ${pack(`left(cast(r.${tick(x.ref.label)} as char), 80)`)} from ${tick(db)}.${tick(x.ref.table)} r where r.${tick(x.ref.col)} = t.${tick(x.name)} limit 1)`)];
  // La cuenta y las filas van a la vez: en tablas grandes ahorra la mitad de la espera.
  const [n, l] = await Promise.all([ask(k, `select 'N', count(*) from ${from}${w};`), ask(k, `select 'D', ${get.join(', ')} from ${from}${w}${by.length ? ' order by ' + by.map(([n, d]) => `t.${tick(n)}${d ? ' desc' : ''}`).join(', ') : ''} limit ${PAGE} offset ${page * PAGE};`)]);
  const K = m.key.length, C = m.cols.length;
  return {
    ...m, page, size: PAGE, total: +n[0][1], sort: by.length ? by[0] : null,
    rows: l.filter((r) => r[0] === 'D').map((r) => { const v = r.slice(1), at = m.cols.map((x, i) => { const s = read(v[K + i]); return s !== null && s.length > SHORT ? s.slice(0, SHORT) + '…' : s; }); return { key: K ? Object.fromEntries(m.key.map((n, i) => [n, read(v[i])])) : null, v: at, names: Object.fromEntries(refs.map((x, i) => [x.name, read(v[K + C + i])])) }; }),
  };
}

async function row(c, db, table, key) {
  const k = await link(c), m = await meta(c, db, table), refs = m.cols.filter((x) => x.ref && x.ref.label);
  if (!m.key.length) throw new AppError('Esta tabla no tiene una llave, así que sus filas no se pueden abrir.');
  const [r] = await ask(k, `select ${[...m.cols.map((x) => whole(x, 't.' + tick(x.name))), ...refs.map((x) => `(select ${pack(`left(cast(r.${tick(x.ref.label)} as char), 80)`)} from ${tick(db)}.${tick(x.ref.table)} r where r.${tick(x.ref.col)} = t.${tick(x.name)} limit 1)`)].join(', ')} from ${tick(db)}.${tick(table)} t where ${same(m, key)} limit 1;`);
  if (!r) throw new AppError('Esa fila ya no existe. Alguien la borró o cambió su llave.', '', 'gone');
  return { ...m, v: Object.fromEntries(m.cols.map((x, i) => [x.name, r[i] === '!' ? null : read(r[i])])), long: m.cols.filter((x, i) => r[i] === '!').map((x) => x.name), names: Object.fromEntries(refs.map((x, i) => [x.name, read(r[m.cols.length + i])])) };
}

// Opciones para elegir una relación por su nombre.
async function choices(c, db, table, col, q) {
  const k = await link(c), m = await meta(c, db, table), r = colOf(m, col).ref; if (!r) return [];
  const id = tick(r.col), lab = r.label && tick(r.label), s = String(q || '').trim();
  const l = await ask(k, `select 'D', ${pack(`cast(${id} as char)`)}, ${lab ? pack(`left(cast(${lab} as char), 80)`) : "'-'"} from ${tick(db)}.${tick(r.table)}${s ? ` where cast(${id} as char) like ${like(s, '')}${lab ? ` or ${lab} like ${like(s)}` : ''}` : ''} order by ${s ? `cast(${id} as char) = ${text(s)} desc, ` : ''}${lab || id} limit 40;`);
  return l.map(([, a, b]) => [read(a), read(b)]);
}

// ---------- escribir ----------
function value(c, v) {
  if (v === null || v === undefined) { if (!c.nullable && !c.auto) throw new AppError(`${c.name} no puede quedar vacío.`); return 'null'; }
  v = String(v);
  if (c.kind === 'num' || c.kind === 'bool') return number(c, v);
  if (c.kind === 'date' && !/^\d{4}-\d\d-\d\d$/.test(v)) throw new AppError(`${c.name} debe ser una fecha.`);
  if (c.kind === 'datetime') { v = v.replace('T', ' '); if (!/^\d{4}-\d\d-\d\d( \d\d:\d\d(:\d\d(\.\d+)?)?)?$/.test(v)) throw new AppError(`${c.name} debe ser una fecha con hora.`); }
  if (c.kind === 'json') try { JSON.parse(v); } catch { throw new AppError(`${c.name} no es un JSON válido.`); }
  if (c.kind === 'enum' && !c.opts.includes(v)) throw new AppError(`"${v}" no es una opción de ${c.name}.`);
  return text(v);
}
// Crea la fila o guarda solo lo que cambió. `old` es lo que se veía al abrirla: si otro programa la cambió mientras tanto, no la pisa.
async function save(c, db, table, { key, set, old }) {
  const k = await link(c), m = await meta(c, db, table), to = `${tick(db)}.${tick(table)}`;
  if (m.view) throw new AppError('Es una vista: sus datos se cambian en las tablas de donde salen.');
  const l = Object.entries(set || {}).map(([n, v]) => { const x = colOf(m, n); if (x.made || x.kind === 'bin') throw new AppError(`${n} no se puede editar desde aquí.`); return [x, value(x, v)]; });
  if (!key) {
    const r = await ask(k, `${MODE}insert into ${to} (${l.map(([x]) => tick(x.name)).join(', ')}) values (${l.map(([, v]) => v).join(', ')});\nselect 'I', last_insert_id();`);
    const auto = m.cols.find((x) => x.auto), id = r.find((x) => x[0] === 'I')[1];
    return { key: m.key.length ? Object.fromEntries(m.key.map((n) => [n, auto && auto.name === n && !(set[n] > 0) ? id : set[n] ?? null])) : null };
  }
  if (!m.key.length) throw new AppError('Esta tabla no tiene una llave, así que no sé qué fila cambiar. Edítala en phpMyAdmin.');
  if (!l.length) return { key };
  const at = same(m, key), still = l.filter(([x]) => old && x.name in old).map(([x]) => `${whole(x, tick(x.name))} = ${old[x.name] === null ? "'-'" : `'=${Buffer.from(String(old[x.name]), 'utf8').toString('hex').toUpperCase()}'`}`);
  const r = await ask(k, `${MODE}start transaction;\nselect 'A', count(*), coalesce(sum(${still.join(' and ') || '1'}), 0) from ${to} where ${at} for update;\nupdate ${to} set ${l.map(([x, v]) => `${tick(x.name)} = ${v}`).join(', ')} where ${[at, ...still].join(' and ')} limit 1;\ncommit;`);
  const [, there, equal] = r.find((x) => x[0] === 'A');
  if (!+there) throw new AppError('Esa fila ya no existe. Alguien la borró mientras la editabas.', '', 'gone');
  if (!+equal) throw new AppError('Otro programa cambió esta fila mientras la editabas. No guardé nada: ábrela otra vez para ver lo nuevo.', '', 'changed');
  return { key: Object.fromEntries(m.key.map((n) => [n, n in set ? set[n] : key[n]])) };
}

// Qué más se borra o se vacía al borrar esas filas.
async function impact(c, db, table, keys) {
  const k = await link(c), m = await meta(c, db, table); check(m, keys); if (!m.back.length) return [];
  const w = keys.map((x) => `(${same(m, x)})`).join(' or ');
  const l = await ask(k, m.back.map((b, i) => `select ${i}, count(*) from ${tick(db)}.${tick(b.table)} where ${tick(b.col)} in (select * from (select ${tick(b.ref)} from ${tick(db)}.${tick(table)} where ${w}) z);`).join('\n'));
  return l.map(([i, n]) => ({ table: m.back[+i].table, rule: m.back[+i].rule, n: +n })).filter((x) => x.n);
}
function check(m, keys) {
  if (m.view) throw new AppError('Es una vista: sus datos se borran en las tablas de donde salen.');
  if (!m.key.length) throw new AppError('Esta tabla no tiene una llave, así que no sé qué filas borrar. Hazlo en phpMyAdmin.');
  if (!Array.isArray(keys) || !keys.length || keys.length > 200) throw new AppError('Elige entre 1 y 200 filas.');
}
async function remove(c, db, table, keys) {
  const k = await link(c), m = await meta(c, db, table); check(m, keys);
  const r = await ask(k, `${MODE}start transaction;\n${keys.map((x) => `delete from ${tick(db)}.${tick(table)} where ${same(m, x)} limit 1;\nselect 'D', row_count();`).join('\n')}\ncommit;`);
  return r.reduce((a, x) => a + (x[0] === 'D' ? +x[1] : 0), 0);
}
module.exports = { sql: { tick, text, pack, read, ask, same, colOf, show, number, filter, MODE }, tables, meta, rows, row, choices, save, impact, remove, explain, link, own, PAGE };
