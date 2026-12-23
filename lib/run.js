// Ejecuta procesos sin ventana de consola y devuelve { code, out, err }.
const { spawn } = require('child_process');

function run(cmd, args, { cwd, env, input, timeout = 60000, shell = false, onData, onSpawn, max = 20e6 } = {}) {
  return new Promise((resolve) => {
    let p;
    try {
      p = spawn(cmd, args || [], { cwd, shell, windowsHide: true, env: { ...process.env, ...env } });
    } catch (e) {
      return resolve({ code: -1, out: '', err: e.message, missing: e.code === 'ENOENT' });
    }
    onSpawn && onSpawn(p);
    const out = [], err = [];
    let size = 0, timedOut = false, done = false;
    const finish = (r) => { if (!done) { done = true; clearTimeout(timer); resolve(r); } };
    const timer = timeout ? setTimeout(() => { timedOut = true; kill(p); }, timeout) : null;
    const dec = { o: new TextDecoder(), e: new TextDecoder() };
    p.stdout.on('data', (d) => { if ((size += d.length) < max) out.push(d); onData && onData(dec.o.decode(d, { stream: true })); });
    p.stderr.on('data', (d) => { if ((size += d.length) < max) err.push(d); onData && onData(dec.e.decode(d, { stream: true })); });
    p.on('error', (e) => finish({ code: -1, out: '', err: e.message, missing: e.code === 'ENOENT' }));
    p.on('close', (code) => finish({
      code: code === null ? -1 : code,
      out: Buffer.concat(out).toString('utf8'),
      err: Buffer.concat(err).toString('utf8'),
      timedOut,
    }));
    p.stdin.on('error', () => {});
    // input null: se deja abierta la entrada (los servidores de desarrollo se cierran si termina).
    if (input !== null) p.stdin.end(input === undefined ? '' : input);
  });
}

// En Windows hay que matar todo el árbol (npm lanza procesos hijos).
function kill(p) {
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }).on('error', () => p.kill());
  else p.kill();
}

module.exports = { run, kill };
