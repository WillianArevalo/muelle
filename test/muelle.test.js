const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const G = require('../lib/git'), D = require('../lib/detect'), S = require('../lib/ssh'), AI = require('../lib/ai');

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'muelle-'));
const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const w = (d, f, t) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); };
function repo(name) {
  const o = path.join(T, name + '.git'), d = path.join(T, name);
  g(T, 'init', '-q', '--bare', '-b', 'main', o); g(T, 'clone', '-q', o, d);
  g(d, 'config', 'user.name', 'T'); g(d, 'config', 'user.email', 't@t'); g(d, 'checkout', '-q', '-B', 'main');
  w(d, 'a.txt', 'uno\n'); w(d, 'b.txt', 'dos\n'); w(d, 'c.txt', 'tres\n'); w(d, 'composer.lock', '1');
  g(d, 'add', '.'); g(d, 'commit', '-qm', 'feat: inicio'); g(d, 'push', '-qu', 'origin', 'main');
  return { d, o };
}

test('commit parcial: ñ, espacios, corchetes, borrados, movidos, y respeta el resto', async () => {
  const { d } = repo('uno');
  w(d, 'vistas/año nuevo [x].blade.php', 'hola\n'); w(d, 'a.txt', 'UNO\n'); g(d, 'rm', '-q', 'b.txt'); g(d, 'mv', 'c.txt', 'd.txt');
  w(d, '.env', 'CLAVE=1'); w(d, 'otro.txt', 'x'); g(d, 'add', 'otro.txt');
  const s = await G.status(d);
  assert.deepEqual(s.files.map((f) => f.path).sort(), ['.env', 'a.txt', 'b.txt', 'd.txt', 'otro.txt', 'vistas/año nuevo [x].blade.php'].sort());
  assert.ok(s.files.find((f) => f.path === '.env').sensitive);
  await G.commit(d, s.files.filter((f) => !['.env', 'otro.txt'].includes(f.path)), 'feat: añadí algo\n\n- uno');
  const r = await G.status(d);
  assert.deepEqual(r.files.map((f) => f.path).sort(), ['.env', 'otro.txt']);
  assert.equal(r.ahead, 1);
  assert.equal((await G.log(d))[0].subject, 'feat: añadí algo');
  await G.push(d); assert.equal((await G.status(d)).ahead, 0);
  await assert.rejects(G.undo(d), /ya está en GitHub/);
});

test('primer commit, rama nueva, deshacer', async () => {
  const d = path.join(T, 'nuevo'); g(T, 'init', '-q', '-b', 'main', d); g(d, 'config', 'user.name', 'T'); g(d, 'config', 'user.email', 't@t');
  w(d, 'x', '1'); let s = await G.status(d);
  assert.match(await G.diff(d, s.files[0]), /\+1/);
  await G.commit(d, s.files, 'uno');
  await G.switchTo(d, 'feat/x', true); w(d, 'y', '1');
  await G.commit(d, (await G.status(d)).files, 'dos');
  await G.undo(d); s = await G.status(d); assert.equal(s.files[0].path, 'y');
  await assert.rejects(G.switchTo(d, '--orphan', false), /no es válido/);
});

test('push rechazado, traer, conflicto y cancelar', async () => {
  const { d, o } = repo('dos'), otro = path.join(T, 'otro'); g(T, 'clone', '-q', o, otro); g(otro, 'config', 'user.name', 'T'); g(otro, 'config', 'user.email', 't@t');
  w(otro, 'a.txt', 'remoto\n'); g(otro, 'commit', '-qam', 'r'); g(otro, 'push', '-q');
  w(d, 'a.txt', 'local\n'); await G.commit(d, (await G.status(d)).files, 'l');
  await assert.rejects(G.push(d), (e) => e.kind === 'behind');
  await assert.rejects(G.pull(d), (e) => e.kind === 'conflict');
  let s = await G.status(d); assert.ok(s.merging && s.conflict);
  await G.abortMerge(d); s = await G.status(d); assert.equal(s.files.length, 0);
  await assert.rejects(G.pull(d), /conflictos/);
  w(d, 'a.txt', 'resuelto\n'); await G.commit(d, (await G.status(d)).files, 'mezcla'); await G.push(d);
  assert.equal((await G.status(d)).ahead, 0);
});

test('workflow: dominio, rama y pasos', () => {
  const y = `on:\n  push:\n    branches:\n      - main\n      - dev\njobs:\n  a:\n    if: github.ref == 'refs/heads/dev'\n    runs-on: x\n    env:\n      DOM: x-pruebas.ejemplo.com\n    steps:\n      - uses: appleboy/ssh-action\n        with:\n          port: 65002\n          script: |\n            echo "hola"\n            cd domains/\${{ env.DOM }}/public_html\n            git pull origin dev\n            php artisan migrate --force\n            php artisan storage:link\n#  b:\n#    script: |\n#      cd nada\n`;
  const j = D.parseWorkflow(y); assert.equal(j.length, 1);
  assert.equal(j[0].path, 'domains/x-pruebas.ejemplo.com/public_html'); assert.deepEqual(j[0].on, ['dev']);
  w(path.join(T, 'wf'), '.github/workflows/d.yml', y); w(path.join(T, 'wf'), 'artisan', '');
  const [e] = D.detect(path.join(T, 'wf')); assert.equal(e.production, false); assert.equal(e.branch, 'dev');
  assert.deepEqual(e.steps.map((s) => [s.label, s.on]), [['Traer cambios', true], ['Respaldar la base de datos', true], ['Migraciones', true], ['Limpiar cachés', false], ['Reiniciar colas', false], ['php artisan storage:link', true]]);
});

const server = (home) => Object.assign(process.env, { MUELLE_SSH: path.join(__dirname, 'ssh-falso.js'), MUELLE_NODE: process.execPath, FAKE_HOME: home });
test('despliegue por SSH (servidor simulado)', async () => {
  const { d, o } = repo('tres'), home = path.join(T, 'srv'), app = path.join(home, "domains/o'k dir/public_html");
  fs.mkdirSync(path.dirname(app), { recursive: true }); g(T, 'clone', '-q', o, app); server(home);
  w(home, 'bin/composer', '#!/bin/bash\necho "composer $@"\n[ -f "$HOME/cfail" ] && exit 1 || exit 0\n');
  const env = { host: 'h', port: '65002', path: "domains/o'k dir/public_html", branch: 'main', steps: [
    { label: 'pull', cmd: 'git pull origin {rama}', on: true }, { label: 'composer', cmd: 'composer install', on: true, when: 'composer.lock' },
    { label: 'cachés', cmd: 'cat\necho uno\r\necho -n dos', on: true }, { label: 'nunca', cmd: 'echo NO', on: false }] };
  const go = async (e = env) => { const st = [], ln = []; try { return { r: await S.deploy(e, { onStep: (i, s) => st.push(i + s), onLine: (l) => ln.push(l), onSpawn() {} }), st, ln }; } catch (err) { return { err, st, ln }; } };
  let x = await go(); assert.ok(!x.err, x.err && x.err.message + x.err.detail);
  assert.deepEqual(x.st, ['0start', '0ok', '1skip', '2start', '2ok']); assert.ok(x.ln.includes('uno') && x.ln.includes('dos') && !x.ln.includes('NO'));
  w(d, 'composer.lock', '2'); w(d, 'n.txt', 'n'); await G.commit(d, (await G.status(d)).files, 'dep'); await G.push(d);
  w(home, 'cfail', ''); x = await go(); assert.match(x.err.message, /Se detuvo en "composer"/); assert.ok(!x.st.includes('2start'));
  fs.rmSync(path.join(home, 'cfail')); x = await go(); assert.ok(x.st.includes('1ok'), 'al reintentar vuelve a instalar'); assert.ok(fs.existsSync(path.join(app, 'n.txt')));
  assert.equal(x.r.commit, g(d, 'rev-parse', '--short', 'HEAD'));
  x = await go({ ...env, path: 'nada' }); assert.match(x.err.message, /No existe la carpeta/);
  w(app, 'a.txt', 'a mano'); assert.deepEqual(await S.test(env), { branch: 'main', dirty: 1 });
  w(d, 'a.txt', 'nuevo'); await G.commit(d, (await G.status(d)).files, 'a'); await G.push(d);
  x = await go(); assert.match(x.err.message, /modificados directamente en el servidor/);
  process.env.FAKE_DOWN = '1'; x = await go(); assert.equal(x.err.kind, 'key'); delete process.env.FAKE_DOWN;
  x = await go({ ...env, host: '-oProxyCommand=x' }); assert.match(x.err.message, /alias de SSH/);
});

test('IA: no envía secretos y limpia la respuesta', async () => {
  const { d } = repo('cuatro'); w(d, '.env', 'CLAVE=supersecreta'); w(d, 'a.txt', 'cambio visible\n'); w(d, 'public/build/x.js', 'compilado');
  const c = await AI.context(d, (await G.status(d)).files);
  assert.ok(c.body.includes('cambio visible')); assert.ok(!JSON.stringify(c).includes('supersecreta')); assert.ok(!c.body.includes('compilado'));
  assert.equal(AI.clean('```\nfeat: x\n```'), 'feat: x');
  assert.equal(await AI.message(d, [{ path: 'public/build/x.js', kind: 'edit' }], {}, ''), 'build: se actualizaron los assets');
  assert.equal(await AI.message(d, [{ path: 'public/build/x.js', kind: 'edit' }], {}, '', 'chore', 'web'), 'chore(web): se actualizaron los assets');
  assert.equal(await AI.message(d, [{ path: 'public/build/x.js', kind: 'edit' }], {}, '', 'fix'), 'fix: se actualizaron los assets');
  await assert.rejects(AI.message(d, [{ path: 'a.txt', kind: 'edit' }], {}, ''), (e) => e.kind === 'ai');
});

test('actividad, detalle de commit y dirección web', async () => {
  const { d } = repo('cinco'); w(d, 'ñu.txt', 'x\ny\n'); await G.commit(d, (await G.status(d)).files, 'fix: ñu\n\ncuerpo');
  g(d, '-c', 'user.name=Otro', '-c', 'user.email=o@o', 'commit', '-q', '--allow-empty', '-m', 'feat: ajeno');
  const a = await G.activity(d, 7); assert.deepEqual(a.map((c) => c.mine), [false, true, true]);
  const s = await G.show(d, a[1].hash); assert.equal(s.message, 'fix: ñu\n\ncuerpo'); assert.deepEqual(s.files, [{ path: 'ñu.txt', add: 2, del: 0, bin: false }]); assert.match(s.patch, /\+y/);
  await assert.rejects(G.show(d, '--output=x'), /no es válido/);
  for (const u of ['https://tok:en@github.com/A/b-c.git', 'git@github.com:A/b-c.git', 'https://github.com/A/b-c']) { g(d, 'remote', 'set-url', 'origin', u); assert.equal(await G.webUrl(d), 'https://github.com/A/b-c'); }
});

for (const crlf of ['true', 'false']) test('pasar cambios a otra rama, autocrlf=' + crlf, async () => {
  const { d } = repo('mover' + crlf); g(d, 'config', 'core.autocrlf', crlf);
  const read = (f) => fs.readFileSync(path.join(d, f), 'utf8').replace(/\r/g, '');
  const names = async () => (await G.status(d)).files.map((f) => f.path).sort();
  const dirty = () => { w(d, 'a.txt', 'UNO\r\n'); w(d, 'nuevo ñ [x].txt', 'n'); w(d, 'x/otro.txt', 'o'); g(d, 'rm', '-q', 'b.txt'); g(d, 'mv', 'c.txt', 'd.txt'); };
  // rama nueva con una parte: el resto queda apartado y se recupera
  dirty(); let s = await G.status(d); const all = s.files.map((f) => f.path).sort();
  let r = await G.moveChanges(d, s.files.filter((f) => ['a.txt', 'nuevo ñ [x].txt', 'd.txt'].includes(f.path)), 'feat/uno', true);
  assert.equal(r.apart, 2); assert.equal(g(d, 'branch', '--show-current'), 'feat/uno');
  assert.deepEqual(await names(), ['a.txt', 'c.txt', 'd.txt', 'nuevo ñ [x].txt']); assert.equal(read('a.txt'), 'UNO\n'); assert.ok(fs.existsSync(path.join(d, 'b.txt')));
  let ap = await G.apart(d); assert.equal(ap.length, 1); assert.equal(ap[0].branch, 'main'); assert.equal(ap[0].files, 2);
  await G.commit(d, (await G.status(d)).files, 'feat: uno'); await G.switchTo(d, 'main'); assert.deepEqual(await names(), []);
  await G.recover(d, ap[0].hash); assert.deepEqual(await names(), ['b.txt', 'x/otro.txt']); assert.deepEqual(await G.apart(d), []);
  // a una rama que existe, sin choque
  await G.moveChanges(d, (await G.status(d)).files, 'feat/uno', false); assert.equal(g(d, 'branch', '--show-current'), 'feat/uno'); assert.deepEqual(await names(), ['b.txt', 'x/otro.txt']);
  await G.commit(d, (await G.status(d)).files, 'dos'); await G.switchTo(d, 'main');
  // con choque: todo queda igual
  w(d, 'a.txt', 'distinto\n'); w(d, 'x/otro.txt', 'mío'); w(d, 'solo.txt', 's'); w(d, 'aparte.txt', 'ap');
  s = await G.status(d); await assert.rejects(G.moveChanges(d, s.files.filter((f) => f.path !== 'aparte.txt'), 'feat/uno', false), /No moví nada/);
  assert.equal(g(d, 'branch', '--show-current'), 'main'); assert.deepEqual(await names(), ['a.txt', 'aparte.txt', 'solo.txt', 'x/otro.txt']); assert.equal(read('a.txt'), 'distinto\n'); assert.equal(read('x/otro.txt'), 'mío'); assert.equal(g(d, 'stash', 'list'), '');
  await assert.rejects(G.moveChanges(d, s.files, 'feat/uno', true), /ya existe/);
});

test('subir un commit programado sin llevarse los siguientes', async () => {
  const { d, o } = repo('prog'); w(d, 'p1', '1'); await G.commit(d, (await G.status(d)).files, 'uno'); const t = await G.tip(d, 'main'); assert.equal(t.pushed, false);
  w(d, 'p2', '2'); await G.commit(d, (await G.status(d)).files, 'dos'); await G.switchTo(d, 'otra', true);
  assert.equal(await G.pushCommit(d, t.commit, 'main'), true); assert.equal(execFileSync('git', ['--git-dir=' + o, 'rev-parse', 'main'], { encoding: 'utf8' }).trim(), t.commit);
  assert.equal(await G.pushCommit(d, t.commit, 'main'), false); await assert.rejects(G.pushCommit(d, '--force', 'main'), /no es válido/);
});

test('registro de GitHub Actions', () => {
  const A = require('../lib/actions');
  assert.equal(A.excerpt('\uFEFF2026-01-01T00:00:00.123Z ##[group]Run\n2026-01-01T00:00:01.1Z hola\n2026-01-01T00:00:02.1Z ##[error]Process completed with exit code 1.'), 'hola\nError: Process completed with exit code 1.');
  assert.deepEqual([{ status: 'queued' }, { status: 'in_progress' }, { status: 'completed', conclusion: 'success' }, { status: 'completed', conclusion: 'timed_out' }].map(A.state), ['wait', 'run', 'ok', 'fail']);
});

test('cómo levantar cada tipo de proyecto', () => {
  const L = require('../lib/local'), r = (n, files) => { const d = path.join(T, 'loc', n); for (const [f, t] of Object.entries(files)) w(d, f, t); return L.recipe(d); };
  const pkg = JSON.stringify({ scripts: { dev: 'vite' } });
  let x = r('lar', { artisan: '', 'package.json': pkg, 'pnpm-lock.yaml': '', '.env': '' });
  assert.equal(x.kind, 'Laravel'); assert.deepEqual(x.parts.map((p) => [p.cmd, p.on]), [['php artisan serve --port={puerto}', true], ['pnpm run dev', true], ['php artisan queue:work', false]]); assert.deepEqual(x.prep.map((p) => p.cmd), ['composer install', 'pnpm install']);
  x = r('api', { 'app/main.py': 'app = FastAPI(title="x")', 'requirements.txt': '', 'venv/Scripts/python.exe': '', 'venv/bin/python': '' });
  assert.match(x.parts[0].cmd, /^venv.*python(\.exe)? -m uvicorn app\.main:app --reload --port \{puerto\}$/); assert.equal(x.prep.length, 0);
  assert.equal(r('api2', { 'app/main.py': 'FastAPI()', 'requirements.txt': '' }).prep.length, 1);
  x = r('mov', { 'pubspec.yaml': '', 'lib/a/b.dart': "String.fromEnvironment(\n 'API_BASE_URL')" }); assert.equal(x.phone, true); assert.deepEqual(x.defs, ['API_BASE_URL']);
  assert.match(r('front', { 'package.json': pkg }).parts[0].cmd, /^npm run dev -- --port \{puerto\}/); assert.match(r('php', { 'index.php': '' }).parts[0].cmd, /^php -S/); assert.equal(r('nada', { 'x.txt': '' }).parts.length, 0);
});

test('puertos: quién los usa y cuál sigue', () => {
  const L = require('../lib/local');
  const l = L.parseNetstat('  TCP    127.0.0.1:8001   0.0.0.0:0   LISTENING   30\r\n  TCP    [::1]:5173   [::]:0   LISTENING   40\r\n  TCP    127.0.0.1:8001   127.0.0.1:555   ESTABLISHED   30\r\n');
  assert.deepEqual(l.map((x) => x.port), [8001, 5173]);
  const P = (pid, up, name, cmd) => [pid, { pid, up, name, cmd }], R = 'C:\\Users\\a\\Documentos\\trabajo';
  const procs = new Map([P(30, 31, 'python3.11.exe', '"C:\\x\\python.exe" "C:\\Users\\a\\Documentos\\TRABAJO\\api-pagos\\venv\\Scripts\\uvicorn.exe" app.main:app'), P(31, 32, 'uvicorn.exe', 'uvicorn'), P(32, 33, 'powershell.exe', 'powershell C:\\Users\\a\\Documentos\\trabajo\\otro\\'), P(33, 1, 'warp.exe', ''),
    P(40, 41, 'node.exe', 'node "C:\\Users\\a\\Documentos\\trabajo\\api\\node_modules\\.bin\\\\..\\vite\\bin\\vite.js"'), P(41, 42, 'cmd.exe', 'cmd.exe /d /s /c vite'), P(42, 43, 'cmd.exe', 'cmd.exe'), P(43, 1, 'Code.exe'.toLowerCase(), '')]);
  const rels = ['api', 'api-pagos', 'otro'];
  let x = L.describe(l[0], procs, R, rels); assert.deepEqual([x.rel, x.kind, x.from, x.top], ['api-pagos', 'Python', 'Warp', 31]);
  x = L.describe(l[1], procs, R, rels); assert.deepEqual([x.rel, x.kind, x.from, x.top, x.url], ['api', 'Vite', 'VS Code', 41, 'http://localhost:5173']);
  // Un servidor iniciado por otra herramienta de node: se detiene el servidor, nunca la herramienta.
  const q = new Map([P(50, 51, 'php.exe', 'php -S 127.0.0.1:1 C:\\Users\\a\\Documentos\\trabajo\\otro\\i.php'), P(51, 52, 'node.exe', 'node C:\\x\\asistente\\cli.js'), P(52, 1, 'cmd.exe', 'cmd.exe /c asistente')]);
  x = L.describe({ port: 1, pid: 50, host: '127.0.0.1' }, q, R, rels); assert.deepEqual([x.rel, x.top], ['otro', 50]);
  assert.equal(L.describe({ port: 1, pid: 99, host: '' }, procs, R, rels).top, 0);
  // Levantado con una ruta corta: la carpeta sale de la ubicación del programa.
  const py = 'venv\\Scripts\\python.exe -m uvicorn app.main:app --port 8001', v = new Map([P(60, 61, 'python3.11.exe', '"C:\\x\\python.exe" -m uvicorn app.main:app --port 8001'), P(61, 1, 'python.exe', py)]);
  x = L.describe({ port: 8001, pid: 60, host: '127.0.0.1' }, v, R, rels); assert.deepEqual([x.rel, x.folder, x.top], [null, '', 61]); assert.match(x.cmd, /uvicorn/);
  v.get(61).exe = R + '\\api-pagos\\venv\\Scripts\\python.exe'; x = L.describe({ port: 8001, pid: 60, host: '127.0.0.1' }, v, R, rels); assert.deepEqual([x.rel, x.top], ['api-pagos', 61]);
  assert.equal(L.freePort(new Set([8000, 8003]), new Set([8001, 8002])), 8004);
  assert.deepEqual(L.parseDevices('List of devices attached\nadb-11-Yr._adb-tls-connect._tcp device product:x model:SM_A55 device:a\nemulator-5554 offline\n').map((d) => [d.name, d.state, d.wifi, d.emulator]), [['SM A55', 'device', true, false], ['emulator-5554', 'offline', false, true]]);
});

test('comandos detectados', () => {
  const d = path.join(T, 'cmds'); w(d, 'artisan', ''); w(d, 'package.json', '{"scripts":{"dev":"vite","build":"vite build","malo & x":"y"}}');
  const c = D.commands(d); assert.ok(c.find((x) => x.id === 'npm:dev').long && !c.find((x) => x.id === 'npm:build').long);
  assert.ok(!c.some((x) => x.cmd.includes('&'))); assert.ok(c.find((x) => x.id === 'migrate').ask);
});

test('alias de ~/.ssh/config', () => {
  w(T, 'cfg', 'Host sitio-dev otro\r\n  HostName 1.2.3.4\r\nHost *\r\n  Port 1\r\n');
  assert.deepEqual(S.hosts(path.join(T, 'cfg')), ['sitio-dev', 'otro']);
});
test.after(() => fs.rmSync(T, { recursive: true, force: true }));

test('despliegue que falló: detección, datos del workflow y arreglo seguro', async () => {
  const GH = require('../lib/actions'), R = require('../lib/repair');
  assert.equal(GH.access('2026/12/14 ssh.ParsePrivateKey: ssh: no key found\nssh: handshake failed: ssh: unable to authenticate, attempted methods [none]').text.includes('no es una clave privada válida'), true);
  assert.match(GH.access('ssh: handshake failed: ssh: unable to authenticate, attempted methods [none publickey]').text, /rechazó/);
  assert.equal(GH.access('dial tcp: lookup ***: no such host').kind, 'host');
  assert.equal(GH.access('dial tcp 1.2.3.4:65002: i/o timeout').kind, 'down');
  assert.equal(GH.access('err: git@github.com: Permission denied (publickey).\nSQLSTATE[42S01]: ya existe'), null);
  const yml = 'env:\n  SITIO: demo.x.com\nsteps:\n  - uses: actions/checkout@v4\n  - uses: appleboy/ssh-action@v0.1.7\n    with:\n      host: ${{ secrets.SSH_HOST }}\n      username: ${{ secrets.SSH_USER }}\n      key: ${{ secrets.SSH_KEY }}\n      port: 65002\n      script: |\n        echo "hola"\n        cd domains/${{ env.SITIO }}/public_html\n        cd demo\n        git pull\n        cd otra\n';
  for (const y of [yml, yml.replace(/\n/g, '\r\n')]) assert.deepEqual(R.needs(y), { names: { host: 'SSH_HOST', username: 'SSH_USER', key: 'SSH_KEY' }, port: '65002', cds: ['domains/demo.x.com/public_html', 'demo'] });
});

test('IA: lee respuestas imperfectas', async () => {
  const R = AI.askJson, ai = { provider: 'opencode', models: { opencode: 'go/x' } };
  assert.equal(AI.pick({ provider: 'claude-code' }), 'haiku'); assert.equal(AI.pick(ai), 'go/x'); assert.equal(typeof R, 'function');
  await assert.rejects(AI.ask({ provider: 'opencode' }, '', 'x'), (e) => e.kind === 'ai');
  await assert.rejects(AI.ask({ provider: 'claude-code', models: { 'claude-code': 'x & calc' } }, '', 'x'), /no es válido|No encuentro/);
});

test('OpenCode: consultas sueltas, sesiones y envío', async () => {
  const OC = require('../lib/opencode'), F = path.join(T, 'oc.json'), st = () => { const l = fs.readFileSync(F, 'utf8').trim().split('\n').map((x) => JSON.parse(x)); return { runs: l.filter((x) => x.run), api: l.filter((x) => x.op) }; };
  Object.assign(process.env, { MUELLE_OC: path.join(__dirname, 'oc-falso.js'), MUELLE_NODE: process.execPath, FAKE_OC: F });
  const { d } = repo('oc'), spent = [], ai = { provider: 'opencode', models: { opencode: 'go/x' }, home: path.join(T, 'casa'), note: (x) => spent.push(x) };
  assert.equal(await AI.ask(ai, '', 'hola'), 'feat: cambio de prueba'); assert.deepEqual([spent[0].in, spent[0].out, spent[0].model], [950, 50, 'go/x']);
  assert.ok(st().runs[0].a.includes('--archived')); assert.ok(!fs.existsSync(path.join(d, '.opencode')));
  await assert.rejects(AI.ask({ ...ai, models: { opencode: 'go/limite' } }, '', 'x'), /límite de los modelos gratuitos/);
  const l = await OC.sessions(d); assert.deepEqual(l.map((s) => s.id), ['ses_a']);
  await OC.send(d, { session: 'ses_a', text: 'corrige "esto"\ny esto' }); let api = st().api; assert.ok(!api.some((x) => x.op === 'session.switchModel')); assert.deepEqual(api.at(-1).body, { text: 'corrige "esto"\ny esto', delivery: 'steer' });
  await OC.send(d, { session: 'ses_a', model: 'go/otro', text: 'x' }); assert.deepEqual(st().api.find((x) => x.op === 'session.switchModel').body, { model: { providerID: 'go', id: 'otro' } });
  await OC.send(d, { text: 'x', title: 'Nueva' }); assert.equal(st().api.find((x) => x.op === 'session.create').body.location.directory, path.resolve(d));
  await assert.rejects(OC.send(d, { session: 'ses_c', text: 'x' }), /ya no existe/); // de otro proyecto
  w(d, 'app/Pagos.php', 'a'); w(d, 'app/pagos.blade.php', 'b'); w(d, 'guia.md', 'c'); w(d, 'otro.txt', 'd'); w(d, 'public/build/x.js', 'e');
  const g2 = await AI.split(d, (await G.status(d)).files, ai, ''), all = g2.flatMap((x) => x.files);
  assert.equal(all.length, 5); assert.equal(new Set(all).size, 5); assert.equal(g2.at(-1).message, ''); assert.ok(g2.some((x) => /^build/.test(x.message)));
});

test('workflow: se detiene si algo falla y respalda antes de migrar', () => {
  const W = require('../lib/workflow'), y = 'jobs:\r\n  d:\r\n    steps:\r\n      - uses: appleboy/ssh-action@v1\r\n        with:\r\n          host: x\r\n          script: |\r\n            echo "hola"\r\n            cd domains/x.com\r\n            git pull origin main\r\n            php artisan migrate --force\r\n            echo fin\r\n      - run: echo otro\r\n';
  const { d } = repo('wf-ssh'); w(d, '.github/workflows/a.yml', y); const rd = () => fs.readFileSync(path.join(d, '.github/workflows/a.yml'), 'utf8');
  assert.deepEqual(W.audit(d), [{ file: '.github/workflows/a.yml', stop: false, backup: false, migrates: true }]);
  W.fix(d, '.github/workflows/a.yml', { stop: true, backup: true }); const n = rd(), l = n.split('\r\n').map((x) => x.trim());
  assert.ok(!/[^\r]\n/.test(n)); assert.equal(l[l.indexOf('script: |') + 1], 'set -e'); assert.ok(l.findIndex((x) => /mysqldump/.test(x)) < l.indexOf('php artisan migrate --force')); assert.ok(n.endsWith('      - run: echo otro\r\n'));
  assert.deepEqual(W.audit(d).map((x) => [x.stop, x.backup]), [[true, true]]); assert.throws(() => W.fix(d, '.github/workflows/a.yml', { stop: true, backup: true }), /ya estaba/);
  assert.equal(D.parseWorkflow(n.replace(/\r/g, ''))[0].path, 'domains/x.com'); assert.throws(() => W.fix(d, '../x.yml', { stop: true }), /ya no existe/);
});

test('servidor: respaldo, errores, .env y vuelta atrás', async () => {
  const SV = require('../lib/server'), { d, o } = repo('srv2'), home = path.join(T, 'srv2-casa'), app = path.join(home, 'domains/x.com/public_html'); fs.mkdirSync(path.dirname(app), { recursive: true });
  w(d, '.gitignore', '.env\nstorage\n'); w(d, '.env', 'APP_NAME=x\nNUEVA=1\nVACIA=2\n'); await G.commit(d, (await G.status(d)).files, 'feat: uno'); await G.push(d); g(T, 'clone', '-q', o, app); server(home);
  w(home, 'bin/mysqldump', '#!/bin/bash\n[ -f "$HOME/dfail" ] && exit 2\necho "clave=$MYSQL_PWD $*"\n'); w(home, 'bin/php', '#!/bin/bash\necho "php $*"\n');
  w(app, '.env', 'APP_NAME="Mi app"\r\nAPP_DEBUG=true\r\nAPP_ENV=production\r\nDB_CONNECTION=mysql\r\nDB_HOST=localhost\r\nDB_DATABASE=bd\r\nDB_USERNAME=yo\r\nDB_PASSWORD="cl#ve=$x"\r\nVACIA=\r\nSOLO_ALLA=secreto-del-servidor\r\n');
  const e = "[2026-12-20 10:00:00] production.ERROR: SQLSTATE[42S02]: no existe la tabla 'pagos' {\"userId\":5,\"exception\":\"[object] (PDOException at /home/u/domains/x.com/public_html/app/Http/Pagos.php:33)\n[stacktrace]\n#0 /home/u/x\n\"}\n";
  w(app, 'storage/logs/laravel.log', e + '[2026-12-20 10:01:00] production.INFO: nada\n' + e.replace('10:00:00', '11:30:00') + '[2026-12-21 09:00:00] production.ERROR: Otro error\n');
  const env = D.withBackup({ host: 'h', path: 'domains/x.com/public_html', branch: 'main', steps: [{ label: 'pull', cmd: 'git pull origin {rama}', on: true }, { label: 'migrar', cmd: 'php artisan migrate --force', on: true }] });
  assert.deepEqual(env.steps.map((s) => s.cmd)[1], 'muelle:respaldo'); assert.equal(D.withBackup({ ...env, steps: env.steps.filter((s) => !/^muelle/.test(s.cmd)) }).steps.length, 2);
  const h1 = g(d, 'rev-parse', 'HEAD'); w(d, 'n.txt', 'n'); await G.commit(d, (await G.status(d)).files, 'feat: dos'); await G.push(d);
  const go = async (f) => { const ln = []; return { r: await f({ onStep() {}, onLine: (l) => ln.push(l), onSpawn() {} }), ln }; };
  let x = await go((on) => S.deploy(env, on)); assert.ok(x.ln.some((l) => /^Respaldo: .*\.sql\.gz$/.test(l)), x.ln.join('|'));
  const dumps = () => fs.readdirSync(path.join(home, 'respaldos-muelle')); assert.equal(dumps().length, 1);
  const sql = () => require('zlib').gunzipSync(fs.readFileSync(path.join(home, 'respaldos-muelle', dumps()[0]))).toString(); assert.match(sql(), /clave=cl#ve=\$x .*--no-tablespaces -h localhost -u yo bd/); // sin puerto: entra por el socket
  const envFile = path.join(app, '.env'), was = fs.readFileSync(envFile, 'utf8'); fs.rmSync(path.join(home, 'respaldos-muelle', dumps()[0])); fs.writeFileSync(envFile, was.replace('DB_HOST=localhost', 'DB_HOST=10.0.0.5\r\nDB_PORT=3307'));
  await go((on) => S.deploy(env, on)); assert.match(sql(), /-h 10\.0\.0\.5 -P 3307 -u yo bd/); fs.writeFileSync(envFile, was);
  w(home, 'dfail', ''); await assert.rejects(go((on) => S.deploy(env, on)), /Respaldar la base de datos/); assert.equal(dumps().length, 1); fs.rmSync(path.join(home, 'dfail'));
  const s = await SV.inspect(env); assert.ok(!JSON.stringify(s).includes('secreto-del-servidor') && !JSON.stringify(s).includes('cl#ve'));
  assert.deepEqual(s.errors.map((y) => [y.count, y.file]), [[1, ''], [2, 'app/Http/Pagos.php:33']]); assert.ok(!/userId/.test(s.errors[1].msg)); assert.equal(s.info.APP_DEBUG, 'true'); assert.equal(s.backups.length, 1);
  assert.deepEqual(SV.compare(d, s.vars), { has: true, missing: ['NUEVA'], empty: ['VACIA'], extra: ['APP_DEBUG', 'APP_ENV', 'DB_CONNECTION', 'DB_DATABASE', 'DB_HOST', 'DB_PASSWORD', 'DB_USERNAME', 'SOLO_ALLA'] });
  assert.deepEqual(s.versions.map((y) => y.subject), ['feat: dos', 'feat: uno']); assert.equal(s.versions[1].hash, h1);
  x = await go((on) => SV.back(env, h1, on)); assert.equal(g(app, 'rev-parse', 'HEAD'), h1); assert.ok(!x.ln.some((l) => /migrate/.test(l))); assert.equal(g(app, 'branch', '--show-current'), 'main');
  await go((on) => S.deploy(env, on)); assert.notEqual(g(app, 'rev-parse', 'HEAD'), h1); // el siguiente despliegue trae lo último
  w(app, 'n.txt', 'a mano'); await assert.rejects(go((on) => SV.back(env, h1, on)), /Se detuvo/); assert.equal(fs.readFileSync(path.join(app, 'n.txt'), 'utf8'), 'a mano');
  await assert.rejects(SV.back(env, 'x; rm -rf /', {}), /no es válida/);
});

test('revisión antes de subir y datos ocultos', async () => {
  const V = require('../lib/review'), { d } = repo('rev');
  w(d, 'app/A.php', '<?php\n$x = 1;\ndd($x);\n// dd($y);\n$this->dump($x);\n$k = "sk-' + 'a'.repeat(30) + '";\n'); w(d, 'resources/js/a.js', 'console.log(1);\ndebugger;\n'); w(d, 'b.txt', '<<<<<<< HEAD\n');
  let t = ''; for (const f of (await G.status(d)).files) t += await G.diff(d, f) + '\n';
  const l = V.scan(t); assert.deepEqual(l.map((x) => `${x.file}:${x.line}:${x.level}`).sort(), ['app/A.php:3:bad', 'app/A.php:6:bad', 'b.txt:1:bad', 'resources/js/a.js:1:warn', 'resources/js/a.js:2:bad']); assert.ok(!JSON.stringify(l).includes('sk-aaa'));
  await G.commit(d, (await G.status(d)).files, 'feat: x'); assert.equal(V.scan(await G.unpushed(d)).length, 5);
  const m = V.mask('de ana@x.com password=abc123 "token":"zzz" mysql://yo:clave@h/b DUI 01234567-8 Bearer abcdefghijk línea 120'); for (const s of ['ana@', 'abc123', 'zzz', ':clave@', '01234567', 'abcdefghijk']) assert.ok(!m.includes(s), s + ' en ' + m); assert.ok(m.includes('línea 120'));
});

test('informe de un error, sin claves', async () => {
  const R = require('../lib/repair'), { d } = repo('inf'); w(d, 'app/A.php', Array.from({ length: 100 }, (_, i) => 'linea ' + (i + 1)).join('\n')); await G.commit(d, (await G.status(d)).files, 'feat: x');
  const r = await R.report(d, { kind: 'server', error: { msg: 'Falla para ana@x.com', file: 'app/A.php:50', trace: 'Falla en /home/u/app/A.php:50', count: 3, last: 'hoy' }, help: { problem: 'P', why: 'W' } }, { domain: 'x.com', branch: 'main', production: true });
  assert.match(r.text, /producción[\s\S]*x\.com[\s\S]*app\/A\.php:50[\s\S]*Lo que parece ser: P W[\s\S]*No hagas commit ni push/); assert.ok(!r.text.includes('ana@'));
  assert.match((await R.report(d, { kind: 'ship', text: 'Se detuvo', log: 'x' }, null)).text, /Se detuvo/); await assert.rejects(R.report(d, {}, null), /No hay nada/);
});

test('actualización: solo versiones más nuevas', () => {
  const U = require('../lib/update'), exe = path.join(T, 'mu/app/Muelle.exe'); assert.ok(U.newer('1.10.0', '1.9.9') && !U.newer('1.1.0', '1.1.0') && !U.newer('1.0.9', '1.1.0'));
  assert.equal(U.find(exe, '1.0.0'), null); w(T, 'mu/nueva/version.txt', '1.2.0\n'); assert.equal(U.find(exe, '1.0.0'), null); w(T, 'mu/nueva/app.asar', 'x'.repeat(200000)); assert.equal(U.find(exe, '1.0.0').version, '1.2.0'); assert.equal(U.find(exe, '1.2.0'), null);
});

test('novedades: la versión actual está primero y bien escrita', () => {
  const l = JSON.parse(fs.readFileSync(path.join(__dirname, '../docs/novedades.json'), 'utf8'));
  assert.equal(l[0].version, require('../package.json').version, 'agrega la versión nueva al inicio de docs/novedades.json');
  for (const v of l) { assert.match(v.fecha, /^\d{4}-\d\d-\d\d$/); assert.ok(v.por && v.titulo && v.cambios.length); for (const c of v.cambios) assert.ok(['nuevo', 'mejora', 'arreglo'].includes(c.tipo) && c.texto, JSON.stringify(c)); }
});

test('actualización desde GitHub: revisa, baja y verifica', async () => {
  const U = require('../lib/update'), crypto = require('crypto'), exe = path.join(T, 'gu/app/Muelle.exe'), asar = Buffer.alloc(200000, 'm'), sha256 = crypto.createHash('sha256').update(asar).digest('hex');
  let info = { version: '1.4.0', electron: '45.0.0', size: asar.length, sha256, titulo: 'T', cambios: ['uno'] }, body = asar, code = 200;
  const s = require('http').createServer((q, r) => { if (q.url === '/latest/download/update.json') { r.writeHead(code); r.end(JSON.stringify(info)); } else if (q.url === '/download/v1.4.0/app.asar') r.end(body); else { r.writeHead(404); r.end(); } });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  Object.assign(process.env, { MUELLE_DATA: T, MUELLE_UPDATES: `http://127.0.0.1:${s.address().port}` });
  try {
    const u = await U.check('1.3.0', '45.0.0'); assert.deepEqual([u.version, u.manual, u.changes], ['1.4.0', false, ['uno']]);
    assert.equal((await U.check('1.3.0', '44.0.0')).manual, true); assert.equal(await U.check('1.4.0', '45.0.0'), null);
    code = 404; assert.equal(await U.check('1.3.0', '45.0.0'), null); code = 500; await assert.rejects(U.check('1.3.0', '45.0.0'), /500/); code = 200;
    body = Buffer.alloc(200000, 'x'); await assert.rejects(U.download(exe, u), /incompleta o alterada/); assert.equal(U.find(exe, '1.3.0'), null);
    body = asar; await U.download(exe, u); assert.equal(U.find(exe, '1.3.0').version, '1.4.0'); assert.ok(fs.readFileSync(path.join(T, 'gu/nueva/app.asar')).equals(asar));
    info = { ...info, version: '../../x' }; await assert.rejects(U.check('1.3.0', '45.0.0'), /no es válido/);
  } finally { s.close(); s.closeAllConnections(); delete process.env.MUELLE_DATA; delete process.env.MUELLE_UPDATES; }
});

test('composer en un servidor sin proc_open', async () => {
  const { d, o } = repo('srv-proc'), home = path.join(T, 'srv-proc-casa'), app = path.join(home, 'app'); fs.mkdirSync(home, { recursive: true });
  w(d, 'artisan', ''); w(d, 'composer.lock', '1'); w(d, '.gitignore', 'bootstrap/cache\n'); await G.commit(d, (await G.status(d)).files, 'feat: uno'); await G.push(d); g(T, 'clone', '-q', o, app); server(home);
  const php = (n) => w(home, 'bin/php', `#!/bin/bash\n[ "$1" = -r ] && { printf ${n}; exit 0; }\necho "php $*"\n`), cache = path.join(app, 'bootstrap/cache/packages.php');
  w(home, 'bin/composer', '#!/bin/bash\n[ -f "$HOME/cfail" ] && exit 2\necho "composer $*"\n');
  const env = { host: 'h', path: 'app', branch: 'main', steps: [{ label: 'c', cmd: 'composer install --no-dev', on: true }] };
  const go = async () => { const ln = []; w(app, 'bootstrap/cache/packages.php', 'viejo'); await S.deploy(env, { onStep() {}, onLine: (l) => ln.push(l), onSpawn() {} }); return ln; };
  php(1); let ln = await go(); assert.deepEqual(ln, ['composer install --no-dev']); assert.ok(fs.existsSync(cache));
  php(0); ln = await go(); assert.deepEqual(ln.slice(1), ['composer install --no-dev --no-scripts', 'php artisan package:discover --ansi']); assert.ok(!fs.existsSync(cache));
  w(home, 'cfail', ''); await assert.rejects(go()); assert.ok(fs.existsSync(cache)); // si no se instala, no se toca nada más
});
