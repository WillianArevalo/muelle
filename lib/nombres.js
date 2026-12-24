// Cambiar el nombre de una rama o eliminarla, en esta PC y en GitHub.
const G = require('./git');
const { git, AppError, validBranch } = G;

const rev = async (cwd, ref) => { const r = await git(cwd, ['rev-parse', '-q', '--verify', ref + '^{commit}']); return r.code === 0 ? r.out.trim() : ''; };
const tips = async (cwd, b) => { const [here, there] = await Promise.all([rev(cwd, 'refs/heads/' + b), rev(cwd, 'refs/remotes/origin/' + b)]); return { here, there }; };
async function main(cwd) {
  const r = await git(cwd, ['symbolic-ref', '-q', '--short', 'refs/remotes/origin/HEAD']);
  if (r.code === 0) return r.out.trim().replace(/^origin\//, '');
  for (const b of ['main', 'master']) { const t = await tips(cwd, b); if (t.here || t.there) return b; }
  return '';
}
function online(r, what) {
  if (r.code === 0) return;
  const t = r.err + r.out;
  if (/protected branch|GH006|GH013|refusing to delete the current branch|deletion prohibited/i.test(t)) throw new AppError(`GitHub protege esa rama y no dejó ${what}.`, t);
  if (/stale info|\[rejected\]/i.test(t)) throw new AppError('Alguien subió cambios a esa rama hace un momento. Vuelve a abrir esta ventana e inténtalo otra vez.', t);
  throw new AppError(`No pude ${what} en GitHub.`, t);
}

// Dónde está la rama y qué commits se perderían al eliminarla.
async function about(cwd, name) {
  const [s, principal, fetched] = [await G.status(cwd, false), await main(cwd), (await G.fetch(cwd)).code === 0];
  const { here, there } = await tips(cwd, name);
  if (!here && !there) throw new AppError(`No encuentro la rama ${name}.`);
  // Lo que no está en ninguna otra rama. "both": también se elimina la de GitHub.
  const alone = async (list, both) => (await git(cwd, ['log', '--no-merges', '--format=%s', ...list.filter(Boolean), '--not', `--exclude=${name}`, '--branches', ...(both ? [`--exclude=origin/${name}`] : []), '--remotes'])).out.split('\n').filter(Boolean);
  const [onlyHere, onlyBoth] = await Promise.all([here ? alone([here], false) : [], alone([here, there], true)]);
  return { here: !!here, there: !!there, current: s.branch === name, main: principal, isMain: principal === name, changes: s.files.length, fetched, onlyHere: onlyHere.slice(0, 50), onlyBoth: onlyBoth.slice(0, 50) };
}

async function rename(cwd, from, to, cloud) {
  if (!validBranch(to)) throw new AppError('Ese nombre de rama no es válido. Usa letras, números, guiones y /.');
  if (from === to) throw new AppError('Escribe un nombre distinto.');
  if (from === await main(cwd)) throw new AppError(`${from} es la rama principal. Su nombre se cambia en GitHub.`);
  if (cloud) await G.fetch(cwd);
  const old = await tips(cwd, from), onlyCase = from.toLowerCase() === to.toLowerCase();
  if (!old.here && !old.there) throw new AppError(`No encuentro la rama ${from}.`);
  if (!onlyCase) { const t = await tips(cwd, to); if (t.here || t.there) throw new AppError(`Ya existe una rama ${to}.`); }
  if (cloud && old.there) {
    // Se copia tal como está en GitHub: lo que no has subido sigue sin subir. --atomic: o cambia todo o nada.
    online(await git(cwd, ['push', '--atomic', `--force-with-lease=refs/heads/${from}:${old.there}`, 'origin', `${old.there}:refs/heads/${to}`, `:refs/heads/${from}`], { timeout: 120000 }), 'cambiar el nombre');
    await git(cwd, ['fetch', '--quiet', '--prune', 'origin'], { timeout: 60000 });
  }
  if (old.here) {
    // Windows no distingue mayúsculas en los archivos: de DEV a dev se pasa por un nombre intermedio.
    const steps = onlyCase ? [[from, `muelle-tmp-${Date.now()}`]] : [[from, to]];
    if (onlyCase) steps.push([steps[0][1], to]);
    for (const [a, b] of steps) {
      const r = await git(cwd, ['branch', '-m', a, b]);
      if (r.code !== 0) { if (a !== from) await git(cwd, ['branch', '-m', a, from]); throw new AppError(cloud && old.there ? `En GitHub ya se llama ${to}, pero no pude cambiarla en esta PC.` : 'No pude cambiar el nombre.', r.err); }
    }
    if (cloud && old.there) await git(cwd, ['branch', `--set-upstream-to=origin/${to}`, to]);
    else await git(cwd, ['branch', '--unset-upstream', to]); // queda como rama nueva, sin subir
  }
}

async function remove(cwd, name, { here, there }) {
  if (name === await main(cwd)) throw new AppError(`${name} es la rama principal y no se puede eliminar.`);
  if (there) await G.fetch(cwd);
  const t = await tips(cwd, name), s = await G.status(cwd), res = { here: '', there: '' };
  if (here && t.here) {
    if (s.branch === name) {
      if (s.merging || s.conflict) throw new AppError('Termina primero la combinación o los conflictos pendientes.');
      await G.switchTo(cwd, await main(cwd)); // si algún cambio sin commit estorba, Git se niega y no se elimina nada
    }
  }
  if (there && t.there) {
    online(await git(cwd, ['push', `--force-with-lease=refs/heads/${name}:${t.there}`, 'origin', `:refs/heads/${name}`], { timeout: 120000 }), 'eliminar la rama');
    res.there = t.there;
  }
  if (here && t.here) {
    const r = await git(cwd, ['branch', '-D', name]);
    if (r.code !== 0) throw new AppError(/worktree|checked out/i.test(r.err) ? 'Esa rama está abierta en otra carpeta de este proyecto.' : 'No pude eliminar la rama en esta PC.', r.err);
    res.here = t.here;
  }
  return res;
}
// Deshacer: vuelve a crear la rama donde estaba.
async function restore(cwd, name, { here, there }) {
  for (const x of [here, there]) if (x && !/^[0-9a-f]{40}$/.test(x)) throw new AppError('No puedo recuperar esa rama.');
  if (there) online(await git(cwd, ['push', 'origin', `${there}:refs/heads/${name}`], { timeout: 120000 }), 'recuperar la rama');
  if (here) {
    const r = await git(cwd, ['branch', '--no-track', name, here]);
    if (r.code !== 0) throw new AppError('No pude recuperar la rama.', r.err);
    if (there) await git(cwd, ['branch', `--set-upstream-to=origin/${name}`, name]);
  }
}
module.exports = { about, rename, remove, restore };
