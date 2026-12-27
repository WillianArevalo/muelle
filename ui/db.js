'use strict';
// Bases de datos: archivos SQL del proyecto, descargarlas y crearlas en esta PC.
const DBS = { home: null, pma: null, now: null };
const dbBtn = () => h('button.side-btn', { 'aria-current': String(!cur && view === 'db'), onclick: dbPage }, ic('db'), 'Bases de datos');
function dbPage() { TB.at = null; TB.seq++; cur = null; view = 'db'; drawList(); draw(); loadDbs(); }
const onDb = () => !cur && view === 'db';
async function loadDbs() {
  DBS.busy = true; if (onDb()) draw();
  try { const [home, pma] = await Promise.all([call('dbHome'), call('dbPma')]); Object.assign(DBS, { home, pma }); } catch (e) { showError(e); }
  DBS.busy = false; if (onDb() || (cur && P[cur].tab === 'db')) draw();
}
const tables = (n) => plural(n, 'tabla', 'tablas');
// "u123_tienda-2026-01-02.sql.gz" sugiere "tienda".
const dbNameOf = (f) => f.replace(/\.sql(\.gz|\.zip)?$/i, '').replace(/^u\d{6,}_/, '').replace(/-antes-\d{4}.*$|[-_ ]*\d{4}-?\d\d-?\d\d([-_ ]?\d\d-?\d\d(-?\d\d)?)?$/, '').replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);

// ---------- progreso ----------
window.muelle.on('db', (x) => {
  if (!DBS.now) return;
  if (x.step) Object.assign(DBS.now, { step: x.step, part: null, size: null }); else Object.assign(DBS.now, x);
  for (const e of document.querySelectorAll('.dbnow')) e.replaceWith(dbNow());
});
function dbNow() {
  const n = DBS.now; if (!n) return h('div.dbnow');
  const pc = n.part != null ? Math.min(100, Math.floor(n.part * 100)) : null;
  return h('div.dbnow.on', { role: 'status' }, h('div.row', h('span.grow', n.step || 'Conectando…'), h('b', pc != null ? `${pc} %` : n.size ? bytes(n.size) : ''), h('button.link', { type: 'button', onclick: () => call('dbCancel') }, 'Cancelar')), h('i.dbbar' + (pc == null ? '.wait' : ''), { vars: { '--w': `${pc ?? 30}%` } }));
}
async function dbDo(fn) {
  if (DBS.now) { toast('Ya hay una base de datos en proceso. Espera a que termine.'); return null; }
  DBS.now = {}; if (!$('#dlg').open) draw(); else for (const e of document.querySelectorAll('.dbnow')) e.replaceWith(dbNow());
  try { return await fn(); } finally { DBS.now = null; for (const e of document.querySelectorAll('.dbnow')) e.replaceWith(dbNow()); if (cur || onDb()) draw(); }
}

// ---------- descargar ----------
async function dbDown(what, then) {
  let r; try { r = await dbDo(() => call('dbDump', what)); } catch (e) { return showError(e); }
  if (!r) return;
  if (what.rel) loadDbTab(what.rel);
  if (then) return then(r);
  toast(`Se descargó ${r.file} (${bytes(r.size)}).`, { label: 'Ver archivo', action: () => call('dbShow', r.full).catch(showError) });
}
async function pmaOpen(name, rel) { try { await call('dbWeb', name, rel); } catch (e) { toast(e.message, { bad: true, label: 'Configurar', action: pmaBox }); } }
function pmaBox(rel) {
  rel = typeof rel === 'string' ? rel : ''; const p = rel && (P[rel].db || {}), i = h('input', { type: 'text', value: rel ? p.pma || '' : (DBS.home || {}).pma || '', placeholder: rel ? 'https://…' : 'http://localhost/phpmyadmin', spellcheck: false }), out = h('p.err', { role: 'alert' });
  const go = async () => { try { await call('dbSetPma', i.value, rel); closeDlg(); if (rel) loadDbTab(rel); else loadDbs(); } catch (e) { out.textContent = e.message; } };
  i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  dialog(rel ? `phpMyAdmin de ${nameOf(rel)}` : 'phpMyAdmin de esta PC', [h('p.hint', rel ? 'El enlace para entrar a la base del servidor. Solo se guarda en tu configuración de Muelle.' : 'Déjalo vacío para que Muelle lo busque.'), field('Dirección', i), out], [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'), h('button.btn.pri', { type: 'button', onclick: go }, 'Guardar')], true);
}

// Los textos libres pueden traer datos que ninguna regla reconoce: mejor decirlo.
const hidText = (x) => { const l = Object.entries(x.count).map(([k, n]) => `${n.toLocaleString('es')} ${n === 1 ? k.replace(/(?<=or)es$|s$/, '') : k}`); return l.length ? ` Se ocultaron ${l.join(', ')}. Revisa las notas y textos libres, que no se tocan.` : ' No encontré columnas con datos personales.'; };
// ---------- crear e importar ----------
async function dbBox({ name = '', file = null, port } = {}) {
  if (!DBS.home || DBS.home.fail) await loadDbs();
  const home = DBS.home || {}, o = { hide: false, charset: 'utf8mb4', collation: 'utf8mb4_unicode_ci' }; let own = !!name, sure = false;
  const out = h('p.err', { role: 'alert' }), txt = (x) => h('input', { type: 'text', spellcheck: false, ...x });
  const nm = txt({ value: name, placeholder: 'mi_proyecto', 'aria-label': 'Nombre de la base', oninput: () => { own = true; reset(); } }), user = txt({ placeholder: 'Opcional', 'aria-label': 'Usuario nuevo', autocomplete: 'off' }), pw = h('input', { type: 'password', 'aria-label': 'Contraseña del usuario nuevo', autocomplete: 'new-password' });
  const cp = txt({ value: port || home.port || 3306, inputMode: 'numeric', 'aria-label': 'Puerto' }), cu = txt({ value: home.user || 'root', 'aria-label': 'Usuario de MySQL' }), cw = h('input', { type: 'password', placeholder: home.hasPass ? 'Guardada' : 'Sin contraseña', 'aria-label': 'Contraseña de MySQL', autocomplete: 'off' });
  const fbox = h('div.fld'), run = h('button.btn.pri', { type: 'button', id: 'dbgo', onclick: () => go() });
  const reset = () => { sure = false; out.textContent = ''; run.textContent = file ? 'Crear e importar' : 'Crear vacía'; };
  const pick = async () => { try { const f = await call('dbPick'); if (f) setFile(f); } catch (e) { out.textContent = e.message; } };
  const setFile = (f) => { file = f; if (f && !own) nm.value = dbNameOf(f.file); drawFile(); reset(); };
  const drawFile = () => { hide.hidden = !file; fbox.replaceChildren(h('span', 'Archivo SQL'), h('div.row', h('button.btn.grow.filebtn', { type: 'button', id: 'dbfile', onclick: pick }, ic('folder'), h('span.cut', file ? file.file : 'Elegir archivo .sql, .gz o .zip')), file ? h('small.hint', bytes(file.size)) : null, file ? h('button.icon', { type: 'button', title: 'Quitar archivo', 'aria-label': 'Quitar archivo', onclick: () => setFile(null) }, ic('x')) : null)); };
  const cols = (home.collations || []).filter((c) => c.name.startsWith(c.set)), opts = cols.length ? cols.map((c) => [c.name, c.name, c.name === 'utf8mb4_unicode_ci' ? 'El recomendado para Laravel' : '']) : [['utf8mb4_unicode_ci', 'utf8mb4_unicode_ci', 'El recomendado para Laravel']];
  const go = async () => {
    out.textContent = ''; run.disabled = true; let r;
    try {
      if (+cp.value !== +home.port || cu.value.trim() !== home.user || cw.value) { await call('dbConn', { port: cp.value, user: cu.value, ...(cw.value && { pass: cw.value }) }); Object.assign(home, { port: +cp.value, user: cu.value.trim(), hasPass: home.hasPass || !!cw.value }); }
      r = await dbDo(() => call('dbCreate', { ...o, name: nm.value, file: file && file.full, user: user.value, pass: pw.value, replace: sure }));
    } catch (e) { run.disabled = false; reset(); if (!$('#dlg').open || !document.contains(run)) return showError(e); out.textContent = e.message; if (e.kind === 'login') box.open = true; return; }
    run.disabled = false; if (!r) return;
    if (r.exists) { sure = true; out.textContent = `${nm.value} ya existe y tiene ${tables(r.tables)}. Si la reemplazas, se borra lo que tiene${r.tables ? '; antes guardo una copia en Descargas' : ''}.`; run.textContent = 'Reemplazar'; return; }
    if (document.contains(run)) closeDlg();
    toast(`${r.name} está lista: ${tables(r.tables)}${r.copy ? '. La anterior quedó guardada en Descargas' : ''}.${r.hidden ? hidText(r.hidden) : ''}`, DBS.pma && DBS.pma.ok ? { label: 'Abrir', action: () => pmaOpen(r.name) } : r.copy ? { label: 'Ver copia', action: () => call('dbShow', r.copy).catch(showError) } : {});
    loadDbs();
  };
  const box = h('details', { open: !!(home.fail && home.fail.kind === 'login') }, h('summary', 'Más opciones'), h('div.dbmore',
    h('div.fld', h('span', 'Cotejamiento'), picker({ label: 'Cotejamiento', value: o.collation, opts, on: (v) => { o.collation = v; o.charset = v.split('_')[0]; } })),
    h('h3.sec', 'Usuario propio para esta base'), h('div.pair.eq', field('Usuario', user), field('Contraseña', pw)),
    h('h3.sec', 'Cómo entrar a tu MySQL'), h('div.dbconn', field('Usuario', cu), field('Contraseña', cw), field('Puerto', cp)), h('p.hint', 'Es el MySQL de esta PC. La contraseña se guarda cifrada.')));
  nm.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (!run.disabled) go(); } });
  const hide = check('Ocultar datos personales', false, (v) => { o.hide = v; }, 'Cambia correos, teléfonos, nombres, documentos y direcciones por otros inventados. Todas las contraseñas quedan como "password".'); hide.id = 'dbhide';
  drawFile(); reset();
  dialog('Crear base de datos', [home.fail ? h('p.tip', home.fail.message) : null, field('Nombre', nm), fbox, hide, box, dbNow(), out], [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cerrar'), run]);
}

// ---------- página ----------
function drawDbs() {
  if (TB.at) return tbView();
  const d = DBS.home, l = (d && d.list) || [], q = (DBS.q || '').toLowerCase(), shown = l.filter((x) => x.name.toLowerCase().includes(q)), pma = DBS.pma, busy = !!DBS.now;
  return h('div.page.dbs', { 'data-keep': 'db' }, h('header', h('div.grow', h('h1', 'Bases de datos'), h('p.hint', !d ? 'Conectando con tu MySQL…' : d.fail ? d.fail.message : `${d.maria ? 'MariaDB' : 'MySQL'} ${d.version} en esta PC, puerto ${d.port}`)), h('button.btn', { disabled: DBS.busy, onclick: loadDbs }, ic('sync'), 'Actualizar'), h('button.btn.pri', { disabled: busy, onclick: () => dbBox().catch(showError) }, ic('dbadd'), 'Crear base de datos')),
    $('#dlg').open ? null : dbNow(),
    h('div.split', h('div', h('section.block', h('div.sec-h', h('h2.grow', 'En esta PC'), l.length > 8 ? h('input', { type: 'text', id: 'dbq', value: DBS.q || '', placeholder: 'Buscar', 'aria-label': 'Buscar base de datos', oninput: (e) => { DBS.q = e.target.value; draw(); } }) : null),
      shown.length ? h('div.rows', shown.map((x) => h('div.phone', ic('db'), h('button.grow.sqlname', { title: 'Ver y editar sus datos', onclick: () => tbOpen(x.name) }, h('b.cut', x.name), h('small', x.tables ? `${tables(x.tables)}, ${bytes(x.size)}` : 'Vacía')),
        pma && pma.ok ? h('button.icon', { title: 'Abrir en phpMyAdmin', 'aria-label': `Abrir ${x.name} en phpMyAdmin`, onclick: () => pmaOpen(x.name) }, ic('web')) : null,
        h('button.icon', { title: 'Descargar SQL', 'aria-label': `Descargar ${x.name}`, disabled: busy || !x.tables, onclick: () => dbDown({ name: x.name }) }, ic('download'))))) : h('p.none', d && d.fail ? 'Cuando MySQL esté encendido, aquí verás tus bases.' : l.length ? 'Ninguna coincide.' : d ? 'Todavía no hay ninguna.' : 'Buscando…'))),
      h('div', h('section.block', h('div.sec-h', h('h2.grow', 'phpMyAdmin'), h('button.link', { onclick: () => pmaBox() }, 'Cambiar dirección')), !pma ? h('p.hint', 'Buscando…') : pma.ok ? h('div', h('button.btn', { onclick: () => pmaOpen() }, ic('web'), 'Abrir phpMyAdmin')) : h('p.tip', pma.why)),
        h('section.block', h('h2', 'Traer una base de un servidor'), h('p.hint', 'Entra a un proyecto y abre su pestaña Base de datos. Ahí la descargas y la pones en esta PC, sin tocar el servidor.')))));
}

// ---------- pestaña del proyecto ----------
async function loadDbTab(rel = cur) {
  const p = P[rel]; if (!p) return;
  try { p.db = await call('dbProject', rel); } catch (e) { showError(e); }
  if (rel === cur && p.tab === 'db') draw();
  if (!DBS.home && !DBS.busy) loadDbs();
}
const sqlRow = (f, port) => h('div.phone', ic('db'), h('button.grow.sqlname', { title: 'Abrir el archivo', onclick: () => call('dbOpen', f.full).catch(showError) }, h('b.cut', f.file.split('/').pop()), h('small.cut', [f.file.includes('/') ? f.file.split('/').slice(0, -1).join('/') : '', bytes(f.size), ago(f.at)].filter(Boolean).join(', '))),
  h('button.icon', { title: 'Mostrar en la carpeta', 'aria-label': `Mostrar ${f.file} en la carpeta`, onclick: () => call('dbShow', f.full).catch(showError) }, ic('folder')),
  h('button.btn', { disabled: !!DBS.now, onclick: () => dbBox({ file: { ...f, file: f.file.split('/').pop() }, name: dbNameOf(f.file.split('/').pop()), port }).catch(showError) }, 'Importar'));
function dbPane(p) {
  const d = p.db, e = d && d.env, rel = cur, busy = !!DBS.now, there = e && e.local && ((DBS.home || {}).list || []).find((x) => x.name.toLowerCase() === e.name.toLowerCase()), up = DBS.home && !DBS.home.fail, port = e && e.local ? e.port : undefined;
  if (!d) return h('div.page', h('p.none', 'Buscando archivos SQL…'));
  const envs = p.data.envs.filter((x) => x.host && x.path);
  return h('div.page', { 'data-keep': 'db' }, $('#dlg').open ? null : dbNow(), h('div.split',
    h('div', h('section.block', h('h2', 'En el servidor'), envs.length ? h('div.rows', envs.map((x) => h('div.phone', ic('ssh'), h('span.grow', h('b.cut', x.name), h('small.cut', x.domain || x.path)),
      h('button.btn', { disabled: busy, title: 'Guarda el .sql en Descargas', onclick: () => dbDown({ rel, env: x.id }) }, ic('download'), 'Descargar SQL'),
      h('button.btn.pri', { disabled: busy, title: 'La descarga y te deja importarla en esta PC', onclick: () => dbDown({ rel, env: x.id }, (f) => dbBox({ file: f, name: e && e.local ? e.name : dbNameOf(rel.split('/').pop()), port })) }, 'Traer a mi PC')))) : h('p.none', 'Agrega un destino en Desplegar para descargar su base de datos.'),
      h('p.hint', 'Del servidor solo se lee. Los archivos quedan en Descargas, fuera del proyecto, para que no terminen en un commit.'),
      h('div', d.pma ? h('div.row', h('button.btn', { onclick: () => pmaOpen('', rel) }, ic('web'), 'phpMyAdmin del servidor'), h('button.link', { onclick: () => pmaBox(rel) }, 'Cambiar')) : h('button.link', { onclick: () => pmaBox(rel) }, 'Agregar el enlace a su phpMyAdmin'))),
      d.down.length ? h('section.block', h('h2', 'Descargados'), h('div.rows', d.down.map((f) => sqlRow(f, port)))) : null,
      h('section.block', h('h2', 'Archivos SQL del proyecto'), d.files.length ? h('div.rows', d.files.map((f) => sqlRow(f, port))) : h('p.none', 'Este proyecto no tiene archivos .sql.'))),
    h('div', h('section.block', h('h2', e && !e.local ? 'La que usa esta PC' : 'En esta PC'), !e ? h('p.none', 'El .env de esta PC no usa MySQL.') : [
      h('div.phone', ic('db'), h('span.grow', h('b.cut', e.name), h('small.cut', !e.local ? e.host : there ? (there.tables ? `${tables(there.tables)}, ${bytes(there.size)}` : 'Vacía') : up && +e.port === +DBS.home.port ? 'Todavía no existe' : `Puerto ${e.port}`))),
      !e.local ? h('p.tip', 'El .env de esta PC apunta a un servidor: lo que hagas en local cambia esos datos.') : null,
      h('div.row.wrap', e.local && there && there.tables ? h('button.btn.pri', { onclick: () => tbOpen(there.name, rel) }, ic('table'), 'Ver datos') : null, e.local && there && DBS.pma && DBS.pma.ok ? h('button.btn', { onclick: () => pmaOpen(there.name) }, ic('web'), 'phpMyAdmin') : null, there || !e.local ? h('button.btn', { disabled: busy, onclick: () => dbDown({ rel }) }, ic('download'), 'Descargar SQL') : null,
        e.local && !there && up ? h('button.btn.pri', { disabled: busy, onclick: () => dbBox({ name: e.name, port }).catch(showError) }, ic('dbadd'), 'Crearla') : null)]),
      h('div.dbmore', h('button.link', { onclick: dbPage }, 'Ver todas las bases de esta PC')))));
}
