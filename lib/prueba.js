'use strict';
// Ventana para probar un proyecto levantado: cada proyecto con sus propias cookies y Local Storage, y las herramientas de Chromium al lado.
const path = require('path'), crypto = require('crypto');
const { BrowserWindow, WebContentsView, session, shell, ipcMain, dialog } = require('electron');
const TOP = 48, PANEL = 220, GAP = 6, LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|[\w-]+(\.[\w-]+)*\.(localhost|test))(:\d+)?(\/|$)/i, WEB = /^https?:\/\//i;
const open = new Map();
// El nombre de la partición sale de la carpeta: el puerto puede cambiar y los datos siguen ahí.
const partOf = (rel) => 'persist:prueba-' + crypto.createHash('sha1').update(String(rel).toLowerCase()).digest('hex').slice(0, 16);
// Lo que se escribe en la barra: una ruta, un puerto o una dirección completa.
function address(text, now) {
  const t = String(text || '').trim(); let u; if (!t) return '';
  try { u = new URL(/^\//.test(t) ? new URL(t, now).href : WEB.test(t) ? t : /^:?\d{2,5}(\/|$)/.test(t) ? 'http://127.0.0.1:' + t.replace(/^:/, '') : /^(localhost|127\.0\.0\.1)([:/]|$)|\.test([:/]|$)/i.test(t) ? 'http://' + t : /^[\w-]+(\.[\w-]+)+([:/?]|$)/.test(t) ? 'https://' + t : new URL('/' + t, now).href); } catch { return ''; }
  return WEB.test(u.href) ? u.href : '';
}
const web = (part) => ({ partition: part, contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true });

function prepare(ses, tell) {
  if (ses.muelle) { ses.muelle.tell = tell; return; } ses.muelle = { tell };
  // Cámara, ubicación y avisos solo para lo que corre en esta PC.
  const ok = (url) => LOCAL.test(url || '');
  ses.setPermissionRequestHandler((wc, _, cb, d) => cb(ok(d.requestingUrl || wc.getURL()))); ses.setPermissionCheckHandler((_, __, origin) => ok(origin + '/'));
  ses.webRequest.onCompleted((d) => { if (d.statusCode >= 400) ses.muelle.tell(d.webContentsId, { url: d.url, method: d.method, code: d.statusCode }); });
  ses.webRequest.onErrorOccurred((d) => { if (!/ERR_ABORTED|ERR_BLOCKED_BY_CLIENT/.test(d.error)) ses.muelle.tell(d.webContentsId, { url: d.url, method: d.method, code: 0, error: d.error.replace('net::', '') }); });
}

function show({ rel, name, url, bar, icon, look }) {
  if (!LOCAL.test(url)) return;
  const had = open.get(rel); if (had) { if (had.win.isMinimized()) had.win.restore(); had.win.focus(); if (new URL(had.view.webContents.getURL() || url).origin !== new URL(url).origin) had.view.webContents.loadURL(url).catch(() => {}); return; }
  const part = partOf(rel), ses = session.fromPartition(part);
  const win = new BrowserWindow({ width: 1440, height: 880, minWidth: 720, minHeight: 420, title: `${name}, pruebas`, icon, autoHideMenuBar: true, titleBarStyle: 'hidden', titleBarOverlay: { ...bar, height: TOP - 1 }, backgroundColor: bar.color, webPreferences: { preload: path.join(__dirname, '..', 'preload-prueba.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  const view = new WebContentsView({ webPreferences: web(part) }), wc = view.webContents, me = { win, view, ses, name, home: url, bad: [], fail: '', panel: false, tools: null, part: 0.46 };
  open.set(rel, me); win.contentView.addChildView(view); view.setBackgroundColor('#ffffff');
  const fit = () => { if (win.isDestroyed()) return; const [w, h] = win.getContentSize(); const y = TOP + (me.panel ? PANEL : 0), t = me.tools ? Math.round(Math.min(w - 260, Math.max(320, w * me.part))) : 0, left = t ? w - t - GAP : w;
    view.setBounds({ x: 0, y, width: left, height: Math.max(0, h - y) }); view.setVisible(!me.fail); if (t) me.tools.setBounds({ x: w - t, y, width: t, height: Math.max(0, h - y) }); }; me.fit = fit; fit(); win.on('resize', fit);
  let wait = null;
  const tell = me.tell = () => { if (!wait) wait = setTimeout(() => { wait = null; if (!win.isDestroyed() && !wc.isDestroyed()) win.webContents.send('prueba', { name, look: look || {}, url: (me.fail && me.failed) || wc.getURL() || me.home, back: wc.navigationHistory.canGoBack(), next: wc.navigationHistory.canGoForward(), busy: wc.isLoading(), tools: !!me.tools, part: me.part, bad: me.bad.slice(-50), fail: me.fail }); }, 60); };
  prepare(ses, (id, x) => { const o = [...open.values()].find((y) => !y.view.webContents.isDestroyed() && y.view.webContents.id === id); if (o) { o.bad.push(x); if (o.bad.length > 200) o.bad.shift(); o.tell(); } });
  wc.on('devtools-closed', () => dock(me, false));
  for (const e of ['did-start-loading', 'did-stop-loading', 'did-navigate', 'did-navigate-in-page']) wc.on(e, tell);
  wc.on('did-start-navigation', (d) => { if (d.isMainFrame && !d.isSameDocument) { me.bad = []; me.fail = ''; fit(); tell(); } });
  wc.on('did-fail-load', (_, code, text, u, main) => { if (main && code !== -3) { me.failed = u; me.fail = /REFUSED|CONNECTION/.test(text) ? 'El proyecto no responde. Levántalo y presiona Recargar.' : `No se pudo abrir la página (${text}).`; fit(); tell(); } });
  // Un enlace con otro programa (mailto, whatsapp) no se abre solo desde una página.
  wc.on('will-navigate', (e) => { if (!WEB.test(e.url)) e.preventDefault(); });
  wc.setWindowOpenHandler(({ url: u }) => (WEB.test(u) || u === 'about:blank' ? { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, icon, webPreferences: web(part) } } : { action: 'deny' }));
  const keys = (e, i) => { if (i.type !== 'keyDown') return; const k = i.key.toLowerCase(), c = i.control || i.meta; const go = k === 'f12' || (c && i.shift && k === 'i') ? 'tools' : k === 'f5' || (c && k === 'r') ? (i.shift ? 'hard' : 'reload') : i.alt && k === 'arrowleft' ? 'back' : i.alt && k === 'arrowright' ? 'next' : c && k === 'l' ? 'focus' : ''; if (go) { e.preventDefault(); act(me, go); } };
  wc.on('before-input-event', keys); win.webContents.on('before-input-event', keys);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('closed', () => { clearTimeout(wait); open.delete(rel); if (me.tools && !me.tools.webContents.isDestroyed()) me.tools.webContents.close(); if (!wc.isDestroyed()) wc.close(); });
  win.loadFile(path.join(__dirname, '..', 'ui', 'prueba.html')); win.webContents.once('did-finish-load', tell);
  wc.once('did-finish-load', () => { if (!wc.isDestroyed() && !me.fail) act(me, 'tools'); });
  wc.loadURL(url).catch(() => {});
}
// Chromium no acopla sus herramientas a una vista: se dibujan en otra vista, a la derecha. Hace falta una nueva cada vez.
function dock(me, on) {
  const wc = me.view.webContents; if (me.win.isDestroyed() || on === !!me.tools) return;
  if (on) {
    const v = (me.tools = new WebContentsView()); me.win.contentView.addChildView(v); wc.setDevToolsWebContents(v.webContents); wc.openDevTools({ mode: 'detach', activate: false });
    v.webContents.on('before-input-event', (e, i) => { if (i.type === 'keyDown' && i.key === 'F12') { e.preventDefault(); dock(me, false); } });
  } else { const v = me.tools; me.tools = null; me.win.contentView.removeChildView(v); if (!wc.isDestroyed() && wc.isDevToolsOpened()) wc.closeDevTools(); setImmediate(() => { if (!v.webContents.isDestroyed()) v.webContents.close(); }); }
  me.fit(); me.tell();
}
async function act(me, what, arg) {
  const wc = me.view.webContents, h = wc.navigationHistory;
  if (what === 'state') me.tell();
  else if (what === 'back') h.canGoBack() && h.goBack(); else if (what === 'next') h.canGoForward() && h.goForward();
  else if (what === 'reload') me.fail ? wc.loadURL(me.failed || me.home).catch(() => {}) : wc.reload(); else if (what === 'hard') wc.reloadIgnoringCache();
  else if (what === 'go') { const u = address(arg, WEB.test(wc.getURL()) ? wc.getURL() : me.home); if (!u) return false; wc.loadURL(u).catch(() => {}); wc.focus(); }
  else if (what === 'tools') dock(me, !me.tools);
  else if (what === 'part') { if (Number.isFinite(arg)) { me.part = Math.min(0.8, Math.max(0.2, arg)); me.fit(); } }
  else if (what === 'web') { const u = wc.getURL() || me.home; if (WEB.test(u)) shell.openExternal(u); }
  else if (what === 'panel') { me.panel = !!arg; me.fit(); }
  else if (what === 'clear') { if (!arg || arg !== 'ya') { const r = await dialog.showMessageBox(me.win, { type: 'question', message: `¿Borrar los datos de ${me.name}?`, detail: 'Se borran las cookies, Local Storage y la caché de esta ventana, y se cierra tu sesión en el proyecto. Los demás proyectos y tu navegador no cambian.', buttons: ['Volver', 'Borrar'], cancelId: 0, defaultId: 1, noLink: true }); if (r.response !== 1) return false; }
    await me.ses.clearStorageData(); await me.ses.clearCache(); wc.reloadIgnoringCache(); }
  else if (what === 'focus') { me.win.webContents.focus(); me.win.webContents.send('prueba', { focus: true }); }
  return true;
}
ipcMain.handle('prueba', (ev, what, arg) => { const me = [...open.values()].find((x) => !x.win.isDestroyed() && x.win.webContents === ev.sender); return me ? act(me, String(what), arg) : false; });
const each = (fn) => { for (const x of open.values()) if (!x.win.isDestroyed()) fn(x.win); };
module.exports = { show, address, partOf, LOCAL, paint: (bar) => each((w) => w.setTitleBarOverlay({ ...bar, height: TOP - 1 })), closeAll: () => each((w) => w.destroy()) };
