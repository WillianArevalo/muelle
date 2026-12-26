const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const F = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'muelle-adb-')), 'adb.json');
Object.assign(process.env, { MUELLE_ADB: path.join(__dirname, 'adb-falso.js'), MUELLE_NODE: process.execPath, FAKE_ADB: F });
const C = require('../lib/celulares'), D = require('../lib/detect');
const set = (x) => fs.writeFileSync(F, JSON.stringify({ dev: [], ...x }));

test('un celular conectado de varias formas sale una sola vez', async () => {
  set({ dev: [{ id: 'adb-SER1-Xy12Zz._adb-tls-connect._tcp', model: 'Moto_G', serial: 'SER1' }, { id: '192.168.1.20:40001', model: 'Moto_G', serial: 'SER1' }, { id: '10.0.0.9:5555', model: 'Viejo', state: 'offline' }, { id: 'USB2', model: 'Otro', serial: 'USB2' }] });
  const l = (await C.devices()).list; assert.deepEqual(l.map((x) => [x.id, x.key, x.name]), [['USB2', 'USB2', 'Otro'], ['192.168.1.20:40001', 'SER1', 'Moto G']]);
  const saved = []; assert.equal(C.remember(saved, l), true); assert.deepEqual(saved, [{ id: 'SER1', name: 'Moto G', ip: '192.168.1.20', port: 40001, serial: 'SER1' }]); assert.equal(C.remember(saved, l), false);
  assert.equal(C.remember(saved, [{ ...l[1], id: '192.168.1.80:4000' }]), true); assert.deepEqual([saved.length, saved[0].ip, saved[0].port], [1, '192.168.1.80', 4000]);
});

test('qué celular se elige sin preguntar', () => {
  const w = (k) => ({ id: k, key: k, state: 'device', wifi: true }), u = { id: 'u', key: 'u', state: 'device' }, e = { id: 'e', key: 'e', state: 'device', emulator: true };
  assert.equal(C.choose([u, w('a'), e], '', '').id, 'a'); assert.equal(C.choose([u, e], '', '').id, 'u'); assert.equal(C.choose([e], '', ''), null);
  assert.equal(C.choose([w('a'), w('b')], '', ''), null); assert.equal(C.choose([w('a'), w('b')], '', 'b').id, 'b');
  assert.equal(C.choose([w('a'), u], 'u', '').id, 'u'); assert.equal(C.choose([w('a')], 'no-esta', ''), null); assert.equal(C.choose([{ ...w('a'), state: 'unauthorized' }], '', ''), null);
});

test('vincular con código y conectar', async () => {
  const tel = { model: 'Pixel', serial: 'P1' };
  set({ pair: { addr: '192.168.1.7:41000', code: '123456', serial: 'P1' }, mdns: ['adb-P1-AbCdEf\t_adb-tls-connect._tcp\t192.168.1.7:39999', 'x\t_adb-tls-pairing._tcp.\t192.168.1.7:41000'], ok: { '192.168.1.7:39999': tel } });
  assert.deepEqual((await C.services()).map((x) => [x.kind, x.addr]), [['connect', '192.168.1.7:39999'], ['pairing', '192.168.1.7:41000']]);
  await assert.rejects(C.pair('192.168.1.7:41000', '12'), /6 números/); await assert.rejects(C.pair('--x', '123456'), /IP y el puerto/); await assert.rejects(C.pair('192.168.1.7:41000', '999999'), /No se pudo vincular/);
  assert.deepEqual(await C.pair('192.168.1.7:41000', '123 456'), { ip: '192.168.1.7', serial: 'P1', id: '192.168.1.7:39999' });
  await assert.rejects(C.connect('192.168.1.7:1111'), /No pude conectar/); await assert.rejects(C.connect('-a:1111'), /Escribe la IP/);
  set({ locked: '1.1.1.1:2222' }); await assert.rejects(C.connect('1.1.1.1:2222'), (e) => e.kind === 'pair');
});

test('un celular guardado se conecta aunque haya cambiado de puerto', async () => {
  const p = { id: 'P1', name: 'Pixel', ip: '192.168.1.7', port: 30000, serial: 'P1' };
  set({ mdns: ['adb-P1-AbCdEf\t_adb-tls-connect._tcp\t192.168.1.9:40404'], ok: { '192.168.1.9:40404': { model: 'Pixel', serial: 'P1' } } }); assert.deepEqual(await C.wake([p]), ['192.168.1.9:40404']);
  set({ ok: { '192.168.1.7:30000': { model: 'Pixel', serial: 'P1' } } }); assert.deepEqual(await C.wake([p]), ['192.168.1.7:30000']);
  set({}); assert.deepEqual(await C.wake([p]), []); assert.deepEqual(await C.wake([]), []);
});

test('comandos de Flutter según el proyecto', () => {
  const d = path.join(path.dirname(F), 'app'); for (const x of ['android', 'test']) fs.mkdirSync(path.join(d, x), { recursive: true });
  fs.writeFileSync(path.join(d, 'pubspec.yaml'), 'name: x\ndev_dependencies:\n  flutter_launcher_icons: ^0.14.0\n');
  const c = D.commands(d).map((x) => x.cmd); for (const x of ['flutter pub get', 'flutter test', 'flutter build appbundle --release', 'dart run flutter_launcher_icons', 'flutter clean', 'flutter doctor']) assert.ok(c.includes(x), x);
  assert.ok(!c.some((x) => /web|windows|build_runner|splash/.test(x)));
});
