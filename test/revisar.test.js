const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'muelle-rev-')), home = path.join(T, 'casa'), app = path.join(home, 'web/app');
Object.assign(process.env, { MUELLE_SSH: path.join(__dirname, 'ssh-falso.js'), MUELLE_NODE: process.execPath, FAKE_HOME: home, GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'user.name', GIT_CONFIG_VALUE_0: 'Ana', GIT_CONFIG_KEY_1: 'user.email', GIT_CONFIG_VALUE_1: 'a@example.com' });
const RV = require('../lib/revisar'), g = (c, ...x) => execFileSync('git', x, { cwd: c, stdio: 'pipe' }).toString().trim(), w = (d, f, t) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); };
const env = { host: 'h', path: 'web/app', branch: 'main', steps: [{ on: true, cmd: 'git pull origin {rama}' }, { on: true, cmd: 'composer install' }, { on: true, cmd: 'muelle:respaldo' }, { on: true, cmd: 'php artisan migrate --force' }] };
const ENV = 'APP_KEY=base64:secreta\nAPP_ENV=production\nAPP_DEBUG=false\nDB_CONNECTION=mysql\nDB_HOST=localhost\nDB_DATABASE=bd\nDB_USERNAME=yo\nDB_PASSWORD=clave-privada\n', get = (l, k) => l.find((x) => x.label === k) || {};
test.before(() => {
  const o = path.join(T, 'o.git'), d = path.join(T, 'd'); fs.mkdirSync(d); g(T, 'init', '-q', '--bare', '-b', 'main', o); g(d, 'init', '-q', '-b', 'main'); w(d, '.gitignore', '.env\nstorage\n'); w(d, 'artisan', ''); w(d, 'composer.json', '{}'); g(d, 'add', '-A'); g(d, 'commit', '-qm', 'uno'); g(d, 'push', '-q', o, 'main');
  fs.mkdirSync(path.dirname(app), { recursive: true }); g(T, 'clone', '-q', o, app); w(app, '.env', ENV);
  w(home, 'bin/php', '#!/bin/bash\ncase "$*" in -r*) echo -n "8.2.1 0";; *migrate:status*) echo "x Pending"; echo "y Pending";; *) [ -f "$HOME/pfail" ] && { echo "Class not found"; exit 1; }; echo "Laravel 11";; esac\n'); w(home, 'bin/composer', '#!/bin/bash\n'); w(home, 'bin/mysqldump', '#!/bin/bash\n');
  w(home, 'bin/mysql', '#!/bin/bash\ncat >/dev/null\necho "$MYSQL_PWD $*" > "$HOME/visto"\n[ -f "$HOME/mfail" ] && { echo "ERROR 1045 (28000): Access denied for user \'yo\'@\'localhost\' (using password: YES)" >&2; exit 1; }\necho 1\n');
});
test.after(() => fs.rmSync(T, { recursive: true, force: true }));

test('revisar: con todo en orden no encuentra problemas ni muestra claves', async () => {
  const l = await RV.check(env); assert.deepEqual(l.filter((x) => x.state !== 'ok'), [], JSON.stringify(l)); assert.match(get(l, 'Base de datos').text, /2 migraciones pendientes/); assert.match(get(l, 'Composer').text, /proc_open/); assert.match(fs.readFileSync(path.join(home, 'visto'), 'utf8'), /^clave-privada -h localhost -u yo -N/);
  assert.ok(!/clave-privada|secreta/.test(JSON.stringify(l))); assert.equal(g(app, 'status', '--porcelain'), '');
});
test('revisar: junta todos los problemas en una sola vez', async () => {
  w(app, 'composer.json', '{"a":1}'); w(app, '.env', ENV.replace('APP_DEBUG=false', 'APP_DEBUG=true')); w(home, 'mfail', ''); w(home, 'pfail', ''); g(app, 'remote', 'set-url', 'origin', path.join(T, 'no-existe.git'));
  const l = await RV.check(env), bad = l.filter((x) => x.state === 'bad').map((x) => x.label); assert.deepEqual(bad.sort(), ['Acceso a GitHub', 'Archivos del servidor', 'Base de datos', 'PHP']); assert.deepEqual(get(l, 'Archivos del servidor').list, ['composer.json']); assert.equal(get(l, 'Configuración').state, 'warn'); assert.ok(!/'yo'/.test(get(l, 'Base de datos').detail));
  g(app, 'checkout', '-q', '--', '.'); w(app, '.env', ENV); fs.rmSync(path.join(home, 'mfail')); fs.rmSync(path.join(home, 'pfail')); g(app, 'remote', 'set-url', 'origin', path.join(T, 'o.git'));
});
test('revisar: rama equivocada, carpeta y clave', async () => {
  const l = await RV.check({ ...env, branch: 'dev' }); assert.equal(get(l, 'Rama').state, 'warn'); assert.match(get(l, 'Acceso a GitHub').text, /dev no existe/);
  const f = await RV.check({ ...env, path: 'web/otra' }); assert.match(get(f, 'Carpeta').text, /No existe/); fs.mkdirSync(path.join(home, 'suelta')); assert.match(get(await RV.check({ ...env, path: 'suelta' }), 'Carpeta').text, /no es un repositorio/);
  process.env.FAKE_DOWN = '1'; const k = await RV.check(env); delete process.env.FAKE_DOWN; assert.equal(k[0].fix, 'key'); await assert.rejects(async () => RV.check({ ...env, branch: 'a;b' }), /rama/);
});
test('revisar: explica un repositorio sin acceso sin repetir el token', () => {
  const l = RV.read(env, { rama: 'main', manual: '0', local: '0', origen: 'https', github: "mal remote: Repository not found.", llave: 'ssh-ed25519 AAAA', fin: 'si' }, {}); const x = get(l, 'Acceso a GitHub'); assert.equal(x.fix, 'github'); assert.equal(x.https, true); assert.equal(x.key, 'ssh-ed25519 AAAA');
});
