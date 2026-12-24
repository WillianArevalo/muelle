// Llevar los commits de una rama a otra. La combinación se calcula sin tocar los archivos: si hay conflictos, no cambia nada.
const G = require('./git');
const { git, AppError, validBranch } = G;

const isIn = async (cwd, a, b) => (await git(cwd, ['merge-base', '--is-ancestor', a, b])).code === 0;
const rev = async (cwd, ref) => { const r = await git(cwd, ['rev-parse', '-q', '--verify', ref + '^{commit}']); return r.code === 0 ? r.out.trim() : ''; };
const check = (...l) => { for (const b of l) if (!validBranch(b)) throw new AppError('Ese nombre de rama no es válido.'); };

// Lo más reciente de una rama, entre esta PC y GitHub.
async function tip(cwd, b) {
  const [here, there] = await Promise.all([rev(cwd, 'refs/heads/' + b), rev(cwd, 'refs/remotes/origin/' + b)]);
  if (!here && !there) throw new AppError(`No encuentro la rama ${b}.`);
  if (!here || !there || here === there) return { sha: here || there, here, there };
  if (await isIn(cwd, here, there)) return { sha: there, here, there };
  if (await isIn(cwd, there, here)) return { sha: here, here, there };
  throw new AppError(`La rama ${b} tiene commits distintos en esta PC y en GitHub. Cámbiate a ella, usa Traer y vuelve a intentarlo.`);
}
const list = async (cwd, from, to) => (await git(cwd, ['log', '--no-merges', '--format=%h%x1f%s%x1f%an%x1f%ct', `${to}..${from}`])).out.split('\n').filter(Boolean).map((l) => { const [hash, subject, author, t] = l.split('\x1f'); return { hash, subject, author, at: +t * 1000 }; });

// Qué tiene cada rama que a la otra le falta.
async function compare(cwd, a, b) {
  check(a, b);
  const online = (await G.fetch(cwd)).code === 0, [x, y] = await Promise.all([tip(cwd, a), tip(cwd, b)]);
  const side = async (f, t) => { const all = await isIn(cwd, f, t), l = all ? [] : await list(cwd, f, t); return { done: all, count: l.length, commits: l.slice(0, 30) }; };
  const [ab, ba] = await Promise.all([side(x.sha, y.sha), side(y.sha, x.sha)]);
  return { online, ab, ba };
}

// Trae a "to" todo lo de "from". Con push, además sube "to" a GitHub.
async function bring(cwd, from, to, push) {
  check(from, to);
  if (from === to) throw new AppError('Elige dos ramas distintas.');
  const s = await G.status(cwd);
  if (s.merging || s.conflict) throw new AppError('Termina primero la combinación o los conflictos pendientes.');
  await G.fetch(cwd);
  const [f, t] = await Promise.all([tip(cwd, from), tip(cwd, to)]);
  let sha = t.sha;
  if (!(await isIn(cwd, f.sha, t.sha))) {
    if (await isIn(cwd, t.sha, f.sha)) sha = f.sha;
    else {
      const m = await git(cwd, ['-c', 'core.quotepath=off', 'merge-tree', '--write-tree', '--name-only', '--no-messages', t.sha, f.sha]), [tree, ...files] = m.out.trim().split('\n');
      if (m.code === 1) throw new AppError(`${from} y ${to} cambiaron lo mismo en ${files.length === 1 ? 'un archivo' : files.length + ' archivos'}. No cambié nada.`, files.join('\n'), 'ramas');
      if (m.code !== 0) throw new AppError('No pude combinar las ramas.', m.err);
      const c = await git(cwd, ['commit-tree', tree, '-p', t.sha, '-p', f.sha, '-m', `Merge branch '${from}' into ${to}`]);
      if (c.code !== 0) throw new AppError('No pude combinar las ramas.', c.err);
      sha = c.out.trim();
    }
  }
  if (sha !== t.here) {
    const r = to === s.branch ? await git(cwd, ['merge', '--ff-only', '--quiet', sha], { timeout: 180000 }) : await git(cwd, ['branch', '--no-track', '-f', to, sha]);
    if (r.code !== 0) throw new AppError(/overwritten|stash/i.test(r.err) ? `Tienes cambios sin commit en archivos que también cambian en ${from}. Haz commit de ellos primero.` : `No pude actualizar ${to}.`, r.err);
  }
  if (push && sha !== t.there) {
    const r = await git(cwd, ['push', '-u', 'origin', `refs/heads/${to}:refs/heads/${to}`], { timeout: 300000 });
    if (r.code !== 0) throw new AppError(`${to} ya tiene los cambios en esta PC, pero no se pudo subir a GitHub.`, r.err);
  }
  return { sha, pushed: !!push };
}

// Deja la combinación abierta en "to" para resolver los conflictos en el editor.
async function open(cwd, from, to) {
  check(from, to);
  const s = await G.status(cwd);
  if (s.files.length || s.merging) throw new AppError('Haz commit de tus cambios antes de resolver los conflictos.');
  const [f, t] = await Promise.all([tip(cwd, from), tip(cwd, to)]);
  if (s.branch !== to) await G.switchTo(cwd, to);
  await git(cwd, ['merge', '--ff-only', '--quiet', t.sha], { timeout: 180000 });
  const r = await git(cwd, ['merge', '--no-edit', '-m', `Merge branch '${from}' into ${to}`, f.sha], { timeout: 180000 });
  if (r.code !== 0 && !/CONFLICT/.test(r.out)) throw new AppError('No pude abrir la combinación.', r.err || r.out);
}

module.exports = { compare, bring, open };
