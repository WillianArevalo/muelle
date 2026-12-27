const test = require('node:test'), assert = require('node:assert'), Module = require('module');
const real = Module._load; Module._load = (n, ...a) => (n === 'electron' ? { ipcMain: { handle() {} } } : real(n, ...a));
const { address, partOf, LOCAL } = require('../lib/prueba'); Module._load = real;

test('entiende lo que se escribe en la barra', () => {
  const now = 'http://127.0.0.1:8000/clientes?a=1';
  for (const [t, want] of [['/ventas', 'http://127.0.0.1:8000/ventas'], ['ventas/nueva', 'http://127.0.0.1:8000/ventas/nueva'], ['8001', 'http://127.0.0.1:8001/'], [':8001/docs', 'http://127.0.0.1:8001/docs'], ['localhost:3000', 'http://localhost:3000/'], ['example.com', 'https://example.com/'], ['https://example.com/x', 'https://example.com/x'], ['', '']]) assert.equal(address(t, now), want, t);
  for (const t of ['javascript:alert(1)', 'file:///C:/x']) assert.ok(!/^(javascript|file)/.test(address(t, now)), t);
});
test('cada proyecto guarda sus datos aparte y solo se abre lo de esta PC', () => {
  assert.notEqual(partOf('a'), partOf('b')); assert.equal(partOf('Grupo/A'), partOf('grupo/a')); assert.match(partOf('a'), /^persist:/);
  for (const u of ['http://127.0.0.1:8000', 'http://localhost:3000/x', 'http://tienda.test/']) assert.ok(LOCAL.test(u), u);
  for (const u of ['https://example.com', 'http://localhost.example.com/', 'file:///x', 'http://127.0.0.1.example.com']) assert.ok(!LOCAL.test(u), u);
});
