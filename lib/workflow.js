// Revisa los workflows que despliegan por SSH y corrige los dos huecos más comunes.
const fs = require('fs');
const path = require('path');
const { AppError } = require('./git');

// Copia la base de datos fuera de la carpeta pública y conserva las 5 últimas. Lee el .env en el servidor; nada sale de ahí.
// Con localhost no se indica el puerto: si se indica, MariaDB entra por la red (::1) y no por el socket, como hace Laravel.
const BACKUP = `v() { grep -E "^$1=" .env | tail -1 | cut -d= -f2- | tr -d '\\r' | sed -e 's/^"\\(.*\\)"$/\\1/' -e "s/^'\\(.*\\)'$/\\1/"; }
case "$(v DB_CONNECTION)" in mysql|mariadb)
D="$HOME/respaldos-muelle"; mkdir -p "$D"; chmod 700 "$D"; X="$(command -v mysqldump || command -v mariadb-dump || echo mysqldump)"
N="$(pwd | sed "s|^$HOME/||; s|/|_|g")"; F="$D/$N-$(date +%Y%m%d-%H%M%S).sql"; H="$(v DB_HOST)"; P="$(v DB_PORT)"
( umask 077; case "$H" in localhost) set -- -h localhost;; *) set -- -h "\${H:-127.0.0.1}" -P "\${P:-3306}";; esac; MYSQL_PWD="$(v DB_PASSWORD)" "$X" --single-transaction --quick --no-tablespaces "$@" -u "$(v DB_USERNAME)" "$(v DB_DATABASE)" > "$F" ) || { rm -f "$F"; echo "No se pudo respaldar la base de datos"; exit 1; }
gzip "$F"; ls -1t "$D/$N"-*.sql.gz | tail -n +6 | xargs -r rm -f; echo "Respaldo: $F.gz";;
*) echo "Sin MySQL: no hay nada que respaldar";; esac`;

const blocks = (text) => {
  const l = text.split(/\r?\n/), out = [], ind = (x) => x.match(/^\s*/)[0].length;
  for (let i = 0; i < l.length; i++) {
    if (!/^\s*script:\s*\|[+-]?\s*$/.test(l[i]) || /^\s*#/.test(l[i])) continue;
    let from = i, to = i; // el paso completo: desde su "- " hasta que baja la sangría
    while (from > 0 && !/^\s*-\s/.test(l[from])) from--;
    const base = ind(l[i]), a = i + 1; let b = a;
    while (b < l.length && (!l[b].trim() || ind(l[b]) > base)) b++;
    to = b; while (to < l.length && (!l[to].trim() || ind(l[to]) > ind(l[from]))) to++;
    const step = l.slice(from, to).join('\n'), body = l.slice(a, b);
    if (!/uses:\s*["']?appleboy\/ssh-action/.test(step)) continue;
    const first = body.findIndex((x) => x.trim()); if (first < 0) continue;
    out.push({ at: a + first, pad: body[first].match(/^\s*/)[0], stop: /script_stop:\s*["']?true/.test(step) || body.some((x) => /^\s*set\s+-\w*e/.test(x)), migrate: body.findIndex((x) => /^\s*php artisan migrate\b(?!:)/.test(x)), a, backup: /mysqldump|respaldos-muelle|backup:run/.test(step) });
    i = b - 1;
  }
  return out;
};
function files(dir) { const d = path.join(dir, '.github', 'workflows'); try { return fs.readdirSync(d).filter((f) => /\.ya?ml$/.test(f)).map((f) => path.join(d, f)); } catch { return []; } }
function audit(dir) {
  return files(dir).map((f) => ({ f, b: blocks(fs.readFileSync(f, 'utf8')) })).filter((x) => x.b.length).map(({ f, b }) => ({ file: path.relative(dir, f).split(path.sep).join('/'), stop: b.every((x) => x.stop), backup: b.every((x) => x.migrate < 0 || x.backup), migrates: b.some((x) => x.migrate >= 0) }));
}
function patch(text, { stop, backup }) {
  const nl = text.includes('\r\n') ? '\r\n' : '\n', l = text.split(/\r?\n/);
  for (const b of blocks(text).reverse()) {
    if (backup && b.migrate >= 0 && !b.backup) l.splice(b.a + b.migrate, 0, ...BACKUP.split('\n').map((x) => b.pad + x));
    if (stop && !b.stop) l.splice(b.at, 0, b.pad + 'set -e');
  }
  return l.join(nl);
}
// Solo cambia el archivo en la PC: la persona lo revisa y hace el commit.
function fix(dir, file, what) {
  const f = files(dir).find((x) => path.relative(dir, x).split(path.sep).join('/') === file);
  if (!f) throw new AppError('Ese workflow ya no existe.');
  const t = fs.readFileSync(f, 'utf8'), n = patch(t, what);
  if (n === t) throw new AppError('Ese workflow ya estaba corregido.');
  fs.writeFileSync(f, n);
}
module.exports = { audit, patch, fix, BACKUP };
