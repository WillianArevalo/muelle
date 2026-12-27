const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { Transform } = require('stream');
const { run } = require('./run');
const { AppError, validBranch } = require('./git');

const { BACKUP } = require('./workflow');
const ssh = (a, opt) => (process.env.MUELLE_SSH ? run(process.env.MUELLE_NODE || 'node', [process.env.MUELLE_SSH, ...a], opt) : run('ssh', a, opt));

const HINTS = [
  [/Permission denied|Too many authentication failures/i, 'El servidor pidió contraseña o no aceptó tu llave. Usa "Entrar sin contraseña" para configurarlo una sola vez.', 'key'],
  [/REMOTE HOST IDENTIFICATION HAS CHANGED|Host key verification failed/i, 'La identidad del servidor cambió desde la última vez. Puede ser una migración del hosting; confírmalo con ellos antes de seguir.'],
  [/Could not resolve hostname/i, 'No encuentro ese servidor. Revisa el nombre o la IP.'],
  [/timed out|Connection refused|unreachable/i, 'El servidor no responde. Revisa el puerto (Hostinger usa 65002) y que SSH esté activado.'],
];
const STEP_HINTS = [
  [/would be overwritten by merge|commit your changes or stash/i, 'Hay archivos modificados directamente en el servidor y Git no quiere pisarlos.'],
  [/CONFLICT|Automatic merge failed|unmerged files/i, 'El repositorio del servidor tiene conflictos.'],
  [/could not read Username|Authentication failed|Permission denied \(publickey/i, 'El servidor no tiene acceso a GitHub: revisa su token o llave de despliegue.'],
  [/not a git repository/i, 'Esa carpeta del servidor no es un repositorio de Git.'],
  [/SQLSTATE\[HY000\] \[(1045|2002)\]/i, 'Laravel no pudo entrar a la base de datos. Revisa el .env del servidor.'],
  [/SQLSTATE/i, 'La base de datos rechazó una migración. El detalle está en el registro.'],
  [/(command not found)/i, 'Ese comando no existe en el servidor.'],
];
const hint = (list, text) => list.find(([re]) => re.test(text));

// Alias que ya tienes en ~/.ssh/config
function hosts(file = path.join(os.homedir(), '.ssh', 'config')) {
  let t = '';
  try { t = fs.readFileSync(file, 'utf8'); } catch {}
  const out = [];
  for (const m of t.matchAll(/^[ \t]*Host[ \t=]+(.+)$/gim)) for (const h of m[1].trim().split(/\s+/)) if (!/[*?!]/.test(h)) out.push(h);
  return [...new Set(out)];
}

function target(env) {
  const host = String(env.host || '').trim();
  if (!host) throw new AppError('Falta elegir el servidor de este destino.', '', 'config');
  if (!/^[A-Za-z0-9_][\w.@:-]*$/.test(host)) throw new AppError('El servidor debe ser un alias de SSH o usuario@ip.');
  const port = String(env.port || '').trim();
  if (port && !/^\d{1,5}$/.test(port)) throw new AppError('El puerto debe ser un número.');
  return { host, port: port ? ['-p', port] : [] };
}
function args(env) {
  const t = target(env);
  // RemoteCommand del alias (entrar directo a una carpeta) impide mandar otros comandos: aquí se ignora.
  return ['-T', '-o', 'RemoteCommand=none', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=15', '-o', 'ServerAliveInterval=20', ...t.port, t.host, 'bash -ls'];
}
const q = (s) => `'` + String(s).replace(/'/g, `'\\''`) + `'`;
const cleanPath = (p) => {
  p = String(p || '').trim().replace(/^~\//, '');
  if (!p) throw new AppError('Falta la carpeta del proyecto en el servidor.', '', 'config');
  return p;
};

// Algunos hostings desactivan proc_open y Composer no puede lanzar sus tareas finales. Ahí se instala sin ellas
// y se hace aparte lo mismo que hacen las de Laravel: borrar la caché de paquetes y volver a detectarlos.
const COMPOSER = `composer() {
  if [ "$1" = install ] && [ "$(php -r 'echo function_exists("proc_open") ? 1 : 0;' 2>/dev/null)" = 0 ]; then
    echo "Este servidor no permite proc_open: instalo sin las tareas finales de Composer."
    command composer "$@" --no-scripts || return 1
    [ -f artisan ] || return 0
    rm -f bootstrap/cache/config.php bootstrap/cache/services.php bootstrap/cache/packages.php
    php artisan package:discover --ansi
  else command composer "$@"; fi
}`;

function script(env, mark) {
  if (!validBranch(env.branch || '')) throw new AppError('La rama de este destino no es válida.');
  const steps = env.steps.map((s, i) => ({ ...s, i })).filter((s) => s.on && s.cmd.trim());
  const say = (w, i) => `printf '\\n%s %s %s\\n' ${mark} ${w} ${i}`;
  let s = `cd ${q(cleanPath(env.path))} || exit 97
M_GIT=$(git rev-parse --git-dir) || exit 98
[ -s "$M_GIT/muelle-last" ] || git rev-parse HEAD > "$M_GIT/muelle-last"
M_BASE=$(cat "$M_GIT/muelle-last")
M_NOW=$(git branch --show-current)
[ "$M_NOW" = ${q(env.branch)} ] || echo "Aviso: el servidor está en la rama $M_NOW y este destino trae ${env.branch}."
${COMPOSER}
`;
  for (const st of steps) {
    const body = `${say('start', st.i)}
( set -e
${st.cmd === 'muelle:respaldo' ? BACKUP : st.cmd.replace(/\r/g, '').replaceAll('{rama}', env.branch)}
) </dev/null 2>&1
M_RC=$?
if [ $M_RC -ne 0 ]; then ${say('fail', st.i)}; exit 1; fi
${say('ok', st.i)}
`;
    // Si composer.lock no cambió desde el último despliegue bueno, no hace falta reinstalar.
    s += st.when ? `if git diff --quiet "$M_BASE" HEAD -- ${q(st.when)} 2>/dev/null; then ${say('skip', st.i)}; else\n${body}fi\n` : body;
  }
  return s + `git rev-parse HEAD > "$M_GIT/muelle-last"\n${say('done', '$(git rev-parse --short HEAD)')}\n`;
}

async function deploy(env, { onStep, onLine, onSpawn }) {
  const mark = '::muelle-' + crypto.randomBytes(6).toString('hex');
  const input = script(env, mark);
  let buf = '', tail = [], failed = null, commit = '';
  const line = (l) => {
    l = l.replace(/\r$/, '');
    if (l.startsWith(mark)) {
      const [, w, v] = l.split(' ');
      if (w === 'done') commit = v;
      else { if (w === 'start') tail = []; if (w === 'fail') failed = +v; onStep(+v, w); }
      return;
    }
    if (!l.trim()) return;
    tail.push(l); if (tail.length > 60) tail.shift();
    onLine(l);
  };
  const r = await ssh(args(env), {
    input, timeout: 20 * 60000, onSpawn,
    onData: (d) => { buf += d; const p = buf.split('\n'); buf = p.pop(); p.forEach(line); },
  });
  if (buf) line(buf);
  if (r.code === 0 && commit) return { commit };
  const text = tail.join('\n');
  if (r.missing) throw new AppError('Windows no tiene el cliente SSH. Actívalo en Configuración > Características opcionales > Cliente OpenSSH.');
  if (failed !== null) {
    const h = hint(STEP_HINTS, text);
    throw new AppError(`Se detuvo en "${env.steps[failed].label}".` + (h ? ' ' + h[1] : ' Los pasos siguientes no se ejecutaron.'), text);
  }
  if (r.code === 97) throw new AppError(`No existe la carpeta ${env.path} en el servidor.`, text, 'config');
  if (r.code === 98) throw new AppError('Esa carpeta del servidor no es un repositorio de Git.', text, 'config');
  if (r.timedOut) throw new AppError('El despliegue pasó de 20 minutos y corté la conexión.', text);
  const h = r.code === 255 && hint(HINTS, text);
  throw new AppError(h ? h[1] : 'Se cortó la conexión con el servidor antes de terminar.', text, h ? h[2] : '');
}

// Ejecuta un guion de lectura en la carpeta del proyecto y devuelve lo que respondió.
async function remote(env, body, timeout = 40000) {
  const r = await ssh(args(env), { input: `cd ${q(cleanPath(env.path))} || exit 97\ngit rev-parse --git-dir >/dev/null || exit 98\n${body}\nexit 0\n`, timeout });
  const text = (r.err + '\n' + r.out).trim();
  if (r.code === 97) throw new AppError('Entré al servidor, pero esa carpeta no existe.', text, 'folder');
  if (r.code === 98) throw new AppError('Entré al servidor, pero esa carpeta no es un repositorio de Git.', text, 'repo');
  if (r.code !== 0) { const h = hint(HINTS, text); throw new AppError(r.missing ? 'Windows no tiene el cliente SSH instalado.' : r.timedOut ? 'El servidor tardó demasiado en responder.' : h ? h[1] : 'No pude conectarme al servidor.' + (r.err.trim() ? ' SSH dijo: ' + r.err.trim().split(/\r?\n/).pop().slice(0, 200) : ''), text, h && h[2]); }
  return r.out;
}

// Como remote(), pero entrega la salida tal cual, para bajar archivos grandes. Lo anterior a MARK es saludo del servidor y se descarta.
const MARK = 'MUELLE-DATOS-AQUI\n';
function stream(env, body) {
  const a = args(env), fake = process.env.MUELLE_SSH, opt = { windowsHide: true, env: process.env };
  const p = fake ? spawn(process.env.MUELLE_NODE || 'node', [fake, ...a], opt) : spawn('ssh', a, opt);
  let head = Buffer.alloc(0), open = false;
  const cut = new Transform({ transform(d, _, cb) { if (open) return cb(null, d); head = Buffer.concat([head, d]); const i = head.indexOf(MARK); if (i < 0) return cb(); open = true; cb(null, head.subarray(i + MARK.length)); } });
  p.stdout.on('error', (e) => cut.destroy(e)); p.stdout.pipe(cut);
  return { p: { pid: p.pid, stdin: p.stdin, stderr: p.stderr, stdout: cut, on: (...x) => p.on(...x), kill: () => p.kill() }, input: `cd ${q(cleanPath(env.path))} || exit 97\nprintf '${MARK.trim()}\\n'\n${body}\n`,
    why(code, text) { const h = hint(HINTS, text); return code === 97 ? ['Entré al servidor, pero esa carpeta no existe.'] : h ? [h[1], h[2]] : null; } };
}

async function test(env) {
  const out = await remote(env, 'echo "RAMA=$(git branch --show-current)"\necho "CAMBIOS=$(git status --porcelain --untracked-files=no | wc -l)"');
  return { branch: (out.match(/RAMA=(.*)/) || [])[1] || '', dirty: +(out.match(/CAMBIOS=\s*(\d+)/) || [])[1] || 0 };
}

// Abre una consola que instala tu llave en el servidor; ahí escribes la contraseña una vez.
async function keySetup(env) {
  const t = target(env);
  const g = await ssh(['-G', ...t.port, t.host], { timeout: 10000 });
  const home = os.homedir();
  const ids = [...g.out.matchAll(/^identityfile (.+)$/gim)].map((m) => path.normalize(m[1].trim().replace(/^~/, home)));
  const key = ids.find((f) => fs.existsSync(f)) || path.join(home, '.ssh', 'id_ed25519');
  const p = t.port.join(' ');
  return [
    '@echo off', 'chcp 65001 >nul', 'title Entrar sin contraseña',
    `if not exist "${path.dirname(key)}" mkdir "${path.dirname(key)}"`,
    `if not exist "${key}" ssh-keygen -t ed25519 -f "${key}" -N ""`,
    `if not exist "${key}.pub" ssh-keygen -y -f "${key}" > "${key}.pub"`,
    'echo.', 'echo Escribe la contraseña SSH del servidor cuando la pida. No se ve mientras escribes.', 'echo.',
    `type "${key}.pub" | ssh -T -o RemoteCommand=none ${p} ${t.host} "mkdir -p ~/.ssh; chmod 700 ~/.ssh; { echo; cat; } >> ~/.ssh/authorized_keys; chmod 600 ~/.ssh/authorized_keys"`,
    'if errorlevel 1 (echo. & echo No se pudo instalar la llave.) else (echo. & echo Listo. Ya puedes cerrar esta ventana y probar la conexión.)',
    'pause >nul', '',
  ].join('\r\n');
}

module.exports = { stream, remote, hosts, deploy, test, keySetup, script };
