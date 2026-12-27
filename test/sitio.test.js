const test = require('node:test'), assert = require('node:assert'), vm = require('node:vm'), { EventEmitter } = require('events');
const D = require('../lib/sitio');
// Una página de mentira: ejecuta el mismo código que recibiría la real.
const page = (init = {}, limit = Infinity) => { const m = new Map(Object.entries(init)), ls = new Proxy({ getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { if (v.length > limit) throw Error('quota'); m.set(k, v); }, removeItem: (k) => { m.delete(k); } }, { ownKeys: () => [...m.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) });
  return { m, executeJavaScriptInIsolatedWorld: async (_, [{ code }]) => JSON.parse(JSON.stringify(vm.runInNewContext(code, { localStorage: ls, sessionStorage: ls, location: { origin: 'http://127.0.0.1:8000' } }))) }; };

test('lee, cambia, renombra y borra devolviendo lo que había', async () => {
  const p = page({ b: '2', a: '{"x":1}' }); assert.deepEqual((await D.read(p)).local, [['a', '{"x":1}'], ['b', '2']]);
  const was = await D.write(p, 'local', { b: null, c: `"'\u2028</script>` }, { b: '2' }); assert.deepEqual(was, { b: '2', c: null }); assert.equal(p.m.get('c'), `"'\u2028</script>`);
  await D.write(p, 'local', was); assert.deepEqual([...p.m.keys()].sort(), ['a', 'b']);
});
test('no pisa lo que la página cambió ni deja un cambio a medias', async () => {
  const p = page({ a: 'nuevo' }, 5); await assert.rejects(D.write(p, 'local', { a: 'x' }, { a: 'viejo' }), { kind: 'changed' }); assert.equal(p.m.get('a'), 'nuevo');
  await assert.rejects(D.write(p, 'local', { b: 'ok', c: 'demasiado largo' }), /No cabe/); assert.deepEqual([...p.m.keys()], ['a']);
  await assert.rejects(D.write(p, 'constructor', { a: 'x' }), /no existe/);
});
test('las cookies conservan sus opciones al cambiarlas', async () => {
  const set = [], ses = { cookies: { set: async (c) => set.push(c) } };
  await D.putCookie(ses, { name: 's', value: 'v', domain: '127.0.0.1', path: '/', hostOnly: true, httpOnly: true, secure: false, sameSite: 'lax', expirationDate: 9 });
  assert.deepEqual(set[0], { url: 'http://127.0.0.1/', path: '/', secure: false, httpOnly: true, sameSite: 'lax', expirationDate: 9, name: 's', value: 'v' });
  await assert.rejects(D.putCookie(ses, { name: 'a b', value: '' }), /nombre/); await assert.rejects(D.putCookie(ses, { name: 'a', value: 'x; path=/' }), /valor/);
});
test('las peticiones guardan la redirección y cuentan solo las fallas de esta página', async () => {
  const d = Object.assign(new EventEmitter(), { isAttached: () => false, attach() {}, sendCommand: async (m) => (m === 'Network.getResponseBody' ? { body: '{"ok":0}' } : {}) }), r = D.requests({ debugger: d, isDestroyed: () => false }, () => {}); r.start();
  const send = (m, p) => d.emit('message', {}, m, p), req = (url, method) => ({ url, method, headers: {} });
  send('Network.requestWillBeSent', { requestId: '1', type: 'Document', timestamp: 1, wallTime: 1, request: { ...req('http://x/guardar', 'POST'), postData: 'a=1' } });
  send('Network.requestWillBeSent', { requestId: '1', type: 'Document', timestamp: 2, wallTime: 2, request: req('http://x/lista', 'GET'), redirectResponse: { status: 302, headers: {} } });
  send('Network.responseReceived', { requestId: '1', type: 'Document', response: { status: 422, headers: {}, mimeType: 'application/json' } }); send('Network.loadingFinished', { requestId: '1', timestamp: 3, encodedDataLength: 9 });
  const l = r.list(); assert.deepEqual(l.map((x) => [x.method, x.code, x.bad]), [['GET', 422, true], ['POST', 302, false]]); assert.equal(r.bad(), 1);
  assert.equal((await r.detail(l[0].id)).body, '{"ok":0}'); const p = await r.detail(l[1].id); assert.equal(p.post, 'a=1'); assert.match(p.note, /lista/);
  r.turn(); assert.equal(r.bad(), 0); r.clear(); assert.equal(r.list().length, 0);
});
