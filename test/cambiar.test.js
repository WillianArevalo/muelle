const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const G = require('../lib/git'), { g, w, repo, save } = require('./ayuda');
const names = async (d) => (await G.status(d)).files.map((f) => f.path).sort();

test('cambiar de rama dejando los archivos sin commit en la actual', async () => {
  const { d } = repo('dejar'); g(d, 'branch', 'dev'); w(d, 'guía [1].pdf', 'pdf'); w(d, 'a.txt', 'editado\n'); w(d, 'x/listo.txt', '1\n'); g(d, 'add', 'x/listo.txt');
  assert.deepEqual(await G.leave(d, 'dev'), { apart: 3 }); assert.equal(g(d, 'branch', '--show-current'), 'dev'); assert.deepEqual(await names(d), []); assert.ok(!fs.existsSync(path.join(d, 'guía [1].pdf')));
  const [a] = await G.apart(d); assert.deepEqual([a.branch, a.files], ['main', 3]);
  await G.switchTo(d, 'main'); await G.recover(d, a.hash); assert.deepEqual(await names(d), ['a.txt', 'guía [1].pdf', 'x/listo.txt']); assert.equal(fs.readFileSync(path.join(d, 'a.txt'), 'utf8'), 'editado\n'); assert.deepEqual(await G.apart(d), []);
});

test('si no se puede cambiar, los archivos siguen en su sitio', async () => {
  const { d } = repo('sigue'); w(d, 'n.txt', '1\n'); await assert.rejects(G.leave(d, 'no-existe')); await assert.rejects(G.leave(d, '--x'), /no es válido/);
  assert.deepEqual(await names(d), ['n.txt']); assert.deepEqual(await G.apart(d), []);
  g(d, 'branch', 'dev'); save(d, 'n.txt', '1\n', 'uno'); assert.deepEqual(await G.leave(d, 'dev'), { apart: 0 }); assert.deepEqual(await G.apart(d), []);
});
