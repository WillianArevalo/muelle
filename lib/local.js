// Levantar proyectos en esta computadora: qué comando usa cada tipo, qué puertos están ocupados y por quién.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { run } = require('./run');

const WIN = process.platform === 'win32';
const has = (d, f) => fs.existsSync(path.join(d, f));
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };

// ---------- cómo se levanta cada proyecto ----------
const manager = (d) => (has(d, 'pnpm-lock.yaml') ? 'pnpm' : has(d, 'yarn.lock') ? 'yarn' : has(d, 'bun.lockb') || has(d, 'bun.lock') ? 'bun' : 'npm');
function pythonOf(d) {
  for (const v of ['venv', '.venv', 'env']) for (const x of WIN ? ['Scripts\\python.exe'] : ['bin/python']) if (has(d, path.join(v, x))) return path.join(v, x);
  return '';
}
function dartNames(d) {
  const out = new Set();
  const walk = (p, n) => { let l; try { l = fs.readdirSync(p, { withFileTypes: true }); } catch { return; } for (const e of l) { if (e.isDirectory()) { if (n < 6) walk(path.join(p, e.name), n + 1); } else if (e.name.endsWith('.dart')) for (const m of read(path.join(p, e.name)).matchAll(/fromEnvironment\(\s*['"](\w+)['"]/g)) out.add(m[1]); } };
  walk(path.join(d, 'lib'), 0);
  return [...out].slice(0, 12);
}
function recipe(d) {
  let scripts = {};
  try { scripts = JSON.parse(read(path.join(d, 'package.json'))).scripts || {}; } catch {}
  const pm = manager(d), dev = scripts.dev ? 'dev' : scripts.start ? 'start' : '', prep = [], parts = [];
  const node = () => { if (has(d, 'package.json') && !has(d, 'node_modules')) prep.push({ label: 'dependencias de JavaScript', cmd: `${pm} install` }); };
  const out = (kind, x = {}) => ({ kind, parts, prep, defs: [], phone: false, ...x });
  if (has(d, 'pubspec.yaml')) {
    parts.push({ id: 'app', label: 'App', cmd: 'flutter run -d {dispositivo}', on: true });
    return out('Flutter', { phone: true, defs: dartNames(d), windows: has(d, 'windows'), web: has(d, 'web') });
  }
  if (has(d, 'artisan')) {
    parts.push({ id: 'web', label: 'PHP', cmd: 'php artisan serve --port={puerto}', on: true });
    if (dev) parts.push({ id: 'assets', label: 'Vite', cmd: `${pm} run ${dev}`, on: true });
    parts.push({ id: 'queue', label: 'Colas', cmd: 'php artisan queue:work', on: false });
    if (!has(d, 'vendor')) prep.push({ label: 'dependencias de PHP', cmd: 'composer install' });
    node();
    return out('Laravel', { missing: has(d, '.env') ? '' : 'Falta el archivo .env. Cópialo de .env.example y complétalo antes de levantar.' });
  }
  const mod = ['app/main.py', 'main.py', 'app.py', 'src/main.py'].find((f) => /\bFastAPI\s*\(/.test(read(path.join(d, f))));
  const script = ['main.py', 'app.py', 'run.py'].find((f) => has(d, f));
  if (mod || has(d, 'manage.py') || script) {
    const env = pythonOf(d), reqs = has(d, 'requirements.txt'), py = env || (reqs ? (WIN ? 'venv\\Scripts\\python.exe' : 'venv/bin/python') : 'python');
    if (!env && reqs) prep.push({ label: 'entorno de Python y sus dependencias', cmd: `python -m venv venv && ${py} -m pip install -r requirements.txt` });
    const flask = !mod && script && /\bFlask\s*\(/.test(read(path.join(d, script)));
    parts.push({ id: 'web', label: 'Python', on: true, cmd: mod ? `${py} -m uvicorn ${mod.slice(0, -3).replace(/\//g, '.')}:app --reload --port {puerto}` : has(d, 'manage.py') ? `${py} manage.py runserver {puerto}` : flask ? `${py} -m flask --app ${script.slice(0, -3)} run --debug --port {puerto}` : `${py} ${script}` });
    return out(mod ? 'FastAPI' : has(d, 'manage.py') ? 'Django' : flask ? 'Flask' : 'Python');
  }
  if (dev) {
    const vite = /\bvite\b/.test(scripts[dev]);
    parts.push({ id: 'web', label: vite ? 'Vite' : 'Node', on: true, cmd: `${pm} run ${dev}${vite ? `${pm === 'npm' ? ' --' : ''} --port {puerto} --strictPort` : ''}` });
    node();
    return out(vite ? 'Vite' : 'Node');
  }
  if (has(d, 'index.php') || has(d, 'public/index.php')) {
    parts.push({ id: 'web', label: 'PHP', cmd: `php -S 127.0.0.1:{puerto}${has(d, 'public/index.php') ? ' -t public' : ''}`, on: true });
    if (has(d, 'composer.json') && !has(d, 'vendor')) prep.push({ label: 'dependencias de PHP', cmd: 'composer install' });
    return out('PHP');
  }
  return out('');
}

// ---------- puertos ----------
function parseNetstat(text) {
  const seen = new Map();
  for (const l of text.split('\n')) {
    const m = l.match(/^\s*TCP\s+(\S+):(\d+)\s+(?:0\.0\.0\.0|\[::\]):0\s+\S+\s+(\d+)/);
    if (!m || !+m[3]) continue;
    const k = m[2] + '|' + m[3];
    if (!seen.has(k)) seen.set(k, { port: +m[2], host: m[1], pid: +m[3] });
  }
  return [...seen.values()];
}
const listening = async () => { const r = await run('netstat', ['-ano'], { timeout: 15000 }); return r.code === 0 ? parseNetstat(r.out) : null; };
async function processes() {
  const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine,ExecutablePath | ConvertTo-Json -Compress'], { timeout: 25000, max: 40e6 });
  try { return new Map(JSON.parse(r.out).map((p) => [p.ProcessId, { pid: p.ProcessId, up: p.ParentProcessId, name: (p.Name || '').toLowerCase(), cmd: p.CommandLine || '', exe: p.ExecutablePath || '' }])); } catch { return new Map(); }
}
// Programas que forman parte de un servidor. Al llegar a una terminal o editor se deja de subir.
const PART = /^(php|python[\d.]*|uvicorn|node|pnpm|npm|yarn|bun|dart|dartvm|java|ngrok|flask|cmd)\.exe$/;
const inner = (p) => PART.test(p.name) && (p.name !== 'cmd.exe' || /\s\/c\b/i.test(p.cmd));
// Solo se sube a un proceso padre si es claramente parte del mismo servidor. Un node o python cualquiera
// puede ser otra herramienta (un asistente de consola, un script) y no se debe detener.
function wraps(p, child) {
  if (p.name === 'cmd.exe') return /\s\/c\b/i.test(p.cmd);
  if (/^(pnpm|npm|yarn|bun|uvicorn|flask)\.exe$/.test(p.name)) return true;
  if (p.name === 'php.exe') return /\bartisan\b/.test(p.cmd);
  if (/^python/.test(p.name)) return /^python/.test(child.name) && /uvicorn|manage\.py|flask/.test(p.cmd);
  if (p.name === 'node.exe') return /npm-cli|npx-cli|[\\/]pnpm|[\\/]yarn|[\\/]vite[\\/]|concurrently|nodemon/.test(p.cmd);
  return /^dart/.test(p.name) && /^dart/.test(child.name);
}
const FROM = [[/^code( - insiders)?\.exe$/, 'VS Code'], [/^warp\.exe$/, 'Warp'], [/^windowsterminal\.exe$/, 'Terminal'], [/^(cursor|phpstorm64|webstorm64|pycharm64|studio64|laragon)\.exe$/, ''], [/^muelle\.exe$/, 'Muelle']];
const SERVICE = { 'mysqld.exe': 'MySQL', 'mariadbd.exe': 'MariaDB', 'postgres.exe': 'PostgreSQL', 'redis-server.exe': 'Redis', 'sqlservr.exe': 'SQL Server', 'mongod.exe': 'MongoDB', 'httpd.exe': 'Apache', 'nginx.exe': 'Nginx' };
const slash = (s) => s.toLowerCase().replace(/[\\/]+/g, '/');
function describe(l, procs, root, rels) {
  const chain = [];
  for (let p = procs.get(l.pid); p && chain.length < 9 && !chain.includes(p); p = procs.get(p.up)) chain.push(p);
  const first = chain[0], mine = [];
  for (const p of chain) { if (mine.length ? !wraps(p, mine.at(-1)) : !inner(p)) break; mine.push(p); }
  const x = { port: l.port, pid: l.pid, host: l.host, url: `http://${l.host === '[::1]' ? 'localhost' : '127.0.0.1'}:${l.port}`, rel: null, folder: '', kind: '', from: '', top: 0, pids: chain.map((p) => p.pid), service: '' };
  if (!first) return x;
  x.name = first.name;
  x.service = SERVICE[first.name] || '';
  x.build = first.name === 'java.exe' && /gradle|kotlin/i.test(first.cmd); // ayudantes de compilación de Android
  if (!mine.length) return x;
  x.top = mine.at(-1).pid;
  x.cmd = first.cmd.slice(0, 300);
  // La ruta del programa también cuenta: "venv\\Scripts\\python.exe" a secas no dice de qué carpeta es.
  const full = mine.map((p) => `${p.exe || ''} ${p.cmd}`).join(' '), text = slash(full), base = slash(root).replace(/\/$/, '') + '/';
  // El proyecto se reconoce por su carpeta dentro de los comandos; gana la ruta más larga.
  for (const r of [...rels].sort((a, b) => b.length - a.length)) { const k = base + slash(r), i = text.indexOf(k + '/'); if (i >= 0) { x.rel = r; break; } }
  if (!x.rel) { const i = text.indexOf(base); if (i >= 0) x.folder = full.replace(/[\\/]+/g, '/').slice(i + base.length).split('/')[0]; }
  x.kind = /\/vite\/|\bvite\b/.test(text) ? 'Vite' : /uvicorn/.test(text) ? 'Python' : /^php/.test(first.name) ? 'PHP' : /^python/.test(first.name) ? 'Python' : first.name === 'node.exe' ? 'Node' : /^dart/.test(first.name) ? 'Flutter' : first.name === 'ngrok.exe' ? 'ngrok' : '';
  for (const p of chain.slice(mine.length)) { const f = FROM.find(([re]) => re.test(p.name)); if (f) { x.from = f[1]; break; } }
  return x;
}
let cache = new Map();
async function scan(root, rels) {
  const l = await listening();
  if (!l) return null;
  if (l.some((x) => !cache.has(x.pid + '|' + x.port))) {
    const procs = await processes(), next = new Map();
    for (const x of l) next.set(x.pid + '|' + x.port, cache.get(x.pid + '|' + x.port) || describe(x, procs, root, rels));
    cache = next;
  }
  const alive = new Set(l.map((x) => x.pid + '|' + x.port));
  for (const k of cache.keys()) if (!alive.has(k)) cache.delete(k);
  return [...cache.values()].sort((a, b) => a.port - b.port);
}
const forget = () => { cache = new Map(); };
// 8000 en adelante, saltando los ocupados y los reservados por otros proyectos.
function freePort(used, reserved, from = 8000) { let p = from; while (used.has(p) || reserved.has(p)) p++; return p; }

// ---------- celulares ----------
let adbUp;
const fake = process.env.MUELLE_ADB && ((args, opt) => run(process.env.MUELLE_NODE || 'node', [process.env.MUELLE_ADB, ...args], opt)); // en las pruebas
function adb(args, opt) {
  if (fake) return fake(args, { timeout: 15000, ...opt });
  // El servicio de adb queda vivo; si heredara la salida, la respuesta no terminaría nunca.
  adbUp ||= new Promise((ok) => { const p = spawn('adb', ['start-server'], { stdio: 'ignore', windowsHide: true }); p.on('error', ok); p.on('exit', ok); });
  return adbUp.then(() => run('adb', args, { timeout: 15000, ...opt }));
}
const parseDevices = (t) => t.split('\n').slice(1).map((l) => l.trim().match(/^(\S+)\s+(device|offline|unauthorized)\b(.*)$/)).filter(Boolean).map(([, id, state, more]) => ({ id, state, name: ((more.match(/model:(\S+)/) || [])[1] || id).replace(/_/g, ' '), wifi: /:\d+$|_adb-tls/.test(id), emulator: id.startsWith('emulator-') }));
const emulatorExe = () => { const p = path.join(process.env.ANDROID_HOME || path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk'), 'emulator', 'emulator.exe'); return fs.existsSync(p) ? p : ''; };
const emulator = (args) => (fake ? fake(['emulator', ...args], {}) : emulatorExe() ? run(emulatorExe(), args, { timeout: 15000 }) : { code: 1, out: '' });
async function devices() {
  const [r, e] = await Promise.all([adb(['devices', '-l']), emulator(['-list-avds'])]);
  return { adb: !r.missing, list: r.code === 0 ? parseDevices(r.out) : [], avds: e.code === 0 ? e.out.split(/\r?\n/).map((x) => x.trim()).filter((x) => /^[\w.-]+$/.test(x)) : [] };
}
async function bootAvd(name) {
  const find = async () => { for (const d of (await devices()).list.filter((x) => x.emulator && x.state === 'device')) { const n = await adb(['-s', d.id, 'emu', 'avd', 'name']); if (n.out.split(/\r?\n/)[0].trim() === name) return d.id; } return ''; };
  let id = await find();
  if (!id && fake) await emulator(['-avd', name]);
  else if (!id) spawn(emulatorExe(), ['-avd', name], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  for (let i = 0; i < 60; i++) {
    if (id ||= await find()) { const b = await adb(['-s', id, 'shell', 'getprop', 'sys.boot_completed']); if (b.out.trim() === '1') return id; }
    await new Promise((ok) => setTimeout(ok, 2000));
  }
  return '';
}
module.exports = { recipe, scan, listening, forget, freePort, parseNetstat, describe, parseDevices, devices, bootAvd, adb };
