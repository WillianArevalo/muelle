const fs = require('fs');
const os = require('os');
const path = require('path');
const { run } = require('./run');

const ENV = { GIT_TERMINAL_PROMPT: '0', GIT_LITERAL_PATHSPECS: '1', LC_ALL: 'C', LANGUAGE: 'en', GIT_MERGE_AUTOEDIT: 'no' };
const git = (cwd, args, opt = {}) => run('git', args, { cwd, ...opt, env: { ...ENV, ...opt.env } });

class AppError extends Error {
  constructor(message, detail = '', kind = '') { super(message); this.detail = detail; this.kind = kind; }
}

const HINTS = [
  [/not found.*git|ENOENT/i, 'No encuentro Git en esta computadora.'],
  [/non-fast-forward|fetch first|\[rejected\]/i, 'GitHub tiene commits que tú no tienes. Trae los cambios y vuelve a subir.', 'behind'],
  [/Authentication failed|could not read (Username|Password)|Permission denied \(publickey|terminal prompts disabled/i, 'GitHub no aceptó tus credenciales. Haz un push desde VS Code una vez para iniciar sesión y vuelve a intentar.'],
  [/Repository not found/i, 'El repositorio no existe en GitHub o tu cuenta no tiene acceso.'],
  [/GH001|exceeds GitHub's file size limit/i, 'Hay un archivo de más de 100 MB y GitHub no lo acepta.'],
  [/GH013|push protection/i, 'GitHub bloqueó el push: detectó una clave o contraseña en el commit.'],
  [/CONFLICT|Automatic merge failed/i, 'Hay conflictos. Resuélvelos en VS Code y haz commit, o cancela la combinación.', 'conflict'],
  [/would be overwritten|commit your changes or stash/i, 'Tienes cambios sin commit que se perderían. Haz commit primero.'],
  [/Could not resolve host|unable to access|Connection (timed out|refused)/i, 'No hay conexión con GitHub. Revisa tu internet.'],
  [/user\.email|tell me who you are/i, 'Git no sabe quién eres. Configura tu nombre y correo en Git.'],
  [/index\.lock/i, 'Otro programa está usando Git en este proyecto. Espera un momento y reintenta.'],
  [/no tracking information|couldn't find remote ref/i, 'Esta rama todavía no existe en GitHub. Súbela primero.'],
];
function fail(r, fallback) {
  const text = (r.err + '\n' + r.out).trim();
  if (r.missing) throw new AppError('No encuentro Git en esta computadora.');
  if (r.timedOut) throw new AppError('Git tardó demasiado y lo detuve.', text);
  const h = HINTS.find(([re]) => re.test(text));
  throw new AppError(h ? h[1] : fallback, text, h && h[2]);
}
async function must(cwd, args, fallback, opt) {
  const r = await git(cwd, args, opt);
  if (r.code !== 0) fail(r, fallback);
  return r;
}

// Busca repos hasta dos niveles bajo la carpeta de trabajo.
function scan(root) {
  const found = [];
  const skip = new Set(['node_modules', 'vendor', '.git']);
  const walk = (dir, depth) => {
    let list;
    try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      if (!e.isDirectory() || skip.has(e.name)) continue;
      const p = path.join(dir, e.name);
      if (fs.existsSync(path.join(p, '.git'))) found.push(path.relative(root, p).split(path.sep).join('/'));
      else if (depth < 2) walk(p, depth + 1);
    }
  };
  walk(root, 1);
  return found.sort((a, b) => path.basename(a).localeCompare(path.basename(b), 'es', { sensitivity: 'base' }));
}

const SENSITIVE = /(^|\/)(\.env(?!\.(example|sample|dist)$)(\..+)?|auth\.json|\.npmrc|id_(rsa|ed25519|ecdsa))$|\.(pem|key|p12|pfx|ppk|jks|keystore|sql|sqlite|sql\.gz)$/i;

function parseStatus(z) {
  const s = { branch: '', upstream: '', ahead: 0, behind: 0, files: [], conflict: false };
  const t = z.split('\0');
  for (let i = 0; i < t.length; i++) {
    const l = t[i];
    if (!l) continue;
    if (l[0] === '#') {
      if (l.startsWith('# branch.head ')) s.branch = l.slice(14);
      else if (l.startsWith('# branch.upstream ')) s.upstream = l.slice(18);
      else if (l.startsWith('# branch.ab ')) { const m = l.match(/\+(\d+) -(\d+)/); s.ahead = +m[1]; s.behind = +m[2]; }
      continue;
    }
    if (l[0] === '?') { s.files.push({ path: l.slice(2), kind: 'new', untracked: true, wt: true }); continue; }
    const n = l[0] === '1' ? 8 : l[0] === '2' ? 9 : l[0] === 'u' ? 10 : 0;
    if (!n) continue;
    const p = l.split(' ');
    const f = { path: p.slice(n).join(' '), kind: 'edit', wt: p[1][1] !== '.' };
    if (l[0] === '2') { f.from = t[++i]; f.kind = 'move'; }
    else if (l[0] === 'u') { f.kind = 'conflict'; f.wt = true; s.conflict = true; }
    else if (p[1].includes('D')) f.kind = 'del';
    else if (p[1][0] === 'A') f.kind = 'new';
    s.files.push(f);
  }
  for (const f of s.files) f.sensitive = f.kind !== 'del' && SENSITIVE.test(f.path);
  return s;
}

async function status(cwd, all = true) {
  const r = await must(cwd, ['--no-optional-locks', 'status', '--porcelain=v2', '-z', '--branch', '--untracked-files=all'], 'No pude leer el estado del repositorio.');
  const s = parseStatus(r.out);
  if (all) {
    for (const f of s.files) {
      if (f.kind === 'del') continue;
      try { const b = fs.statSync(path.join(cwd, f.path)).size; if (b > 95e6) f.huge = true; } catch {}
    }
    const g = await git(cwd, ['rev-parse', '-q', '--verify', 'MERGE_HEAD']);
    s.merging = g.code === 0;
    if (!s.upstream && s.branch) {
      const c = await git(cwd, ['rev-list', '--count', 'HEAD', '--not', '--remotes']);
      s.ahead = c.code === 0 ? +c.out.trim() : 0;
    }
  }
  return s;
}

const hasHead = async (cwd) => (await git(cwd, ['rev-parse', '-q', '--verify', 'HEAD'])).code === 0;

async function diff(cwd, f) {
  let r;
  if (f.untracked || !(await hasHead(cwd))) r = await git(cwd, ['diff', '--no-color', '--no-ext-diff', '--no-index', '--', '/dev/null', f.path], { max: 2e6 });
  else r = await git(cwd, ['diff', '--no-color', '--no-ext-diff', '-M', 'HEAD', '--', ...(f.from ? [f.from] : []), f.path], { max: 2e6 });
  return r.out.slice(0, 400000);
}

async function commit(cwd, files, message) {
  if (!files.length) throw new AppError('Marca al menos un archivo.');
  if (!message.trim()) throw new AppError('El commit necesita un mensaje.');
  const list = (a) => a.join('\0') + '\0';
  const st = await status(cwd);
  const toAdd = files.filter((f) => f.wt).map((f) => f.path);
  if (st.merging && files.length < st.files.length) throw new AppError('Estás terminando una combinación: marca todos los archivos para hacer el commit.');
  if (toAdd.length) await must(cwd, ['add', '-A', '--pathspec-from-file=-', '--pathspec-file-nul'], 'No pude agregar los archivos.', { input: list(toAdd), timeout: 180000 });
  const tmp = path.join(os.tmpdir(), `muelle-${process.pid}-${Date.now()}.txt`);
  fs.writeFileSync(tmp, message.trim() + '\n', 'utf8');
  try {
    // --only: lo que ya estuviera en "staged" y no marcaste, se queda como estaba.
    const args = ['commit', '-F', tmp];
    let input;
    if (!st.merging && (await hasHead(cwd))) {
      args.push('--only', '--pathspec-from-file=-', '--pathspec-file-nul');
      input = list(files.flatMap((f) => (f.from ? [f.from, f.path] : [f.path])));
    }
    await must(cwd, args, 'Git no pudo hacer el commit.', { input, timeout: 300000 });
  } finally { fs.rmSync(tmp, { force: true }); }
}

async function push(cwd) {
  const s = await status(cwd, false);
  if (s.branch === '(detached)') throw new AppError('No estás en ninguna rama. Elige una antes de subir.');
  // Con upstream de otro nombre, "git push" a secas falla; siempre se sube a la rama del mismo nombre.
  await must(cwd, ['push', '-u', 'origin', `refs/heads/${s.branch}:refs/heads/${s.branch}`], 'No se pudo subir a GitHub.', { timeout: 300000 });
}
async function pull(cwd) {
  const s = await status(cwd, false);
  await must(cwd, ['pull', '--no-rebase', '--no-edit', 'origin', s.branch], 'No se pudieron traer los cambios.', { timeout: 300000 });
}
const fetch = (cwd) => git(cwd, ['fetch', '--quiet', 'origin'], { timeout: 45000, env: { GCM_INTERACTIVE: 'never' } });
const abortMerge = (cwd) => must(cwd, ['merge', '--abort'], 'No pude cancelar la combinación.');

async function branches(cwd) {
  const r = await git(cwd, ['for-each-ref', '--sort=-committerdate', '--format=%(refname)', 'refs/heads', 'refs/remotes/origin']);
  const seen = new Set();
  for (const l of r.out.split('\n')) {
    const n = l.trim().replace(/^refs\/(heads|remotes\/origin)\//, '');
    if (n && n !== 'HEAD') seen.add(n);
  }
  return [...seen];
}
const validBranch = (b) => /^[\w][\w./-]*$/.test(b) && !b.includes('..');
async function switchTo(cwd, name, create) {
  if (!validBranch(name)) throw new AppError('Ese nombre de rama no es válido. Usa letras, números, guiones y /.');
  await must(cwd, create ? ['switch', '-c', name] : ['switch', name], create ? 'No pude crear la rama.' : 'No pude cambiar de rama.');
}

async function log(cwd, n = 30) {
  const r = await git(cwd, ['log', `-${n}`, '--format=%h%x1f%s%x1f%an%x1f%ct']);
  return r.out.split('\n').filter(Boolean).map((l) => { const [hash, subject, author, t] = l.split('\x1f'); return { hash, subject, author, at: +t * 1000 }; });
}
// Commits que todavía no están en GitHub, del más nuevo al más viejo.
async function unsent(cwd, format = '%h') {
  const up = (await git(cwd, ['rev-parse', '-q', '--verify', '@{u}'])).code === 0;
  const r = await git(cwd, ['log', `--format=${format}`, ...(up ? ['@{u}..HEAD'] : ['HEAD', '--not', '--remotes'])]);
  return r.code === 0 ? r.out.split('\n').filter(Boolean) : [];
}
// Quita commits sin subir y deja su contenido como cambios sin commit. No toca ningún archivo:
// los commits que se quedan se rehacen aparte y solo al final se mueve la rama.
async function undo(cwd, hashes) {
  const s = await status(cwd), list = await unsent(cwd, '%H');
  if (s.merging || s.conflict) throw new AppError('Termina primero la combinación o los conflictos pendientes.');
  if (!list.length) throw new AppError('El último commit ya está en GitHub, no lo puedo deshacer desde aquí.');
  const pick = new Set((hashes && hashes.length ? hashes : [list[0]]).map((x) => /^[0-9a-f]{4,40}$/.test(x) && list.find((l) => l.startsWith(x))));
  if (pick.has(undefined) || pick.has(false)) throw new AppError('Uno de esos commits ya está en GitHub, no lo puedo deshacer desde aquí.');
  const range = list.slice(0, Math.max(...[...pick].map((x) => list.indexOf(x))) + 1).reverse();
  const base = await git(cwd, ['rev-parse', '-q', '--verify', `${range[0]}^`]);
  if (base.code !== 0) throw new AppError('El primer commit del proyecto no se puede deshacer desde aquí.');
  if ((await git(cwd, ['rev-list', '--merges', `${base.out.trim()}..HEAD`])).out.trim()) throw new AppError('Entre esos commits hay una combinación de ramas, y no se pueden separar sin riesgo. Elige solo commits posteriores a ella.');
  let head = base.out.trim();
  for (const c of range) {
    if (pick.has(c)) continue;
    const m = await git(cwd, ['merge-tree', '--write-tree', '--name-only', '--no-messages', `--merge-base=${c}^`, head, c]);
    const [info, body] = await Promise.all([git(cwd, ['log', '-1', '--format=%s%x1f%an%x1f%ae%x1f%aI', c]), git(cwd, ['log', '-1', '--format=%B', c])]);
    const [subject, name, email, date] = info.out.trim().split('\x1f');
    if (m.code === 1) throw new AppError(`"${subject}" depende de lo que quieres quitar. Marca también ese commit.`, m.out.split('\n').slice(1).join('\n').trim());
    if (m.code !== 0) fail(m, 'No pude separar esos commits.');
    const r = await must(cwd, ['commit-tree', m.out.trim().split('\n')[0], '-p', head, '-F', '-'], 'No pude separar esos commits.', { input: body.out, env: { GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_AUTHOR_DATE: date } });
    head = r.out.trim();
  }
  await must(cwd, ['reset', '--soft', head], 'No pude deshacer el commit.');
  return pick.size;
}
// Commits de todas las ramas en los últimos días. "mine" marca los del usuario configurado en Git.
async function activity(cwd, days = 90) {
  const [r, mail, name] = await Promise.all([
    git(cwd, ['log', '--date-order', '--branches', '--remotes', '--no-merges', '-3000', `--since=${+days}.days.ago`, '--format=%h%x1f%s%x1f%an%x1f%ae%x1f%ct']),
    git(cwd, ['config', 'user.email']), git(cwd, ['config', 'user.name']),
  ]);
  const me = [mail.out, name.out].map((x) => x.trim().toLowerCase()).filter(Boolean);
  return r.out.split('\n').filter(Boolean).map((l) => {
    const [hash, subject, author, email, t] = l.split('\x1f');
    return { hash, subject, author, at: +t * 1000, mine: me.includes(email.toLowerCase()) || me.includes(author.toLowerCase()) };
  });
}
const lastAt = async (cwd) => +(await git(cwd, ['log', '-1', '--branches', '--remotes', '--format=%ct'])).out.trim() * 1000 || 0;

async function show(cwd, hash) {
  if (!/^[0-9a-f]{4,40}$/.test(hash)) throw new AppError('Ese commit no es válido.');
  const [head, stat, patch] = await Promise.all([
    must(cwd, ['show', '-s', '--format=%an%x1f%ct%x1f%B', hash], 'No encuentro ese commit.'),
    git(cwd, ['-c', 'core.quotepath=off', 'show', '--format=', '--numstat', '--no-renames', '--first-parent', hash]),
    git(cwd, ['-c', 'core.quotepath=off', 'show', '--format=', '--no-color', '--no-ext-diff', '--no-renames', '--first-parent', hash], { max: 2e6 }),
  ]);
  const [author, t, body] = head.out.split('\x1f');
  const files = stat.out.split('\n').filter(Boolean).map((l) => { const [add, del, ...p] = l.split('\t'); return { path: p.join('\t'), add: +add || 0, del: +del || 0, bin: add === '-' }; });
  return { hash, author, at: +t * 1000, message: body.trim(), files, patch: patch.out.slice(0, 400000) };
}

// Página web del repositorio, sin usuario ni token.
async function webUrl(cwd) {
  const find = async (...a) => (await git(cwd, a)).out.trim().match(/^(?:https?:\/\/(?:[^@/]*@)?|ssh:\/\/(?:[^@/]*@)?|git@)([\w.-]+)[:/]([\w./-]+?)(?:\.git)?\/?$/);
  // Git puede cambiar la dirección con "insteadOf"; si así no se reconoce, vale la que está escrita.
  const m = await find('remote', 'get-url', 'origin') || await find('config', '--get', 'remote.origin.url');
  return m ? `https://${m[1]}/${m[2]}` : '';
}
// ---------- pasar cambios a otra rama ----------
// Todo pasa por "git stash", así que si algo sale mal los cambios siguen guardados.
const nul = (a) => a.join('\0') + '\0';
const APART = 'muelle-apartado:';
const stashes = async (cwd) => (await git(cwd, ['stash', 'list', '--format=%H%x1f%gs%x1f%ct'])).out.split('\n').filter(Boolean).map((l, i) => { const [hash, msg, t] = l.split('\x1f'); return { ref: `stash@{${i}}`, hash, msg: msg.replace(/^On [^:]*: /, ''), at: +t * 1000 }; });
async function stash(cwd, files, msg) {
  const before = (await stashes(cwd)).length;
  const opt = { timeout: 180000 }, args = ['stash', 'push', '-u', '-m', msg];
  if (files) { args.push('--pathspec-from-file=-', '--pathspec-file-nul'); opt.input = nul(files.flatMap((f) => (f.from ? [f.from, f.path] : [f.path]))); }
  else opt.env = { GIT_LITERAL_PATHSPECS: '0' }; // con rutas literales, Git no quita los archivos nuevos al apartarlos
  await must(cwd, args, 'No pude apartar los cambios.', opt);
  const l = await stashes(cwd);
  if (l.length !== before + 1) throw new AppError('No pude apartar los cambios.');
  return l[0].hash;
}
async function pop(cwd, hash) {
  const s = (await stashes(cwd)).find((x) => x.hash === hash);
  return s ? git(cwd, ['stash', 'pop', s.ref], { timeout: 180000 }) : { code: 1, out: '', err: 'No encuentro los cambios apartados.' };
}

// Los archivos marcados quedan sin commit en la rama elegida. El resto se aparta y se puede recuperar.
async function moveChanges(cwd, files, name, create) {
  if (!validBranch(name)) throw new AppError('Ese nombre de rama no es válido. Usa letras, números, guiones y /.');
  const s = await status(cwd);
  if (s.merging || s.conflict) throw new AppError('Termina primero la combinación o los conflictos pendientes.');
  if (!(await hasHead(cwd))) throw new AppError('Haz primero un commit en este proyecto.');
  if (s.branch === '(detached)' && !create) throw new AppError('No estás en ninguna rama. Crea una nueva para estos cambios.');
  if (name === s.branch) throw new AppError(`Ya estás en ${name}.`);
  const exists = (await git(cwd, ['rev-parse', '-q', '--verify', `refs/heads/${name}`])).code === 0;
  if (create && exists) throw new AppError(`La rama ${name} ya existe. Elígela en la lista.`);
  const want = new Set(files.map((f) => f.path));
  const sel = s.files.filter((f) => want.has(f.path)), rest = s.files.filter((f) => !want.has(f.path));
  if (!sel.length) throw new AppError('Marca al menos un archivo.');
  await must(cwd, ['reset', '-q'], 'No pude preparar los archivos.');
  const away = rest.length ? await stash(cwd, rest, APART + s.branch) : null;
  const undoAway = async () => { if (away) await pop(cwd, away); };
  if (create) {
    const r = await git(cwd, ['switch', '-c', name]);
    if (r.code !== 0) { await undoAway(); fail(r, 'No pude crear la rama.'); }
    return { apart: rest.length };
  }
  let mine;
  try { mine = await stash(cwd, null, 'muelle-mudanza:' + s.branch); } catch (e) { await undoAway(); throw e; }
  const sw = await git(cwd, ['switch', name], { timeout: 180000 });
  if (sw.code !== 0) { await pop(cwd, mine); await undoAway(); fail(sw, 'No pude cambiar de rama.'); }
  const had = new Set(sel.filter((f) => fs.existsSync(path.join(cwd, f.path))).map((f) => f.path));
  const r = await pop(cwd, mine);
  if (r.code !== 0) {
    // Chocan con lo que hay en esa rama: se deja todo exactamente como estaba.
    await git(cwd, ['reset', '-q', '--hard']);
    for (const f of sel) if (!had.has(f.path) && (await git(cwd, ['ls-files', '--error-unmatch', '--', f.path])).code !== 0) fs.rmSync(path.join(cwd, f.path), { force: true });
    await must(cwd, ['switch', s.branch], `Los cambios están a salvo en "git stash", pero no pude volver a ${s.branch}.`);
    const back = await pop(cwd, mine);
    if (back.code !== 0) throw new AppError('Los cambios están a salvo en "git stash", pero no pude devolverlos solos. Recupéralos en VS Code.', back.err);
    await undoAway();
    throw new AppError(`Estos cambios chocan con lo que ya hay en ${name}. No moví nada.`, r.out + r.err);
  }
  return { apart: rest.length };
}
// Cambia de rama y deja guardados en la actual los archivos sin commit.
async function leave(cwd, name) {
  if (!validBranch(name)) throw new AppError('Ese nombre de rama no es válido. Usa letras, números, guiones y /.');
  const s = await status(cwd);
  if (s.merging || s.conflict) throw new AppError('Termina primero la combinación o los conflictos pendientes.');
  if (s.branch === '(detached)') throw new AppError('No estás en ninguna rama, así que no hay dónde dejar los archivos.');
  if (!(await hasHead(cwd))) throw new AppError('Haz primero un commit en este proyecto.');
  const kept = s.files.length ? await stash(cwd, null, APART + s.branch) : null;
  const r = await git(cwd, ['switch', name], { timeout: 180000 });
  if (r.code !== 0) { if (kept) await pop(cwd, kept); fail(r, 'No pude cambiar de rama.'); }
  return { apart: s.files.length };
}
async function apart(cwd) {
  const l = (await stashes(cwd)).filter((x) => x.msg.startsWith(APART));
  return Promise.all(l.map(async (x) => ({ hash: x.hash, at: x.at, branch: x.msg.slice(APART.length), files: (await git(cwd, ['stash', 'show', '--include-untracked', '--name-only', x.ref])).out.split('\n').filter(Boolean).length })));
}
async function recover(cwd, hash) {
  const r = await pop(cwd, hash), t = r.err + r.out;
  if (r.code === 0) return;
  if (/CONFLICT/.test(t)) throw new AppError('Algunos archivos chocan. Resuélvelos en VS Code; la copia apartada se conserva por si la necesitas.', t);
  if (/already exists|overwritten|could not restore untracked/i.test(t)) throw new AppError('Tienes cambios en esos mismos archivos. Haz commit de ellos y vuelve a recuperar los apartados.', t);
  fail(r, 'No pude recuperar los cambios apartados.');
}

// ---------- despliegues programados: se sube un commit concreto, no lo que haya después ----------
async function tip(cwd, branch) {
  if (!validBranch(branch)) return null;
  const r = await git(cwd, ['log', '-1', '--format=%H%x1f%s', `refs/heads/${branch}`, '--']);
  if (r.code !== 0) return null;
  const [commit, subject] = r.out.trim().split('\x1f');
  return { commit, subject, pushed: await isPushed(cwd, commit, branch) };
}
const isPushed = async (cwd, commit, branch) => (await git(cwd, ['merge-base', '--is-ancestor', commit, `refs/remotes/origin/${branch}`])).code === 0;
async function pushCommit(cwd, commit, branch) {
  if (!validBranch(branch) || !/^[0-9a-f]{40}$/.test(commit)) throw new AppError('El commit programado no es válido.');
  await git(cwd, ['fetch', '--quiet', 'origin'], { timeout: 60000 });
  if (await isPushed(cwd, commit, branch)) return false;
  await must(cwd, ['push', 'origin', `${commit}:refs/heads/${branch}`], 'No se pudo subir a GitHub.', { timeout: 300000 });
  return true;
}
// Lo que cambiaría en GitHub al subir la rama actual.
async function unpushed(cwd) {
  for (const ref of ['@{u}', 'origin/HEAD', 'origin/main', 'origin/master']) {
    const b = await git(cwd, ['merge-base', 'HEAD', ref]);
    if (b.code === 0) return (await git(cwd, ['diff', '--no-color', '--no-ext-diff', b.out.trim(), 'HEAD'], { max: 6e6 })).out;
  }
  return '';
}
const tracksBuild = async (cwd) => !!(await git(cwd, ['ls-files', 'public/build'])).out;

module.exports = { SENSITIVE, unpushed, AppError, git, scan, parseStatus, status, diff, commit, push, pull, fetch, abortMerge, branches, switchTo, validBranch, log, unsent, undo, activity, lastAt, show, webUrl, moveChanges, leave, apart, recover, tip, pushCommit, hasHead, tracksBuild };
