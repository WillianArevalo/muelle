// Repositorios de mentira para las pruebas.
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'muelle-'));
const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const w = (d, f, t) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); };
function repo(name) {
  const o = path.join(T, name + '.git'), d = path.join(T, name);
  g(T, 'init', '-q', '--bare', '-b', 'main', o); g(T, 'clone', '-q', o, d);
  for (const [k, v] of [['user.name', 'T'], ['user.email', 't@t'], ['core.autocrlf', 'false']]) g(d, 'config', k, v);
  g(d, 'checkout', '-q', '-B', 'main'); w(d, 'a.txt', '1\n2\n3\n4\n5\n6\n7\n8\n9\n'); g(d, 'add', '.'); g(d, 'commit', '-qm', 'feat: inicio'); g(d, 'push', '-qu', 'origin', 'main');
  return { d, o };
}
const save = (d, f, t, msg) => { w(d, f, t); g(d, 'add', '-A'); g(d, 'commit', '-qm', msg); return g(d, 'rev-parse', 'HEAD'); };
module.exports = { T, g, w, repo, save };
