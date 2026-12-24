const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const G = require('../lib/git'), N = require('../lib/nombres'), { T, g, w, repo, save } = require('./ayuda');
const heads = (d) => g(d, 'for-each-ref', '--format=%(refname:short)', 'refs/heads').split('\n').sort();

test('cambiar el nombre de una rama, aquí y en GitHub', async () => {
  const { d, o } = repo('nombre'); g(d, 'switch', '-qc', 'redesing'); save(d, 'x.txt', '1\n', 'feat: x'); await G.push(d); save(d, 'y.txt', '1\n', 'feat: sin subir'); w(d, 'z.txt', 'z\n');
  await assert.rejects(N.rename(d, 'redesing', 'main', true), /Ya existe/); await assert.rejects(N.rename(d, 'redesing', '--x', true), /no es válido/); await assert.rejects(N.rename(d, 'main', 'otra', true), /rama principal/);
  await N.rename(d, 'redesing', 'redesign', true); assert.deepEqual(heads(d), ['main', 'redesign']); assert.deepEqual(heads(o), ['main', 'redesign']);
  const s = await G.status(d); assert.deepEqual([s.branch, s.upstream, s.ahead, s.files.length], ['redesign', 'origin/redesign', 1, 1]); assert.equal(g(o, 'log', '-1', '--format=%s', 'redesign'), 'feat: x');
  assert.ok(!(await G.branches(d)).includes('redesing'));
  g(d, 'branch', 'solo'); await N.rename(d, 'solo', 'sola', false); assert.ok(heads(d).includes('sola'));
});

test('de DEV a dev, solo cambian las mayúsculas', async () => {
  // reftable distingue mayúsculas también en Windows, como GitHub.
  const o = path.join(T, 'mayus.git'), d = path.join(T, 'mayus'); g(T, 'init', '-q', '--bare', '--ref-format=reftable', '-b', 'main', o); g(T, 'clone', '-q', '--ref-format=files', o, d); g(d, 'config', 'user.name', 'T'); g(d, 'config', 'user.email', 't@t');
  g(d, 'checkout', '-q', '-B', 'main'); save(d, 'a', '1\n', 'uno'); g(d, 'push', '-qu', 'origin', 'main'); g(d, 'switch', '-qc', 'DEV'); save(d, 'b', '1\n', 'dos'); await G.push(d);
  await N.rename(d, 'DEV', 'dev', true); assert.deepEqual(heads(d), ['dev', 'main']); assert.deepEqual(heads(o), ['dev', 'main']); const s = await G.status(d); assert.deepEqual([s.branch, s.upstream, s.ahead, s.behind], ['dev', 'origin/dev', 0, 0]); assert.deepEqual((await G.branches(d)).sort(), ['dev', 'main']);
});

test('eliminar una rama y recuperarla', async () => {
  const { d, o } = repo('borrar'); g(d, 'switch', '-qc', 'error'); save(d, 'x.txt', '1\n', 'feat: x'); await G.push(d); const h2 = save(d, 'y.txt', '1\n', 'feat: y'); w(d, 'suelto.txt', '1\n');
  let a = await N.about(d, 'error'); assert.deepEqual([a.here, a.there, a.current, a.main, a.isMain], [true, true, true, 'main', false]); assert.deepEqual([a.onlyHere, a.onlyBoth], [['feat: y'], ['feat: y', 'feat: x']]); assert.equal((await N.about(d, 'main')).isMain, true);
  await assert.rejects(N.remove(d, 'main', { here: true, there: true }), /no se puede eliminar/);
  let r = await N.remove(d, 'error', { here: true, there: false }); assert.deepEqual(heads(d), ['main']); assert.deepEqual(heads(o), ['error', 'main']); assert.equal(g(d, 'branch', '--show-current'), 'main'); assert.ok(fs.existsSync(path.join(d, 'suelto.txt')));
  await N.restore(d, 'error', r); assert.equal(g(d, 'rev-parse', 'error'), h2);
  r = await N.remove(d, 'error', { here: true, there: true }); assert.deepEqual([heads(d), heads(o)], [['main'], ['main']]); assert.ok(!(await G.branches(d)).includes('error'));
  await N.restore(d, 'error', r); assert.deepEqual(heads(o), ['error', 'main']); assert.equal(g(d, 'rev-parse', '--abbrev-ref', 'error@{u}'), 'origin/error'); await assert.rejects(N.restore(d, 'q', { here: '--force' }), /No puedo/);
  g(d, 'switch', '-q', 'error'); w(d, 'x.txt', 'cambiado\n'); await assert.rejects(N.remove(d, 'error', { here: true, there: true }), /Haz commit primero/); assert.deepEqual([heads(d), heads(o)], [['error', 'main'], ['error', 'main']]);
});
