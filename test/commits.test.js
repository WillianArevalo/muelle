const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const G = require('../lib/git'), { g, w, repo, save } = require('./ayuda');
const subjects = (d) => g(d, 'log', '--format=%s').split('\n');
const tree = (d) => fs.readdirSync(d).filter((f) => f !== '.git').sort().map((f) => f + ':' + fs.readFileSync(path.join(d, f), 'utf8'));

test('convertir commits salteados en cambios, sin tocar archivos', async () => {
  const { d } = repo('salteados'); await assert.rejects(G.undo(d), /ya está en GitHub/);
  const c1 = save(d, 'uno.txt', 'uno\n', 'feat: uno'); save(d, 'dos.txt', 'dos\n', 'feat: dos\n\ncuerpo con ñ'); const c3 = save(d, 'tres.txt', 'tres\n', 'feat: tres'); save(d, 'cuatro.txt', 'cuatro\n', 'feat: cuatro');
  w(d, 'a.txt', 'pendiente\n'); const before = tree(d); assert.equal((await G.unsent(d)).length, 4);
  assert.equal(await G.undo(d, [c1.slice(0, 8), c3]), 2);
  assert.deepEqual(subjects(d), ['feat: cuatro', 'feat: dos', 'feat: inicio']); assert.match(g(d, 'log', '-1', '--format=%b', 'HEAD~1'), /cuerpo con ñ/); assert.equal(g(d, 'log', '-1', '--format=%an'), 'T');
  assert.deepEqual(tree(d), before); const s = await G.status(d); assert.deepEqual(s.files.map((f) => f.path).sort(), ['a.txt', 'tres.txt', 'uno.txt']); assert.equal(s.ahead, 2);
  assert.deepEqual(g(d, 'show', '--name-only', '--format=', 'HEAD').split('\n'), ['cuatro.txt']);
  await G.commit(d, s.files, 'feat: juntos'); assert.equal((await G.status(d)).files.length, 0); assert.deepEqual(tree(d), before);
});

test('un commit que depende de otro no se separa y nada cambia', async () => {
  const { d } = repo('depende'), a = save(d, 'x.txt', '1\n', 'feat: base'); save(d, 'x.txt', '2\n', 'fix: encima'); const h = g(d, 'rev-parse', 'HEAD');
  await assert.rejects(G.undo(d, [a]), /"fix: encima" depende/); assert.equal(g(d, 'rev-parse', 'HEAD'), h); assert.equal((await G.status(d)).files.length, 0);
  await G.undo(d, await G.unsent(d)); assert.deepEqual(subjects(d), ['feat: inicio']); assert.equal(fs.readFileSync(path.join(d, 'x.txt'), 'utf8'), '2\n');
  await G.moveChanges(d, (await G.status(d)).files, 'dev', true); assert.equal(g(d, 'branch', '--show-current'), 'dev'); assert.equal((await G.status(d)).files.length, 1);
});

test('no toca commits subidos ni combinaciones', async () => {
  const { d } = repo('subidos'), a = save(d, 'x.txt', '1\n', 'feat: x'); await G.push(d); const b = save(d, 'y.txt', '1\n', 'feat: y');
  await assert.rejects(G.undo(d, [b, a]), /ya está en GitHub/); await assert.rejects(G.undo(d, ['; rm']), /ya está en GitHub/);
  g(d, 'switch', '-qc', 'otra', 'HEAD~1'); save(d, 'z.txt', '1\n', 'feat: z'); g(d, 'switch', '-q', 'main'); g(d, 'merge', '-q', '--no-edit', 'otra');
  await assert.rejects(G.undo(d, [b]), /combinación de ramas/); assert.equal((await G.status(d)).files.length, 0);
});
