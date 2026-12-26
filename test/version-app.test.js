const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const V = require('../lib/version-app'), D = require('../lib/detect');
test('lee y cambia la versión de una app Flutter', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'muelle-ver-')), f = path.join(d, 'pubspec.yaml'), put = (t) => fs.writeFileSync(f, t);
  put('name: x\n'); assert.equal(V.app(d), null);
  const base = 'name: x\r\nversion: 1.1.0+17 # nota\r\ndependencies:\r\n  flutter:\r\n    sdk: flutter\r\n  otro:\r\n    version: 9.9.9\r\n';
  put(base); fs.mkdirSync(path.join(d, 'windows')); fs.mkdirSync(path.join(d, 'android/app'), { recursive: true });
  assert.deepEqual(V.app(d), { full: '1.1.0+17', name: '1.1.0', build: 17, android: true, windows: true, unsigned: false });
  assert.equal(V.setVersion(d, '1.2.0+18').full, '1.2.0+18'); assert.equal(fs.readFileSync(f, 'utf8'), base.replace('1.1.0+17', '1.2.0+18'));
  for (const x of ['1.2', '1.2.0+x', '', '1.2.0+1\nname: y', '1.2.0+2100000001']) assert.throws(() => V.setVersion(d, x));
  put('name: x\ndependencies:\n  flutter:\n    sdk: flutter\n'); assert.equal(V.setVersion(d, '1.0.0+1').full, '1.0.0+1'); assert.match(fs.readFileSync(f, 'utf8'), /^name: x\nversion: 1\.0\.0\+1\n/);
  fs.writeFileSync(path.join(d, 'android/app/build.gradle.kts'), 'signingConfig = signingConfigs.getByName("debug")'); assert.equal(V.app(d).unsigned, true);
  fs.writeFileSync(path.join(d, 'android/key.properties'), ''); assert.equal(V.app(d).unsigned, false);
  const c = D.commands(d).map((x) => x.cmd); for (const x of ['flutter build apk --debug', 'flutter build apk --release', 'flutter build appbundle --release', 'flutter build windows --release']) assert.ok(c.includes(x), x);
});
