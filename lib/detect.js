// Lee el proyecto y su .github/workflows para proponer destinos de despliegue.
const fs = require('fs');
const path = require('path');

const read = (p) => { try { return fs.readFileSync(p, 'utf8').replace(/\r/g, ''); } catch { return ''; } };

const STEPS = {
  pull: { label: 'Traer cambios', cmd: 'git pull origin {rama}' },
  composer: { label: 'Dependencias de Composer', cmd: 'composer install --no-dev --optimize-autoloader --no-interaction', when: 'composer.lock' },
  backup: { label: 'Respaldar la base de datos', cmd: 'muelle:respaldo' },
  migrate: { label: 'Migraciones', cmd: 'php artisan migrate --force' },
  cache: { label: 'Limpiar cachés', cmd: 'php artisan config:clear\nphp artisan cache:clear\nphp artisan view:clear\nphp artisan route:clear' },
  queue: { label: 'Reiniciar colas', cmd: 'php artisan queue:restart' },
};
const step = (k, on = true) => ({ ...STEPS[k], on });

function info(dir) {
  const pkg = read(path.join(dir, 'package.json'));
  let build = false;
  try { build = !!JSON.parse(pkg).scripts.build; } catch {}
  return {
    laravel: fs.existsSync(path.join(dir, 'artisan')),
    composer: fs.existsSync(path.join(dir, 'composer.json')),
    flutter: fs.existsSync(path.join(dir, 'pubspec.yaml')),
    build,
  };
}

// Comandos locales que ofrece cada proyecto. "long" son los que se quedan corriendo.
function commands(dir) {
  const i = info(dir), out = [];
  const add = (id, label, cmd, x = {}) => out.push({ id, label, cmd, ...x });
  let scripts = {};
  try { scripts = JSON.parse(read(path.join(dir, 'package.json'))).scripts || {}; } catch {}
  const NAMES = { dev: 'Servidor de desarrollo', start: 'Iniciar', build: 'Compilar assets', watch: 'Compilar al guardar', test: 'Pruebas de JavaScript', lint: 'Revisar código', format: 'Dar formato', preview: 'Vista previa' };
  if (i.laravel) add('serve', 'Servidor de Laravel', 'php artisan serve', { long: true });
  for (const k of Object.keys(scripts)) if (/^[\w:.-]+$/.test(k)) add('npm:' + k, NAMES[k] || k, `npm run ${k}`, { long: /^(dev|start|watch|serve|preview)(:|$)/.test(k) });
  if (i.laravel) {
    add('migrate', 'Migraciones', 'php artisan migrate', { ask: 'Se ejecutarán en la base de datos que tenga el .env de este proyecto.' });
    add('migrate:status', 'Estado de migraciones', 'php artisan migrate:status');
    add('clear', 'Limpiar cachés', 'php artisan optimize:clear');
    add('queue', 'Procesar colas', 'php artisan queue:work', { long: true });
    if (fs.existsSync(path.join(dir, 'tests'))) add('test', 'Pruebas de Laravel', 'php artisan test');
  }
  if (i.composer) add('composer', 'Instalar dependencias de PHP', 'composer install');
  if (fs.existsSync(path.join(dir, 'package.json'))) add('npm', 'Instalar dependencias de npm', 'npm install');
  if (i.flutter) { add('pub', 'Instalar dependencias de Flutter', 'flutter pub get'); add('analyze', 'Revisar código', 'flutter analyze'); add('apk', 'Generar APK', 'flutter build apk'); }
  return out;
}

function defaultSteps(i) {
  const s = [step('pull')];
  if (i.composer) s.push(step('composer'));
  if (i.laravel) s.push(step('backup'), step('migrate'), step('cache'), step('queue'));
  return s;
}

function workflows(dir) {
  const wf = path.join(dir, '.github', 'workflows');
  let names = [];
  try { names = fs.readdirSync(wf).filter((f) => /\.ya?ml$/.test(f)); } catch {}
  const jobs = [];
  for (const n of names) jobs.push(...parseWorkflow(read(path.join(wf, n))));
  return jobs;
}

// No es un parser YAML completo: cubre el formato appleboy/ssh-action de estos proyectos.
function parseWorkflow(text) {
  const lines = text.split('\n').filter((l) => !/^\s*#/.test(l));
  const ind = (l) => l.match(/^\s*/)[0].length;
  const push = [];
  const pi = lines.findIndex((l) => /^\s+push:\s*$/.test(l));
  if (pi >= 0) for (let i = pi + 1; i < lines.length && (!lines[i].trim() || ind(lines[i]) > ind(lines[pi])); i++) {
    const inline = lines[i].match(/branches:\s*\[(.+)\]/);
    if (inline) push.push(...inline[1].split(',').map((b) => b.trim().replace(/['"]/g, '')));
    const m = lines[i].match(/^\s*-\s*['"]?([\w./-]+)['"]?\s*$/);
    if (m) push.push(m[1]);
  }
  const env = {}, jobs = [];
  let cond = '';
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s+runs-on:/.test(l)) { /* la condición "if" puede ir antes o después */ }
    const c = l.match(/^\s+if:.*refs\/heads\/([\w./-]+)/);
    if (c) cond = c[1];
    const e = l.match(/^\s+([A-Z][A-Z0-9_]*):\s*['"]?([^\s'"]+)['"]?\s*$/);
    if (e) env[e[1]] = e[2];
    if (!/^\s*script:\s*\|/.test(l)) continue;
    const base = ind(l), body = [];
    while (i + 1 < lines.length && (!lines[i + 1].trim() || ind(lines[i + 1]) > base)) body.push(lines[++i].trim());
    const cmds = body.map((b) => b.replace(/\$\{\{\s*env\.(\w+)\s*\}\}/g, (_, k) => env[k] || '')).filter(Boolean);
    const cd = (cmds.find((x) => /^cd\s/.test(x)) || '').replace(/^cd\s+/, '').replace(/['"]/g, '');
    if (cd) jobs.push({ path: cd, on: cond ? [cond] : [...push], cmds });
    cond = '';
  }
  return jobs;
}

function detect(dir) {
  const i = info(dir);
  return workflows(dir).map((j, n) => {
    const has = (re) => j.cmds.some((c) => re.test(c));
    const pull = j.cmds.map((c) => c.match(/^git pull origin (\S+)/)).find(Boolean);
    const domain = (j.path.match(/domains\/([^/]+)/) || [])[1] || '';
    const known = /^(echo|cd |git (pull|fetch|checkout)|php artisan (migrate|config:|cache:|view:|route:|queue:restart|optimize:clear)|composer install)/;
    const steps = [step('pull')];
    if (i.composer || has(/^composer install/)) steps.push(step('composer'));
    if (i.laravel || has(/artisan/)) steps.push(step('backup', has(/artisan migrate/)), step('migrate', has(/artisan migrate/)), step('cache', has(/(config|cache|view|route):/)), step('queue', has(/queue:restart/)));
    for (const c of j.cmds) if (!known.test(c)) steps.push({ label: c.slice(0, 40), cmd: c, on: true });
    const test = /prueba|(^|[.-])(dev|test|staging|qa)([.-]|$)/.test(domain);
    return {
      id: 'wf' + n, name: test ? 'Pruebas' : 'Producción', production: !test, domain,
      host: '', port: '', path: j.path, branch: pull ? pull[1] : j.on[0] || 'main', steps, detected: true,
    };
  });
}

// Qué dominios actualiza GitHub solo al hacer push a cada rama.
const autoDeploys = (dir) => workflows(dir).map((j) => ({ branches: j.on, domain: (j.path.match(/domains\/([^/]+)/) || [])[1] || j.path }));

// Imágenes del proyecto que pueden servir de icono, las más probables primero.
const PIC = /\.(png|svg|ico|webp|jpe?g)$/i;
function icons(dir) {
  const out = [];
  const add = (p) => { try { const s = fs.statSync(p); if (s.isFile() && s.size > 60 && s.size < 1.5e6) out.push(p); } catch {} };
  for (const f of ['public/apple-touch-icon.png', 'public/favicon.svg', 'public/favicon.png', 'public/favicon.ico', 'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png', 'web/icons/Icon-192.png', 'web/favicon.png', 'favicon.ico', 'favicon.png']) add(path.join(dir, f));
  const walk = (d, depth) => {
    let l; try { l = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of l) {
      if (out.length > 40) return;
      if (e.isDirectory()) { if (depth < 3 && !/^(build|vendor|node_modules|storage|\..*)$/.test(e.name)) walk(path.join(d, e.name), depth + 1); }
      else if (PIC.test(e.name) && /logo|icon|isotipo|marca|brand/i.test(e.name)) add(path.join(d, e.name));
    }
  };
  for (const r of ['public', 'assets', 'resources/images', 'resources/img', 'src/assets']) walk(path.join(dir, r), 0);
  return [...new Set(out)].slice(0, 18);
}

// A los destinos guardados antes de existir el respaldo se les agrega una sola vez, justo antes de migrar.
function withBackup(e) {
  if (e.rev >= 2) return e;
  const i = e.steps.findIndex((s) => /artisan migrate\b/.test(s.cmd));
  return i < 0 || e.steps.some((s) => s.cmd === STEPS.backup.cmd) ? { ...e, rev: 2 } : { ...e, rev: 2, steps: [...e.steps.slice(0, i), step('backup', e.steps[i].on), ...e.steps.slice(i)] };
}
const domains = (dir) => [...new Set(workflows(dir).map((j) => (j.path.match(/domains\/([^/]+)/) || [])[1]).filter((d) => /^[\w-]+(\.[\w-]+)+$/.test(d || '')))];

const hasActions = (dir) => { try { return fs.readdirSync(path.join(dir, '.github', 'workflows')).some((f) => /\.ya?ml$/.test(f)); } catch { return false; } };

module.exports = { withBackup, domains, hasActions, icons, info, commands, detect, defaultSteps, parseWorkflow, autoDeploys };
