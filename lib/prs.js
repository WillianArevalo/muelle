'use strict';
// Pull requests de un proyecto: verlos, crearlos y unirlos con la cuenta conectada en GitHub CLI.
const G = require('./git'), { gh, api } = require('./actions');
const { git, AppError, validBranch } = G;

const slug = (web) => { const m = String(web).match(/^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)$/); if (!m) throw new AppError('Este proyecto no está en GitHub.', '', 'gh-access'); return [m[1], m[2]]; };
const num = (n) => { if (!Number.isInteger(+n) || +n < 1) throw new AppError('Ese pull request no es válido.'); return +n; };
const FIELDS = 'number title body isDraft state headRefName baseRefName headRefOid author{login} createdAt updatedAt mergedAt additions deletions changedFiles mergeable mergeStateStatus reviewDecision isCrossRepository commits(last:1){totalCount nodes{commit{statusCheckRollup{contexts(first:50){nodes{__typename ... on CheckRun{name status conclusion} ... on StatusContext{context state}}}}}}}';
const QUERY = `query($o:String!,$r:String!){repository(owner:$o,name:$r){viewerPermission defaultBranchRef{name} mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed open:pullRequests(states:OPEN,first:40,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{${FIELDS}}} done:pullRequests(states:[MERGED,CLOSED],first:20,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{number title body state isDraft headRefName baseRefName headRefOid author{login} createdAt updatedAt mergedAt additions deletions changedFiles isCrossRepository}}}}`;
// Ramas que se quedan aunque se unan: ahí se juntan los cambios de otras.
const USUAL = /^(main|master|dev|develop|desarrollo|staging|production|produccion)$/i;

function checkOf(c) {
  if (c.__typename === 'StatusContext') return { name: c.context, state: { SUCCESS: 'ok', PENDING: 'run', EXPECTED: 'wait' }[c.state] || 'fail' };
  return { name: c.name, state: c.status !== 'COMPLETED' ? (c.status === 'IN_PROGRESS' ? 'run' : 'wait') : c.conclusion === 'SUCCESS' ? 'ok' : /^(SKIPPED|NEUTRAL)$/.test(c.conclusion) ? 'skip' : c.conclusion === 'CANCELLED' ? 'cancel' : 'fail' };
}
function prOf(x) {
  const last = x.commits && x.commits.nodes[0], roll = last && last.commit.statusCheckRollup, checks = roll ? roll.contexts.nodes.filter(Boolean).map(checkOf) : [];
  const has = (...s) => checks.some((c) => s.includes(c.state));
  return {
    n: x.number, title: x.title, body: (x.body || '').replace(/\r/g, ''), draft: x.isDraft, state: x.state, from: x.headRefName, to: x.baseRefName, sha: x.headRefOid, who: (x.author || {}).login || '', fork: x.isCrossRepository,
    at: Date.parse(x.mergedAt || x.updatedAt), add: x.additions, del: x.deletions, files: x.changedFiles, commits: x.commits ? x.commits.totalCount : 0, checks,
    test: !checks.length ? '' : has('fail', 'cancel') ? 'fail' : has('run', 'wait') ? 'run' : 'ok', clash: x.mergeable === 'CONFLICTING', unsure: x.mergeable === 'UNKNOWN', blocked: x.mergeStateStatus === 'BLOCKED', review: x.reviewDecision || '',
  };
}
async function list(web) {
  const [o, r] = slug(web), j = JSON.parse(await api('graphql', ['-f', `query=${QUERY}`, '-f', `o=${o}`, '-f', `r=${r}`])), x = j.data && j.data.repository;
  if (!x) throw new AppError('Tu cuenta de GitHub no tiene acceso a este repositorio.', '', 'gh-access');
  const main = (x.defaultBranchRef || {}).name || 'main', open = x.open.nodes.filter(Boolean).map(prOf), done = x.done.nodes.filter(Boolean).map(prOf), all = [...open, ...done].sort((a, b) => b.at - a.at);
  // La rama donde se juntan las mejoras antes de pasar a la principal, si el proyecto usa una.
  const join = (all.find((p) => p.to !== main && !p.fork) || {}).to || '';
  return { main, join, keep: [...new Set([main, ...all.map((p) => p.to)])], open, done, can: /^(ADMIN|MAINTAIN|WRITE)$/.test(x.viewerPermission || ''), how: x.mergeCommitAllowed ? 'merge' : x.squashMergeAllowed ? 'squash' : 'rebase' };
}
async function detail(web, n) {
  const [o, r] = slug(web), p = `repos/${o}/${r}/pulls/${num(n)}`;
  const [f, c] = (await Promise.all([api(p + '/files?per_page=100'), api(p + '/commits?per_page=100')])).map((t) => JSON.parse(t));
  return { n: +n, files: f.map((x) => ({ path: x.filename, add: x.additions, del: x.deletions, kind: { added: 'new', removed: 'del', renamed: 'move' }[x.status] || 'edit', patch: (x.patch || '').slice(0, 60000) })), commits: c.map((x) => ({ hash: x.sha.slice(0, 7), subject: x.commit.message.split('\n')[0], who: x.commit.author.name, at: Date.parse(x.commit.author.date) })) };
}

const has = async (cwd, ref) => (await git(cwd, ['rev-parse', '-q', '--verify', ref + '^{commit}'])).code === 0;
const isIn = async (cwd, a, b) => (await git(cwd, ['merge-base', '--is-ancestor', a, b])).code === 0;
const branch = (...l) => { for (const b of l) if (!validBranch(b || '')) throw new AppError('Esa rama no es válida.'); };

// Qué llevaría el pull request y si falta subir algo.
async function draft(cwd, from, to) {
  branch(from, to); await G.fetch(cwd);
  const here = `refs/heads/${from}`, there = `refs/remotes/origin/${from}`, base = `refs/remotes/origin/${to}`, local = await has(cwd, here), up = await has(cwd, there);
  if (!(await has(cwd, base))) throw new AppError(`La rama ${to} no está en GitHub.`);
  if (!local && !up) throw new AppError(`No encuentro la rama ${from}.`);
  const tip = local && !(up && await isIn(cwd, here, there)) ? here : there;
  if (local && up && tip === here && !(await isIn(cwd, there, here))) throw new AppError(`La rama ${from} tiene commits distintos en esta PC y en GitHub. Cámbiate a ella y usa Traer.`);
  const l = (await git(cwd, ['log', '--no-merges', '--format=%h%x1f%s%x1f%b%x1e', '-n', '200', `${base}..${tip}`])).out.split('\x1e').map((x) => x.trim()).filter(Boolean).map((x) => { const [hash, subject, body] = x.split('\x1f'); return { hash, subject, body: (body || '').replace(/^Co-Authored-By:.*$/gim, '').trim() }; });
  return { commits: l, push: tip === here && (!up || !(await isIn(cwd, here, there))), same: await isIn(cwd, tip, base) };
}
const say = (r, fallback) => { let t = (r.err + r.out).trim(); try { const j = JSON.parse(r.out); t = [j.message, ...(j.errors || []).map((e) => e.message || e.code)].filter(Boolean).join('. '); } catch {} return [t, fallback]; };
async function post(args, fallback, known = []) {
  const r = await gh(['api', ...args], { timeout: 45000 }); if (r.code === 0) return r.out.trim() ? JSON.parse(r.out) : {};
  const [t, f] = say(r, fallback);
  if (/gh auth login|HTTP 401|Bad credentials/i.test(r.err)) throw new AppError('Conecta tu cuenta de GitHub.', t, 'gh-login');
  const k = known.find(([re]) => re.test(t + r.err)); throw new AppError(k ? k[1] : /HTTP 40[34]/.test(r.err) ? 'Tu cuenta de GitHub no tiene permiso para hacer eso en este repositorio.' : f, t);
}
async function create(cwd, web, { from, to, title, body }) {
  const [o, r] = slug(web); branch(from, to); title = String(title || '').trim().slice(0, 250);
  if (from === to) throw new AppError('Elige dos ramas distintas.'); if (!title) throw new AppError('Escribe un título.');
  const d = await draft(cwd, from, to); if (d.same) throw new AppError(`${to} ya tiene todo lo de ${from}. No hay nada que unir.`);
  if (d.push) { const p = await git(cwd, ['push', '-u', 'origin', `refs/heads/${from}:refs/heads/${from}`], { timeout: 300000 }); if (p.code !== 0) throw new AppError(`No pude subir ${from} a GitHub.`, p.err); }
  const j = await post(['-X', 'POST', `repos/${o}/${r}/pulls`, '-f', `title=${title}`, '-f', `head=${from}`, '-f', `base=${to}`, '-f', `body=${String(body || '').slice(0, 60000)}`], 'GitHub no pudo crear el pull request.', [[/already exists/i, `Ya hay un pull request abierto de ${from} hacia ${to}.`], [/No commits between/i, `${to} ya tiene todo lo de ${from}.`]]);
  return { n: j.number };
}
// Une solo si la rama sigue en el commit que se vio en pantalla.
async function merge(cwd, web, { n, sha, how, drop }) {
  const [o, r] = slug(web), p = `repos/${o}/${r}`; n = num(n); if (!/^[0-9a-f]{40}$/.test(sha || '')) throw new AppError('Actualiza la lista y vuelve a intentarlo.');
  const j = await post(['-X', 'PUT', `${p}/pulls/${n}/merge`, '-f', `sha=${sha}`, '-f', `merge_method=${['merge', 'squash', 'rebase'].includes(how) ? how : 'merge'}`], 'GitHub no pudo unir el pull request.', [
    [/Head branch (was|is) (modified|out of date)|HTTP 409/i, 'Alguien subió cambios a esta rama mientras la mirabas. Actualiza y revísalos antes de unir.'], [/not mergeable|merge conflict/i, 'Hay conflictos. Resuélvelos antes de unir.'], [/approving review|review is required/i, 'Este repositorio pide que otra persona lo apruebe antes de unirlo.'], [/status check/i, 'Este repositorio pide que las pruebas terminen bien antes de unirlo.'], [/draft/i, 'Es un borrador. Márcalo como listo en GitHub.']]);
  const x = JSON.parse(await api(`${p}/pulls/${n}`)), from = x.head.ref, to = x.base.ref, main = x.base.repo.default_branch, out = { to, from, sha: j.sha, dropped: false };
  if (drop && from !== main && !USUAL.test(from) && x.head.repo && x.head.repo.full_name === x.base.repo.full_name) out.dropped = (await gh(['api', '-X', 'DELETE', `${p}/git/refs/heads/${from}`])).code === 0;
  await settle(cwd, out); return out;
}
// Deja esta PC al día sin tocar archivos con cambios ni cambiar de rama.
async function settle(cwd, { from, to, dropped }) {
  await git(cwd, ['fetch', '--quiet', '--prune', 'origin'], { timeout: 60000 });
  const s = await G.status(cwd), here = `refs/heads/${to}`, there = `refs/remotes/origin/${to}`;
  if (validBranch(to) && await has(cwd, here) && await has(cwd, there) && await isIn(cwd, here, there)) { if (s.branch !== to) await git(cwd, ['branch', '-f', to, there]); else if (!s.merging) await git(cwd, ['merge', '--ff-only', '--quiet', there], { timeout: 120000 }); }
  if (dropped && s.branch !== from && await has(cwd, `refs/heads/${from}`) && await isIn(cwd, `refs/heads/${from}`, there)) await git(cwd, ['branch', '-D', from]);
}
async function close(web, n) { const [o, r] = slug(web); await post(['-X', 'PATCH', `repos/${o}/${r}/pulls/${num(n)}`, '-f', 'state=closed'], 'GitHub no pudo cerrar el pull request.'); }
module.exports = { list, detail, draft, create, merge, close, post, slug, USUAL };
