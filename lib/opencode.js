// OpenCode a través del servicio local de su app de escritorio. Su propio CLI se encarga de la conexión: Muelle no ve la contraseña.
const fs = require('fs');
const path = require('path');
const { run } = require('./run');
const { AppError } = require('./git');

const newest = (d) => { try { return fs.readdirSync(d).map((x) => path.join(d, x, 'opencode-cli.exe')).filter((f) => fs.existsSync(f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0] || ''; } catch { return ''; } };
function exe() {
  if (process.env.MUELLE_OC) return process.env.MUELLE_OC;
  const one = path.join(process.env.LOCALAPPDATA || '', 'Programs', '@opencode-aidesktop', 'opencode-cli.exe');
  return newest(path.join(process.env.APPDATA || '', 'rune-opencode.stable', 'cli')) || (fs.existsSync(one) ? one : '');
}
const cli = (args, opt) => {
  const e = exe();
  if (!e) throw new AppError('No encuentro la app de escritorio de OpenCode en esta PC.', '', 'ai');
  return /\.js$/.test(e) ? run(process.env.MUELLE_NODE || 'node', [e, ...args], opt) : run(e, args, opt);
};
const WHY = [
  [/free-limit|FreeUsageLimit/i, 'Llegaste al límite de los modelos gratuitos de OpenCode. Elige otro modelo en Ajustes o espera un rato.'],
  [/provider\.quota|rate_limit|usage limit|429/i, 'Ese proveedor llegó a su límite de uso. Elige otro modelo en Ajustes.'],
  [/ModelNotFound|Model not found|unavailable/i, 'OpenCode no tiene disponible ese modelo. Elige otro en Ajustes.'],
  [/auth|401|403|credential/i, 'OpenCode no tiene iniciada la sesión de ese proveedor.'],
];
const fail = (t, base) => new AppError((WHY.find(([re]) => re.test(t)) || [0, base])[1], String(t).slice(0, 1500), 'ai');

async function api(op, params = {}, body) {
  const a = ['api', op];
  for (const [k, v] of Object.entries(params)) a.push('--param', `${k}=${v}`);
  if (body) { const t = JSON.stringify(body); if (t.length > 28000) throw new AppError('El mensaje es demasiado largo para enviarlo a OpenCode. Recórtalo un poco.'); a.push('-d', t); }
  const r = await cli(a, { timeout: 30000 });
  if (r.code !== 0 || /\nHTTP [45]\d\d /.test('\n' + r.out + '\n' + r.err)) throw fail(r.out + r.err, r.timedOut ? 'OpenCode no respondió a tiempo.' : 'No pude hablar con OpenCode. Abre su app y vuelve a intentarlo.');
  if (!r.out.trim()) return null;
  try { return JSON.parse(r.out); } catch { throw fail(r.out, 'OpenCode respondió algo que no entiendo.'); }
}
const split = (m) => { const i = String(m).indexOf('/'); if (i < 1) throw new AppError('Elige un modelo de OpenCode en Ajustes.', '', 'ai'); return { providerID: m.slice(0, i), id: m.slice(i + 1) }; };

async function models() {
  return (await api('model.list')).data.filter((m) => m.enabled !== false && m.status !== 'deprecated').map((m) => { const c = (m.cost || [])[0]; return { id: `${m.providerID}/${m.id}`, name: m.name, provider: m.providerID, in: c ? c.input : null, out: c ? c.output : null }; });
}

// Consulta suelta: sin herramientas, en una carpeta propia y sin dejar rastro en la lista de sesiones.
async function ask(model, prompt, home, timeout = 180000) {
  split(model);
  const d = path.join(home, 'opencode'), f = path.join(d, '.opencode', 'agent', 'muelle.md');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, '---\ndescription: Consultas de Muelle, sin herramientas\nmode: primary\npermission:\n  "*": deny\n---\nResponde exactamente lo que pide el mensaje, sin usar herramientas.\n');
  const r = await cli(['run', '--archived', '--agent', 'muelle', '--title', 'Muelle', '--format', 'json', '-m', model], { cwd: d, input: prompt, timeout });
  let text = '', err = '', id = ''; const use = { in: 0, out: 0, usd: 0 };
  for (const l of r.out.split('\n')) {
    let j; try { j = JSON.parse(l); } catch { continue; }
    id ||= j.sessionID || '';
    if (j.type === 'text') text += j.part.text;
    if (j.type === 'error') err = JSON.stringify(j.error);
    if (j.type === 'step_finish') { const t = j.part.tokens || {}; use.in += (t.input || 0) + ((t.cache || {}).read || 0) + ((t.cache || {}).write || 0); use.out += (t.output || 0) + (t.reasoning || 0); use.usd += j.part.cost || 0; }
  }
  if (/^ses_\w+$/.test(id)) api('session.remove', { sessionID: id }).catch(() => {});
  if (!text.trim()) throw fail(err || r.err + r.out, r.timedOut ? 'OpenCode tardó demasiado en responder.' : 'OpenCode no pudo responder.');
  return { text, use };
}

const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
async function sessions(dir) {
  const [l, on] = await Promise.all([api('session.list', { directory: path.resolve(dir), limit: 40 }), api('session.active').catch(() => null)]);
  const busy = (on && on.data) || {};
  return (l.data || []).filter((s) => !s.parentID && !(s.time || {}).archived && s.location && same(s.location.directory, dir)).map((s) => ({ id: s.id, title: s.title || 'Sin título', at: s.time.updated, model: s.model ? `${s.model.providerID}/${s.model.id}` : '', busy: !!busy[s.id] })).sort((a, b) => b.at - a.at);
}
// Entra como un mensaje escrito por la persona. Si la sesión está trabajando, espera su turno.
async function send(dir, { session, model, text, title }) {
  text = String(text || '').trim();
  if (!text) throw new AppError('Escribe el mensaje.');
  if (text.length > 24000) throw new AppError('El mensaje es demasiado largo. Recórtalo un poco.');
  let id = session, s = null;
  if (id) { s = (await sessions(dir)).find((x) => x.id === id); if (!s) throw new AppError('Esa sesión ya no existe en OpenCode.'); if (model && model !== s.model) await api('session.switchModel', { sessionID: id }, { model: split(model) }); }
  else id = (await api('session.create', {}, { title: String(title || 'Desde Muelle').slice(0, 80), location: { directory: path.resolve(dir) }, ...(model && { model: split(model) }) })).data.id;
  try { await api('session.prompt', { sessionID: id }, { text, delivery: s && s.busy ? 'queue' : 'steer' }); }
  catch (e) { if (!session) api('session.remove', { sessionID: id }).catch(() => {}); throw e; }
  return { id, queued: !!(s && s.busy) };
}
const desktop = () => { const f = path.join(process.env.LOCALAPPDATA || '', 'Programs', '@opencode-aidesktop', 'opencode-desktop.exe'); return fs.existsSync(f) ? f : ''; };
module.exports = { exe, models, ask, sessions, send, desktop };
