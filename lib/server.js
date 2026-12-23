// Lo que se puede saber del servidor con una sola conexión SSH de lectura, y volver a una versión anterior.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const https = require('https');
const S = require('./ssh');
const { AppError } = require('./git');

// Solo los nombres de las variables y si están vacías; el valor nunca sale del servidor (salvo APP_ENV y APP_DEBUG).
const NAMES = `awk '/^[ \\t]*(export[ \\t]+)?[A-Za-z_][A-Za-z0-9_]*=/ { k=$0; sub(/=.*/,"",k); sub(/^[ \\t]*(export[ \\t]+)?/,"",k); v=$0; sub(/^[^=]*=/,"",v); gsub(/[\\r"\\047 ]/,"",v); if (k=="APP_DEBUG"||k=="APP_ENV") print k " =" v; else print k " " (v==""?0:1) }' .env 2>/dev/null`;
async function inspect(env) {
  const k = '::m' + crypto.randomBytes(5).toString('hex');
  const r = await S.remote(env, `echo "${k} git"; git rev-parse --short HEAD; echo "$(git branch --show-current)"; git status --porcelain --untracked-files=no | head -40
echo "${k} ver"; git reflog -60 --format='%H|%gd|%s' --date=unix HEAD 2>/dev/null
echo "${k} log"; ls -tr storage/logs/laravel*.log 2>/dev/null | tail -3 | while read -r f; do tail -c 350000 "$f"; echo; done
echo "${k} env"; ${NAMES}
echo "${k} back"; N="$(pwd | sed "s|^$HOME/||; s|/|_|g")"; ls -1t "$HOME/respaldos-muelle/$N"-*.sql.gz 2>/dev/null | head -5 | while read -r f; do echo "$(wc -c < "$f") $f"; done
echo "${k} disk"; df -Pk . | tail -1 | awk '{print $5}'
echo "${k} fin"`, 60000);
  const parts = {}; let cur = '';
  for (const l of r.split('\n')) { if (l.startsWith(k + ' ')) { cur = l.slice(k.length + 1).trim(); parts[cur] = []; } else if (cur) parts[cur].push(l.replace(/\r$/, '')); }
  if (!parts.fin) throw new AppError('El servidor cortó la respuesta. Vuelve a intentarlo.');
  const [commit, branch, ...dirty] = parts.git;
  const vars = {}, info = {};
  for (const l of parts.env) { const m = l.match(/^(\w+) (=?)(.*)$/); if (!m) continue; if (m[2]) { info[m[1]] = m[3]; vars[m[1]] = m[3] !== ''; } else vars[m[1]] = m[3] === '1'; }
  return { commit, branch, versions: versions(parts.ver), dirty: dirty.filter(Boolean), errors: parseLog(parts.log.join('\n')), vars, info, disk: (parts.disk[0] || '').trim(), backups: parts.back.map((l) => l.match(/^\s*(\d+) (.+)$/)).filter(Boolean).map(([, size, file]) => ({ size: +size, file: path.posix.basename(file) })) };
}

// Versiones por las que pasó el servidor, sin repetir. La primera es la actual.
function versions(l) {
  const seen = new Set(), out = [];
  for (const x of l) { const m = x.match(/^([0-9a-f]{40})\|HEAD@\{(\d+)\}\|(.*)$/); if (!m || seen.has(m[1])) continue; seen.add(m[1]); out.push({ hash: m[1], at: +m[2] * 1000, subject: m[3] }); }
  return out.slice(0, 10);
}

// Agrupa los errores iguales del registro de Laravel.
function parseLog(t) {
  const all = new Map();
  for (const p of t.split(/^(?=\[\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d)/m)) {
    const m = p.match(/^\[(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d:\d\d)[^\]]*\] [\w-]+\.(ERROR|CRITICAL|ALERT|EMERGENCY): ([^\n]*)/);
    if (!m) continue;
    const msg = m[4].replace(/ \{"(userId|exception|context)".*$/s, '').replace(/\s*\{"exception".*$/s, '').trim().slice(0, 600);
    const where = (p.match(/ at ((?:\/[^\s:()]+)+\/(?:app|routes|database|resources|config)\/[^\s:()]+):(\d+)/) || p.match(/((?:\/[^\s:()]+)+\/(?:app|routes|database|resources|config)\/[^\s:()]+)[:(](\d+)/) || []).slice(1);
    const key = msg.replace(/\d+/g, '#').replace(/'[^']{0,80}'/g, "'…'").slice(0, 200), at = `${m[1]} ${m[2]}`;
    const x = all.get(key) || { count: 0, first: at }; all.delete(key);
    all.set(key, { ...x, id: crypto.createHash('md5').update(key).digest('hex').slice(0, 10), count: x.count + 1, last: at, msg, file: where[0] ? where[0].replace(/^.*?\/((?:app|routes|database|resources|config)\/)/, '$1') + ':' + where[1] : x.file || '', trace: p.slice(0, 6000).trim() });
  }
  return [...all.values()].sort((a, b) => (a.last < b.last ? 1 : -1)).slice(0, 40);
}

function localEnv(dir) {
  const read = (f) => { try { return Object.fromEntries([...fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/^[ \t]*(?:export[ \t]+)?([A-Za-z_]\w*)=([^\r\n]*)/gm)].map((m) => [m[1], !!m[2].replace(/^["' ]+|["' ]+$/g, '')])); } catch { return null; } };
  return { local: read('.env'), example: read('.env.example') };
}
function compare(dir, vars) {
  const { local, example } = localEnv(dir), want = { ...example, ...local }, server = Object.keys(vars);
  return { has: !!local || !!example, missing: Object.keys(want).filter((k) => !(k in vars)).sort(), empty: Object.keys(want).filter((k) => vars[k] === false && want[k]).sort(), extra: server.filter((k) => !(k in want)).sort() };
}

// ---------- sitios ----------
function site(domain) {
  return new Promise((ok) => {
    const t0 = Date.now(); let cert = null, done = false;
    const end = (x) => { if (!done) { done = true; ok({ domain, at: Date.now(), cert, ...x }); } };
    const q = https.request({ host: domain, path: '/', method: 'GET', rejectUnauthorized: false, agent: false, timeout: 20000, headers: { 'user-agent': 'Mozilla/5.0 (revision de estado)', accept: 'text/html' } }, (r) => {
      const c = r.socket.getPeerCertificate && r.socket.getPeerCertificate(); if (c && c.valid_to) cert = Date.parse(c.valid_to);
      const bad = r.socket.authorized === false ? String(r.socket.authorizationError || '') : '';
      r.resume(); r.destroy();
      end({ code: r.statusCode, ms: Date.now() - t0, up: r.statusCode < 500 && !bad, why: bad ? (/EXPIRED/i.test(bad) ? 'Certificado vencido' : 'Certificado no válido') : r.statusCode >= 500 ? `Error ${r.statusCode} del servidor` : '' });
    });
    q.on('timeout', () => q.destroy(new Error('timeout')));
    q.on('error', (e) => end({ code: 0, ms: Date.now() - t0, up: false, why: e.message === 'timeout' ? 'No respondió en 20 segundos' : e.code === 'ENOTFOUND' ? 'El dominio no existe' : 'No responde' }));
    q.end();
  });
}
// Vuelve el código a una versión anterior. La base de datos no se toca. El siguiente despliegue trae otra vez lo último.
async function back(env, hash, on) {
  if (!/^[0-9a-f]{40}$/.test(hash)) throw new AppError('Esa versión no es válida.');
  const keep = env.steps.filter((s) => s.on && !/git (pull|fetch|checkout|reset)|artisan migrate|composer install|^muelle:/.test(s.cmd));
  const env2 = { ...env, steps: [
    { label: 'Volver a la versión anterior', on: true, cmd: `git diff --quiet HEAD || { echo "Hay archivos modificados a mano en el servidor; no se tocó nada."; exit 1; }\ngit cat-file -e ${hash}^{commit}\ngit reset --hard ${hash}` },
    ...env.steps.filter((s) => s.on && /composer install/.test(s.cmd)).map((s) => ({ ...s, when: undefined })), ...keep] };
  return S.deploy(env2, on);
}

module.exports = { back, versions, inspect, parseLog, compare, site };
