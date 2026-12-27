const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'muelle-prs-')), hub = path.join(T, 'hub'), d = path.join(T, 'app'), web = 'https://github.com/ana/app';
Object.assign(process.env, { MUELLE_GH: path.join(__dirname, 'gh-prs-falso.js'), MUELLE_NODE: process.execPath, GH_HOME: hub, GIT_CONFIG_COUNT: '4', GIT_CONFIG_KEY_0: `url.file:///${hub.replace(/\\/g, '/')}/.insteadOf`, GIT_CONFIG_VALUE_0: 'https://github.com/', GIT_CONFIG_KEY_1: 'user.name', GIT_CONFIG_VALUE_1: 'Ana', GIT_CONFIG_KEY_2: 'user.email', GIT_CONFIG_VALUE_2: 'a@example.com', GIT_CONFIG_KEY_3: 'core.autocrlf', GIT_CONFIG_VALUE_3: 'false' });
const PR = require('../lib/prs'), RL = require('../lib/release');
const g = (...x) => execFileSync('git', x, { cwd: d, stdio: 'pipe' }).toString().trim(), put = (f, t) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); };
const save = (f, t, m) => { put(f, t); g('add', '-A'); g('commit', '-qm', m); }, set = (fn) => { const f = path.join(hub, 'prs.json'), j = JSON.parse(fs.readFileSync(f)); fn(j); fs.writeFileSync(f, JSON.stringify(j)); };
const NEWS = '[\n  {\n    "version": "1.2.0", "fecha": "2026-01-01", "por": "Ana",\n    "titulo": "Inicio",\n    "cambios": [\n      {"tipo": "nuevo", "texto": "Uno."}\n    ]\n  }\n]\n';
test.before(() => {
  fs.mkdirSync(path.join(hub, 'ana'), { recursive: true }); fs.mkdirSync(d); execFileSync('git', ['init', '-q', '--bare', '-b', 'main', path.join(hub, 'ana/app.git')]); g('init', '-q', '-b', 'main');
  put('package.json', '{\n  "name": "app",\n  "version": "1.2.0"\n}\n'); put('package-lock.json', '{\n  "name": "app",\n  "version": "1.2.0",\n  "packages": {\n    "": {\n      "version": "1.2.0"\n    },\n    "node_modules/x": {\n      "version": "1.2.0"\n    }\n  }\n}\n'); save('docs/novedades.json', NEWS, 'chore: versión 1.2.0');
  g('remote', 'add', 'origin', web + '.git'); g('push', '-qu', 'origin', 'main'); g('switch', '-qc', 'juntos'); g('push', '-qu', 'origin', 'juntos'); g('switch', '-qc', 'feat/uno'); save('uno.txt', '1\n', 'feat: agrega uno');
});
test.after(() => fs.rmSync(T, { recursive: true, force: true }));

test('pull request: se crea subiendo la rama, y no se repite', async () => {
  const x = await PR.draft(d, 'feat/uno', 'juntos'); assert.equal(x.push, true); assert.deepEqual(x.commits.map((c) => c.subject), ['feat: agrega uno']);
  const { n } = await PR.create(d, web, { from: 'feat/uno', to: 'juntos', title: 'Uno', body: 'texto' });
  const l = await PR.list(web); assert.equal(l.open[0].n, n); assert.equal(l.open[0].to, 'juntos'); assert.equal(l.join, 'juntos'); assert.equal(l.open[0].test, ''); assert.ok(l.can);
  await assert.rejects(PR.create(d, web, { from: 'feat/uno', to: 'juntos', title: 'Otra' }), /Ya hay un pull request abierto/); await assert.rejects(PR.create(d, web, { from: 'juntos', to: 'main', title: 'Nada' }), /ya tiene todo/);
  const m = await PR.detail(web, n); assert.equal(m.files[0].path, 'uno.txt'); assert.match(m.files[0].patch, /^@@/); assert.equal(m.commits.length, 1);
});
test('pull request: estado de las pruebas', async () => {
  for (const [c, want] of [[[['a', 'ok'], ['b', 'run']], 'run'], [[['a', 'fail'], ['b', 'run']], 'fail'], [[['a', 'ok']], 'ok']]) { set((j) => { j.l[0].checks = c; }); assert.equal((await PR.list(web)).open[0].test, want); }
});
test('pull request: si alguien subió algo, no une a ciegas', async () => {
  const x = (await PR.list(web)).open[0]; save('dos.txt', '2\n', 'feat: agrega dos'); g('push', '-q'); await assert.rejects(PR.merge(d, web, { n: x.n, sha: x.sha, how: 'merge', drop: true }), /Alguien subió cambios/);
});
test('pull request: une, borra la rama y deja al día la de destino', async () => {
  g('switch', '-q', 'juntos'); put('suelto.txt', 'sin commit'); const x = (await PR.list(web)).open[0], r = await PR.merge(d, web, { n: x.n, sha: x.sha, how: 'merge', drop: true });
  assert.equal(r.dropped, true); assert.equal(g('rev-parse', 'juntos'), r.sha); assert.equal(g('branch', '--list', 'feat/uno'), ''); assert.ok(fs.existsSync(path.join(d, 'suelto.txt'))); fs.rmSync(path.join(d, 'suelto.txt'));
});
test('pull request: la rama donde se juntan los cambios nunca se borra sola si es una habitual', async () => {
  g('switch', '-qc', 'dev'); save('dev.txt', '1\n', 'feat: en dev'); const { n } = await PR.create(d, web, { from: 'dev', to: 'juntos', title: 'Dev' }), x = (await PR.list(web)).open.find((y) => y.n === n); assert.equal((await PR.merge(d, web, { n, sha: x.sha, how: 'merge', drop: true })).dropped, false); assert.ok(g('branch', '--list', 'dev'));
});
test('pull request: avisa de conflictos', async () => {
  g('switch', '-q', 'juntos'); g('switch', '-qc', 'fix/a'); save('uno.txt', 'a\n', 'fix: a'); await PR.create(d, web, { from: 'fix/a', to: 'juntos', title: 'A' }); g('switch', '-q', 'juntos'); save('uno.txt', 'b\n', 'fix: b'); g('push', '-q');
  const x = (await PR.list(web)).open[0]; assert.equal(x.clash, true); await assert.rejects(PR.merge(d, web, { n: x.n, sha: x.sha, how: 'merge' }), /conflictos/); await PR.close(web, x.n); assert.equal((await PR.list(web)).open.length, 0);
});
test('versión: reúne lo unido, cambia el número y abre el pull request sin tocar la carpeta', async () => {
  assert.deepEqual(RL.app(d), { version: '1.2.0' }); const p = await RL.plan(d, 'juntos', 'main'); assert.equal(p.version, '1.2.0'); assert.deepEqual(p.commits.map((c) => c.subject).sort(), ['feat: agrega dos', 'feat: agrega uno', 'feat: en dev', 'fix: b']); assert.deepEqual(p.people, ['Ana']);
  put('suelto.txt', 'sin commit'); const head = g('rev-parse', 'HEAD'), o = { from: 'juntos', version: '1.3.0', title: 'Tres "cosas"', por: 'Ana', changes: [{ tipo: 'nuevo', texto: 'Ahora hay uno.' }, { tipo: 'arreglo', texto: ' ' }] };
  await assert.rejects(RL.publish(d, web, { ...o, version: '1.2.0' }, 'main'), /mayor que 1.2.0/); await assert.rejects(RL.publish(d, web, { ...o, changes: [] }, 'main'), /al menos una/);
  const r = await RL.publish(d, web, o, 'main'), x = (await PR.list(web)).open[0]; assert.equal(x.n, r.n); assert.equal(x.from, 'version/1.3.0'); assert.equal(x.to, 'main'); assert.equal(g('rev-parse', 'HEAD'), head); assert.ok(fs.existsSync(path.join(d, 'suelto.txt'))); assert.equal(g('worktree', 'list').split('\n').length, 1);
  g('fetch', '-q'); const at = (f) => g('show', 'origin/version/1.3.0:' + f), news = JSON.parse(at('docs/novedades.json')); assert.equal(news[0].titulo, 'Tres "cosas"'); assert.equal(news[0].cambios.length, 1); assert.equal(news[1].version, '1.2.0');
  const lock = JSON.parse(at('package-lock.json')); assert.equal(JSON.parse(at('package.json')).version, '1.3.0'); assert.equal(lock.packages[''].version, '1.3.0'); assert.equal(lock.packages['node_modules/x'].version, '1.2.0');
  await assert.rejects(RL.publish(d, web, o, 'main'), /ya está preparando la 1.3.0/);
  await PR.merge(d, web, { n: x.n, sha: x.sha, how: 'merge', drop: true }); assert.equal((await RL.plan(d, 'juntos', 'main')).commits.length, 0);
});
