const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const DB = require('../lib/db');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'muelle-db-'));
const through = async (t, text, cut) => { const out = []; t.on('data', (d) => out.push(d)); const b = Buffer.from(text); for (let i = 0; i < b.length; i += cut) t.write(b.subarray(i, i + cut)); t.end(); await new Promise((ok) => t.on('end', ok)); return Buffer.concat(out).toString(); };

test('base: lee la conexión del .env', () => {
  const d = tmp(), put = (t) => fs.writeFileSync(path.join(d, '.env'), t);
  assert.equal(DB.envOf(d), null);
  put('DB_CONNECTION=mysql\r\nDB_HOST=localhost\r\n#DB_DATABASE=vieja\r\nDB_DATABASE="mi base"\r\nDB_USERNAME=root\r\nDB_PASSWORD=\'a#b\'\r\n');
  assert.deepEqual(DB.envOf(d), { host: 'localhost', port: 3306, user: 'root', pass: 'a#b', name: 'mi base', local: true });
  put('DB_CONNECTION=mysql\nDB_HOST=srv.example.com\nDB_DATABASE=x\n'); assert.equal(DB.envOf(d).local, false);
  put('DB_CONNECTION=sqlite\nDB_DATABASE=x\n'); assert.equal(DB.envOf(d), null);
});
test('base: encuentra los .sql sin entrar a vendor', () => {
  const d = tmp(); for (const f of ['a.sql', 'db/b.sql.gz', 'vendor/c.sql', 'node_modules/x/d.sql', 'e.txt']) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), 'x'); }
  assert.deepEqual(DB.files(d).map((x) => x.file).sort(), ['a.sql', 'db/b.sql.gz']);
});
test('base: nombres válidos', () => { for (const x of ['tienda', 'a-b_1']) assert.equal(DB.checkName(x), x); for (const x of ['', 'a b', 'a`b', 'mysql', 'x'.repeat(65), 'a;b']) assert.throws(() => DB.checkName(x)); });
test('base: nunca crea fuera de esta PC', async () => { await assert.rejects(DB.create({ host: 'srv.example.com' }, { name: 'x' }), /solo crea bases de datos en esta PC/); });
test('base: adapta el archivo sin tocar los datos', async () => {
  const data = "INSERT INTO `a` VALUES ('USE otra;','COLLATE=utf8mb4_uca1400_ai_ci','DEFINER=`x`@`y`','ñ');\n";
  const sql = '\ufeff/*!999999\\- enable the sandbox mode */ \n/*!40000 DROP DATABASE IF EXISTS `prod`*/;\nCREATE DATABASE /*!32312 IF NOT EXISTS*/ `prod`;\nUSE `prod`;\nCREATE TABLE `a` (`b` text) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci;\n' + data + '/*!50013 DEFINER=`u1`@`localhost` SQL SECURITY DEFINER */\nCREATE TABLE c (d int) COLLATE=utf8mb4_unicode_ci;\n-- fin';
  for (const cut of [7, 100000]) {
    const o = await through(DB.adapt({}, new Set(['utf8mb4_unicode_ci'])), sql, cut);
    assert.ok(!/prod|999999|u1/.test(o), o); assert.ok(o.includes(data)); assert.ok(o.includes('CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;\n')); assert.ok(o.includes('DEFINER=CURRENT_USER SQL SECURITY DEFINER')); assert.ok(o.endsWith('-- fin'));
  }
});
test('phpMyAdmin: distingue si funciona de si solo responde', async () => {
  let body = '<title>phpMyAdmin</title><h1>phpMyAdmin - <span>Error</span></h1> The <a>mysqli</a> extension is missing.';
  const s = http.createServer((q, r) => r.end(body)).listen(0, '127.0.0.1'); await new Promise((ok) => s.on('listening', ok)); const u = `http://127.0.0.1:${s.address().port}/pma`;
  assert.match((await DB.pma(u)).why, /mysqli/); body = '<title>localhost / 127.0.0.1 | phpMyAdmin 5.2</title>'; assert.deepEqual(await DB.pma(u), { ok: true, url: u + '/' }); s.close();
  assert.equal((await DB.pma(u)).ok, false);
});
