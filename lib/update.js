// Actualización propia: si en la carpeta "nueva", junto a "app", hay una versión más reciente, se instala al reiniciar.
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
module.exports = { find, install, newer };
