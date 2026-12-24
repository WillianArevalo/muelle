// Cuenta de GitHub: perfil, repositorios, clonar y crear. Todo pasa por GitHub CLI: Muelle no ve la clave.
const fs = require('fs'), path = require('path');
const G = require('./git'), V = require('./review'), { gh, api } = require('./actions');
const { git, AppError } = G;

// Las descargas y subidas de esta página usan la misma cuenta que se ve en ella.
const AUTH = () => (process.env.MUELLE_GH ? [] : ['-c', 'credential.https://github.com.helper=', '-c', 'credential.https://github.com.helper=!gh auth git-credential']);
const QUERY = `query($from:DateTime,$to:DateTime){viewer{login name bio avatarUrl(size:160) followers{totalCount} contributionsCollection(from:$from,to:$to){contributionYears contributionCalendar{totalContributions weeks{contributionDays{date contributionCount contributionLevel}}}} organizations(first:50){nodes{login name viewerCanCreateRepositories}}}}`;
const LEVEL = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };

async function avatar(url) {
  // La ventana no carga nada de internet: la foto se baja aquí y se le pasa lista.
  if (!/^https:\/\/avatars\.githubusercontent\.com\//.test(url || '')) return '';
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) }), type = r.headers.get('content-type') || '';
    if (!r.ok || !/^image\/(png|jpeg|gif|webp)$/.test(type)) return '';
    const b = Buffer.from(await r.arrayBuffer());
    return b.length < 1e6 ? `data:${type};base64,${b.toString('base64')}` : '';
  } catch { return ''; }
}
async function account(year) {
  const range = year ? ['-f', `from=${+year}-01-01T00:00:00Z`, '-f', `to=${+year}-12-31T23:59:59Z`] : [];
  const v = JSON.parse(await api('graphql', ['-f', `query=${QUERY}`, ...range])).data.viewer, c = v.contributionsCollection;
  return {
    login: v.login, name: v.name || v.login, bio: v.bio || '', followers: v.followers.totalCount, avatar: await avatar(v.avatarUrl), years: c.contributionYears, total: c.contributionCalendar.totalContributions,
    weeks: c.contributionCalendar.weeks.map((w) => w.contributionDays.map((d) => [d.date, d.contributionCount, LEVEL[d.contributionLevel] || 0])),
    orgs: v.organizations.nodes.filter(Boolean).map((o) => ({ login: o.login, name: o.name || o.login, create: !!o.viewerCanCreateRepositories })),
  };
}
async function repos() {
  const all = [];
  for (let page = 1; page <= 20; page++) {
    const l = JSON.parse(await api(`user/repos?affiliation=owner,collaborator,organization_member&per_page=100&sort=pushed&page=${page}`));
    all.push(...l.map((r) => ({ full: r.full_name, name: r.name, owner: r.owner.login, private: r.private, archived: r.archived, fork: r.fork, about: r.description || '', lang: r.language || '', at: Date.parse(r.pushed_at || r.created_at) || 0, size: r.size })));
    if (l.length < 100) break;
  }
  return all;
}

const slugOf = (url) => ((url.trim().match(/^(?:https?:\/\/(?:[^@/]*@)?|ssh:\/\/(?:[^@/]*@)?|git@)(?:www\.|ssh\.)?github\.com(?::\d+)?[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i) || [])[1] || '').toLowerCase();
// Con qué repositorio está conectado cada proyecto de la carpeta. "": sin conexión a ningún sitio.
async function links(root, rels) {
  const out = {};
  await Promise.all(rels.map(async (rel) => { const u = (await git(path.join(root, rel), ['config', '--get', 'remote.origin.url'])).out.trim(); out[rel] = u ? slugOf(u) || 'otro' : ''; }));
  return out;
}
// Carpetas que parecen un proyecto y todavía no usan Git.
const MARKS = ['package.json', 'composer.json', 'artisan', 'pubspec.yaml', 'requirements.txt', 'pyproject.toml', 'manage.py', 'index.html', 'index.php', 'go.mod', 'Cargo.toml', 'pom.xml', 'build.gradle'];
function loose(root) {
  const found = [], skip = new Set(['node_modules', 'vendor']);
  const holds = (d, n) => { let l; try { l = fs.readdirSync(d, { withFileTypes: true }); } catch { return false; } return l.some((e) => e.name === '.git' || (n && e.isDirectory() && !skip.has(e.name) && holds(path.join(d, e.name), n - 1))); };
  const walk = (d, depth) => {
    let l; try { l = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of l) {
      if (!e.isDirectory() || skip.has(e.name) || e.name.startsWith('.')) continue;
      const p = path.join(d, e.name);
      if (fs.existsSync(path.join(p, '.git'))) continue;
      if (MARKS.some((m) => fs.existsSync(path.join(p, m)))) { if (!holds(p, 2)) found.push(path.relative(root, p).split(path.sep).join('/')); } else if (depth < 2) walk(p, depth + 1);
    }
  };
  if (root) walk(root, 1);
  return found.sort();
}

async function clone(root, full, group) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(full) || /\/\.{1,2}$/.test(full)) throw new AppError('Ese repositorio no es válido.');
  if (group && (!/^[^\\/:*?"<>|]+$/.test(group) || /^\.+$/.test(group) || !fs.existsSync(path.join(root, group)))) throw new AppError('Esa carpeta ya no existe.');
  const rel = path.posix.join(group || '', full.split('/')[1]), to = path.join(root, rel);
  if (fs.existsSync(to)) throw new AppError(`Ya hay una carpeta ${rel} en tu carpeta de trabajo.`);
  const r = await git(root, [...AUTH(), 'clone', '--quiet', `https://github.com/${full}.git`, to], { timeout: 900000 });
  if (r.code !== 0) {
    if (r.timedOut) fs.rmSync(to, { recursive: true, force: true }); // la carpeta no existía antes: es solo la descarga a medias
    throw new AppError(r.timedOut ? 'La descarga tardó demasiado y la detuve.' : /not found/i.test(r.err) ? 'Tu cuenta ya no tiene acceso a ese repositorio.' : /Filename too long/i.test(r.err) ? 'Windows no aceptó alguna ruta por ser muy larga.' : 'No pude clonar el repositorio.', r.err);
  }
  return rel;
}

const plain = (p) => '/' + p.replace(/([\\*?[\]!#])/g, '\\$1').replace(/ $/, '\\ ');
async function firstCommit(cwd, isPrivate) {
  const f = path.join(cwd, '.gitignore'), ignored = async (p) => (await git(cwd, ['check-ignore', '-q', '--no-index', p])).code === 0, add = [];
  const has = (n) => fs.existsSync(path.join(cwd, n));
  for (const [p, line, on] of [['node_modules/x', 'node_modules/', true], ['vendor/x', '/vendor/', has('composer.json')], ['.venv/x', '.venv/', has('.venv')], ['venv/x', 'venv/', has('venv')], ['__pycache__/x', '__pycache__/', has('requirements.txt') || has('manage.py') || has('pyproject.toml')], ['.env', '.env', true]]) if (on && !(await ignored(p))) add.push(line);
  const put = (l) => { const old = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : ''; fs.writeFileSync(f, old + (old && !old.endsWith('\n') ? '\n' : '') + l.join('\n') + '\n'); };
  if (add.length) put(add);
  let s = await G.status(cwd); const secret = s.files.filter((x) => x.sensitive).map((x) => x.path);
  if (secret.length) { put(secret.map(plain)); s = await G.status(cwd); if (s.files.some((x) => x.sensitive)) throw new AppError('Hay archivos con claves que no pude dejar fuera. Agrégalos a .gitignore y vuelve a intentar.', s.files.filter((x) => x.sensitive).map((x) => x.path).join('\n')); }
  const huge = s.files.filter((x) => x.huge).map((x) => x.path);
  if (huge.length) throw new AppError('Hay archivos de más de 95 MB y GitHub no los acepta. Agrégalos a .gitignore y vuelve a intentar.', huge.join('\n'));
  if (!isPrivate) {
    let t = ''; for (const x of s.files.slice(0, 2000)) { t += await G.diff(cwd, x) + '\n'; if (t.length > 2e7) break; }
    keys(t);
  }
  await G.commit(cwd, s.files, 'feat: primer commit');
  return secret;
}
function keys(patch) {
  const l = V.scan(patch).filter((x) => /clave/i.test(x.what));
  if (l.length) throw new AppError('Parece que hay claves escritas en el código, y en un repositorio público las vería cualquiera. Créalo como privado o quítalas primero.', l.map((x) => `${x.file}, línea ${x.line}: ${x.what}`).join('\n'));
}

// Qué conviene saber antes de subir un proyecto que ya usa Git.
async function check(cwd) {
  const s = await G.status(cwd), has = await G.hasHead(cwd);
  const old = has ? (await git(cwd, ['-c', 'core.quotepath=off', 'log', '--diff-filter=A', '--name-only', '--format=', 'HEAD'])).out.split('\n').filter((x) => x && G.SENSITIVE.test(x)) : [];
  return { branch: s.branch, changes: s.files.length, commits: has ? +(await git(cwd, ['rev-list', '--count', 'HEAD'])).out.trim() : 0, secret: [...new Set(old)].slice(0, 30) };
}
async function publish(cwd, { owner, name, isPrivate }, me) {
  if (!/^[\w.-]{1,100}$/.test(name) || /^\.{1,2}$/.test(name)) throw new AppError('El nombre solo puede llevar letras sin tilde, números, guiones y puntos.');
  if (!/^[\w-]+$/.test(owner)) throw new AppError('Esa cuenta no es válida.');
  const fresh = !fs.existsSync(path.join(cwd, '.git'));
  if (!fresh && (await git(cwd, ['config', '--get', 'remote.origin.url'])).out.trim()) throw new AppError('Este proyecto ya está conectado a un repositorio.');
  let left = [];
  if (fresh) { const r = await git(cwd, ['init', '-q', '-b', 'main']); if (r.code !== 0) throw new AppError('No pude preparar la carpeta para Git.', r.err); }
  try {
    if (!(await G.hasHead(cwd))) left = await firstCommit(cwd, isPrivate);
    else if (!isPrivate) keys((await git(cwd, ['log', '-p', '--no-color', '--no-ext-diff', '--format=', 'HEAD'], { max: 3e7, timeout: 120000 })).out);
  } catch (e) { if (fresh) fs.rmSync(path.join(cwd, '.git'), { recursive: true, force: true }); throw e; } // vuelve a ser una carpeta sin Git
  const s = await G.status(cwd, false);
  if (s.branch === '(detached)') throw new AppError('No estás en ninguna rama. Elige una antes de subir.');
  const r = await gh(['api', '-X', 'POST', owner === me ? 'user/repos' : `orgs/${owner}/repos`, '-f', `name=${name}`, '-F', `private=${!!isPrivate}`]), t = r.err + r.out;
  if (r.code !== 0) throw new AppError(/already exists/i.test(t) ? `${owner} ya tiene un repositorio llamado ${name}.` : /HTTP 40[34]/.test(t) ? `Tu cuenta no tiene permiso para crear repositorios en ${owner}.` : 'GitHub no pudo crear el repositorio.', t.trim());
  const full = JSON.parse(r.out).full_name;
  const a = await git(cwd, ['remote', 'add', 'origin', `https://github.com/${full}.git`]);
  const p = a.code === 0 ? await git(cwd, [...AUTH(), 'push', '-u', 'origin', `refs/heads/${s.branch}:refs/heads/${s.branch}`], { timeout: 900000 }) : a;
  if (p.code !== 0) throw new AppError(`El repositorio ${full} ya está creado, pero no se pudieron subir los archivos. ${/GH013|push protection/i.test(p.err) ? 'GitHub detectó una clave en los commits.' : /GH001|file size limit/i.test(p.err) ? 'Hay un archivo de más de 100 MB.' : 'Abre el proyecto y usa Publicar rama.'}`, p.err);
  return { full, left };
}
module.exports = { account, repos, links, loose, clone, check, publish, slugOf };
