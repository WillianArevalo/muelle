'use strict';
// Datos de la página abierta en la ventana de pruebas: Local Storage, Session Storage, cookies y peticiones.
const { AppError } = require('./git');
const AREAS = { local: 'localStorage', session: 'sessionStorage' }, WORLD = 731, MAX = 400, BODY = 2e6;
// Corre aparte del código de la página: ella no puede cambiar lo que se lee ni enterarse.
const inside = async (wc, code) => { try { return await wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]); } catch { throw new AppError('No pude leer los datos de esta página. Recárgala y vuelve a intentarlo.'); } };
const areaOf = (a) => { if (!Object.hasOwn(AREAS, a)) throw new AppError('Ese almacén no existe.'); return AREAS[a]; };
const read = (wc) => inside(wc, `(() => { const all = (s) => { try { return Object.keys(s()).sort().map((k) => [k, s().getItem(k)]); } catch { return []; } }; return { origin: location.origin, local: all(() => localStorage), session: all(() => sessionStorage) }; })()`);
// `set` = { clave: valor | null }. `old` es lo que se veía: si la página lo cambió mientras tanto, no se pisa. Devuelve lo que había, para deshacer.
async function write(wc, area, set, old) {
  const s = areaOf(area), l = Object.entries(set || {}); if (!l.length) return {};
  if (l.some(([, v]) => v !== null && typeof v !== 'string')) throw new AppError('El valor debe ser texto.');
  const r = await inside(wc, `(() => { const s = ${s}, set = ${JSON.stringify(l)}, old = ${JSON.stringify(Object.entries(old || {}))}, was = [];
    for (const [k, v] of old) if (s.getItem(k) !== v) return { changed: k };
    for (const [k] of set) was.push([k, s.getItem(k)]);
    try { for (const [k, v] of set) v === null ? s.removeItem(k) : s.setItem(k, v); } catch { for (const [k, v] of was) v === null ? s.removeItem(k) : s.setItem(k, v); return { full: true }; }
    return { was }; })()`);
  if (r.changed !== undefined) throw new AppError(`La página cambió "${String(r.changed).slice(0, 60)}" mientras tanto. No guardé nada: ábrelo otra vez para ver lo nuevo.`, '', 'changed');
  if (r.full) throw new AppError('No cabe: el navegador limita cuánto puede guardar cada sitio.'); return Object.fromEntries(r.was);
}

// ---------- cookies ----------
const homeOf = (c) => `http${c.secure ? 's' : ''}://${String(c.domain || '').replace(/^\./, '')}${c.path || '/'}`;
const cookieId = (c) => [c.domain, c.path, c.name].join('|');
const cookies = async (ses) => (await ses.cookies.get({})).map(({ name, value, domain, path, secure, httpOnly, hostOnly, sameSite, expirationDate }) => ({ name, value, domain, path, secure, httpOnly, hostOnly, sameSite, expirationDate })).sort((a, b) => a.name.localeCompare(b.name));
async function putCookie(ses, c, url) {
  const name = String(c.name || '').trim(); if (!name || /[=;\s]/.test(name)) throw new AppError('El nombre no puede quedar vacío ni llevar espacios, = o ;.'); if (/[;\r\n]/.test(c.value || '')) throw new AppError('El valor no puede llevar ; ni saltos de línea.');
  const o = c.domain ? { url: homeOf(c), path: c.path, secure: c.secure, httpOnly: c.httpOnly, ...(c.sameSite && { sameSite: c.sameSite }), ...(!c.hostOnly && { domain: c.domain }), ...(c.expirationDate && { expirationDate: c.expirationDate }) } : { url, path: '/' };
  try { await ses.cookies.set({ ...o, name, value: String(c.value ?? '') }); } catch (e) { throw new AppError('El navegador no aceptó esa cookie.', e.message); }
}
async function dropCookies(ses, ids) { const l = (await cookies(ses)).filter((c) => ids.includes(cookieId(c))); for (const c of l) await ses.cookies.remove(homeOf(c), c.name); return l; }

// ---------- peticiones ----------
const DATA = /^(Document|XHR|Fetch|EventSource|WebSocket|Other|Preflight)$/;
// Guarda lo que pide la página, también lo de antes de una redirección, que es donde suele estar el error de un formulario.
function requests(wc, onChange) {
  const l = [], by = new Map(); let page = 0, n = 0, on = false; const D = wc.debugger;
  const add = (id, p) => { const x = { id: ++n, rid: id, page, url: p.request.url, method: p.request.method, type: p.type || 'Other', at: p.wallTime * 1000, t0: p.timestamp, code: 0, state: 'run', post: p.request.postData, hasPost: !!p.request.hasPostData, sent: p.request.headers, got: {} }; by.set(id, x); l.push(x); if (l.length > MAX) { const y = l.shift(); if (by.get(y.rid) === y) by.delete(y.rid); } };
  const answer = (x, r) => { x.code = r.status; x.mime = r.mimeType; x.got = r.headers || {}; if (r.requestHeaders) x.sent = r.requestHeaders; };
  D.on('message', (_, m, p) => {
    const x = by.get(p.requestId);
    if (m === 'Network.requestWillBeSent') { if (/^(data|blob|chrome|devtools)/.test(p.request.url)) return; if (p.redirectResponse && x) { answer(x, p.redirectResponse); x.state = 'ok'; x.ms = (p.timestamp - x.t0) * 1000; x.moved = p.request.url; } add(p.requestId, p); }
    else if (!x) return; else if (m === 'Network.responseReceived') { answer(x, p.response); x.type = p.type || x.type; }
    else if (m === 'Network.loadingFinished') { x.state = 'ok'; x.ms = (p.timestamp - x.t0) * 1000; x.size = p.encodedDataLength; }
    else if (m === 'Network.loadingFailed') { x.ms = (p.timestamp - x.t0) * 1000; x.state = p.canceled ? 'off' : 'bad'; x.error = p.blockedReason ? 'Bloqueada por el navegador' : p.corsErrorStatus ? 'Bloqueada por CORS' : /REFUSED/.test(p.errorText) ? 'El servidor no responde' : String(p.errorText || '').replace('net::', ''); }
    else return; onChange();
  });
  D.on('detach', () => { on = false; onChange(); });
  const failed = (x) => x.state === 'bad' || x.code >= 400;
  const me = {
    get on() { return on; }, turn: () => { page++; onChange(); }, clear: () => { l.length = 0; by.clear(); onChange(); },
    start() { if (on || wc.isDestroyed()) return; try { if (!D.isAttached()) D.attach('1.3'); on = true; D.sendCommand('Network.enable', { maxTotalBufferSize: 5e7, maxResourceBufferSize: 1e7, maxPostDataSize: 1e6 }).catch(() => { on = false; onChange(); }); } catch { on = false; } },
    bad: () => l.filter((x) => failed(x) && x.page === page).length,
    list: () => l.map(({ id, page: p, url, method, type, code, state, ms, size, error, moved }) => ({ id, now: p === page, url, method, type, code, state, ms, size, error, moved, data: DATA.test(type), bad: state === 'bad' || code >= 400 })).reverse(),
    async detail(id) {
      const x = l.find((y) => y.id === id); if (!x) throw new AppError('Esa petición ya no está en la lista.'); let body = '', note = '', post = x.post;
      if (post === undefined && x.hasPost && on) post = await D.sendCommand('Network.getRequestPostData', { requestId: x.rid }).then((r) => r.postData, () => undefined);
      if (x.moved) note = `Redirigió a ${x.moved}`; else if (x.state === 'run') note = 'Todavía no termina.'; else if (x.state === 'bad' && !x.code) note = x.error || 'No hubo respuesta.';
      else try { const r = await D.sendCommand('Network.getResponseBody', { requestId: x.rid }); if (r.base64Encoded) note = 'La respuesta es un archivo, no texto.'; else { body = r.body.slice(0, BODY); if (r.body.length > BODY) note = 'La respuesta es muy grande: se muestra el inicio.'; else if (!r.body) note = 'La respuesta llegó vacía.'; } } catch { note = 'El navegador ya no guarda esta respuesta. Repite la acción para verla.'; }
      return { id, url: x.url, method: x.method, code: x.code, mime: x.mime || '', ms: x.ms, error: x.error, post: post ?? '', body, note, sent: x.sent, got: x.got };
    },
  };
  return me;
}
module.exports = { read, write, cookies, cookieId, putCookie, dropCookies, homeOf, requests };
