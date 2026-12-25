// Celulares Android: cuáles hay, vincularlos y conectarlos por WiFi, y cuál usar para una app.
const { AppError } = require('./git');
const L = require('./local');

const ADDR = /^\w[\w.-]*:\d{2,5}$/, IP = /^(\d{1,3}(?:\.\d{1,3}){3}):(\d+)$/;
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const serials = new Map(); // la serie no cambia mientras dure la conexión
async function serialOf(id) {
  const m = id.match(/^adb-(.+)-\w+\._adb-tls/); if (m) return m[1];
  if (!serials.has(id)) { const r = await L.adb(['-s', id, 'shell', 'getprop', 'ro.serialno'], { timeout: 6000 }); if (r.code === 0 && r.out.trim()) serials.set(id, r.out.trim()); }
  return serials.get(id) || '';
}
// Un mismo celular puede salir varias veces: por USB, por su IP y por descubrimiento. Se deja una sola entrada.
function unique(list) {
  const rank = (x) => (!x.wifi ? 0 : IP.test(x.id) ? 1 : 2), out = new Map();
  for (const x of [...list].sort((a, b) => rank(a) - rank(b))) { const k = x.serial || x.id; if (!out.has(k)) out.set(k, { ...x, key: k }); }
  return [...out.values()];
}
async function devices() {
  const d = await L.devices(), list = d.list.filter((x) => x.state !== 'offline' || !x.wifi);
  await Promise.all(list.map(async (x) => { x.serial = x.state === 'device' && !x.emulator ? await serialOf(x.id) : ''; }));
  return { ...d, list: unique(list) };
}
// Lo que los celulares anuncian en la red: el puerto actual para conectar y, con la ventana del código abierta, el de vincular.
function parseServices(t) {
  return t.split('\n').map((l) => l.trim().match(/^(\S+)\s+_adb-tls-(connect|pairing)\._tcp\.?\s+(\d{1,3}(?:\.\d{1,3}){3}):(\d+)/)).filter(Boolean).map(([, name, kind, ip, port]) => ({ name, kind, ip, addr: `${ip}:${port}` }));
}
async function services() { const r = await L.adb(['mdns', 'services'], { timeout: 6000 }); return r.code === 0 ? parseServices(r.out) : []; }

async function connect(addr, timeout = 12000) {
  addr = String(addr || '').trim();
  if (!ADDR.test(addr)) throw new AppError('Escribe la IP y el puerto que muestra el celular, por ejemplo 192.168.1.20:37607.');
  const r = await L.adb(['connect', addr], { timeout }), t = (r.out + r.err).trim();
  if (r.missing) throw new AppError('No encontré adb en esta PC. Viene con Android Studio, en "SDK Platform-Tools".');
  if (/authenticat|unauthorized/i.test(t)) throw new AppError('Ese celular todavía no está vinculado con esta PC. Vincúlalo primero con el código.', t, 'pair');
  if (!/connected to/i.test(t) || /cannot|failed|unable/i.test(t)) throw new AppError('No pude conectar con el celular. Revisa que esté en la misma red WiFi, con la depuración inalámbrica activada, y que el puerto sea el que muestra ahora: cambia cada vez que se activa.', t);
  serials.delete(addr);
  return addr;
}
async function pair(addr, code) {
  addr = String(addr || '').trim(); code = String(code || '').replace(/\s/g, '');
  if (!ADDR.test(addr)) throw new AppError('Escribe la IP y el puerto que salen en la ventana del código, por ejemplo 192.168.1.20:41235.');
  if (!/^\d{6}$/.test(code)) throw new AppError('El código tiene 6 números.');
  const r = await L.adb(['pair', addr, code], { timeout: 25000 }), t = (r.out + r.err).trim();
  if (r.missing) throw new AppError('No encontré adb en esta PC. Viene con Android Studio, en "SDK Platform-Tools".');
  if (!/successfully paired/i.test(t)) throw new AppError('No se pudo vincular. El código y el puerto cambian cada vez que abres esa ventana en el celular: revisa que sean los de ahora.', t);
  // Ya vinculado, el celular suele conectarse solo. Si no, se busca su puerto en la red.
  const ip = addr.split(':')[0], serial = (t.match(/guid=adb-(.+)-\w+\]/) || [])[1] || '';
  for (let i = 0; i < 5; i++) {
    const x = (await devices()).list.find((y) => y.state === 'device' && ((serial && y.serial === serial) || y.id.startsWith(ip + ':')));
    if (x) return { ip, serial, id: x.id };
    const s = (await services()).find((y) => y.kind === 'connect' && y.ip === ip);
    if (s) { try { return { ip, serial, id: await connect(s.addr, 6000) }; } catch {} }
    await wait(1000);
  }
  return { ip, serial, id: '' };
}
// Intenta conectar los celulares guardados: primero en el puerto que anuncian y después en el último conocido.
async function wake(saved) {
  if (!saved.length) return [];
  const s = (await services()).filter((x) => x.kind === 'connect');
  const got = await Promise.all(saved.map(async (p) => {
    const to = [...new Set([...s.filter((x) => x.ip === p.ip || (p.serial && x.name.includes(p.serial))).map((x) => x.addr), ...(p.ip && p.port ? [`${p.ip}:${p.port}`] : [])])];
    for (const a of to) { try { return await connect(a, 6000); } catch {} }
    return '';
  }));
  return got.filter(Boolean);
}
// Guarda la IP de los conectados por WiFi y actualiza su puerto. Devuelve true si algo cambió.
function remember(saved, list) {
  let changed = false;
  for (const x of list) {
    const m = x.state === 'device' && x.wifi && x.id.match(IP); if (!m) continue;
    const p = saved.find((y) => (y.serial && y.serial === x.serial) || (!y.serial && y.ip === m[1])), v = { name: x.name, ip: m[1], port: +m[2], serial: x.serial };
    if (!p) { saved.push({ id: x.serial || m[1], ...v }); changed = true; }
    else if (Object.keys(v).some((k) => p[k] !== v[k])) { Object.assign(p, v); changed = true; }
  }
  return changed;
}
// Qué dispositivo usar sin preguntar. `want` es el elegido a mano para el proyecto y `last` el último usado.
function choose(list, want, last) {
  const on = list.filter((x) => x.state === 'device'), by = (k) => k && on.find((x) => x.key === k || x.id === k);
  if (want) return by(want) || null;
  const real = on.filter((x) => !x.emulator), wifi = real.filter((x) => x.wifi), pool = wifi.length ? wifi : real;
  return pool.find((x) => x.key === last) || (pool.length === 1 ? pool[0] : null);
}
module.exports = { devices, unique, services, parseServices, connect, pair, wake, remember, choose };
