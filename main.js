const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, Menu, nativeTheme, Notification, Tray, powerSaveBlocker } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const G = require('./lib/git');
const D = require('./lib/detect');
const S = require('./lib/ssh');
const AI = require('./lib/ai');
const PW = require('./lib/prueba');
const GH = require('./lib/actions');
const PR = require('./lib/prs');
const RL = require('./lib/release');
const L = require('./lib/local');
const C = require('./lib/celulares');
const DB = require('./lib/db');
const TB = require('./lib/tables');
const CB = require('./lib/cambios');
const CS = require('./lib/consultas');
const VA = require('./lib/version-app');
const R = require('./lib/repair');
const W = require('./lib/workflow');
const V = require('./lib/review');
const E = require('./lib/entrega');
const SV = require('./lib/server');
const RV = require('./lib/revisar');
const OC = require('./lib/opencode');
const HB = require('./lib/github');
const U = require('./lib/update');
const B = require('./lib/ramas');
const N = require('./lib/nombres');
const { run, kill } = require('./lib/run');
const { AppError } = G;

if (process.env.MUELLE_DATA) app.setPath('userData', process.env.MUELLE_DATA);
if (!app.requestSingleInstanceLock()) app.quit();

let win, cfg, tray, leaving = false;
const running = new Map(); // proyecto -> despliegue que se puede cancelar
const jobs = new Map(); // 'proyecto|comando' -> { p, stopped }
const ready = new Map(); // comandos ya preparados para levantar: 'proyecto|id' -> { label, cmd, env }

// ---------- configuración ----------
const cfgFile = () => path.join(app.getPath('userData'), 'config.json');
function load() {
  let c = {};
  if (fs.existsSync(cfgFile())) {
    try { c = JSON.parse(fs.readFileSync(cfgFile(), 'utf8')); }
    catch { fs.copyFileSync(cfgFile(), cfgFile() + '.dañado'); }
  }
  cfg = { root: '', host: '', port: '', ai: {}, projects: {}, ...c };
  if (!cfg.root) {
    cfg.root = ['Documentos', 'Documents'].map((d) => path.join(os.homedir(), d, 'trabajo')).find((p) => fs.existsSync(p)) || '';
  }
  if (!cfg.ai.provider && AI.findClaude()) cfg.ai = { provider: 'claude-code' };
  // Antes había un solo modelo; ahora cada IA recuerda el suyo.
  if (!cfg.ai.models) cfg.ai.models = cfg.ai.model ? { [cfg.ai.provider]: cfg.ai.model } : {};
  delete cfg.ai.model;
}
function save() {
  fs.mkdirSync(path.dirname(cfgFile()), { recursive: true });
  fs.writeFileSync(cfgFile() + '.tmp', JSON.stringify(cfg, null, 2));
  fs.renameSync(cfgFile() + '.tmp', cfgFile());
}
function apiKey() {
  if (!cfg.ai.key) return '';
  try { return safeStorage.decryptString(Buffer.from(cfg.ai.key, 'base64')); } catch { return ''; }
}
// ---------- IA: gasto por mes ----------
const month = () => new Date().toLocaleDateString('sv').slice(0, 7);
function note(x) {
  const all = (cfg.usage ||= {}), m = (all[month()] ||= {}), r = (m[`${x.provider}|${x.model}`] ||= { n: 0, in: 0, out: 0, usd: 0, tasks: {} });
  r.n++; r.in += x.in; r.out += x.out; r.usd += x.usd; r.tasks[x.task] = (r.tasks[x.task] || 0) + 1;
  for (const k of Object.keys(all).sort().slice(0, -6)) delete all[k];
  save();
}
const brain = () => ({ ...cfg.ai, home: app.getPath('userData'), note });

// La primera vez (o si mueves la carpeta) crea el acceso directo en el escritorio y en Inicio.
function shortcuts() {
  if (process.platform !== 'win32' || !app.isPackaged || process.env.MUELLE_DATA || cfg.shortcut === process.execPath) return;
  const o = { target: process.execPath, cwd: path.dirname(process.execPath), description: 'Commits y despliegues', appUserModelId: 'tech.botblaze.muelle' };
  try {
    shell.writeShortcutLink(path.join(app.getPath('desktop'), 'Muelle.lnk'), o);
    shell.writeShortcutLink(path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Muelle.lnk'), o);
    cfg.shortcut = process.execPath; save();
  } catch (e) { console.error(e); }
}
const publicCfg = () => ({ root: cfg.root, host: cfg.host, port: cfg.port, theme: cfg.theme || 'system', look: cfg.look || {}, autostart: autostart(), ai: { ...cfg.ai, key: undefined, hasKey: !!cfg.ai.key }, usage: (cfg.usage || {})[month()] || {}, hosts: S.hosts(), claude: !!AI.findClaude(), opencode: !!OC.exe(), version: app.getVersion() });

const LOGIN = { args: ['--segundo-plano'] };
const autostart = () => process.platform === 'win32' && app.isPackaged && app.getLoginItemSettings(LOGIN).openAtLogin;

// ---------- iconos de los proyectos ----------
let icons;
const iconFile = () => path.join(app.getPath('userData'), 'iconos.json');
function loadIcons() { if (!icons) try { icons = JSON.parse(fs.readFileSync(iconFile(), 'utf8')); } catch { icons = {}; } return icons; }
const MIME = { png: 'image/png', svg: 'image/svg+xml', ico: 'image/x-icon', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif' };
const dataUrl = (f) => `data:${MIME[path.extname(f).slice(1).toLowerCase()] || 'image/png'};base64,${fs.readFileSync(f).toString('base64')}`;

let known = new Set();
function dir(rel) {
  if (!known.has(rel)) throw new AppError('Ese proyecto ya no está en tu carpeta de trabajo.');
  return path.join(cfg.root, rel);
}
const proj = (rel) => (cfg.projects[rel] ||= {});
const place = (rel) => (rel ? dir(rel) : cfg.root); // las herramientas sueltas corren en la carpeta de trabajo
// Puertos reservados: uno por proyecto, sin repetir.
const fixed = () => Object.entries(cfg.projects).filter(([, p]) => p.local && p.local.port).map(([rel, p]) => ({ rel, port: p.local.port })).sort((a, b) => a.port - b.port);
const claimed = new Map(); // puertos recién entregados que todavía no aparecen ocupados
let toolSet;
function checkNumber(p) { if (!Number.isInteger(+p) || +p < 1024 || +p > 65535) throw new AppError('El puerto debe ser un número entre 1024 y 65535.'); return +p; }
function checkPort(rel, p) { checkNumber(p); const o = fixed().find((x) => x.port === +p && x.rel !== rel); if (o) throw new AppError(`El ${p} ya es el puerto fijo de ${path.posix.basename(o.rel)}.`); }
const envs = (rel) => (proj(rel).envs && proj(rel).envs.map(D.withBackup)) || D.detect(dir(rel)).map((e) => ({ ...e, host: cfg.host, port: cfg.port }));

const commands = (rel) => [...D.commands(dir(rel)), ...(proj(rel).commands || [])];

function cleanEnv(e, i) {
  const t = (v, n = 300) => String(v ?? '').trim().slice(0, n);
  return {
    id: t(e.id, 40) || 'e' + Date.now().toString(36) + i, name: t(e.name, 40) || 'Servidor', production: !!e.production,
    domain: t(e.domain), host: t(e.host), port: t(e.port, 5), path: t(e.path), branch: t(e.branch) || 'main',
    steps: (e.steps || []).map((s) => ({ label: t(s.label, 60) || t(s.cmd, 40), cmd: t(s.cmd, 4000), on: !!s.on, ...(s.when && { when: t(s.when) }) })).filter((s) => s.cmd),
    rev: 2, ...(e.last && { last: e.last }),
  };
}

function planned(rel, b) { if ((cfg.schedule || []).some((x) => x.rel === rel && x.branch === b)) throw new AppError(`Hay un despliegue programado con la rama ${b}. Quítalo primero en Desplegar.`); }
// ---------- acciones que puede pedir la ventana ----------
// ---------- bases de datos ----------
const conn = () => { const d = cfg.db || {}; let pass = ''; if (d.key) try { pass = safeStorage.decryptString(Buffer.from(d.key, 'base64')); } catch {} return { host: '127.0.0.1', port: d.port || 3306, user: d.user || 'root', pass }; };
const undoDir = () => path.join(app.getPath('userData'), 'deshacer');
const dbDir = () => path.join(process.env.MUELLE_DATA ? app.getPath('userData') : app.getPath('downloads'), 'Bases de datos');
// Base abierta en el gestor: la del .env de un proyecto o una de la conexión de Ajustes.
function dbAt(a) { const name = TB.own(a && a.name); if (!a.rel) return [conn(), name]; const e = DB.envOf(dir(a.rel)); if (!e || !e.local) throw new AppError('El .env de este proyecto ya no usa una base de esta PC.'); return [e, name]; }
function dbOf(rel) { const d = dir(rel), e = DB.envOf(d); return e || envs(rel).length || DB.files(d, 6000).length ? { env: e && { name: e.name, host: e.host, port: e.port, user: e.user, local: e.local } } : null; }
let dbJob = null;
// Una operación a la vez; lo que va pasando llega por el canal "db".
async function dbRun(fn) {
  if (dbJob) throw new AppError('Ya hay una base de datos en proceso. Espera a que termine.');
  const job = dbJob = { p: null, off: false }; let last = 0;
  const say = (x) => send('db', x);
  try { return await fn({ onSpawn: (p) => { job.p = p; }, onStep: (step) => say({ step }), onPart: (part) => { if (Date.now() - last > 150 || part === 1) { last = Date.now(); say({ part }); } }, onSize: (size) => { if (Date.now() - last > 150) { last = Date.now(); say({ size }); } }, stopped: () => job.off }); }
  catch (e) { if (job.off && !/^Cancelado/.test(e.message)) throw new AppError('Cancelado.'); throw e; }
  finally { dbJob = null; }
}
const sqlFile = (f) => { if (!DB.SQL.test(String(f)) || !fs.existsSync(f)) throw new AppError('Ese archivo SQL ya no está.'); return path.normalize(f); };
const webUrl = (u) => { u = String(u || '').trim(); if (u && !/^https?:\/\/[^\s"'<>]+$/i.test(u)) throw new AppError('Escribe la dirección completa, por ejemplo http://localhost/phpmyadmin.'); return u; };
const send = (ch, data) => win && !win.isDestroyed() && win.webContents.send(ch, data);

let fontList;

async function ship(rel, id, auto) {
  if (running.has(rel)) throw new AppError('Este proyecto ya tiene algo en marcha.');
  const list = envs(rel);
  const env = list.find((e) => e.id === id);
  if (!env) throw new AppError('Ese destino ya no existe.');
  running.set(rel, null);
  let error, res;
  try {
    res = await S.deploy(env, {
      onSpawn: (p) => running.set(rel, p),
      onStep: (i, state) => send('step', { rel, id, i, state }),
      onLine: (l) => send('log', { rel, text: l + '\n' }),
    });
  } catch (e) { error = running.get(rel) === 'cancelado' ? new AppError('Despliegue cancelado. El paso que estaba corriendo puede terminar en el servidor.') : e; }
  running.delete(rel);
  if (!error || error.kind !== 'config') {
    env.last = { at: Date.now(), ok: !error, commit: res && res.commit };
    proj(rel).envs = list.map(cleanEnv);
    proj(rel).ships = [{ at: env.last.at, ok: !error, commit: env.last.commit || '', env: env.name, domain: env.domain, auto: !!auto }, ...(proj(rel).ships || [])].slice(0, 30);
    save();
  }
  if (error) throw error;
  return res;
}

function record(rel, x) { proj(rel).ships = [{ at: Date.now(), commit: '', ...x }, ...(proj(rel).ships || [])].slice(0, 30); save(); }
function show() { if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
function notify(title, body, rel, tab) {
  if (process.env.MUELLE_DATA || !Notification.isSupported()) return; // en pruebas no: Electron reescribe el acceso de Inicio al avisar
  const n = new Notification({ title, body, icon: path.join(__dirname, 'ui', 'icon.png') });
  n.on('click', () => { show(); if (rel) send('plan', { rel, state: 'open', tab }); });
  n.show();
}

// ---------- despliegues programados ----------
const LATE = 15 * 60000; // si la computadora estaba apagada, pasado este margen ya no se ejecuta
const name = (rel) => path.posix.basename(rel);
async function runPlan(x) {
  const end = (ok, text) => { send('plan', { rel: x.rel, id: x.env, state: 'end', ok, text }); notify(ok ? `${name(x.rel)}: despliegue programado listo` : `${name(x.rel)}: el despliegue programado falló`, text, x.rel, 'ship'); };
  send('plan', { rel: x.rel, id: x.env, state: 'start' });
  try {
    if (!known.has(x.rel)) api.projects();
    const pushed = x.commit ? await G.pushCommit(dir(x.rel), x.commit, x.branch) : false;
    if (x.env === 'github') { record(x.rel, { ok: true, commit: x.commit.slice(0, 7), env: x.name, domain: x.domain, auto: true, pushed: true }); end(true, 'Commit subido. GitHub Actions está desplegando.'); watchRun(x.rel, x.commit); return; }
    if (pushed) watchRun(x.rel, x.commit);
    let e;
    try { const r = await ship(x.rel, x.env, true); end(true, `El servidor quedó en el commit ${r.commit}.`); } catch (err) { e = err; }
    if (e) { if (e.kind === 'config') record(x.rel, { ok: false, env: x.name, domain: x.domain, auto: true }); end(false, e.message); }
  } catch (e) {
    if (known.has(x.rel)) record(x.rel, { ok: false, env: x.name, domain: x.domain, auto: true });
    end(false, e instanceof AppError ? e.message : 'Algo falló dentro de Muelle.');
    if (!(e instanceof AppError)) console.error(e);
  }
}
function tick() {
  const now = Date.now();
  for (const x of [...(cfg.schedule || [])]) {
    if (updating) return;
    if (x.at > now) continue;
    const late = now - x.at > LATE;
    if (!late && running.has(x.rel)) continue; // espera a que termine lo que está en marcha
    api.unschedule(x.id); // se quita antes de empezar: nunca se ejecuta dos veces
    if (!late) { runPlan(x); continue; }
    record(x.rel, { ok: false, missed: true, env: x.name, domain: x.domain, auto: true });
    send('plan', { rel: x.rel, id: x.env, state: 'missed' });
    notify(`${name(x.rel)}: no se hizo el despliegue programado`, 'A esa hora la computadora o Muelle estaban apagadas.', x.rel, 'ship');
  }
}
// Mientras haya algo programado para hoy, Windows no se suspende solo.
let blocker = null;
function keepAwake() {
  const need = (cfg.schedule || []).some((x) => x.at - Date.now() < 12 * 3600e3);
  if (need && blocker === null) blocker = powerSaveBlocker.start('prevent-app-suspension');
  if (!need && blocker !== null) { powerSaveBlocker.stop(blocker); blocker = null; }
}
function toTray() {
  if (tray) return;
  tray = new Tray(path.join(__dirname, 'ui', 'icon.png'));
  tray.setToolTip('Muelle');
  tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Abrir Muelle', click: show }, { label: 'Salir', click: () => { leaving = true; win.close(); } }]));
  tray.on('click', show);
}

// ---------- avisos de cualquier despliegue ----------
// Cada pocos minutos revisa GitHub y avisa de los fallos nuevos, aunque se hayan subido desde otra parte.
async function watchAll() {
  if (!cfg.root || updating) return;
  if (!known.size) api.projects();
  const todo = [...known].filter((rel) => !proj(rel).hidden && D.hasActions(dir(rel)));
  for (const rel of todo) {
    let l; try { l = await GH.runs(await G.webUrl(dir(rel)), 30); } catch (e) { if (/^gh-(login|missing)$/.test(e.kind)) return; continue; }
    send('runs', { rel, list: l });
    const p = proj(rel), top = Math.max(0, ...l.map((r) => r.end)), from = p.seen;
    const news = from ? l.filter((r) => r.state === 'fail' && r.end > from && !watching.has(rel + r.sha)) : [];
    if (top && top !== from) { p.seen = Math.max(top, from || 0); save(); }
    if (news.length) notify(`${name(rel)}: GitHub Actions falló`, news[0].title, rel, 'actions');
  }
}

// ---------- sitios ----------
const health = new Map(), DOWN = new Map();
let checking = false;
const sitesOf = (rel) => [...new Set([...(proj(rel).envs || []).map((e) => e.domain), ...D.domains(dir(rel))])].filter((d) => /^[\w-]+(\.[\w-]+)+$/.test(d || ''));
async function checkSites(only) {
  if (checking && !only) return;
  if (!only) checking = true;
  try {
    if (!known.size) api.projects();
    const q = (only ? [only] : [...known].filter((rel) => !proj(rel).hidden)).flatMap((rel) => sitesOf(rel).map((d) => [rel, d]));
    const seen = new Set();
    await Promise.all(Array.from({ length: 5 }, async () => {
      for (let x; (x = q.shift());) {
        const [rel, d] = x; if (seen.has(rel + d)) continue; seen.add(rel + d);
        let s = await SV.site(d);
        if (!s.up) { await new Promise((ok) => setTimeout(ok, 3000)); s = await SV.site(d); } // un tropiezo suelto no cuenta
        health.set(d, { ...s, rel });
        if (!s.up && s.why !== 'El dominio no existe' && !DOWN.has(d)) { if (DOWN.has('listo')) notify(`${d} no está respondiendo`, s.why, rel, 'server'); DOWN.set(d, 1); }
        if (s.up && DOWN.delete(d)) notify(`${d} volvió a responder`, `Tardó ${(s.ms / 1000).toFixed(1)} s.`, rel, 'server');
      }
    }));
    if (!only) DOWN.set('listo', 1); // la primera vuelta solo toma nota: lo que ya estaba caído se ve en el panel
  } finally { if (!only) checking = false; }
  send('sites', [...health.values()]);
}

// ---------- actualización ----------
let updating = false, ready2 = null, remote = null, fetching = false; // ready2: ya está en esta PC; remote: publicada en GitHub
function lookUpdate() {
  if (!app.isPackaged) return;
  const old = upInfo();
  ready2 = U.find(process.execPath, app.getVersion());
  const u = upInfo();
  if (u && (!old || old.version !== u.version)) send('update', u);
}
// La más nueva entre la que ya está en esta PC y la publicada.
function upInfo() {
  if (remote && !(ready2 && !U.newer(remote.version, ready2.version))) return { version: remote.version, title: remote.title, changes: remote.changes, manual: remote.manual };
  if (!ready2) return null;
  const same = remote && remote.version === ready2.version;
  return { version: ready2.version, title: same ? remote.title : '', changes: same ? remote.changes : [], manual: false };
}
async function lookRemote() {
  if (!app.isPackaged) return;
  const old = upInfo();
  remote = await U.check(app.getVersion(), process.versions.electron);
  const u = upInfo();
  if (u && (!old || old.version !== u.version)) { send('update', u); if (!win || !win.isVisible()) notify('Hay una versión nueva de Muelle', `${u.version}${u.title ? ': ' + u.title : ''}`); }
}

// Después de subir, avisa cómo terminó GitHub Actions.
const watching = new Set();
async function watchRun(rel, sha) {
  const d = dir(rel);
  if (!D.hasActions(d)) return;
  sha ||= (await G.git(d, ['rev-parse', 'HEAD'])).out.trim();
  if (watching.has(rel + sha)) return;
  watching.add(rel + sha);
  try {
    const web = await G.webUrl(d), t0 = Date.now();
    while (Date.now() - t0 < 25 * 60000) {
      const l = (await GH.runs(web, 15)).filter((r) => r.sha === sha);
      send('runs', { rel });
      if (!l.length && Date.now() - t0 > 120000) return;
      if (l.length && l.every((r) => !['run', 'wait'].includes(r.state))) {
        const bad = l.find((r) => r.state === 'fail');
        notify(`${name(rel)}: ${bad ? 'GitHub Actions falló' : 'GitHub Actions terminó bien'}`, (bad || l[0]).title, rel, 'actions');
        return;
      }
      await new Promise((ok) => setTimeout(ok, 15000));
    }
  } catch (e) { if (!(e instanceof AppError)) console.error(e); } finally { watching.delete(rel + sha); }
}

const api = {
  config: () => publicCfg(),

  saveConfig(c) {
    cfg.host = String(c.host || '').trim(); cfg.port = String(c.port || '').trim();
    const same = cfg.ai.provider === c.ai.provider && cfg.ai.baseUrl === c.ai.baseUrl;
    const old = same ? cfg.ai.key : undefined; // una clave nunca se reutiliza con otro proveedor
    const models = {}; for (const k of ['claude-code', 'opencode', 'anthropic', 'compatible']) { const v = String((c.ai.models || {})[k] || '').trim().slice(0, 120); if (v) models[k] = v; }
    cfg.ai = { provider: c.ai.provider || '', models, fix: String(c.ai.fix || '').trim().slice(0, 120), baseUrl: String(c.ai.baseUrl || '').trim() };
    if (c.ai.key) {
      if (!safeStorage.isEncryptionAvailable()) throw new AppError('Windows no me deja cifrar la clave, así que no la guardé.');
      cfg.ai.key = safeStorage.encryptString(c.ai.key.trim()).toString('base64');
    } else if (old) cfg.ai.key = old;
    save();
    return publicCfg();
  },

  setTheme(t) { cfg.theme = ['light', 'dark'].includes(t) ? t : 'system'; nativeTheme.themeSource = cfg.theme; save(); },

  models: (ai) => AI.models(ai, ai.key || (ai.provider === cfg.ai.provider && ai.baseUrl === (cfg.ai.baseUrl || '') ? apiKey() : '')),

  // ---------- OpenCode ----------
  ocModels: () => OC.models(),
  ocSessions: (rel) => OC.sessions(dir(rel)),
  async ocSend(rel, x) { const r = await OC.send(dir(rel), x); return r; },
  ocOpen() { const f = OC.desktop(); if (!f) throw new AppError('No encuentro la app de escritorio de OpenCode.'); const p = spawn(f, [], { detached: true, stdio: 'ignore' }); p.on('error', console.error); p.unref(); },

  // ---------- errores ----------
  problem: (rel, q) => R.report(dir(rel), q, envs(rel).find((e) => e.id === q.env)),
  explain: (rel, q) => R.explain(dir(rel), q, envs(rel).find((e) => e.id === q.env), brain(), apiKey()),

  // ---------- commits ordenados y revisión ----------
  split: (rel, files) => AI.split(dir(rel), files, brain(), apiKey()),
  async review(rel, files) { const d = dir(rel); let t = ''; if (files) { for (const f of files.slice(0, 300)) if (!f.sensitive && !f.huge && f.kind !== 'del') t += await G.diff(d, f) + '\n'; } else t = await G.unpushed(d); return V.scan(t); },
  reviewAi: (rel, files) => AI.review(dir(rel), files, brain(), apiKey()),

  // ---------- servidor ----------
  async server(rel, id) {
    const env = envs(rel).find((e) => e.id === id);
    if (!env) throw new AppError('Ese destino ya no existe.');
    const r = await SV.inspect(env);
    return { ...r, env: SV.compare(dir(rel), r.vars), vars: undefined };
  },
  async back(rel, id, hash) {
    if (running.has(rel)) throw new AppError('Este proyecto ya tiene algo en marcha.');
    const env = envs(rel).find((e) => e.id === id);
    if (!env) throw new AppError('Ese destino ya no existe.');
    running.set(rel, null);
    const extra = { env: env.name, domain: env.domain, back: true };
    try { const r = await SV.back(env, hash, { onSpawn: (p) => running.set(rel, p), onStep: () => {}, onLine: (l) => send('log', { rel, text: l + '\n' }) }); record(rel, { ok: true, commit: r.commit, ...extra }); return r; }
    catch (e) { if (e.kind !== 'config') record(rel, { ok: false, ...extra }); throw e; } finally { running.delete(rel); }
  },
  sites: () => [...health.values()],
  checkSites: (rel) => { if (rel) dir(rel); return checkSites(rel); },
  fixFlow: (rel, file, what) => W.fix(dir(rel), file, { stop: !!what.stop, backup: !!what.backup }),

  // ---------- grupos para levantar ----------
  groups() {
    if (!cfg.groups) {
      cfg.groups = []; save();
    }
    return cfg.groups;
  },
  saveGroup(g) {
    const n = String(g.name || '').trim().slice(0, 40), rels = [...new Set(g.rels)].filter((r) => known.has(r)).slice(0, 12), l = api.groups();
    if (!n) throw new AppError('Ponle un nombre al grupo.');
    if (!rels.length) throw new AppError('Elige al menos un proyecto.');
    const old = l.find((x) => x.id === g.id);
    if (old) Object.assign(old, { name: n, rels }); else l.push({ id: 'g' + Date.now().toString(36), name: n, rels });
    save(); return l;
  },
  removeGroup(id) { cfg.groups = api.groups().filter((g) => g.id !== id); save(); return cfg.groups; },

  // ---------- novedades ----------
  news() {
    const list = JSON.parse(fs.readFileSync(path.join(__dirname, 'docs', 'novedades.json'), 'utf8')), fresh = cfg.newsSeen !== app.getVersion();
    return { list, fresh };
  },
  newsSeen() { if (cfg.newsSeen !== app.getVersion()) { cfg.newsSeen = app.getVersion(); save(); } },

  // ---------- actualización ----------
  update: () => { lookUpdate(); return upInfo(); },
  async checkUpdate() {
    if (!app.isPackaged) throw new AppError('Esta copia es de desarrollo: se actualiza con git pull.');
    try { await lookRemote(); } catch (e) { throw new AppError('No pude revisar si hay una versión nueva. Comprueba tu internet.', e.message); }
    lookUpdate(); return upInfo();
  },
  async install() {
    lookUpdate();
    const u = upInfo();
    if (u && u.manual) { await shell.openExternal(U.REPO + '/releases/latest'); return 'web'; }
    if (running.size) throw new AppError('Hay un despliegue en marcha. Espera a que termine.');
    if (u && !(ready2 && ready2.version === u.version)) {
      if (fetching) return false;
      fetching = true;
      try { await U.download(process.execPath, remote); }
      catch (e) { throw new AppError('No pude bajar la versión nueva. Tu Muelle sigue igual; vuelve a intentarlo.', e.message); }
      finally { fetching = false; }
      lookUpdate();
    }
    if (!ready2) throw new AppError('Ya tienes la versión más reciente.');
    if (running.size) throw new AppError('Hay un despliegue en marcha. Espera a que termine.');
    if (jobs.size && dialog.showMessageBoxSync(win, { type: 'question', message: 'Hay proyectos o comandos corriendo.', detail: 'Para actualizar hay que detenerlos. Muelle se vuelve a abrir sola.', buttons: ['Volver', 'Detener y actualizar'], cancelId: 0, defaultId: 1 }) === 0) return false;
    updating = true;
    for (const j of jobs.values()) if (j.p && j.p.pid) { j.stopped = true; kill(j.p); }
    U.install(process.execPath, ready2);
    setTimeout(() => app.exit(0), 1200);
    return true;
  },

  async chooseRoot() {
    const r = await dialog.showOpenDialog(win, { title: 'Carpeta con tus proyectos', defaultPath: cfg.root || os.homedir(), properties: ['openDirectory'] });
    if (!r.canceled) { cfg.root = r.filePaths[0]; save(); }
    return publicCfg();
  },

  projects() {
    if (!cfg.root) return [];
    const list = G.scan(cfg.root);
    known = new Set(list);
    return list.map((rel) => {
      const p = proj(rel);
      return { rel, name: path.posix.basename(rel), group: path.posix.dirname(rel) === '.' ? '' : path.posix.dirname(rel), color: p.color ?? null, pinned: !!p.pinned, hidden: !!p.hidden, tasks: p.tasks || [], ships: p.ships || [], icon: loadIcons()[rel] || '' };
    });
  },

  // Preferencias de un proyecto: fijado, oculto, color y pendientes.
  setProject(rel, c) {
    dir(rel);
    const p = proj(rel);
    if ('pinned' in c) p.pinned = !!c.pinned;
    if ('hidden' in c) { p.hidden = !!c.hidden; if (p.hidden) p.pinned = false; }
    if ('color' in c) p.color = Math.min(7, Math.max(0, c.color | 0));
    if ('tasks' in c) p.tasks = c.tasks.slice(0, 300).map((t) => ({ id: String(t.id), text: String(t.text).slice(0, 500), done: !!t.done }));
    save();
  },

  async brief(rel) {
    const d = dir(rel);
    const [s, commits, last] = await Promise.all([G.status(d, false), G.activity(d, 90), G.lastAt(d)]);
    return { branch: s.branch, upstream: s.upstream, ahead: s.ahead, behind: s.behind, changes: s.files.length, conflict: s.conflict, commits, last, actions: D.hasActions(d), flows: W.audit(d).filter((x) => !x.stop).length };
  },
  lastAt: (rel) => G.lastAt(dir(rel)),

  async open(rel) {
    const d = dir(rel);
    const [status, branches, log, tracksBuild, activity, web, apart, unsent] = await Promise.all([G.status(d), G.branches(d), G.log(d, 300), G.tracksBuild(d), G.activity(d, 90), G.webUrl(d), G.apart(d), G.unsent(d)]);
    return { apart, unsent, actions: D.hasActions(d), flows: W.audit(d), sites: sitesOf(rel), status, branches, log, tracksBuild, activity, web, info: D.info(d), envs: envs(rel), app: VA.app(d), release: /^https:\/\/github\.com\//.test(web) ? RL.app(d) : null, vals: (proj(rel).local || {}).vals || {}, db: dbOf(rel), auto: D.autoDeploys(d), commands: commands(rel) };
  },
  show: (rel, hash) => G.show(dir(rel), hash),
  report: (groups, period) => AI.report(groups, period, brain(), apiKey()),

  fetch: async (rel) => (await G.fetch(dir(rel))).code === 0,
  diff: (rel, f) => G.diff(dir(rel), f),
  message: (rel, files, type, scope) => AI.message(dir(rel), files, brain(), apiKey(), type, scope),
  commit: (rel, files, msg) => G.commit(dir(rel), files, msg),
  async push(rel) { await G.push(dir(rel)); watchRun(rel); },
  pull: (rel) => G.pull(dir(rel)),
  abortMerge: (rel) => G.abortMerge(dir(rel)),
  compareBranches: (rel, a, b) => B.compare(dir(rel), a, b),
  async bring(rel, from, to, push) { const r = await B.bring(dir(rel), from, to, push); if (r.pushed) watchRun(rel, r.sha); return r; },
  openMerge: (rel, from, to) => B.open(dir(rel), from, to),
  prs: async (rel) => PR.list(await G.webUrl(dir(rel))),
  pr: async (rel, n) => PR.detail(await G.webUrl(dir(rel)), n),
  prDraft: (rel, from, to) => PR.draft(dir(rel), from, to),
  prText: (rel, commits) => { dir(rel); return AI.prText(commits, brain(), apiKey()); },
  prCreate: async (rel, o) => PR.create(dir(rel), await G.webUrl(dir(rel)), o),
  async prMerge(rel, o) { const r = await PR.merge(dir(rel), await G.webUrl(dir(rel)), o); if (r.sha) watchRun(rel, r.sha); return r; },
  prClose: async (rel, n) => PR.close(await G.webUrl(dir(rel)), n),
  async prWeb(rel, n) { const [o, r] = PR.slug(await G.webUrl(dir(rel))); if (+n > 0) return shell.openExternal(`https://github.com/${o}/${r}/pull/${+n}`); },
  relPlan: (rel, from, main) => RL.plan(dir(rel), from, main),
  relNotes: (rel, commits) => { dir(rel); return RL.notes(commits, brain(), apiKey()); },
  relPublish: async (rel, o, main) => RL.publish(dir(rel), await G.webUrl(dir(rel)), o, main),
  aboutBranch: (rel, b) => N.about(dir(rel), b),
  async renameBranch(rel, from, to, cloud) {
    planned(rel, from);
    await N.rename(dir(rel), from, to, cloud);
    // Los destinos que desplegaban esa rama siguen a la nueva.
    if (cloud && (proj(rel).envs || []).some((e) => e.branch === from)) { proj(rel).envs = proj(rel).envs.map((e) => (e.branch === from ? { ...e, branch: to } : e)); save(); }
  },
  removeBranch(rel, b, where) { planned(rel, b); return N.remove(dir(rel), b, where); },
  restoreBranch: (rel, b, at) => N.restore(dir(rel), b, at),
  switchTo: (rel, b, create) => G.switchTo(dir(rel), b, create),
  leave: (rel, b) => G.leave(dir(rel), b),
  moveChanges: (rel, files, name, create) => G.moveChanges(dir(rel), files, name, create),
  recover: (rel, hash) => G.recover(dir(rel), hash),
  undo: (rel, hashes) => G.undo(dir(rel), hashes),

  // Ejecuta un comando del proyecto y espera a que termine. La salida llega por el canal "job".
  async runJob(rel, id) {
    const key = rel + '|' + id, c = ready.get(key) || (rel ? commands(rel) : []).find((x) => x.id === id);
    if (!c) throw new AppError('Ese comando ya no existe.');
    if (jobs.has(key)) throw new AppError('Ese comando ya está corriendo.');
    const cwd = place(rel), job = { p: null, stopped: false, flutter: /\bflutter\s+run\b/.test(c.cmd) };
    jobs.set(key, job);
    let tail = '';
    const r = await run(c.cmd, [], {
      cwd, shell: true, input: null, max: 1e5, timeout: c.long ? 0 : 30 * 60000, env: { NO_COLOR: '1', FORCE_COLOR: '0', PYTHONUNBUFFERED: '1', PYTHONUTF8: '1' },
      onSpawn: (p) => { job.p = p; },
      onData: (t) => { tail = (tail + t).slice(-6000); send('job', { rel, id, text: t }); },
    });
    jobs.delete(key);
    if (job.stopped) return { stopped: true };
    if (r.code !== 0) throw new AppError(/^(npm|pnpm|yarn) run/.test(c.cmd) && !fs.existsSync(path.join(cwd, 'node_modules')) ? 'Faltan las dependencias de JavaScript de este proyecto.' : `"${c.label}" terminó con error.`, tail || r.err, 'job');
    return { ok: true };
  },
  jobInput(rel, id, text) { const j = jobs.get(rel + '|' + id); if (j && j.p) j.p.stdin.write(String(text).slice(0, 2000)); },

  // ---------- levantar en esta computadora ----------
  // Todo lo que está escuchando y, si se reconoce, de qué proyecto es.
  async ports() {
    if (!known.size) api.projects();
    const l = await L.scan(cfg.root, known);
    if (!l) return null;
    const own = new Map([...jobs].filter(([, j]) => j.p).map(([k, j]) => [j.p.pid, k]));
    return l.map(({ pids, top, ...x }) => { const pid = pids.find((n) => own.has(n)), k = pid && own.get(pid); return { ...x, can: !!top && !x.service, job: k || '', ...(k && { from: 'Muelle', rel: k.split('|')[0] || x.rel }) }; });
  },
  recipe(rel) {
    const r = L.recipe(dir(rel)), v = proj(rel).local || {};
    const parts = r.parts.map((p) => { const m = (v.parts || []).find((x) => x.id === p.id); return { ...p, base: p.cmd, ...(m && { on: m.on, cmd: m.cmd || p.cmd }) }; });
    return { ...r, saved: !!v.done, parts: [...parts, ...(v.parts || []).filter((x) => x.own)], port: v.port || null, term: !!v.term, target: v.target || '', vals: v.vals || {} };
  },
  fixedPorts: () => fixed(),
  setPort(rel, port) {
    dir(rel);
    if (port) checkPort(rel, port);
    (proj(rel).local ||= {}).port = port ? +port : null;
    if (!proj(rel).local.parts) proj(rel).local.parts = [];
    save(); return fixed();
  },
  saveLocal(rel, c) {
    dir(rel);
    if (c.port) checkPort(rel, c.port);
    const base = L.recipe(dir(rel)).parts, one = (t) => String(t || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 1000);
    const parts = c.parts.slice(0, 20).map((p) => { const b = base.find((x) => x.id === p.id), cmd = one(p.cmd); return b ? { id: b.id, on: !!p.on, ...(cmd && cmd !== b.cmd && { cmd }) } : { id: /^x\w+$/.test(p.id) ? p.id : 'x' + Date.now().toString(36), own: true, on: !!p.on, label: one(p.label).slice(0, 40) || cmd.slice(0, 24), cmd }; }).filter((p) => !p.own || p.cmd);
    const vals = {};
    for (const [k, v] of Object.entries(c.vals || {})) { if (!/^\w+$/.test(k)) continue; if (/["&|<>^%\r\n]/.test(v)) throw new AppError(`El valor de ${k} no puede llevar comillas ni los símbolos & | < > ^ %.`); if (String(v).trim()) vals[k] = String(v).trim().slice(0, 300); }
    const was = proj(rel).local || {};
    proj(rel).local = { done: true, port: c.port ? +c.port : null, term: !!c.term, target: one(c.target), vals, parts, ...(was.last && { last: was.last }) };
    save();
  },
  // Deja listos los comandos con su puerto. Si el puerto está ocupado no hace nada y dice por quién.
  // Una app Flutter puede correr a la vez en un celular ("app") y en Windows ("win").
  async prepareLocal(rel, { port, device, prep } = {}) {
    const r = api.recipe(rel), d = dir(rel), win = r.phone && device === 'windows', live = (p) => jobs.has(`${rel}|local:${p.id}`), again = r.phone && (jobs.has(`${rel}|local:app`) || jobs.has(`${rel}|local:win`));
    const on = r.parts.filter((p) => p.on).map((p) => (win && p.id === 'app' ? { ...p, id: 'win', app: true, label: 'Windows' } : { ...p, app: p.id === 'app' })).filter((p) => p.app || !again || !live(p));
    if (!on.length) throw new AppError('Elige al menos una parte para levantar.');
    if (on.some((p) => jobs.has(`${rel}|local:${p.id}`))) throw new AppError('Este proyecto ya está levantado desde Muelle.');
    let use = null;
    if (on.some((p) => p.cmd.includes('{puerto}'))) {
      const l = await L.listening();
      if (!l) throw new AppError('No pude revisar qué puertos están ocupados.');
      const used = new Set(l.map((x) => x.port)), res = new Set(fixed().filter((x) => x.rel !== rel).map((x) => x.port));
      for (const [k, x] of claimed) if (k !== rel) used.add(x);
      use = +port || r.port || L.freePort(used, res);
      if (used.has(use)) { const who = ((await api.ports()) || []).find((x) => x.port === use); return { busy: { port: use, free: L.freePort(used, res), who: who || null } }; }
      claimed.set(rel, use); setTimeout(() => { if (claimed.get(rel) === use) claimed.delete(rel); }, 15000);
    }
    let dev = device;
    if (r.phone) {
      if (!dev) throw new AppError('Elige en qué dispositivo abrir la app.');
      if (dev.startsWith('avd:')) { dev = await L.bootAvd(dev.slice(4)); if (!dev) throw new AppError('El emulador no terminó de encender. Vuelve a intentarlo.'); }
      if (!/^[\w.:-]+$/.test(dev)) throw new AppError('Ese dispositivo no es válido.');
      const x = (await api.devices()).list.find((y) => y.id === dev);
      if (x && !x.emulator) { (proj(rel).local ||= { parts: [] }).last = x.key; save(); }
    }
    const defs = r.phone ? Object.entries(r.vals).map(([k, v]) => ` "--dart-define=${k}=${v}"`).join('') : '';
    // Si la app apunta a esta PC, el celular necesita un puente para llegar a ese puerto.
    const bridge = [...new Set(Object.values(r.vals).map((v) => (v.match(/^https?:\/\/(?:localhost|127\.0\.0\.1):(\d+)/) || [])[1]).filter(Boolean))];
    if (r.phone && !['windows', 'chrome', 'edge'].includes(dev)) for (const p of bridge) await L.adb(['-s', dev, 'reverse', `tcp:${p}`, `tcp:${p}`]);
    const fill = (c) => c.replaceAll('{puerto}', use).replaceAll('{dispositivo}', dev);
    for (const p of on) ready.set(`${rel}|local:${p.id}`, { label: p.label, cmd: fill(p.cmd) + (p.app ? defs : ''), long: true });
    if (prep && r.prep.length) ready.set(`${rel}|local:prep`, { label: 'Instalar dependencias', cmd: r.prep.map((p) => p.cmd).join(' && ') });
    return { port: use, prep: !!(prep && r.prep.length), term: r.term && !again, parts: on.map((p) => ({ id: 'local:' + p.id, label: p.label })) };
  },
  // Detiene un servidor de un proyecto aunque se haya levantado desde otra terminal.
  // Si no se reconoce de qué proyecto es, solo se detiene con `any`, que la ventana pide confirmar.
  async stopPort(port, pid, any) {
    L.forget();
    const x = ((await L.scan(cfg.root, known)) || []).find((y) => y.port === port && y.pid === pid);
    if (!x) return;
    if (!x.top || x.service || (!x.rel && !x.folder && any !== true)) throw new AppError('Ese puerto no es de uno de tus proyectos, así que no lo detengo.');
    const r = await run('taskkill', ['/pid', String(x.top), '/T', '/F'], { timeout: 15000 });
    if (r.code !== 0 && ((await L.listening()) || []).some((y) => y.port === port && y.pid === pid)) throw new AppError('Windows no dejó detener ese servidor.', r.err);
  },
  freeCommand(rel, cmd) {
    place(rel);
    cmd = String(cmd || '').trim();
    if (!cmd || /[\r\n]/.test(cmd)) throw new AppError('Escribe el comando en una sola línea.');
    const id = 'libre:' + Date.now().toString(36);
    ready.set(`${rel}|${id}`, { label: cmd.slice(0, 60), cmd, long: true });
    return id;
  },

  // ---------- herramientas ----------
  async tools() {
    if (!toolSet) { const where = async (x) => (await run(process.platform === 'win32' ? 'where' : 'which', [x], { timeout: 8000 })).code === 0; const [scrcpy, ngrok, adb] = await Promise.all(['scrcpy', 'ngrok', 'adb'].map(where)); toolSet = { scrcpy, ngrok, adb }; }
    return { ...toolSet, own: cfg.tools || [] };
  },
  // Celulares conectados y guardados. Los que se conectan por WiFi quedan guardados con su IP.
  async devices() {
    const d = await C.devices();
    if (C.remember((cfg.phones ||= []), d.list)) save();
    return { ...d, saved: cfg.phones.map((p) => ({ ...p, on: d.list.some((x) => x.state === 'device' && (x.key === p.serial || x.id.startsWith(p.ip + ':'))) })) };
  },
  phoneServices: () => C.services(),
  async phoneConnect(addr) { const id = await C.connect(addr); await api.devices(); return id; },
  async phonePair(addr, code) {
    const r = await C.pair(addr, code), l = (cfg.phones ||= []);
    if (!l.some((p) => p.ip === r.ip || (r.serial && p.serial === r.serial))) { l.push({ id: r.serial || r.ip, name: 'Celular', ip: r.ip, port: null, serial: r.serial }); save(); }
    await api.devices(); return r;
  },
  async phoneWake(id) { const got = await C.wake((cfg.phones || []).filter((p) => !id || p.id === id)); await api.devices(); return got; },
  async phoneOff(id) { if (!/^[\w.:-]+$/.test(id)) throw new AppError('Ese celular no es válido.'); await L.adb(['disconnect', id]); },
  phoneForget(id) { cfg.phones = (cfg.phones || []).filter((p) => p.id !== id); save(); },
  // Decide dónde abrir la app: lo elegido para el proyecto, el celular por WiFi, uno guardado que responda o un emulador ya encendido.
  // Con `phone` solo busca un celular o emulador, aunque el proyecto use siempre Windows o Chrome.
  async flutterTarget(rel, phone) {
    const r = api.recipe(rel), v = proj(rel).local || {}, want = phone && /^(windows|chrome)$/.test(r.target) ? '' : r.target;
    if (/^(windows|chrome|avd:)/.test(want)) return { id: want, name: want === 'windows' ? 'Windows' : want === 'chrome' ? 'Chrome' : want.slice(4).replace(/_/g, ' ') };
    let d = await api.devices(), x = C.choose(d.list, want, v.last);
    if (!x && !d.list.some((y) => y.state === 'device' && !y.emulator) && d.saved.length) { await api.phoneWake(); d = await api.devices(); x = C.choose(d.list, want, v.last); }
    if (!x && !want) { const e = d.list.filter((y) => y.state === 'device'); if (e.length === 1) x = e[0]; }
    return x ? { id: x.id, name: x.name } : { ask: true };
  },
  // ---------- bases de datos ----------
  dbProject(rel) {
    const d = dir(rel), mine = ((cfg.db || {}).files || {})[rel] || [];
    return { ...dbOf(rel), files: DB.files(d).map((x) => ({ ...x, full: path.join(d, x.file) })), down: mine.filter((f) => fs.existsSync(f)).map((f) => { const s = fs.statSync(f); return { file: path.basename(f), full: f, size: s.size, at: s.mtimeMs }; }), pma: proj(rel).pma || '' };
  },
  async dbHome() { const c = conn(), out = { port: c.port, user: c.user, hasPass: !!c.pass, dir: dbDir(), pma: (cfg.db || {}).pma || '' }; try { return { ...out, ...(await DB.list(c)) }; } catch (e) { return { ...out, fail: { message: e.message, kind: e.kind || '' } }; } },
  dbConn({ port, user, pass }) {
    port = +port || 3306; if (port > 65535) throw new AppError('El puerto debe ser un número entre 1 y 65535.');
    user = String(user || '').trim() || 'root'; if (!/^[\w.-]{1,32}$/.test(user)) throw new AppError('Ese usuario no es válido.');
    const d = (cfg.db ||= {}); Object.assign(d, { port, user });
    if (pass !== undefined) { if (pass && !safeStorage.isEncryptionAvailable()) throw new AppError('Windows no me deja cifrar la contraseña, así que no la guardé.'); d.key = pass ? safeStorage.encryptString(String(pass)).toString('base64') : ''; }
    save();
  },
  async dbPick() { const r = await dialog.showOpenDialog(win, { title: 'Archivo SQL', defaultPath: fs.existsSync(dbDir()) ? dbDir() : app.getPath('downloads'), properties: ['openFile'], filters: [{ name: 'Bases de datos SQL', extensions: ['sql', 'gz', 'zip'] }] }); if (r.canceled) return null; const f = sqlFile(r.filePaths[0]); return { full: f, file: path.basename(f), size: fs.statSync(f).size }; },
  dbCreate: (o) => dbRun((x) => DB.create({ ...conn(), ...(o.port && { port: +o.port }) }, o, { ...x, keep: dbDir() })),
  dbCancel() { if (!dbJob) return; dbJob.off = true; if (dbJob.p) kill(dbJob.p); },
  // Descarga la base de un destino por SSH, la del .env del proyecto o una de esta PC.
  dbDump: ({ rel, env, name }) => dbRun(async (x) => {
    fs.mkdirSync(dbDir(), { recursive: true });
    const clean = (s) => String(s).replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase(), to = (n) => path.join(dbDir(), `${n}-${DB.stamp()}.sql`);
    let r;
    if (rel && env) {
      const e = envs(rel).find((y) => y.id === env); if (!e || !e.host || !e.path) throw new AppError('Falta completar el servidor de este destino.');
      x.onStep(`Descargando de ${e.name}`);
      const s = S.stream(e, DB.REMOTE); r = await DB.toFile(s.p, to(`${clean(path.posix.basename(rel))}-${clean(e.name)}`), { ...x, unzip: true, input: s.input });
      if (r.code !== 0) { const h = s.why(r.code, r.err); throw new AppError(h ? h[0] : /SIN_ENV/.test(r.err) ? 'Esa carpeta del servidor no tiene .env.' : /SIN_MYSQL/.test(r.err) ? 'Ese destino no usa MySQL.' : /Access denied/i.test(r.err) ? 'La base de datos del servidor no aceptó el usuario de su .env.' : 'No se pudo descargar la base de datos.', r.err, h && h[1]); }
    } else {
      const e = rel ? DB.envOf(dir(rel)) : null; if (rel && !e) throw new AppError('Este proyecto no tiene una base MySQL en su .env.');
      const n = e ? e.name : DB.checkName(name); x.onStep(`Descargando ${n}`); r = await DB.dump(e || conn(), n, to(clean(n)), x);
    }
    if (rel) { const f = ((cfg.db ||= {}).files ||= {}); f[rel] = [r.file, ...(f[rel] || [])].filter((y) => fs.existsSync(y)).slice(0, 20); save(); }
    return { full: r.file, file: path.basename(r.file), size: r.size };
  }),
  dbTables: (a) => TB.tables(...dbAt(a)),
  dbRows: (a, t, o) => TB.rows(...dbAt(a), String(t), o || {}),
  dbRow: (a, t, key) => TB.row(...dbAt(a), String(t), key),
  dbChoices: (a, t, c, q) => TB.choices(...dbAt(a), String(t), String(c), q),
  dbSave: (a, t, o) => CB.save(undoDir(), ...dbAt(a), String(t), o || {}),
  dbImpact: (a, t, keys) => TB.impact(...dbAt(a), String(t), keys),
  dbRemove: (a, t, keys, force) => CB.remove(undoDir(), ...dbAt(a), String(t), keys, { force: !!force }),
  dbChanges: (a) => CB.list(undoDir(), ...dbAt(a)),
  dbUndo: (a, id) => CB.undo(undoDir(), ...dbAt(a), String(id)),
  dbQuery: (a, sql) => CS.query(...dbAt(a), sql),
  dbQueries: (a) => { const [, n] = dbAt(a); return (cfg.queries || []).filter((q) => q.db === n); },
  dbQuerySave(a, { id, name, sql }) {
    const [, n] = dbAt(a), l = (cfg.queries ||= []); name = String(name || '').trim().slice(0, 80); sql = CS.clean(sql); if (!name) throw new AppError('Escribe un nombre para la consulta.');
    const had = l.find((q) => q.id === id && q.db === n); if (had) Object.assign(had, { name, sql }); else l.push({ id: id = Date.now().toString(36), db: n, name, sql }); save(); return id;
  },
  dbQueryRemove(a, id) { const [, n] = dbAt(a); cfg.queries = (cfg.queries || []).filter((q) => !(q.id === id && q.db === n)); save(); },
  // Excel de una tabla con sus filtros, o del resultado de una consulta.
  dbExcel: (a, o) => dbRun(async (x) => {
    const [c, name] = dbAt(a), t = o.table && String(o.table); x.onStep('Preparando el Excel');
    const d = t ? await CS.table(c, name, t, o) : await CS.query(c, name, o.sql, CS.MOST); if (d.more) throw new AppError(`El resultado pasa de ${CS.MOST.toLocaleString('es')} filas. Agrega un filtro.`); if (!d.cols.length) throw new AppError('No hay datos para exportar.');
    fs.mkdirSync(dbDir(), { recursive: true }); const f = path.join(dbDir(), `${`${name}-${t || o.name || 'consulta'}`.replace(/[^\w.-]+/g, '-').toLowerCase()}-${DB.stamp()}.xlsx`); fs.writeFileSync(f, CS.xlsx(d, t || o.name || 'Consulta'));
    return { full: f, file: path.basename(f), size: fs.statSync(f).size, rows: d.rows.length };
  }),
  async dbExcelOpen(f) { if (!/\.xlsx$/i.test(String(f)) || path.dirname(path.normalize(f)) !== path.normalize(dbDir()) || !fs.existsSync(f)) throw new AppError('Ese archivo ya no está.'); const e = await shell.openPath(path.normalize(f)); if (e) shell.showItemInFolder(path.normalize(f)); },
  dbTableSql: (a, t, part) => dbRun(async (x) => {
    const [c, name] = dbAt(a), m = await TB.meta(c, name, String(t)), what = { make: '-estructura', data: '-datos' }[part] || '';
    fs.mkdirSync(dbDir(), { recursive: true }); x.onStep(`Descargando ${m.table}`);
    const f = path.join(dbDir(), `${`${name}-${m.table}`.replace(/[^\w.-]+/g, '-').toLowerCase()}${what}-${DB.stamp()}.sql`), r = await DB.dump(c, name, f, { ...x, only: { table: m.table, part } });
    return { full: r.file, file: path.basename(r.file), size: r.size };
  }),
  dbShow: (f) => shell.showItemInFolder(sqlFile(f)),
  async dbOpen(f) { const e = await shell.openPath(sqlFile(f)); if (e) throw new AppError('Windows no tiene un programa para abrir ese archivo.', e); },
  dbSetPma(url, rel) { url = webUrl(url); if (rel) { dir(rel); proj(rel).pma = url; } else (cfg.db ||= {}).pma = url; save(); },
  dbPma: () => DB.pma((cfg.db || {}).pma),
  async dbWeb(name, rel) {
    if (rel) { const u = webUrl(proj(rel).pma); return u && shell.openExternal(u); }
    const x = await DB.pma((cfg.db || {}).pma); if (!x.ok) throw new AppError(x.why);
    return shell.openExternal(x.url + (name ? `index.php?route=/database/structure&db=${encodeURIComponent(name)}` : ''));
  },
  setAppVersion: (rel, v) => VA.setVersion(dir(rel), v),
  setTarget(rel, target) { dir(rel); (proj(rel).local ||= { parts: [] }).target = String(target || '').slice(0, 120); save(); },
  // Muestra en el explorador lo que se acaba de compilar.
  showBuilt(rel, file) {
    const d = dir(rel), f = path.resolve(d, String(file)), base = path.join(d, 'build') + path.sep;
    if (!f.startsWith(base) || !fs.existsSync(f)) throw new AppError('Ese archivo ya no está en la carpeta build.');
    shell.showItemInFolder(f);
  },
  prepareTool(kind, arg) {
    let id, label, cmd, rel = '';
    if (kind === 'scrcpy') { if (!/^[\w.:-]+$/.test(arg)) throw new AppError('Ese celular no es válido.'); id = 'scrcpy:' + arg; label = 'Pantalla del celular'; cmd = `scrcpy -s ${arg}`; }
    else if (kind === 'ngrok') { const p = checkNumber(arg); id = 'ngrok:' + p; label = `ngrok del ${p}`; cmd = `ngrok http ${p} --log=stdout --log-format=logfmt`; }
    else { const t = (cfg.tools || []).find((x) => x.id === arg); if (!t) throw new AppError('Ese botón ya no existe.'); rel = t.rel && known.has(t.rel) ? t.rel : ''; id = 'tool:' + t.id; ({ label, cmd } = t); }
    ready.set(`${rel}|${id}`, { label, cmd, long: true });
    return { rel, id, label };
  },
  addTool(label, cmd, rel) {
    cmd = String(cmd || '').trim().slice(0, 1000);
    if (!cmd || /[\r\n]/.test(cmd)) throw new AppError('Escribe el comando en una sola línea.');
    if (rel) dir(rel);
    (cfg.tools ||= []).push({ id: 't' + Date.now().toString(36), label: String(label || '').trim().slice(0, 40) || cmd.slice(0, 30), cmd, rel: rel || '' });
    save(); return cfg.tools;
  },
  removeTool(id) { cfg.tools = (cfg.tools || []).filter((t) => t.id !== id); save(); return cfg.tools; },
  sshOpen(host) {
    if (!/^[\w.][\w.@-]*$/.test(host)) throw new AppError('Ese servidor no es válido.');
    const p = spawn('wt.exe', ['ssh', host], { stdio: 'ignore' });
    p.on('error', () => spawn('cmd.exe', ['/c', 'start', 'ssh', host], { stdio: 'ignore', windowsHide: true }).on('error', console.error));
  },
  stopJob(rel, id) {
    const k = rel + '|' + id, j = jobs.get(k); if (!j || !j.p) return;
    j.stopped = true;
    if (!j.flutter) return kill(j.p);
    j.p.stdin.write('q'); // así Flutter también cierra la app en el celular
    setTimeout(() => { if (jobs.get(k) === j) kill(j.p); }, 2500);
  },
  addCommand(rel, label, cmd) {
    dir(rel);
    cmd = String(cmd || '').trim().slice(0, 1000);
    if (!cmd || /[\r\n]/.test(cmd)) throw new AppError('Escribe el comando en una sola línea.');
    (proj(rel).commands ||= []).push({ id: 'c' + Date.now().toString(36), label: String(label || '').trim().slice(0, 60) || cmd.slice(0, 40), cmd, own: true });
    save(); return commands(rel);
  },
  removeCommand(rel, id) { proj(rel).commands = (proj(rel).commands || []).filter((c) => c.id !== id); save(); return commands(rel); },

  newEnv(rel) {
    const i = D.info(dir(rel));
    return { name: 'Producción', production: true, domain: '', host: cfg.host, port: cfg.port, path: '', branch: 'main', steps: D.defaultSteps(i) };
  },
  saveEnvs(rel, list) { proj(rel).envs = list.map(cleanEnv); save(); return envs(rel); },
  checkEnv(rel, id) { const e = envs(rel).find((x) => x.id === id); if (!e) throw new AppError('Ese destino ya no existe.'); return RV.check(e); },
  async repoKeys(rel) { const u = await G.webUrl(dir(rel)); if (/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(u)) return shell.openExternal(u + '/settings/keys/new'); },
  testEnv: (e) => S.test(cleanEnv(e, 0)),

  async keySetup(e) {
    if (process.platform !== 'win32') throw new AppError('Esta función solo está disponible en Windows.');
    const f = path.join(app.getPath('temp'), 'muelle-llave.cmd');
    fs.writeFileSync(f, await S.keySetup(cleanEnv(e, 0)), 'utf8');
    const err = await shell.openPath(f);
    if (err) throw new AppError('No pude abrir la ventana de configuración.', err);
  },

  deploy: (rel, id) => ship(rel, id),
  // Lo que llegaría al servidor si se desplegara ahora.
  pending(rel, id) {
    const env = envs(rel).find((e) => e.id === id);
    if (!env) throw new AppError('Ese destino ya no existe.');
    const last = (proj(rel).ships || []).find((x) => x.ok && x.commit && x.env === env.name && x.domain === env.domain);
    return E.pending(dir(rel), env, last && last.commit);
  },

  // ---------- despliegues programados ----------
  schedules: () => cfg.schedule || [],
  async planInfo(rel, id) {
    const env = id === 'github' ? null : envs(rel).find((e) => e.id === id), d = dir(rel);
    const s = await G.status(d), branch = env ? env.branch : s.branch;
    return { branch, tip: await G.tip(d, branch), changes: s.branch === branch ? s.files.length : 0 };
  },
  async schedule(rel, id, at) {
    const env = id === 'github' ? null : envs(rel).find((e) => e.id === id);
    if (id !== 'github' && !env) throw new AppError('Ese destino ya no existe.');
    if (env && (!env.host || !env.path)) throw new AppError('Completa primero el servidor de este destino.');
    if (!(at > Date.now() + 5000)) throw new AppError('Elige una hora que todavía no haya pasado.');
    const { branch, tip } = await api.planInfo(rel, id);
    if (!env && (!tip || tip.pushed)) throw new AppError('No hay commits sin subir en esta rama, así que no habría nada que desplegar.');
    (cfg.schedule ||= []).push({ id: 'p' + Date.now().toString(36), rel, env: id, name: env ? env.name : 'GitHub Actions', domain: env ? env.domain : D.autoDeploys(dir(rel)).filter((a) => a.branches.includes(branch)).map((a) => a.domain).join(' y '), at, branch, commit: tip ? tip.commit : '', subject: tip ? tip.subject : '' });
    save(); keepAwake();
    return cfg.schedule;
  },
  unschedule(id) { cfg.schedule = (cfg.schedule || []).filter((x) => x.id !== id); save(); keepAwake(); return cfg.schedule; },

  // ---------- GitHub Actions ----------
  runs: async (rel, n) => GH.runs(await G.webUrl(dir(rel)), n),
  runDetail: async (rel, id) => GH.detail(await G.webUrl(dir(rel)), id),
  serverSecrets(rel, wf) { const n = R.needs(R.workflow(dir(rel), wf)); return { names: Object.values(n.names), can: !!n.names.key, folder: n.cds.join('/') }; },
  reconnect: (rel, wf, alias) => R.reconnect(dir(rel), wf, alias),
  rerun: async (rel, id) => GH.rerun(await G.webUrl(dir(rel)), id),
  async runWeb(rel, id) { const u = await G.webUrl(dir(rel)); if (/^https:\/\/github\.com\//.test(u)) return shell.openExternal(`${u}/actions/runs/${+id}`); },
  async ghLogin() {
    const f = path.join(app.getPath('temp'), 'muelle-github.cmd');
    fs.writeFileSync(f, ['@echo off', 'chcp 65001 >nul', 'title Conectar GitHub', 'where gh >nul 2>nul', 'if errorlevel 1 (echo Instalando GitHub CLI... & winget install --id GitHub.cli -e & echo. & echo Cierra Muelle, vuelve a abrirla y presiona Conectar otra vez. & pause & exit)', 'gh auth login -h github.com -p https -w', 'echo.', 'echo Ya puedes cerrar esta ventana y volver a Muelle.', 'pause >nul', ''].join('\r\n'), 'utf8');
    const err = await shell.openPath(f);
    if (err) throw new AppError('No pude abrir la ventana para conectar GitHub.', err);
  },

  // ---------- cuenta de GitHub ----------
  ghAccount: (year) => HB.account(year),
  ghRepos: () => HB.repos(),
  ghLocal: async () => ({ links: await HB.links(cfg.root, G.scan(cfg.root)), loose: HB.loose(cfg.root) }),
  ghWeb(p) { if (!/^[\w.-]+(\/[\w.-]+)?$/.test(p)) throw new AppError('Esa dirección no es válida.'); return shell.openExternal(`https://github.com/${p}`); },
  ghClone: (full, group) => HB.clone(cfg.root, full, group),
  ghCheck: (rel) => HB.check(dir(rel)),
  async ghPublish(rel, o) {
    const d = known.has(rel) ? dir(rel) : HB.loose(cfg.root).includes(rel) ? path.join(cfg.root, rel) : null;
    if (!d) throw new AppError('Ese proyecto ya no está en tu carpeta de trabajo.');
    return HB.publish(d, o, (await HB.account()).login);
  },

  // ---------- iconos ----------
  iconOptions: (rel) => D.icons(dir(rel)).map((f) => ({ name: path.relative(dir(rel), f).split(path.sep).join('/'), url: dataUrl(f) })),
  async pickIcon(rel) {
    const r = await dialog.showOpenDialog(win, { title: 'Icono del proyecto', defaultPath: dir(rel), properties: ['openFile'], filters: [{ name: 'Imágenes', extensions: Object.keys(MIME) }] });
    if (r.canceled) return '';
    if (fs.statSync(r.filePaths[0]).size > 10e6) throw new AppError('Esa imagen pesa más de 10 MB. Elige una más pequeña.');
    return dataUrl(r.filePaths[0]);
  },
  setIcon(rel, url) {
    dir(rel); loadIcons();
    if (url) { if (!/^data:image\/png;base64,[\w+/=]+$/.test(url) || url.length > 200000) throw new AppError('No pude usar esa imagen.'); icons[rel] = url; } else delete icons[rel];
    fs.writeFileSync(iconFile() + '.tmp', JSON.stringify(icons)); fs.renameSync(iconFile() + '.tmp', iconFile());
  },

  // ---------- personalización ----------
  async fonts() {
    if (!fontList) {
      const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.Drawing; (New-Object Drawing.Text.InstalledFontCollection).Families | ForEach-Object Name"], { timeout: 20000 });
      fontList = r.out.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    }
    return fontList;
  },
  setLook(l) {
    const n = (v, a, b, d) => (Number.isFinite(+v) ? Math.min(b, Math.max(a, +v)) : d), f = (v) => String(v || '').replace(/["\\;{}]/g, '').slice(0, 80);
    cfg.look = { font: f(l.font), mono: f(l.mono), pri: /^#[0-9a-f]{6}$/i.test(l.pri) ? l.pri : '', hue: n(l.hue, 0, 360, 255), tint: n(l.tint, 0, 40, 12) };
    save();
  },
  setBar(color, symbolColor) {
    if (![color, symbolColor].every((c) => /^#[0-9a-f]{6}$/i.test(c))) return;
    (cfg.bar ||= {})[nativeTheme.shouldUseDarkColors ? 'dark' : 'light'] = { color, symbolColor };
    save(); if (process.platform === 'win32') win.setTitleBarOverlay(bar());
  },
  setAutostart(on) { app.setLoginItemSettings({ openAtLogin: !!on, ...LOGIN }); return autostart(); },

  cancel(rel) { const p = running.get(rel); if (p && p.pid) { running.set(rel, 'cancelado'); kill(p); } },

  folder: (rel) => shell.openPath(dir(rel)),
  code(rel) {
    const p = spawn(process.platform === 'win32' ? 'code.cmd .' : 'code .', [], { cwd: dir(rel), shell: true, windowsHide: true, detached: false, stdio: 'ignore' });
    return new Promise((ok, no) => { p.on('error', () => no(new AppError('No pude abrir VS Code.'))); p.on('close', (c) => (c ? no(new AppError('No encuentro el comando "code" de VS Code.')) : ok())); });
  },
  terminal(rel) {
    const cwd = dir(rel);
    const p = spawn('wt.exe', ['-d', cwd], { cwd, stdio: 'ignore' });
    p.on('error', () => spawn('cmd.exe', ['/c', 'start', 'powershell.exe'], { cwd, stdio: 'ignore', windowsHide: true }).on('error', console.error));
  },
  async web(rel) { const u = await G.webUrl(dir(rel)); if (!u) throw new AppError('Este proyecto no está conectado a GitHub.'); return shell.openExternal(u); },
  // Abre el proyecto en una ventana de Muelle con sus propios datos y las herramientas de Chromium.
  tryOut: (rel, url, name) => { dir(rel); const b = bar(); PW.show({ rel, name: String(name || path.posix.basename(rel)).slice(0, 80), url: String(url), bar: { color: b.color, symbolColor: b.symbolColor }, icon: path.join(__dirname, 'ui', 'icon.png'), look: cfg.look }); },
  local: (url) => { if (/^http:\/\/(localhost|127\.0\.0\.1|\[::1\]):\d+(\/[\w./-]*)?$/.test(url)) return shell.openExternal(url); },
  site: (domain) => { if (/^[\w.-]+$/.test(domain)) return shell.openExternal('https://' + domain); },
};

ipcMain.handle('api', async (ev, name, ...a) => {
  if (!win || ev.sender !== win.webContents || !Object.hasOwn(api, name)) return { error: { message: 'Acción no permitida.' } };
  try { return { value: await api[name](...a) }; }
  catch (e) {
    if (!(e instanceof AppError)) console.error(e);
    return { error: { message: e instanceof AppError ? e.message : 'Algo falló dentro de Muelle.', detail: e.detail || (e instanceof AppError ? '' : e.stack), kind: e.kind || '' } };
  }
});

const bar = () => { const d = nativeTheme.shouldUseDarkColors, b = (cfg.bar || {})[d ? 'dark' : 'light']; return { ...(b || (d ? { color: '#22272E', symbolColor: '#EEF0F2' } : { color: '#F6F7F8', symbolColor: '#1C2127' })), height: 40 }; };
app.on('second-instance', show);
app.whenReady().then(() => {
  app.setAppUserModelId('tech.botblaze.muelle');
  load();
  nativeTheme.themeSource = cfg.theme || 'system';
  shortcuts();
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'editMenu', visible: false }, { role: 'viewMenu', visible: false }]));
  const quiet = process.argv.includes('--segundo-plano');
  if (quiet) toTray();
  win = new BrowserWindow({
    show: !quiet,
    width: 1600, height: 920, minWidth: 1180, minHeight: 640, title: 'Muelle', autoHideMenuBar: true,
    titleBarStyle: 'hidden', titleBarOverlay: bar(),
    icon: path.join(__dirname, 'ui', 'icon.png'),
    backgroundColor: bar().color,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  nativeTheme.on('updated', () => { if (process.platform === 'win32' && !win.isDestroyed()) { win.setTitleBarOverlay(bar()); const b = bar(); PW.paint({ color: b.color, symbolColor: b.symbolColor }); } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('focus', () => send('focus'));
  win.on('closed', PW.closeAll);
  win.on('close', (e) => {
    if (updating) return;
    const plans = (cfg.schedule || []).length;
    if (plans && !leaving) {
      e.preventDefault(); toTray(); win.hide();
      return notify('Muelle sigue abierta', `Hay ${plans === 1 ? 'un despliegue programado' : plans + ' despliegues programados'}. Para cerrarla del todo, usa su icono junto al reloj.`);
    }
    if (plans && dialog.showMessageBoxSync(win, { type: 'warning', message: 'Hay despliegues programados.', detail: 'Si sales, no se harán a menos que vuelvas a abrir Muelle antes de la hora.', buttons: ['Volver', 'Salir'], cancelId: 0, defaultId: 0 }) === 0) { leaving = false; return e.preventDefault(); }
    if (!running.size && !jobs.size) return;
    if (!running.size) {
      const k = leaving ? 2 : dialog.showMessageBoxSync(win, { type: 'question', message: 'Hay proyectos o comandos corriendo.', detail: 'Puedes dejarlos corriendo con Muelle junto al reloj, o detenerlos y salir.', buttons: ['Volver', 'Dejar corriendo', 'Detener y salir'], cancelId: 0, defaultId: 1 });
      if (k === 2) { for (const j of jobs.values()) if (j.p && j.p.pid) { j.stopped = true; kill(j.p); } return; }
      e.preventDefault(); if (k === 1) { toTray(); win.hide(); }
      return;
    }
    const r = dialog.showMessageBoxSync(win, { type: 'warning', message: running.size ? 'Hay un despliegue en marcha.' : 'Hay comandos corriendo.', detail: running.size ? 'Si cierras ahora se corta a medias.' : 'Si cierras Muelle, se detienen.', buttons: ['Volver', 'Cerrar de todos modos'], cancelId: 0, defaultId: 0 });
    if (r === 0) { leaving = false; e.preventDefault(); } else for (const p of [...running.values(), ...[...jobs.values()].map((j) => j.p)]) if (p && p.pid) kill(p);
  });
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  win.webContents.once('did-finish-load', () => { keepAwake(); tick(); setInterval(() => { tick(); keepAwake(); }, 10000);
    const slow = (fn) => Promise.resolve().then(fn).catch((e) => { if (!(e instanceof AppError)) console.error(e); });
    lookUpdate(); setInterval(() => slow(lookUpdate), 60000);
    const far = () => lookRemote().catch((e) => console.error('versión nueva:', e.message)); far(); setInterval(far, 30 * 60000);
    setTimeout(() => slow(watchAll), 20000); setInterval(() => slow(watchAll), 5 * 60000);
    setTimeout(() => slow(checkSites), 4000); setInterval(() => slow(checkSites), 10 * 60000); });
});
app.on('window-all-closed', () => app.quit());
