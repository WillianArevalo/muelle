// GitHub Actions a través de GitHub CLI (gh). Muelle nunca ve ni guarda el token.
const { run } = require('./run');
const { AppError } = require('./git');

const gh = (args, opt = {}) => (process.env.MUELLE_GH ? run(process.env.MUELLE_NODE || 'node', [process.env.MUELLE_GH, ...args], opt) : run('gh', args, { timeout: 30000, env: { GH_PROMPT_DISABLED: '1', NO_COLOR: '1' }, ...opt }));

async function api(path) {
  const r = await gh(['api', path]);
  const text = (r.err + r.out).trim();
  if (r.missing) throw new AppError('Para ver GitHub Actions hace falta GitHub CLI.', '', 'gh-missing');
  if (r.code === 0) return r.out;
  if (/gh auth login|HTTP 401|Bad credentials|GH_TOKEN/i.test(text)) throw new AppError('Conecta tu cuenta de GitHub para ver los despliegues automáticos.', text, 'gh-login');
  if (/HTTP 40[34]/.test(text)) throw new AppError('Tu cuenta de GitHub no tiene acceso a este repositorio.', text, 'gh-access');
  throw new AppError('No pude consultar GitHub. Revisa tu internet.', text);
}
const slug = (web) => { const m = String(web).match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)$/); if (!m) throw new AppError('Este proyecto no está en GitHub.', '', 'gh-access'); return m[1]; };
const state = (x) => (x.status !== 'completed' ? (x.status === 'in_progress' ? 'run' : 'wait') : x.conclusion === 'success' ? 'ok' : x.conclusion === 'cancelled' ? 'cancel' : x.conclusion === 'skipped' || x.conclusion === 'neutral' ? 'skip' : 'fail');

async function runs(web, n = 30) {
  const j = JSON.parse(await api(`repos/${slug(web)}/actions/runs?per_page=${+n}`));
  return (j.workflow_runs || []).map((r) => ({
    id: r.id, name: r.name || '', title: r.display_title || '', path: r.path || '', branch: r.head_branch || '', sha: r.head_sha, state: state(r),
    at: Date.parse(r.run_started_at || r.created_at), end: Date.parse(r.updated_at), who: (r.actor && r.actor.login) || '',
  }));
}

function excerpt(log) {
  const l = log.replace(/^\uFEFF/, '').split(/\r?\n/).map((x) => x.replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/, '').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')).filter((x) => !/^##\[(end)?group\]/.test(x));
  const i = l.findIndex((x) => x.startsWith('##[error]'));
  return (i < 0 ? l.slice(-60) : l.slice(Math.max(0, i - 45), i + 6)).map((x) => x.replace(/^##\[(\w+)\]/, (_, k) => (k === 'error' ? 'Error: ' : ''))).join('\n').trim();
}
// Fallos de conexión con el servidor: el código está bien, lo que falla son los datos guardados en GitHub.
const ACCESS = [
  [/ssh: no key found|error in libcrypto|invalid format/i, 'key', 'Lo que está guardado en GitHub como clave SSH no es una clave privada válida. Puede estar incompleta, o ser la clave pública.'],
  [/private key is passphrase protected/i, 'key', 'La clave SSH guardada en GitHub tiene contraseña, y así no se puede usar.'],
  [/unable to authenticate|Permission denied \(publickey/i, 'key', 'El servidor rechazó la clave SSH guardada en GitHub.'],
  [/dial tcp: lookup .*no such host|Could not resolve hostname/i, 'host', 'La dirección del servidor guardada en GitHub no existe.'],
  [/dial tcp .*(i\/o timeout|connection refused|no route)|ssh: connect to host .*(timed out|refused)/i, 'down', 'El servidor no respondió. Puede estar caído, con SSH apagado o bloqueando a GitHub.'],
];
function access(log) {
  // El registro repite el script; un "Permission denied" de GitHub dentro del servidor no cuenta como fallo de conexión.
  const l = log.split('\n').filter((x) => /ssh:|ssh\.Parse|dial tcp|Could not resolve hostname|Permission denied \(publickey|passphrase/i.test(x) && !/^(out|err): |git@github/i.test(x.trim()));
  for (const [re, kind, text] of ACCESS) if (l.some((x) => re.test(x))) return { kind, text };
  return null;
}
async function secrets(web) {
  try { return (JSON.parse(await api(`repos/${slug(web)}/actions/secrets?per_page=100`)).secrets || []).map((s) => ({ name: s.name, at: Date.parse(s.updated_at) })); } catch { return []; }
}
async function setSecret(web, name, value) {
  if (!/^\w+$/.test(name)) throw new AppError('Ese nombre de secreto no es válido.');
  const r = await gh(['secret', 'set', name, '-R', slug(web)], { input: value }); // por la entrada: la clave no aparece en la lista de procesos
  if (r.code !== 0) throw new AppError(/40[34]/.test(r.err) ? 'Tu cuenta de GitHub no tiene permiso para cambiar los secretos de este repositorio.' : `No pude guardar ${name} en GitHub.`, r.err.trim());
}
async function rerun(web, id) {
  const r = await gh(['api', '-X', 'POST', `repos/${slug(web)}/actions/runs/${+id}/rerun-failed-jobs`]);
  if (r.code !== 0) throw new AppError(/month|expired|too old/i.test(r.err + r.out) ? 'GitHub ya no deja repetir esta ejecución por antigua. Sube un commit nuevo.' : 'GitHub no pudo repetir esta ejecución.', (r.err + r.out).trim());
}
async function detail(web, id) {
  const j = JSON.parse(await api(`repos/${slug(web)}/actions/runs/${+id}/jobs`));
  const jobs = (j.jobs || []).map((x) => ({ id: x.id, name: x.name, state: state(x), steps: (x.steps || []).map((s) => ({ name: s.name, state: state(s) })) }));
  const bad = jobs.find((x) => x.state === 'fail');
  let log = '', acc = null, clues = [];
  if (bad) try {
    const raw = await api(`repos/${slug(web)}/actions/jobs/${+bad.id}/logs`), plain = raw.replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/gm, '');
    log = excerpt(raw); acc = access(plain);
    clues = plain.split(/\r?\n/).filter((x) => /ssh\.Parse|^err: |fatal:|SQLSTATE|\bERR(OR)?\b/.test(x) && !log.includes(x.trim())).slice(-15).map((x) => x.slice(0, 400));
  } catch { log = 'GitHub ya no guarda el registro de esta ejecución.'; }
  return { jobs, log, access: acc, clues };
}
module.exports = { access, secrets, setSecret, rerun, runs, detail, excerpt, state };
