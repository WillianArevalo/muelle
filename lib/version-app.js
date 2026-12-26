'use strict';
// Versión de una app Flutter: la línea "version: 1.1.0+17" de pubspec.yaml. Lo que va después del + es el número de compilación.
const fs = require('fs'), path = require('path');
const { AppError } = require('./git');
const LINE = /^version:[ \t]*["']?([^\s"'#]+)["']?/m, OK = /^(\d{1,5}\.\d{1,5}\.\d{1,5}(?:-[\w.]+)?)(?:\+(\d{1,10}))?$/;
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };

function app(dir) {
  const t = read(path.join(dir, 'pubspec.yaml')), has = (x) => fs.existsSync(path.join(dir, x));
  if (!/^\s*sdk:\s*flutter\b/m.test(t)) return null;
  const full = (t.match(LINE) || [])[1] || '', m = full.match(OK), g = read(path.join(dir, 'android/app/build.gradle.kts')) || read(path.join(dir, 'android/app/build.gradle'));
  return { full, name: m ? m[1] : '1.0.0', build: m && m[2] ? +m[2] : 1, android: has('android'), windows: has('windows'),
    // Sin clave propia, Flutter firma con la de prueba y Google Play lo rechaza.
    unsigned: !!g && !has('android/key.properties') && /signingConfigs\.(getByName\("debug"\)|debug\b)/.test(g) };
}
function setVersion(dir, v) {
  const m = String(v).match(OK);
  if (!m) throw new AppError('Escribe la versión con tres números, por ejemplo 1.2.0, y un número de compilación entero.');
  if (+m[2] > 2100000000) throw new AppError('Android no acepta un número de compilación mayor que 2100000000.');
  const f = path.join(dir, 'pubspec.yaml'), t = read(f);
  if (!t) throw new AppError('No encontré pubspec.yaml en este proyecto.');
  const nl = t.includes('\r\n') ? '\r\n' : '\n';
  fs.writeFileSync(f, LINE.test(t) ? t.replace(LINE, () => `version: ${v}`) : t.replace(/^name:.*$/m, (x) => `${x.replace(/\r$/, '')}${nl}version: ${v}${x.endsWith('\r') ? '\r' : ''}`), 'utf8');
  return app(dir);
}
module.exports = { app, setVersion };
