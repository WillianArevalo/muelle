'use strict';
// Bases de datos MySQL/MariaDB: archivos .sql de cada proyecto, descargarlas y crearlas en esta PC.
// Muelle solo escribe en el MySQL de esta computadora; de los servidores únicamente lee.
const fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib');
const { spawn } = require('child_process');
const { Transform } = require('stream');
const { pipeline } = require('stream/promises');
const { run, kill } = require('./run');
const { AppError } = require('./git');

const LOCAL = /^(localhost|127\.0\.0\.1|::1|)$/i;
const NAME = /^[A-Za-z0-9_$][A-Za-z0-9_$-]{0,63}$/, WORD = /^[A-Za-z0-9_]{1,64}$/;
const SYSTEM = /^(mysql|information_schema|performance_schema|sys|phpmyadmin)$/i;
const SQL = /\.sql(\.gz|\.zip)?$/i;
const tick = (n) => '`' + n.replace(/`/g, '``') + '`';
const str = (s) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "''")}'`;
const stamp = () => new Date().toLocaleString('sv').replace(/[: ]/g, '-').slice(0, 19);
const checkName = (n) => { n = String(n || '').trim(); if (!NAME.test(n)) throw new AppError('El nombre solo puede llevar letras, números, guiones y guion bajo, hasta 64.'); if (SYSTEM.test(n)) throw new AppError('Ese nombre lo usa MySQL para su propio funcionamiento. Elige otro.'); return n; };

// ---------- el proyecto ----------
function envOf(dir) {
  let t; try { t = fs.readFileSync(path.join(dir, '.env'), 'utf8'); } catch { return null; }
  const v = (k) => { const m = [...t.matchAll(new RegExp(`^[ \\t]*${k}[ \\t]*=[ \\t]*([^\\r\\n]*)`, 'gm'))].pop(); return m ? m[1].trim().replace(/^(["'])(.*)\1.*$/, '$2').replace(/\s+#.*$/, '') : ''; };
  if (!/^(mysql|mariadb)$/i.test(v('DB_CONNECTION')) || !v('DB_DATABASE')) return null;
  return { host: v('DB_HOST') || '127.0.0.1', port: +v('DB_PORT') || 3306, user: v('DB_USERNAME'), pass: v('DB_PASSWORD'), name: v('DB_DATABASE'), local: LOCAL.test(v('DB_HOST')) };
}
const SKIP = new Set(['node_modules', 'vendor', '.git', 'build', '.dart_tool', 'venv', '.venv', '__pycache__']);
function files(dir, cap = 40000) {
  const out = []; let seen = 0;
  const walk = (d, depth) => {
    let l; try { l = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of l) {
      if (++seen > cap || out.length >= 200) return;
      const f = path.join(d, e.name);
      if (e.isDirectory()) { if (depth < 6 && !SKIP.has(e.name)) walk(f, depth + 1); }
      else if (e.isFile() && SQL.test(e.name)) { try { const s = fs.statSync(f); out.push({ file: path.relative(dir, f).replace(/\\/g, '/'), size: s.size, at: s.mtimeMs }); } catch {} }
    }
  };
  walk(dir, 0);
  return out.sort((a, b) => b.at - a.at).slice(0, 60);
}

// ---------- programas de MySQL ----------
function bins() {
  if (process.env.MUELLE_MYSQL) return [process.env.MUELLE_MYSQL];
  const ls = (d) => { try { return fs.readdirSync(d).map((x) => path.join(d, x)); } catch { return []; } }, pf = process.env.ProgramFiles || 'C:/Program Files';
  return [...ls('C:/laragon/bin/mysql').map((d) => path.join(d, 'bin')), 'C:/xampp/mysql/bin', ...ls(path.join(pf, 'MySQL')).map((d) => path.join(d, 'bin')), ...ls(pf).filter((d) => /MariaDB/i.test(d)).map((d) => path.join(d, 'bin')), ...ls('C:/wamp64/bin/mysql').map((d) => path.join(d, 'bin')), ...ls('C:/wamp64/bin/mariadb').map((d) => path.join(d, 'bin')), ...String(process.env.PATH || process.env.Path || '').split(';')]
    .filter((d, i, a) => d && a.indexOf(d) === i && fs.existsSync(path.join(d, 'mysql.exe')));
}
const args = (c) => ['--no-defaults', '-h', c.host || '127.0.0.1', '-P', String(c.port || 3306), '-u', c.user || 'root', '--protocol=TCP', '--default-character-set=utf8mb4'];
const pass = (c) => ({ MYSQL_PWD: c.pass || '' });
function why(text) {
  const t = String(text || '');
  if (/Access denied/i.test(t)) return ['MySQL no aceptó ese usuario o contraseña.', 'login'];
  if (/Can't connect|\(10061\)|\(2002\)|\(2003\)|Unknown MySQL server host/i.test(t)) return ['MySQL no responde. Enciéndelo en XAMPP o Laragon y vuelve a intentarlo.', 'off'];
  if (/max_allowed_packet|gone away|Lost connection/i.test(t)) return ['MySQL cortó la conexión: el archivo trae un dato más grande de lo que acepta.'];
  if (/Unknown collation|Unknown character set/i.test(t)) return ['Tu MySQL es más antiguo que el del servidor y no conoce el cotejamiento del archivo.'];
  if (/You have an error in your SQL syntax/i.test(t)) return ['El archivo tiene una instrucción que tu MySQL no entiende.'];
  const m = t.match(/ERROR [^\n]*/); return [m ? `MySQL respondió: ${m[0].slice(0, 220)}` : 'MySQL no pudo terminar.'];
}
const fail = (r) => { const [m, k] = r.missing ? ['No encontré MySQL en esta PC. Instala XAMPP o Laragon.', 'missing'] : why(r.err); return new AppError(m, r.err, k); };

// Entra al servidor y elige sus propios programas, para que el respaldo salga con la misma versión.
async function link(c) {
  const all = bins(); if (!all.length) throw fail({ missing: true });
  let last;
  for (const b of all) {
    const r = await run(path.join(b, 'mysql.exe'), [...args(c), '--connect-timeout=6', '-N', '-B', '-e', 'select version(), @@basedir'], { env: pass(c), timeout: 12000 });
    if (r.code !== 0) { last = r; if (/Access denied|Can't connect/i.test(r.err)) break; continue; }
    const [version, base] = r.out.trim().split('\t'), own = path.join(base || '', 'bin'), bin = !process.env.MUELLE_MYSQL && LOCAL.test(c.host || '') && fs.existsSync(path.join(own, 'mysql.exe')) ? own : b;
    return { ...c, bin, version, maria: /maria/i.test(version) };
  }
  throw fail(last);
}
async function ask(k, sql, { timeout = 60000, max } = {}) {
  const r = await run(path.join(k.bin, 'mysql.exe'), [...args(k), '-N', '-B'], { env: pass(k), input: sql, timeout, ...(max && { max }) });
  if (r.code !== 0) throw fail(r);
  return r.out.split(/\r?\n/).filter(Boolean).map((l) => l.split('\t'));
}
async function list(c) {
  const k = await link(c);
  const l = await ask(k, 'select s.schema_name, count(t.table_name), coalesce(sum(t.data_length + t.index_length), 0) from information_schema.schemata s left join information_schema.tables t on t.table_schema = s.schema_name group by s.schema_name order by s.schema_name;');
  const col = await ask(k, "select character_set_name, collation_name from information_schema.collations where character_set_name in ('utf8mb4', 'utf8mb3', 'utf8', 'latin1') order by collation_name;");
  return { version: k.version.split('-')[0], maria: k.maria, list: l.filter(([n]) => !SYSTEM.test(n)).map(([name, tables, size]) => ({ name, tables: +tables, size: +size })), collations: col.map(([set, name]) => ({ set, name })) };
}

// ---------- descargar ----------
// `only` = { table, part }: una sola tabla, con todo, solo su estructura o solo sus datos.
function dumpArgs(k, name, only) { return [...args(k), '--single-transaction', '--quick', ...(only ? [] : ['--routines']), ...(only && only.part === 'data' ? ['--no-create-info', '--skip-triggers', '--complete-insert'] : ['--triggers']), ...(only && only.part === 'make' ? ['--no-data'] : []), ...(k.maria ? [] : ['--no-tablespaces', '--set-gtid-purged=OFF']), '--', name, ...(only ? [only.table] : [])]; }
const whole = (f) => { const s = fs.statSync(f).size, fd = fs.openSync(f, 'r'), b = Buffer.alloc(Math.min(400, s)); fs.readSync(fd, b, 0, b.length, s - b.length); fs.closeSync(fd); return /-- Dump completed/.test(b.toString('latin1')); };
// Corre un programa y manda su salida a un archivo. Solo aparece con su nombre final si quedó completo.
async function toFile(p, dest, { unzip, input, onSize, onSpawn }) {
  const part = dest + '.parcial'; let err = '', n = 0;
  onSpawn && onSpawn(p); p.stdin.on('error', () => {}); p.stdin.end(input || '');
  p.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
  const end = new Promise((ok) => { p.on('error', (e) => { err += e.message; ok(-1); }); p.on('close', ok); });
  const count = new Transform({ transform(d, _, cb) { n += d.length; onSize && onSize(n); cb(null, d); } });
  let bad = null;
  try { await pipeline(...[p.stdout, unzip && zlib.createGunzip(), count, fs.createWriteStream(part)].filter(Boolean)); } catch (e) { bad = e; }
  const code = await end;
  if (code !== 0 || bad || !n || !whole(part)) { fs.rmSync(part, { force: true }); return { code: code || 1, err: err || (bad ? bad.message : 'La copia llegó incompleta.') }; }
  fs.renameSync(part, dest);
  return { code: 0, size: n, file: dest };
}
async function dump(c, name, dest, opt = {}) {
  const k = c.bin ? c : await link(c);
  const r = await toFile(spawn(path.join(k.bin, 'mysqldump.exe'), dumpArgs(k, name, opt.only), { windowsHide: true, env: { ...process.env, ...pass(k) } }), dest, opt);
  if (r.code !== 0) throw fail(r);
  return r;
}
// Lo que corre en el servidor: lee su .env ahí mismo y manda la copia comprimida. No deja archivos ni cambia nada.
const REMOTE = `v() { grep -E "^$1=" .env | tail -1 | cut -d= -f2- | tr -d '\\r' | sed -e 's/^"\\(.*\\)"$/\\1/' -e "s/^'\\(.*\\)'$/\\1/"; }
[ -f .env ] || { echo "SIN_ENV" >&2; exit 96; }
case "$(v DB_CONNECTION)" in mysql|mariadb) ;; *) echo "SIN_MYSQL" >&2; exit 96;; esac
X="$(command -v mysqldump || command -v mariadb-dump || echo mysqldump)"; H="$(v DB_HOST)"; P="$(v DB_PORT)"
case "$H" in localhost) set -- -h localhost;; *) set -- -h "\${H:-127.0.0.1}" -P "\${P:-3306}";; esac
set -o pipefail
MYSQL_PWD="$(v DB_PASSWORD)" "$X" --single-transaction --quick --no-tablespaces --triggers "$@" -u "$(v DB_USERNAME)" "$(v DB_DATABASE)" | gzip -c
exit $?`;

// ---------- importar ----------
// Adapta el archivo línea por línea sin tocar los datos: quita lo que lo mandaría a otra base y lo que este MySQL no conoce.
function adapt(k, known) {
  let rest = Buffer.alloc(0), first = true;
  const skip = /^\s*(?:\/\*!\d+\s*)?(?:USE\s+[`"]?[^;`"]+[`"]?|(?:CREATE|DROP)\s+(?:DATABASE|SCHEMA)\b[^;]*)\s*(?:\*\/)?\s*;\s*$/i;
  const line = (b) => {
    if (first) { first = false; if (b.length > 2 && b[0] === 0xef && b[1] === 0xbb) b = b.subarray(3); }
    if (b.length > 4000) return b;
    const t = b.toString('latin1');
    if (/^\s*\/\*M?!999999/.test(t) || skip.test(t)) return Buffer.from('\n');
    if (/^\s*(INSERT|REPLACE|\()/i.test(t) || !/COLLAT|DEFINER/i.test(t)) return b;
    // Sin el dueño original, las vistas y disparadores quedan a nombre de quien importa.
    let o = t.replace(/DEFINER\s*=\s*(?:`[^`]*`|'[^']*'|\w+)@(?:`[^`]*`|'[^']*'|[\w.%-]+)/gi, 'DEFINER=CURRENT_USER');
    o = o.replace(/(COLLATE\s*=?\s*|COLLATION_CONNECTION\s*=\s*)(['`]?)(\w+)\2/gi, (m, a, q, c) => (known.has(c.toLowerCase()) ? m : /^utf8mb4|^uca1400/i.test(c) ? `${a}${q}utf8mb4_unicode_ci${q}` : /^utf8mb3|^utf8/i.test(c) ? `${a}${q}utf8_unicode_ci${q}` : m));
    return o === t ? b : Buffer.from(o, 'latin1');
  };
  return new Transform({
    transform(d, _, cb) {
      let from = 0, i; const cat = [];
      while ((i = d.indexOf(10, from)) >= 0) { let b = d.subarray(from, i + 1); if (rest.length) { b = Buffer.concat([rest, b]); rest = Buffer.alloc(0); } cat.push(line(b)); from = i + 1; }
      if (from < d.length) rest = Buffer.concat([rest, d.subarray(from)]);
      cb(null, Buffer.concat(cat));
    },
    flush(cb) { cb(null, Buffer.concat([rest.length ? line(rest) : Buffer.alloc(0), Buffer.from(k.commit ? '\nCOMMIT;\n' : '')])); },
  });
}
function source(file) {
  if (/\.zip$/i.test(file)) { const p = spawn(path.join(process.env.SystemRoot || 'C:/Windows', 'System32', 'tar.exe'), ['-xOf', file, '*.sql'], { windowsHide: true }); return { streams: [p.stdout], total: 0, end: new Promise((ok) => { p.on('error', () => ok(1)); p.on('close', ok); }) }; }
  const count = fs.createReadStream(file, { highWaterMark: 1 << 20 });
  return { streams: /\.gz$/i.test(file) ? [count, zlib.createGunzip()] : [count], total: fs.statSync(file).size, count };
}
async function load(k, name, file, { onPart, onSpawn } = {}) {
  const known = new Set((await ask(k, 'select collation_name from information_schema.collations where collation_name is not null;')).map(([c]) => c.toLowerCase()));
  // El límite por instrucción de XAMPP (1 MB) corta archivos normales: se sube mientras se importa y luego se deja como estaba.
  let was = 0;
  try { was = +(await ask(k, 'select @@global.max_allowed_packet;'))[0][0]; if (was < 268435456) await ask(k, 'set global max_allowed_packet = 268435456;'); else was = 0; } catch { was = 0; }
  try {
    const p = spawn(path.join(k.bin, 'mysql.exe'), [...args(k), '--max-allowed-packet=268435456', '--init-command=SET SESSION FOREIGN_KEY_CHECKS=0, UNIQUE_CHECKS=0, AUTOCOMMIT=0', name], { windowsHide: true, env: { ...process.env, ...pass(k) } });
    onSpawn && onSpawn(p);
    let err = ''; p.stderr.on('data', (d) => { err = (err + d).slice(-4000); }); p.stdout.resume();
    const end = new Promise((ok) => { p.on('error', (e) => { err += e.message; ok(-1); }); p.on('close', ok); });
    const s = source(file); let bad = null;
    if (s.count && onPart) { let n = 0; s.count.on('data', (d) => { n += d.length; onPart(n / s.total); }); }
    try { await pipeline(...s.streams, adapt({ commit: true }, known), p.stdin); } catch (e) { bad = e; }
    if (s.end && (await s.end) !== 0) { kill(p); throw new AppError('No encontré un archivo .sql dentro de ese .zip.'); }
    const code = await end;
    if (code !== 0) throw fail({ err });
    if (bad) throw new AppError(/gzip|zlib|header|end of file/i.test(bad.message) ? 'El archivo comprimido está dañado o incompleto.' : 'No pude leer el archivo completo.', bad.message);
  } finally { if (was) await ask(k, `set global max_allowed_packet = ${was};`).catch(() => {}); }
}

// Crea la base y, si hay archivo, lo importa. Si ya existe, avisa; con `replace` primero guarda una copia de la que había.
async function create(c, o, { keep, onStep, onPart, onSpawn, stopped } = {}) {
  if (!LOCAL.test(c.host || '')) throw new AppError('Muelle solo crea bases de datos en esta PC, para no tocar las de un servidor.');
  const name = checkName(o.name), set = o.charset || 'utf8mb4', col = o.collation || (set === 'utf8mb4' ? 'utf8mb4_unicode_ci' : ''), u = o.user && String(o.user).trim();
  if (!WORD.test(set) || (col && !WORD.test(col))) throw new AppError('Ese cotejamiento no es válido.');
  if (u && !/^[\w.-]{1,32}$/.test(u)) throw new AppError('El usuario solo puede llevar letras, números, puntos y guiones, hasta 32.');
  if (u && /^(root|mysql\.\w+|mariadb\.sys|pma)$/i.test(u)) throw new AppError('Ese usuario ya lo usa MySQL. Escribe otro o deja el campo vacío.');
  if (o.file && (!SQL.test(o.file) || !fs.existsSync(o.file))) throw new AppError('No encuentro ese archivo SQL.');
  const k = await link(c), [row] = await ask(k, `select count(*), (select count(*) from information_schema.tables where table_schema = ${str(name)}) from information_schema.schemata where schema_name = ${str(name)};`);
  const exists = +row[0] > 0, tables = +row[1]; let copy = '', hidden = null;
  if (exists && !o.replace) return { exists: true, tables };
  if (u) { const has = await ask(k, `select count(*) from mysql.user where user = ${str(u)} and host = 'localhost';`); if (+has[0][0] && o.pass) throw new AppError(`El usuario ${u} ya existe. Deja la contraseña vacía para usarlo como está, o escribe otro nombre.`); }
  if (exists && tables) { onStep && onStep('Guardando una copia de la que tenías'); fs.mkdirSync(keep, { recursive: true }); copy = path.join(keep, `${name}-antes-${stamp()}.sql`); await dump(k, name, copy, { onSpawn }); }
  if (stopped && stopped()) throw new AppError('Cancelado. No cambió nada.');
  onStep && onStep('Creando la base de datos');
  const made = `create database ${tick(name)} character set ${set}${col ? ` collate ${col}` : ''};`;
  await ask(k, (exists ? `drop database ${tick(name)};` : '') + made);
  try {
    if (u) await ask(k, ['localhost', '127.0.0.1'].map((h) => `create user if not exists ${str(u)}@'${h}' identified by ${str(o.pass || '')}; grant all privileges on ${tick(name.replace(/([_%])/g, '\\$1'))}.* to ${str(u)}@'${h}';`).join('\n'));
    if (o.file) { onStep && onStep('Importando el archivo'); await load(k, name, o.file, { onPart, onSpawn }); }
    if (stopped && stopped()) throw new AppError('Cancelado.');
    if (o.file && o.hide) { onStep && onStep('Ocultando datos personales'); hidden = await require('./ocultar').hide(k, name, ask); }
    if (stopped && stopped()) throw new AppError('Cancelado.');
  } catch (e) {
    const cut = stopped && stopped();
    // Una importación a medias no sirve: se quita y, si había otra antes, se devuelve.
    await ask(k, `drop database if exists ${tick(name)};`).catch(() => {});
    let back = exists;
    if (exists) try { await ask(k, made); if (copy) await load(k, name, copy); } catch { back = false; }
    throw new AppError(`${cut ? 'Cancelado.' : e.message} ${!exists ? 'No quedó ninguna base a medias.' : back ? `La base ${name} quedó como estaba.` : `No pude devolver la que tenías; su copia está en ${copy}.`}`, e.detail, e.kind);
  }
  const [n] = await ask(k, `select count(*), coalesce(sum(data_length + index_length), 0) from information_schema.tables where table_schema = ${str(name)};`);
  return { name, tables: +n[0], size: +n[1], copy, hidden };
}
// ---------- phpMyAdmin ----------
function get(url) {
  return new Promise((ok) => {
    const r = require(url.startsWith('https') ? 'https' : 'http').get(url, { timeout: 5000 }, (s) => {
      if (s.statusCode >= 300 && s.statusCode < 400 && s.headers.location && !get.deep) { get.deep = true; s.resume(); return get(new URL(s.headers.location, url).href).then((x) => { get.deep = false; ok(x); }); }
      let t = ''; s.setEncoding('utf8'); s.on('data', (d) => { if (t.length < 3e5) t += d; }); s.on('end', () => ok({ code: s.statusCode, text: t }));
    });
    r.on('timeout', () => r.destroy()); r.on('error', () => ok(null));
  });
}
// Sin dirección propia prueba las de siempre. Que la página responda no basta: puede mostrar un error de PHP.
async function pma(own) {
  const urls = own ? [own] : ['http://localhost/phpmyadmin/', 'http://127.0.0.1/phpmyadmin/', 'http://phpmyadmin.test/']; let seen = '';
  for (let u of urls) {
    if (!u.endsWith('/') && !/\.php/.test(u)) u += '/';
    get.deep = false; const r = await get(u); if (!r || !/phpMyAdmin/i.test(r.text)) continue;
    const m = r.text.match(/The\s*(?:<[^>]+>\s*)*(\w+)\s*(?:<[^>]+>\s*)*extension is missing/i);
    if (m) { seen = `phpMyAdmin responde, pero a su PHP le falta la extensión ${m[1]}. Actívala en php.ini y reinicia Apache.`; continue; }
    if (/<title>\s*phpMyAdmin\s*<\/title>[\s\S]*<h1>[^<]*Error/i.test(r.text)) { seen = 'phpMyAdmin responde, pero muestra un error. Ábrelo en el navegador para verlo.'; continue; }
    return { ok: true, url: u.replace(/index\.php.*$/, '') };
  }
  return { ok: false, why: seen || (own ? 'La dirección de phpMyAdmin no responde.' : 'No encontré phpMyAdmin en esta PC. Enciende Apache o escribe su dirección.') };
}
module.exports = { args, pass, pma, LOCAL, SQL, REMOTE, envOf, files, bins, list, dump, create, link, ask, toFile, adapt, checkName, stamp };
