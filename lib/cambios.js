'use strict';
// Copia de las filas antes de cambiarlas o borrarlas, para poder recuperarlas. Se guarda en esta PC, un archivo por operación.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const T = require('./tables'), { AppError } = require('./git');
const { tick, text, pack, read, ask, same, colOf, show, MODE } = T.sql;

const MAX_ROWS = 2000, MAX_BYTES = 8e6, KEEP = 60, DAYS = 30, CHUNK = 100;
const at = (db, t) => `${tick(db)}.${tick(t)}`;
// El valor completo, sin perder decimales ni bytes.
const raw = (c, q) => (c.kind === 'bin' ? pack(q) : c.type === 'float' ? pack(`cast((${q} + 0e0) as char)`) : pack(show(c, q)));
const lit = (c, s) => (s === '-' || s === 'NULL' ? 'null' : c.kind === 'bin' ? (s.length > 1 ? `x'${s.slice(1)}'` : "''") : c.kind === 'num' || c.kind === 'bool' ? T.sql.number(c, read(s)) : text(read(s)));
const real = (m) => m.cols.filter((c) => !c.made);
const parts = (l, n = CHUNK) => { const o = []; for (let i = 0; i < l.length; i += n) o.push(l.slice(i, i + n)); return o; };
const big = () => new AppError('Son demasiados datos para guardar una copia, así que no se podría deshacer.', '', 'noundo');

// Todo lo que se va al borrar esas filas: ellas, las que dependen de ellas y las relaciones que quedan vacías.
async function snapshot(c, db, table, keys) {
  const k = await T.link(c), metas = new Map(), sets = new Map(), nulls = []; let rows = 0, bytes = 0, lost = false;
  const meta = async (t) => { if (!metas.has(t)) metas.set(t, await T.meta(c, db, t)); return metas.get(t); };
  const queue = [{ t: table, w: keys.map((x) => x) }];
  for (let step = queue.shift(); step; step = queue.shift()) {
    const m = await meta(step.t), cols = real(m), had = sets.get(m.table) || { cols: cols.map((x) => x.name), rows: new Map() }, fresh = [];
    for (const l of parts(step.w)) {
      const w = l.map((x) => (typeof x === 'string' ? x : `(${same(m, x)})`)).join(' or '), [[n, size]] = await ask(k, `select count(*), coalesce(sum(${cols.map((x) => `coalesce(length(${tick(x.name)}), 0)`).join(' + ')}), 0) from ${at(db, m.table)} where ${w};`);
      if (rows + +n > MAX_ROWS || (bytes += +size) > MAX_BYTES) throw big();
      for (const r of await ask(k, `select ${cols.map((x) => raw(x, tick(x.name))).join(', ')} from ${at(db, m.table)} where ${w};`, { max: 1e8 })) { const id = m.key.length ? m.key.map((n) => r[cols.findIndex((x) => x.name === n)]).join('|') : `${had.rows.size}·${r.join('|')}`; if (!had.rows.has(id)) { had.rows.set(id, r); fresh.push(r); rows++; } }
    }
    sets.set(m.table, had); if (!fresh.length) continue;
    for (const b of m.back) {
      const i = cols.findIndex((x) => x.name === b.ref), ch = await meta(b.table), col = colOf(ch, b.col), vals = [...new Set(fresh.map((r) => r[i]))].filter((v) => v && v !== '-'); if (!vals.length || i < 0) continue;
      if (/CASCADE/i.test(b.rule)) queue.push({ t: b.table, w: parts(vals).map((l) => `${tick(b.col)} in (${l.map((v) => lit(cols[i], v)).join(', ')})`) });
      else if (/SET/i.test(b.rule)) {
        if (!ch.key.length) { lost = true; continue; }
        for (const l of parts(vals)) for (const r of await ask(k, `select ${[...ch.key.map((n) => raw(colOf(ch, n), tick(n))), raw(col, tick(b.col))].join(', ')} from ${at(db, ch.table)} where ${tick(b.col)} in (${l.map((v) => lit(cols[i], v)).join(', ')}) limit ${MAX_ROWS + 1};`)) { nulls.push({ table: ch.table, key: r.slice(0, -1), col: b.col, v: r.at(-1) }); if (nulls.length > MAX_ROWS) throw big(); }
      }
    }
  }
  return { sets: [...sets].map(([t, s]) => ({ table: t, cols: s.cols, rows: [...s.rows.values()] })).filter((s) => s.rows.length), nulls, lost };
}

const file = (dir, id) => { if (!/^\d{13}-[0-9a-f]{6}$/.test(id)) throw new AppError('Ese cambio no es válido.'); return path.join(dir, id + '.json'); };
const same2 = (a, c, db) => a.db === db && a.host === (c.host || '') && +a.port === +(c.port || 3306);
function write(dir, c, db, x) {
  fs.mkdirSync(dir, { recursive: true }); const id = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  fs.writeFileSync(file(dir, id), JSON.stringify({ id, at: Date.now(), db, host: c.host || '', port: +(c.port || 3306), ...x }), { mode: 0o600 });
  for (const f of all(dir).slice(KEEP)) fs.rmSync(file(dir, f), { force: true }); return id;
}
function all(dir) { try { return fs.readdirSync(dir).filter((f) => /^\d{13}-[0-9a-f]{6}\.json$/.test(f)).map((f) => f.slice(0, -5)).filter((f) => { if (Date.now() - +f.slice(0, 13) < DAYS * 864e5) return true; fs.rmSync(path.join(dir, f + '.json'), { force: true }); return false; }).sort().reverse(); } catch { return []; } }
const get = (dir, id) => { try { return JSON.parse(fs.readFileSync(file(dir, id), 'utf8')); } catch (e) { if (e instanceof AppError) throw e; throw new AppError('La copia de ese cambio ya no está.', '', 'gone'); } };
function list(dir, c, db) { return all(dir).map((id) => { try { return get(dir, id); } catch { return null; } }).filter((x) => x && same2(x, c, db)).map(({ id, at, kind, table, n, more, what, lost }) => ({ id, at, kind, table, n, more, what, lost })); }

async function remove(dir, c, db, table, keys, { force } = {}) {
  let snap = null; try { snap = await snapshot(c, db, table, keys); } catch (e) { if (e.kind !== 'noundo' || !force) throw e; }
  const own = snap && snap.sets.find((s) => s.table === table), n = own ? own.rows.length : 0;
  const id = n ? write(dir, c, db, { kind: 'borrar', table, n, more: snap.sets.reduce((a, s) => a + s.rows.length, 0) - n, what: keys.length === 1 ? Object.values(keys[0]).join(', ').slice(0, 60) : '', lost: snap.lost, snap }) : '';
  try { return { n: await T.remove(c, db, table, keys), undo: id }; } catch (e) { if (id) fs.rmSync(file(dir, id), { force: true }); throw e; }
}
// Al editar solo hace falta recordar lo que cambió: el valor de antes y el que quedó.
async function save(dir, c, db, table, o) {
  if (!o.key || !Object.keys(o.set || {}).length) return T.save(c, db, table, o);
  const k = await T.link(c), m = await T.meta(c, db, table), cols = Object.keys(o.set).map((n) => colOf(m, n)), look = async (key) => (await ask(k, `select ${cols.map((x) => raw(x, tick(x.name))).join(', ')} from ${at(db, table)} where ${same(m, key)} limit 1;`, { max: 1e8 }))[0];
  const was = m.key.length ? await look(o.key) : null, r = await T.save(c, db, table, o), now = was && await look(r.key); if (!was || !now || JSON.stringify(was).length > MAX_BYTES * 2) return r;
  return { ...r, undo: write(dir, c, db, { kind: 'editar', table, n: 1, more: 0, what: Object.values(o.key).join(', ').slice(0, 60), key: r.key, cols: cols.map((x) => x.name), was, now }) };
}

async function undo(dir, c, db, id) {
  const x = get(dir, id), k = await T.link(c); if (!same2(x, c, db)) throw new AppError('Ese cambio es de otra base de datos.');
  if (x.kind === 'editar') {
    const m = await T.meta(c, db, x.table), cols = x.cols.map((n) => colOf(m, n)), w = same(m, x.key), eq = cols.map((y, i) => `${raw(y, tick(y.name))} = '${x.now[i]}'`).join(' and ');
    const r = await ask(k, `${MODE}start transaction;\nselect 'A', count(*), coalesce(sum(${eq}), 0) from ${at(db, x.table)} where ${w} for update;\nupdate ${at(db, x.table)} set ${cols.map((y, i) => `${tick(y.name)} = ${lit(y, x.was[i])}`).join(', ')} where ${w} and ${eq} limit 1;\ncommit;`, { max: 1e8 }), a = r.find((y) => y[0] === 'A');
    if (!+a[1]) throw new AppError('Esa fila ya no existe, así que no hay qué devolver.', '', 'gone'); if (!+a[2]) throw new AppError('Esa fila volvió a cambiar después. No la toqué, para no perder lo nuevo.', '', 'changed');
    fs.rmSync(file(dir, id), { force: true }); return { table: x.table, n: 1, more: 0, kind: x.kind };
  }
  // Las filas vuelven con sus mismos números. Antes se comprueba que siga existiendo todo aquello a lo que apuntaban.
  const metas = new Map(); for (const s of x.snap.sets) { let m; try { m = await T.meta(c, db, s.table); } catch (e) { if (e.kind === 'gone') throw new AppError(`La tabla ${s.table} ya no existe.`); throw e; } for (const n of s.cols) colOf(m, n); metas.set(s.table, m); }
  const inside = new Set(); for (const s of x.snap.sets) for (const r of s.rows) s.cols.forEach((n, i) => inside.add(`${s.table}|${n}|${r[i]}`));
  for (const s of x.snap.sets) for (const y of metas.get(s.table).cols) {
    const i = s.cols.indexOf(y.name); if (!y.ref || y.ref.guess || i < 0) continue;
    const need = [...new Set(s.rows.map((r) => r[i]))].filter((v) => v !== '-' && !inside.has(`${y.ref.table}|${y.ref.col}|${v}`));
    for (const l of parts(need)) { const [[n]] = await ask(k, `select count(distinct ${tick(y.ref.col)}) from ${at(db, y.ref.table)} where ${tick(y.ref.col)} in (${l.map((v) => lit(y, v)).join(', ')});`); if (+n < l.length) throw new AppError(`No puedo devolverlas: la fila de ${y.ref.table} de la que dependían ya no existe.`); }
  }
  const sql = [`${MODE}set session sql_mode = concat(@@sql_mode, ',NO_AUTO_VALUE_ON_ZERO');\nset session foreign_key_checks = 0;\nstart transaction;`];
  for (const s of x.snap.sets) { const m = metas.get(s.table), cols = s.cols.map((n) => colOf(m, n)); for (const l of parts(s.rows, 50)) sql.push(`insert into ${at(db, s.table)} (${cols.map((y) => tick(y.name)).join(', ')}) values ${l.map((r) => `(${r.map((v, i) => lit(cols[i], v)).join(', ')})`).join(',\n')};`); }
  for (const y of x.snap.nulls) { const m = metas.get(y.table) || await T.meta(c, db, y.table); metas.set(y.table, m); sql.push(`update ${at(db, y.table)} set ${tick(y.col)} = ${lit(colOf(m, y.col), y.v)} where ${m.key.map((n, i) => `${tick(n)} = ${lit(colOf(m, n), y.key[i])}`).join(' and ')} and ${tick(y.col)} is null;`); }
  sql.push('commit;');
  try { await ask(k, sql.join('\n')); } catch (e) { throw /1062/.test(e.detail || '') ? new AppError('No puedo devolverlas: ya hay otra fila con el mismo número o el mismo valor único.', e.detail) : e; }
  fs.rmSync(file(dir, id), { force: true }); return { table: x.table, n: x.n, more: x.more, kind: x.kind };
}
module.exports = { list, remove, save, undo, snapshot };
