const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const G = require('../lib/git'), B = require('../lib/ramas'), { g, w, repo, save } = require('./ayuda');
const has = (d, ref, f) => g(d, 'ls-tree', '-r', '--name-only', ref).split('\n').includes(f);

test('llevar main a dev sin cambiar de rama, y al revés', async () => {
  const { d, o } = repo('ramas'); g(d, 'branch', 'dev'); g(d, 'push', '-qu', 'origin', 'dev');
  save(d, 'uno.txt', '1\n', 'feat: uno'); save(d, 'dos.txt', '1\n', 'feat: dos'); w(d, 'a.txt', 'sin commit\n');
  let c = await B.compare(d, 'main', 'dev'); assert.deepEqual([c.online, c.ab.count, c.ab.done, c.ba.done], [true, 2, false, true]);
  await B.bring(d, 'main', 'dev', false); assert.equal(g(d, 'rev-parse', 'dev'), g(d, 'rev-parse', 'main')); assert.ok(!has(d, 'origin/dev', 'uno.txt'));
  assert.equal(g(d, 'branch', '--show-current'), 'main'); assert.equal(fs.readFileSync(path.join(d, 'a.txt'), 'utf8'), 'sin commit\n');
  await B.bring(d, 'main', 'dev', true); assert.ok(has(o, 'dev', 'dos.txt')); assert.equal(g(d, 'rev-parse', '--abbrev-ref', 'dev@{u}'), 'origin/dev');
  g(d, 'stash', '-q'); g(d, 'switch', '-q', 'dev'); save(d, 'tres.txt', '1\n', 'feat: tres'); g(d, 'switch', '-q', 'main'); save(d, 'cuatro.txt', '1\n', 'feat: cuatro');
  c = await B.compare(d, 'main', 'dev'); assert.deepEqual([c.ab.count, c.ba.count], [1, 1]);
  await B.bring(d, 'dev', 'main', false); assert.ok(fs.existsSync(path.join(d, 'tres.txt'))); assert.equal(g(d, 'log', '-1', '--format=%s'), "Merge branch 'dev' into main"); assert.equal((await G.status(d)).files.length, 0);
});

test('usa lo que subió otra persona, aunque esta PC esté atrasada', async () => {
  const { d, o } = repo('otra'), e = d + '-amigo'; g(d, 'branch', 'dev'); g(d, 'push', '-qu', 'origin', 'dev'); g(path.dirname(d), 'clone', '-q', o, e); g(e, 'config', 'user.name', 'A'); g(e, 'config', 'user.email', 'a@a');
  g(e, 'switch', '-q', 'dev'); save(e, 'amigo.txt', '1\n', 'feat: amigo'); g(e, 'push', '-q'); save(d, 'mio.txt', '1\n', 'feat: mio');
  await B.bring(d, 'main', 'dev', true); assert.ok(has(o, 'dev', 'amigo.txt') && has(o, 'dev', 'mio.txt'));
  g(d, 'branch', '-D', 'dev'); await B.bring(d, 'dev', 'main', false); assert.ok(has(d, 'main', 'amigo.txt')); // dev solo está en GitHub
});

test('con conflictos no cambia nada y se puede abrir para resolver', async () => {
  const { d } = repo('choque'); g(d, 'switch', '-qc', 'dev'); save(d, 'a.txt', 'dev\n', 'feat: dev'); g(d, 'switch', '-q', 'main'); save(d, 'a.txt', 'main\n', 'feat: main');
  const before = [g(d, 'rev-parse', 'main'), g(d, 'rev-parse', 'dev')];
  await assert.rejects(B.bring(d, 'main', 'dev', false), (e) => e.kind === 'ramas' && e.detail === 'a.txt'); assert.deepEqual([g(d, 'rev-parse', 'main'), g(d, 'rev-parse', 'dev')], before); assert.equal((await G.status(d)).files.length, 0);
  w(d, 'x.txt', 'x'); await assert.rejects(B.open(d, 'main', 'dev'), /Haz commit/); fs.rmSync(path.join(d, 'x.txt'));
  await B.open(d, 'main', 'dev'); let s = await G.status(d); assert.deepEqual([s.branch, s.merging, s.conflict], ['dev', true, true]);
  await G.abortMerge(d); assert.equal(g(d, 'rev-parse', 'dev'), before[1]);
  g(d, 'switch', '-q', 'main'); g(d, 'switch', '-qc', 'lado', 'main~1'); save(d, 'a.txt', 'lado\n', 'feat: lado'); w(d, 'b.txt', 'b\n');
  await assert.rejects(B.bring(d, 'nada', 'main', false), /No encuentro la rama/); await assert.rejects(B.bring(d, '--x', 'main', false), /no es válido/);
});

test('no pisa cambios sin commit en la rama actual', async () => {
  const { d } = repo('sucio'); g(d, 'switch', '-qc', 'dev'); save(d, 'a.txt', 'dev\n', 'feat: dev'); g(d, 'switch', '-q', 'main'); w(d, 'a.txt', 'mío\n'); const h = g(d, 'rev-parse', 'HEAD');
  await assert.rejects(B.bring(d, 'dev', 'main', false), /Tienes cambios sin commit/); assert.equal(fs.readFileSync(path.join(d, 'a.txt'), 'utf8'), 'mío\n'); assert.equal(g(d, 'rev-parse', 'HEAD'), h);
});
