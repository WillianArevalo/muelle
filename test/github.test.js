const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const H = require('../lib/github'), G = require('../lib/git'), { T, g, w, save } = require('./ayuda');
const root = path.join(T, 'trabajo'), hub = path.join(T, 'hub'); fs.mkdirSync(path.join(hub, 'ana'), { recursive: true }); fs.mkdirSync(path.join(root, 'grupo'), { recursive: true });
Object.assign(process.env, { MUELLE_GH: path.join(__dirname, 'gh-falso.js'), MUELLE_NODE: process.execPath, GH_HOME: hub, GIT_CONFIG_COUNT: '3', GIT_CONFIG_KEY_0: `url.file:///${hub.replace(/\\/g, '/')}/.insteadOf`, GIT_CONFIG_VALUE_0: 'https://github.com/', GIT_CONFIG_KEY_1: 'user.name', GIT_CONFIG_VALUE_1: 'T', GIT_CONFIG_KEY_2: 'user.email', GIT_CONFIG_VALUE_2: 't@t' });
const files = (o, b = 'main') => g(path.join(hub, o + '.git'), 'ls-tree', '-r', '--name-only', b).split('\n');

test('cuenta: perfil, años y sesión vencida', async () => {
  const a = await H.account(); assert.deepEqual([a.login, a.total, a.avatar, a.orgs.map((o) => o.create)], ['ana', 1234, '', [true, false]]); assert.ok(a.weeks.length >= 53 && a.weeks[1].length === 7); assert.equal((await H.account(2025)).total, 2025);
  process.env.GH_OUT = '1'; try { await assert.rejects(H.account(), (e) => e.kind === 'gh-login'); } finally { delete process.env.GH_OUT; }
  for (const u of ['https://github.com/A/b.git', 'git@github.com:a/B.git', 'https://x:y@github.com/a/b', 'ssh://git@ssh.github.com:443/a/b.git']) assert.equal(H.slugOf(u), 'a/b'); assert.equal(H.slugOf('https://gitlab.com/a/b'), '');
});

test('subir una carpeta sin Git: deja fuera claves y dependencias', async () => {
  const d = path.join(root, 'grupo/nueva'); w(d, 'composer.json', '{}'); w(d, 'index.php', '<?php\n'); w(d, '.env', 'CLAVE=1\n'); w(d, 'llaves/server [1].pem', 'x'); w(d, 'node_modules/a/i.js', 'x'); w(d, 'vendor/a.php', 'x'); w(d, '.env.example', 'CLAVE=\n'); w(d, 'css/vendor/b.css', 'b{}\n');
  w(root, 'suelta.txt', 'x'); w(root, 'cosas/nota.txt', 'x'); assert.deepEqual(H.loose(root), ['grupo/nueva']);
  await assert.rejects(H.publish(d, { owner: 'ajena', name: 'nueva', isPrivate: true }, 'ana'), /no tiene permiso/); await assert.rejects(H.publish(d, { owner: 'ana', name: 'ñu', isPrivate: true }, 'ana'), /letras sin tilde/);
  const r = await H.publish(d, { owner: 'taller', name: 'nueva', isPrivate: true }, 'ana'); assert.equal(r.full, 'taller/nueva'); assert.deepEqual(files('taller/nueva'), ['.env.example', '.gitignore', 'composer.json', 'css/vendor/b.css', 'index.php']);
  const s = await G.status(d); assert.deepEqual([s.branch, s.upstream, s.ahead, s.files.length], ['main', 'origin/main', 0, 0]); assert.deepEqual(H.loose(root), []); await assert.rejects(H.publish(d, { owner: 'ana', name: 'x', isPrivate: true }, 'ana'), /ya está conectado/);
  assert.ok((await H.repos()).some((x) => x.full === 'taller/nueva' && x.private));
});

test('público con una clave escrita: se detiene y la carpeta queda igual', async () => {
  const d = path.join(root, 'abierta'); w(d, 'package.json', '{}'); w(d, 'a.js', `const k = "ghp_${'a'.repeat(36)}";\n`);
  await assert.rejects(H.publish(d, { owner: 'ana', name: 'abierta', isPrivate: false }, 'ana'), /claves escritas/); assert.ok(!fs.existsSync(path.join(d, '.git'))); assert.ok(!fs.existsSync(path.join(hub, 'ana/abierta.git')));
});

test('subir un repositorio que ya tiene commits, y clonarlo', async () => {
  const d = path.join(root, 'tienda'); fs.mkdirSync(d); g(d, 'init', '-q', '-b', 'main'); save(d, '.env.local', 'A=1\n', 'uno'); fs.rmSync(path.join(d, '.env.local')); save(d, 'b.txt', '1\n', 'dos'); w(d, 'c.txt', '1\n');
  assert.deepEqual(await H.check(d), { branch: 'main', changes: 1, commits: 2, secret: ['.env.local'] }); assert.equal((await H.links(root, ['tienda'])).tienda, '');
  await assert.rejects(H.publish(d, { owner: 'taller', name: 'nueva', isPrivate: true }, 'ana'), /ya tiene un repositorio/); assert.equal((await H.links(root, ['tienda'])).tienda, '');
  await H.publish(d, { owner: 'ana', name: 'tienda', isPrivate: true }, 'ana'); assert.deepEqual(files('ana/tienda'), ['b.txt']); assert.equal((await H.links(root, ['tienda'])).tienda, 'ana/tienda');
  await assert.rejects(H.clone(root, 'ana/tienda', ''), /Ya hay una carpeta/); assert.equal(await H.clone(root, 'ana/tienda', 'grupo'), 'grupo/tienda'); assert.ok(fs.existsSync(path.join(root, 'grupo/tienda/b.txt')));
  await assert.rejects(H.clone(root, 'ana/nada', ''), /No pude clonar|acceso/); assert.ok(!fs.existsSync(path.join(root, 'nada'))); for (const [f, k] of [['ana/..', ''], ['--upload-pack=x', ''], ['ana/tienda', '..'], ['ana/tienda', 'no-hay']]) await assert.rejects(H.clone(root, f, k));
});
