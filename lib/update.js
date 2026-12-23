// Actualización propia. Las versiones se publican en GitHub (ver .github/workflows/publicar.yml): cada una trae update.json y app.asar.
// Al aceptar, app.asar se baja a la carpeta "nueva", junto a "app", y se instala al reiniciar.
const crypto = require('crypto');
const path = require('path');
const { spawn } = require('child_process');
let fs; try { fs = require('original-fs'); } catch { fs = require('fs'); } // el fs de Electron trata los .asar como carpetas

const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
function find(exe, now) {
  const d = path.join(path.dirname(path.dirname(exe)), 'nueva');
  try {
    const v = fs.readFileSync(path.join(d, 'version.txt'), 'utf8').trim();
    if (/^\d+\.\d+\.\d+$/.test(v) && newer(v, now) && fs.statSync(path.join(d, 'app.asar')).size > 1e5) return { version: v, asar: path.join(d, 'app.asar') };
  } catch {}
  return null;
}
// Un ayudante espera a que Muelle se cierre, cambia el archivo (guarda el anterior) y la vuelve a abrir. Si en 3 minutos no se cerró, no toca nada.
const HELPER = `$ErrorActionPreference='Stop'
$p=Get-Process -Id ([int]$env:M_PID) -ErrorAction SilentlyContinue
if($p -and -not $p.WaitForExit(180000)){ exit }
$ok=$false
for($i=0;$i -lt 20 -and -not $ok;$i++){ try{ Copy-Item -LiteralPath $env:M_OLD -Destination ($env:M_OLD+'.anterior') -Force; Copy-Item -LiteralPath $env:M_NEW -Destination $env:M_OLD -Force; $ok=$true }catch{ Start-Sleep -Milliseconds 500 } }
if(-not $ok -and (Test-Path -LiteralPath ($env:M_OLD+'.anterior'))){ try{ Copy-Item -LiteralPath ($env:M_OLD+'.anterior') -Destination $env:M_OLD -Force }catch{} }
Start-Process -FilePath $env:M_EXE`;
function install(exe, up) {
  // Pasa por cmd: así el ayudante queda fuera del grupo de procesos de Muelle y sigue vivo cuando ella se cierra.
  const p = spawn('cmd.exe', ['/d', '/c', 'start', '/b', 'powershell.exe', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(HELPER, 'utf16le').toString('base64')], {
    stdio: 'ignore', windowsHide: true, env: { ...process.env, M_PID: String(process.pid), M_EXE: exe, M_NEW: up.asar, M_OLD: path.join(path.dirname(exe), 'resources', 'app.asar') } });
  p.on('error', console.error); p.unref();
  return p;
}
const REPO = 'https://github.com/WillianArevalo/muelle';
const base = () => (process.env.MUELLE_DATA && process.env.MUELLE_UPDATES) || REPO + '/releases';
const text = (s, n) => String(s || '').slice(0, n);
// Devuelve la versión publicada si es más nueva que esta. "manual": cambió Electron y hay que bajar el ZIP completo.
async function check(now, electron) {
  const r = await fetch(base() + '/latest/download/update.json', { signal: AbortSignal.timeout(20000), cache: 'no-store' });
  if (r.status === 404) return null; // esa versión se publicó sin este archivo
  if (!r.ok) throw new Error('GitHub respondió ' + r.status);
  const u = await r.json();
  if (!/^\d+\.\d+\.\d+$/.test(u.version) || !/^[0-9a-f]{64}$/.test(u.sha256) || !(u.size > 1e5 && u.size < 2e8)) throw new Error('update.json no es válido');
  if (!newer(u.version, now)) return null;
  return { version: u.version, sha256: u.sha256, size: u.size, manual: u.electron !== electron, title: text(u.titulo, 120), changes: (Array.isArray(u.cambios) ? u.cambios : []).slice(0, 40).map((c) => text(c, 300)) };
}
// Baja app.asar y solo lo deja en "nueva" si coincide con lo publicado.
async function download(exe, u) {
  const d = path.join(path.dirname(path.dirname(exe)), 'nueva'), part = path.join(d, 'descarga.part'), ver = path.join(d, 'version.txt');
  const r = await fetch(`${base()}/download/v${u.version}/app.asar`, { signal: AbortSignal.timeout(300000) });
  if (!r.ok) throw new Error('GitHub respondió ' + r.status);
  const b = Buffer.from(await r.arrayBuffer());
  if (b.length !== u.size || crypto.createHash('sha256').update(b).digest('hex') !== u.sha256) throw new Error('La descarga llegó incompleta o alterada.');
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(part, b);
  fs.rmSync(ver, { force: true }); // sin version.txt, un app.asar a medias no cuenta
  fs.renameSync(part, path.join(d, 'app.asar'));
  fs.writeFileSync(ver, u.version);
}
module.exports = { find, install, newer, check, download, REPO };
