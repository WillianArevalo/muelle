const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const E = require('../lib/entrega'), G = require('../lib/git'), { T, g, w, repo, save } = require('./ayuda');

test('qué llegaría al servidor en el próximo despliegue', async () => {
  const { d, o } = repo('entrega'), home = path.join(T, 'casa'), app = path.join(home, 'web'); fs.mkdirSync(home); g(T, 'clone', '-q', o, app);
  Object.assign(process.env, { MUELLE_SSH: path.join(__dirname, 'ssh-falso.js'), MUELLE_NODE: process.execPath, FAKE_HOME: home });
  const env = { host: 'h', path: 'web', branch: 'main', steps: [] }, first = g(d, 'rev-parse', 'HEAD');
  let r = await E.pending(d, env); assert.deepEqual([r.total, r.extra, r.guess, r.server], [0, 0, false, first.slice(0, 7)]);
  save(d, 'app/ñandú.php', 'a\nb\n', 'feat: uno'); await G.push(d); save(d, 'dos.txt', '1\n', 'feat: dos');
  r = await E.pending(d, env); assert.deepEqual(r.commits.map((c) => [c.subject, c.local]), [['feat: dos', true], ['feat: uno', false]]); assert.deepEqual(r.commits[1].files, [{ path: 'app/ñandú.php', add: 2, del: 0, bin: false }]);
  g(d, 'switch', '-qc', 'otra'); r = await E.pending(d, env); assert.deepEqual(r.commits.map((c) => c.subject), ['feat: uno']); // desde otra rama solo llega lo que está en GitHub
  g(app, 'config', 'user.name', 'S'); g(app, 'config', 'user.email', 's@s'); save(app, 'mano.txt', '1\n', 'hecho en el servidor'); r = await E.pending(d, env); assert.equal(r.unknown, true);
  process.env.FAKE_DOWN = '1'; try { r = await E.pending(d, env, first.slice(0, 7)); assert.deepEqual([r.guess, r.total], [true, 1]); assert.match(r.why, /contraseña/); r = await E.pending(d, env); assert.deepEqual([r.guess, r.unknown], [true, true]); } finally { delete process.env.FAKE_DOWN; }
  await assert.rejects(E.pending(d, { ...env, branch: 'nada' }), /No encuentro la rama/);
});
