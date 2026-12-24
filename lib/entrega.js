// Qué commits llegarían al servidor con el próximo despliegue, y qué archivos cambia cada uno.
const G = require('./git'), S = require('./ssh');
const { git, AppError, validBranch } = G;
const rev = async (cwd, ref) => { const r = await git(cwd, ['rev-parse', '-q', '--verify', ref + '^{commit}']); return r.code === 0 ? r.out.trim() : ''; };
const count = async (cwd, range) => +(await git(cwd, ['rev-list', '--count', '--no-merges', range])).out.trim() || 0;
const MAX = 60;

function parse(out, sent) {
  return out.split('\x1e').slice(1).map((b) => {
    const [head, ...rows] = b.split('\n'), [hash, full, subject, author, t] = head.split('\x1f');
    const files = rows.filter(Boolean).map((l) => { const [add, del, ...p] = l.split('\t'); return { path: p.join('\t'), add: +add || 0, del: +del || 0, bin: add === '-' }; });
    return { hash, subject, author, at: +t * 1000, local: !sent.has(full), files: files.slice(0, 200), more: Math.max(0, files.length - 200) };
  });
}

async function pending(cwd, env, last) {
  if (!validBranch(env.branch || '')) throw new AppError('La rama de este destino no es válida.');
  let server = '', why = '';
  const [online] = await Promise.all([G.fetch(cwd).then((r) => r.code === 0),
    S.remote(env, 'echo "MUELLE_HEAD=$(git rev-parse HEAD)"').then((o) => { server = (o.match(/MUELLE_HEAD=([0-9a-f]{40})/) || [])[1] || ''; }, (e) => { why = e.message; })]);
  const guess = !server;
  if (guess && /^[0-9a-f]{4,40}$/.test(last || '')) server = last; // sin conexión: el último despliegue hecho desde aquí
  const [here, there, s] = await Promise.all([rev(cwd, 'refs/heads/' + env.branch), rev(cwd, 'refs/remotes/origin/' + env.branch), G.status(cwd, false)]);
  if (!here && !there) throw new AppError(`No encuentro la rama ${env.branch}.`);
  // Los commits sin subir solo cuentan si estás en esa rama: ahí Muelle ofrece subirlos antes de desplegar.
  const mine = here && here !== there && s.branch === env.branch && (!there || (await git(cwd, ['merge-base', '--is-ancestor', there, here])).code === 0);
  const target = mine || !there ? here : there, from = server && (await rev(cwd, server));
  const base = { online, guess, why, branch: env.branch, server: server.slice(0, 7), target: target.slice(0, 7) };
  if (!from) return { ...base, unknown: true, total: 0, commits: [], extra: 0 };
  const range = `${from}..${target}`;
  const [log, total, extra, out] = await Promise.all([
    git(cwd, ['-c', 'core.quotepath=off', 'log', `-${MAX}`, '--no-merges', '--numstat', '--no-renames', '--format=%x1e%h%x1f%H%x1f%s%x1f%an%x1f%ct', range], { max: 4e6 }),
    count(cwd, range), count(cwd, `${target}..${from}`), there ? git(cwd, ['rev-list', `${there}..${target}`]) : git(cwd, ['rev-list', range])]);
  const unsent = new Set(out.out.split('\n').filter(Boolean));
  return { ...base, total, extra, commits: parse(log.out, { has: (h) => !unsent.has(h) }) };
}
module.exports = { pending };
