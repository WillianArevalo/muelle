'use strict';
// Revisa de una vez todo lo que un despliegue necesita en el servidor. Solo lee: no cambia ni descarga nada.
const crypto = require('crypto');
const S = require('./ssh'), { AppError, validBranch } = require('./git');

const q = (s) => `'` + String(s).replace(/'/g, `'\\''`) + `'`;
const V = `v() { grep -E "^$1=" .env 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '\\r' | sed -e 's/^"\\(.*\\)"$/\\1/' -e "s/^'\\(.*\\)'$/\\1/"; }`;
const uses = (env, re) => env.steps.some((s) => s.on && re.test(s.cmd));

function script(env, k) {
  const b = q(env.branch);
  // Entre paréntesis y sin entrada: ssh, mysql o php se comerían el resto del guion.
  return `(
${V}
say() { printf '%s %s %s\\n' ${k} "$1" "$2"; }
lim() { if command -v timeout >/dev/null 2>&1; then timeout "$@"; else shift; "$@"; fi; }
say rama "$(git branch --show-current)"
say manual "$(git status --porcelain --untracked-files=no | wc -l | tr -d ' ')"
git status --porcelain --untracked-files=no | head -8 | cut -c4- | while read -r f; do say archivo "$f"; done
U="$(git config --get remote.origin.url)"; case "$U" in "") say origen no;; https://*) say origen https;; *) say origen ssh;; esac
R="$(GIT_TERMINAL_PROMPT=0 GIT_ASKPASS=true GIT_SSH_COMMAND='ssh -o BatchMode=yes -o ConnectTimeout=12' lim 30 git ls-remote origin refs/heads/${b} 2>&1)"; C=$?
if [ $C -eq 0 ]; then say github "ok $(printf '%s' "$R" | cut -c1-40)"; else say github "mal $(printf '%s' "$R" | sed -E 's#//[^@/ ]+@#//#g' | grep -v '^$' | grep -iE 'fatal|error|denied|not found|verification|resolve' | head -1 | cut -c1-200)"; for f in "$HOME"/.ssh/*.pub; do [ -f "$f" ] && { say llave "$(cut -d' ' -f1,2 "$f" | head -1)"; break; }; done; fi
say local "$(git rev-list --count HEAD --not --remotes=origin 2>/dev/null)"
[ -f .env ] && say env si || say env no
[ -n "$(v APP_KEY)" ] && say clave si || say clave no
say debug "$(v APP_DEBUG)"; say entorno "$(v APP_ENV)"
if [ -f artisan ]; then say laravel si; else say laravel no; fi
if command -v php >/dev/null 2>&1; then say php "$(php -r 'echo PHP_VERSION, " ", function_exists("proc_open") ? 1 : 0;' 2>/dev/null)"; else say php no; fi
[ -f composer.json ] && say composer "$(command -v composer >/dev/null 2>&1 && echo si || echo no)"
if [ -f artisan ]; then if A="$(lim 30 php artisan --version 2>&1)"; then say artisan ok; else say artisan "mal $(printf '%s' "$A" | grep -v '^ *$' | head -1 | cut -c1-200)"; fi
for d in storage storage/logs storage/framework bootstrap/cache; do [ -d "$d" ] && [ ! -w "$d" ] && say permiso "$d"; done; fi
case "$(v DB_CONNECTION)" in mysql|mariadb) H="$(v DB_HOST)"; P="$(v DB_PORT)"; case "$H" in localhost) set -- -h localhost;; *) set -- -h "\${H:-127.0.0.1}" -P "\${P:-3306}";; esac
M="$(command -v mysql || command -v mariadb)"; if [ -z "$M" ]; then say base sin; elif E="$(MYSQL_PWD="$(v DB_PASSWORD)" lim 20 "$M" "$@" -u "$(v DB_USERNAME)" -N -e 'SELECT 1' "$(v DB_DATABASE)" 2>&1)"; then say base ok; else say base "mal $(printf '%s' "$E" | grep -i error | head -1 | sed -E "s/'[^']*'@'[^']*'/el usuario/" | cut -c1-200)"; fi
{ command -v mysqldump || command -v mariadb-dump; } >/dev/null 2>&1 && say respaldo si || say respaldo no
[ -f artisan ] && say pendientes "$(lim 30 php artisan migrate:status --no-ansi 2>/dev/null | grep -c 'Pending')";; *) say base no;; esac
command -v npm >/dev/null 2>&1 && say npm si || say npm no
say disco "$(df -Pk . | tail -1 | awk '{print $5, $4}')"
say fin si
) </dev/null`;
}

const GITHUB = [
  [/not found|could not read Username|Authentication failed|access denied|403|Permission denied|terminal prompts/i, 'El servidor no tiene acceso a este repositorio.'],
  [/Host key verification/i, 'El servidor todavía no reconoce a GitHub. Entra una vez por SSH y ejecuta: ssh -T git@github.com'],
  [/resolve|timed out|unable to connect/i, 'El servidor no pudo llegar a GitHub. Suele ser algo pasajero: vuelve a revisar en unos minutos.'],
];
const many = (n, a, b) => `${n} ${n === 1 ? a : b}`;

// Convierte lo que respondió el servidor en una lista con lo que está bien, lo que conviene mirar y lo que haría fallar el despliegue.
function read(env, v, all) {
  const out = [], add = (label, state, text, more = {}) => out.push({ label, state, text, ...more });
  add('Conexión y carpeta', 'ok', 'Entré con tu clave y encontré el proyecto.');
  if (v.rama === env.branch) add('Rama', 'ok', `Está en ${env.branch}.`);
  else add('Rama', 'warn', `El servidor está en ${v.rama || 'ninguna rama'} y este destino trae ${env.branch}. Se mezclarían las dos.`, { fix: 'edit' });
  const [gh, ...ge] = String(v.github || '').split(' '), say = ge.join(' ');
  if (v.origen === 'no') add('Acceso a GitHub', 'bad', 'La carpeta no está conectada a ningún repositorio.');
  else if (gh === 'ok' && say) add('Acceso a GitHub', 'ok', `Puede bajar los cambios de ${env.branch}.`);
  else if (gh === 'ok') add('Acceso a GitHub', 'bad', `La rama ${env.branch} no existe en GitHub.`, { fix: 'edit' });
  else { const m = GITHUB.find(([re]) => re.test(say)); add('Acceso a GitHub', 'bad', m ? m[1] : 'El servidor no pudo consultar el repositorio.', { detail: say, ...(m === GITHUB[0] && { fix: 'github', key: v.llave || '', https: v.origen === 'https' }) }); }
  if (+v.manual) add('Archivos del servidor', 'bad', `${many(+v.manual, 'archivo modificado', 'archivos modificados')} a mano. Git no dejará pisarlos.`, { list: all.archivo || [] });
  else add('Archivos del servidor', 'ok', 'Nadie los modificó a mano.');
  if (+v.local) add('Commits del servidor', 'warn', `Hay ${many(+v.local, 'commit hecho', 'commits hechos')} en el servidor que no están en GitHub.`);
  if (v.laravel === 'si') {
    if (v.env === 'no') add('Configuración', 'bad', 'Falta el archivo .env en el servidor.');
    else if (v.clave === 'no') add('Configuración', 'bad', 'APP_KEY está vacía en el .env del servidor.');
    else if (/^(true|1)$/i.test(v.debug || '') && /^prod/i.test(v.entorno || '')) add('Configuración', 'warn', 'APP_DEBUG está activado en producción: los errores muestran datos internos a cualquiera.');
    else add('Configuración', 'ok', 'El .env está y tiene su clave.');
  }
  const [php, proc] = String(v.php || '').split(' ');
  if (uses(env, /\bphp\b|composer/)) {
    if (!php || php === 'no') add('PHP', 'bad', 'No encuentro PHP en el servidor.');
    else if ((v.artisan || '').startsWith('mal')) add('PHP', 'bad', `Laravel no arranca con PHP ${php}.`, { detail: v.artisan.slice(4) });
    else add('PHP', 'ok', `Versión ${php}.`);
  }
  if (uses(env, /composer/) && v.composer) add('Composer', v.composer === 'si' ? 'ok' : 'bad', v.composer === 'no' ? 'No está instalado en el servidor.' : proc === '0' ? 'Este servidor no permite proc_open; Muelle instala de otra forma y funciona igual.' : 'Listo para instalar dependencias.');
  if (all.permiso) add('Permisos', 'bad', `El sitio no puede escribir en ${all.permiso.join(', ')}.`);
  const save = uses(env, /^muelle:respaldo/), mig = uses(env, /artisan migrate/);
  if (v.base === 'no' || !v.base) { if (save) add('Base de datos', 'skip', 'El .env no usa MySQL, así que no hay nada que respaldar.'); }
  else if (v.base === 'sin') add('Base de datos', 'warn', 'No pude comprobarla: el servidor no tiene el programa mysql.');
  else if (v.base !== 'ok') add('Base de datos', 'bad', 'El servidor no pudo entrar con los datos de su .env.', { detail: v.base.slice(4) });
  else if (save && v.respaldo === 'no') add('Base de datos', 'bad', 'Responde, pero falta mysqldump y el respaldo fallaría.', { fix: 'edit' });
  else if (mig && !save) add('Base de datos', 'warn', 'Responde, pero este destino migra sin respaldarla antes.', { fix: 'edit' });
  else add('Base de datos', 'ok', `Responde${save ? ' y se puede respaldar' : ''}.${+v.pendientes ? ` Hay ${many(+v.pendientes, 'migración pendiente', 'migraciones pendientes')}.` : ''}`);
  if (uses(env, /\b(npm|pnpm|yarn)\b/)) add('Node', v.npm === 'si' ? 'ok' : 'bad', v.npm === 'si' ? 'Está instalado.' : 'Este destino compila en el servidor, pero ahí no hay npm.', v.npm === 'si' ? {} : { fix: 'edit' });
  const [pct, free] = String(v.disco || '').split(' '), n = parseInt(pct, 10);
  if (n >= 0) add('Espacio', n >= 97 ? 'bad' : n >= 90 ? 'warn' : 'ok', `Disco al ${n} %${+free ? `, ${(+free / 1048576).toFixed(1)} GB libres` : ''}.`);
  return out;
}

async function check(env) {
  if (!validBranch(env.branch || '')) throw new AppError('La rama de este destino no es válida.');
  const k = '::m' + crypto.randomBytes(5).toString('hex'); let r;
  try { r = await S.remote(env, script(env, k), 120000); }
  catch (e) {
    if (!(e instanceof AppError)) throw e;
    if (e.kind === 'folder' || e.kind === 'repo') return [{ label: 'Conexión', state: 'ok', text: 'Entré con tu clave.' }, { label: 'Carpeta', state: 'bad', text: e.kind === 'folder' ? `No existe ${env.path} en el servidor.` : `${env.path} existe, pero no es un repositorio de Git.`, fix: 'edit' }];
    return [{ label: 'Conexión', state: 'bad', text: e.message, detail: e.detail, fix: e.kind === 'key' ? 'key' : 'edit' }];
  }
  const v = {}, all = {};
  for (const l of r.split('\n')) if (l.startsWith(k + ' ')) { const [, a, b] = l.replace(/\r$/, '').match(/^\S+ (\w+) ?(.*)$/) || []; if (a) { v[a] ??= b.trim(); (all[a] ||= []).push(b.trim()); } }
  if (!v.fin) throw new AppError('El servidor cortó la respuesta. Vuelve a intentarlo.');
  return read(env, v, all);
}
module.exports = { check, read, script };
