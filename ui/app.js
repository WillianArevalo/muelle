'use strict';
// Estado, barra lateral y eventos.
let cfg, list = [], brief = {}, cur = null, view = 'panel'; // sin proyecto abierto se ve el panel o los ajustes
const onPanel = () => !cur && view === 'panel';
const P = {}, J = {}; // P: estado por proyecto. J: comandos, 'proyecto|comando'
const fresh = () => ({ off: new Set(), on: new Set(), msg: '', tab: 'sum', file: null, flip: new Set(), runs: {}, log: '', days: 30, mine: false, day: null, type: null });
const proj = (rel) => list.find((p) => p.rel === rel);
const COLORS = ['#E2725B', '#5AA9DC', '#5DB67E', '#E8A04C', '#D977A8', '#C9B83F', '#9C8BE0', '#45B5AE'];
const COLOR_NAMES = ['rojo', 'azul', 'verde', 'naranja', 'rosa', 'amarillo', 'violeta', 'turquesa'];
const col = (p) => COLORS[(p.color ?? list.indexOf(p)) % 8];
// Reparte los colores empezando por los proyectos más activos, para que no se repitan entre ellos.
async function giveColors() {
  const n = (p) => ((brief[p.rel] || {}).commits || []).filter((c) => Date.now() - c.at < 30 * DAY).length;
  const used = COLORS.map((_, i) => list.filter((p) => p.color === i).length);
  for (const p of list.filter((q) => q.color === null).sort((a, b) => a.hidden - b.hidden || n(b) - n(a))) {
    const i = used.indexOf(Math.min(...used)); used[i]++; p.color = i;
    await call('setProject', p.rel, { color: i });
  }
}
function tile(p, big) {
  if (p.icon) return h('span.tile.pic' + (big ? '.big' : ''), { 'aria-hidden': 'true', vars: { '--c': col(p) } }, h('img', { src: p.icon, alt: '' }));
  const w = p.name.split(/[-_ .]+/).filter(Boolean);
  return h('span.tile' + (big ? '.big' : ''), { 'aria-hidden': 'true', vars: { '--c': col(p) } }, (w.length > 1 ? w[0][0] + w[1][0] : p.name.slice(0, 2)).toUpperCase());
}

// ---------- barra lateral ----------
function projMenu(p, x, y) {
  const now = list.find((q) => q.rel === p.rel);
  openMenu(x, y, [
    { icon: now.pinned ? 'unpin' : 'pin', label: now.pinned ? 'Quitar de fijados' : 'Fijar arriba', do: () => setProject(now, { pinned: !now.pinned, hidden: false }).then(draw) },
    now.hidden ? { icon: 'show', label: 'Mostrar en la barra', do: () => setProject(now, { hidden: false }).then(() => { loadList(); draw(); }) }
      : { icon: 'hide', label: 'Quitar de la barra', do: () => { if (cur === now.rel) { cur = null; view = 'panel'; } hideMany([now]); } },
    h('div.colors', COLORS.map((c, i) => h('button', { 'aria-label': `Color ${COLOR_NAMES[i]}`, title: cap(COLOR_NAMES[i]), 'aria-pressed': String(now.color === i), vars: { '--c': c }, onclick: () => { closeMenu(); setProject(now, { color: i }).then(draw); } }))),
    isUp(now.rel) ? { icon: 'stop', label: 'Detener', do: () => down(now.rel) } : { icon: 'play', label: 'Levantar', do: () => up(now.rel) },
    { icon: 'image', label: 'Cambiar icono', do: () => iconBox(now) },
    { icon: 'code', label: 'Abrir en VS Code', do: () => call('code', p.rel).catch(showError) },
    { icon: 'term', label: 'Abrir terminal', do: () => call('terminal', p.rel).catch(showError) },
    { icon: 'folder', label: 'Abrir carpeta', do: () => call('folder', p.rel) },
    { icon: 'github', label: 'Abrir en GitHub', do: () => call('web', p.rel).catch(showError) },
  ]);
}
function projRow(p) {
  const b = brief[p.rel] || {};
  return h('div.proj', { 'aria-current': String(p.rel === cur), oncontextmenu: (e) => { e.preventDefault(); projMenu(p, e.clientX, e.clientY); } },
    h('button.open', { onclick: () => { $('#search').value = ''; select(p.rel); }, title: p.rel }, tile(p), h('span.grow', h('b.cut', p.name), h('small.cut', b.error ? 'No se pudo leer' : p.hidden ? 'oculto' : [p.group, b.branch].filter(Boolean).join(', ') || '…')),
      isUp(p.rel) ? h('i.light.ok', { title: 'Levantado' }) : null, b.ahead ? h('span.up', { title: `${b.ahead} sin subir` }, ic('up'), String(b.ahead)) : null, b.changes ? h('span.n', { title: plural(b.changes, 'archivo sin commit', 'archivos sin commit') }, String(b.changes)) : null),
    h('button.icon.more', { 'aria-label': `Opciones de ${p.name}`, title: 'Fijar, quitar, color…', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); projMenu(p, r.left, r.bottom + 4); } }, ic('dots')));
}
// En "Proyectos" van primero los que están corriendo; al detenerlos vuelven a su lugar.
function drawList() {
  const q = $('#search').value.trim().toLowerCase(), nav = $('#projects'), top = nav.scrollTop;
  const vis = list.filter((p) => !p.hidden), pins = vis.filter((p) => p.pinned), rest = vis.filter((p) => !p.pinned).sort((a, b) => isUp(b.rel) - isUp(a.rel)), hid = list.length - vis.length;
  const found = q && list.filter((p) => p.rel.toLowerCase().includes(q)).sort((a, b) => a.hidden - b.hidden);
  $('#nav').replaceChildren(h('button.side-btn', { 'aria-current': String(onPanel()), onclick: home }, ic('panel'), 'Panel'), dbBtn(), newsBtn());
  $('#foot').replaceChildren(...[updateBtn()].filter(Boolean), h('button.side-btn', { onclick: manage }, ic('list'), h('span.grow', 'Elegir proyectos'), hid ? h('small', plural(hid, 'oculto', 'ocultos')) : null), h('button.side-btn', { 'aria-current': String(!cur && view === 'settings'), onclick: () => settings().catch(showError) }, ic('gear'), 'Ajustes'));
  nav.replaceChildren(...(found ? (found.length ? found.map(projRow) : [h('p.none', 'Ningún proyecto coincide.')])
    : [pins.length ? h('h2', 'Fijados') : null, ...pins.map(projRow), pins.length && rest.length ? h('h2', 'Proyectos') : null, ...rest.map(projRow), !vis.length ? h('p.none', list.length ? 'Todos están ocultos. Usa "Elegir proyectos".' : cfg.root ? 'No hay proyectos con Git en esta carpeta.' : '') : null].filter(Boolean)));
  nav.scrollTop = top;
}
// Lo que está corriendo en cualquier proyecto.
function drawStrip() {
  const on = [...Object.entries(P).filter(([, p]) => p.busy).map(([rel, p]) => ({ rel, text: p.busy, tab: p.busy === 'Desplegando' ? 'ship' : p.tab })), ...Object.entries(P).filter(([, p]) => Object.values(p.runs).some((r) => r.active && r.plan)).map(([rel]) => ({ rel, text: 'Desplegando lo programado', tab: 'ship' })), ...Object.values(J).filter((j) => j.on && !isLocal(j)).map((j) => ({ rel: j.rel, text: j.label, tab: 'cmds' }))];
  $('#strip').replaceChildren(...on.filter((o) => proj(o.rel)).slice(0, 4).map((o) => h('button', { onclick: () => select(o.rel, o.tab) }, h('i.sw', { vars: { '--c': col(proj(o.rel)) } }), `${proj(o.rel).name}: ${o.text[0].toLowerCase() + o.text.slice(1)}`)));
}
async function reloadProjects() { list = await call('projects'); }
let scanning = false, again = false, lastScan = 0;
async function loadList() {
  if (scanning) { again = true; return; }
  scanning = true; lastScan = Date.now();
  try {
    await reloadProjects(); await loadPlans(); drawList();
    let t = 0;
    await pool(list.filter((p) => !p.hidden), async (p) => {
      try { brief[p.rel] = await call('brief', p.rel); } catch { brief[p.rel] = { error: true, commits: [] }; }
      if (Date.now() - t > 250) { t = Date.now(); drawList(); if (onPanel()) draw(); }
    });
    await giveColors();
    drawList(); if (onPanel()) draw();
    recheck();
  } catch (e) { showError(e); } finally { scanning = false; if (again) { again = false; loadList(); } }
}

// ---------- navegación ----------
function home() { cur = null; view = 'panel'; drawList(); draw(); if (Date.now() - lastScan > 20000) loadList(); }
async function select(rel, tab) {
  cur = rel;
  const p = (P[rel] ||= fresh());
  if (tab) p.tab = tab;
  drawList(); draw();
  if (p.tab === 'actions') loadRuns(rel);
  await refresh(rel);
  if (p.tab === 'server' && rel === cur) loadServer();
  if (p.tab === 'db' && rel === cur) loadDbTab(rel);
  if (p.tab === 'prs' && rel === cur && !PQ[rel]) loadPrs(rel);
  call('fetch', rel).then((ok) => ok && refresh(rel)).catch(() => {});
}
async function refresh(rel = cur) {
  const p = P[rel];
  if (!p) return;
  const n = (p.seq = (p.seq || 0) + 1);
  try {
    const d = await call('open', rel);
    if (n !== p.seq) return;
    p.data = d; p.error = null;
    const s = d.status, last = Math.max((brief[rel] || {}).last || 0, ...d.activity.slice(0, 1).map((c) => c.at));
    brief[rel] = { branch: s.branch, upstream: s.upstream, ahead: s.ahead, behind: s.behind, changes: s.files.length, conflict: s.conflict, commits: d.activity, last: last || undefined, actions: d.actions };
    if (!d.envs.some((e) => e.id === p.env)) p.env = d.envs[0] && d.envs[0].id;
    if (!s.files.some((f) => f.path === p.file)) p.file = s.files[0] ? s.files[0].path : null;
  } catch (e) { if (n === p.seq) p.error = e; }
  drawList();
  if (rel === cur) { draw(); if (p.tab === 'diff') loadDiff(); if (p.tab === 'history') loadCommit(); }
}

// ---------- acciones de Git ----------
// Los archivos delicados o enormes empiezan sin marcar.
const risky = (f) => f.sensitive || f.huge;
const checked = (p, f) => (risky(f) ? p.on.has(f.path) : !p.off.has(f.path));
const picked = (p) => p.data.status.files.filter((f) => checked(p, f));
function setCheck(p, f, v) { const s = risky(f) ? p.on : p.off; (risky(f) ? v : !v) ? s.add(f.path) : s.delete(f.path); }

async function act(label, fn, done) {
  const rel = cur, p = P[rel];
  if (p.busy) return false;
  p.busy = label; draw(); drawStrip();
  let ok = false;
  try { await fn(p, rel); ok = true; } catch (e) { showError(e); }
  await refresh(rel); // primero los datos nuevos, luego se liberan los botones
  p.busy = null; drawStrip();
  if (rel === cur) draw();
  if (ok && done) toast(done);
  return ok;
}
const phase = (p, rel, t) => { p.busy = t; drawStrip(); if (rel === cur) draw(); };
const pull = () => act('Trayendo cambios', (_, rel) => call('pull', rel), 'Cambios traídos.');

// Con el mensaje vacío, la IA lo escribe y se hace el commit sin más.
const doCommit = (andPush) => act('Preparando', async (p, rel) => {
  const files = picked(p);
  if (andPush && !(await reviewFirst(rel, files, hits(p)))) return;
  let msg = p.msg.trim(); const pre = preOf(msg);
  if (!pre.rest.trim()) { phase(p, rel, 'La IA está escribiendo el mensaje'); msg = p.msg = await call('message', rel, files, pre.type, pre.scope); }
  else if (pre.type && !pre.scope) msg = msg.replace(/^(\w+)\(\s*\)/, '$1'); // sin paréntesis vacíos
  phase(p, rel, 'Haciendo commit');
  await call('commit', rel, files, msg);
  p.msg = ''; p.on.clear(); p.off.clear(); p.commit = null;
  const first = msg.split('\n')[0];
  if (!andPush) return toast(`Commit hecho: ${first}`);
  phase(p, rel, 'Subiendo a GitHub');
  try { await call('push', rel); } catch (e) { e.message = `El commit se hizo, pero no se subió. ${e.message}`; throw e; }
  toast(`Subido a GitHub: ${first}`);
});
const genMessage = () => act('La IA está escribiendo el mensaje', async (p, rel) => { const pre = preOf(p.msg.trim()); p.msg = await call('message', rel, picked(p), pre.type, pre.scope); });

// ---------- dibujo ----------
function draw() {
  const m = $('#main'), p = P[cur], a = document.activeElement, key = `${cur || view}|${p ? p.tab : ''}`, same = m.dataset.view === key;
  const keep = same && m.contains(a) && a.id ? { id: a.id, s: a.selectionStart, e: a.selectionEnd, v: a.value } : null;
  const tops = same ? [...m.querySelectorAll('[data-keep]')].map((e) => [e.dataset.keep, e.scrollTop, e.scrollLeft]) : [];
  const typed = same ? ['nl', 'nc', 'nt', 'say'].map((id) => [id, ($('#' + id) || {}).value]) : [];
  m.dataset.view = key;
  if (cur) m.style.setProperty('--c', col(proj(cur))); else m.style.setProperty('--c', 'var(--pri)');
  m.replaceChildren(!cfg.root ? h('div.page', h('div.none', h('h2', '¿Dónde están tus proyectos?'), h('p', 'Elige la carpeta donde los guardas.'), h('button.btn.pri', { onclick: pickRoot }, 'Elegir carpeta')))
    : !cur ? (view === 'settings' ? drawSettings() : view === 'runs' ? drawRuns() : view === 'news' ? drawNews() : view === 'db' ? drawDbs() : drawPanel())
      : p.data ? drawProject(p)
        : h('div.page', h('div.none', p.error ? [h('h2', 'No se pudo abrir el proyecto'), h('p', p.error.message), h('button.btn', { onclick: () => refresh() }, 'Reintentar')] : 'Abriendo…')));
  for (const [id, v] of typed) if (v && $('#' + id)) $('#' + id).value = v;
  for (const [k, t, l] of tops) { const e = m.querySelector(`[data-keep="${k}"]`); if (e) { e.scrollTop = t; e.scrollLeft = l; } }
  for (const e of m.querySelectorAll('[data-end]')) e.scrollTop = e.scrollHeight;
  const f = keep && document.getElementById(keep.id);
  if (f) { f.focus({ preventScroll: true }); if (keep.s != null && f.setSelectionRange) try { f.setSelectionRange(keep.s, keep.e); } catch {} }
}

// ---------- eventos ----------
// eslint-disable-next-line no-control-regex
const plain = (t) => t.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r(?!\n)/g, '\n');
let logTimer;
const later = (fn) => { if (!logTimer) logTimer = setTimeout(() => { logTimer = null; fn(); }, 90); };
function putLog(el, text) { const end = el.scrollHeight - el.scrollTop - el.clientHeight < 40; el.textContent = text; if (end) el.scrollTop = el.scrollHeight; }
window.muelle.on('log', ({ rel, text }) => {
  const p = P[rel]; if (!p) return;
  p.log = (p.log + plain(text)).slice(-60000);
  if (rel === cur && p.tab === 'ship') later(() => { const el = $('.log'); if (el && P[cur]) putLog(el, P[cur].log); else draw(); });
});
window.muelle.on('job', ({ rel, id, text }) => {
  const j = J[rel + '|' + id]; if (!j) return;
  const had = /http:\/\//.test(j.log);
  j.log = (j.log + plain(text)).slice(-60000);
  if (isFl(j)) flRead(j, plain(text));
  if (/url=https/.test(text)) drawDock();
  if (!cur && view === 'runs' && RUNS.key === rel + '|' + id) return later(() => { const el = $('#job'); if (el && !cur && view === 'runs' && RUNS.key === rel + '|' + id) { if (!had && /http:\/\//.test(j.log)) draw(); else putLog(el, j.log); } });
  if (rel === cur && P[rel].tab === 'cmds' && P[rel].cmd === id) later(() => { const el = $('#job'); if (!had && /http:\/\//.test(j.log)) draw(); else if (el && P[cur] && P[cur].cmd === id) putLog(el, j.log); });
});
window.muelle.on('step', ({ rel, id, i, state }) => { const r = P[rel] && P[rel].runs[id]; if (r) { r.steps[i] = state; if (rel === cur) draw(); } });
window.muelle.on('focus', () => {
  if (V.linking) recheck();
  if (cur && !P[cur].busy && !$('#dlg').open) refresh();
  if (Date.now() - lastScan > 60000) loadList();
});
$('#search').addEventListener('input', drawList);
$('#search').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { const b = $('#projects .open'); if (b) { b.click(); e.target.blur(); } }
  if (e.key === 'Escape') { e.target.value = ''; drawList(); }
});
addEventListener('keydown', (e) => { if (e.ctrlKey && e.key.toLowerCase() === 'k' && !$('#dlg').open) { e.preventDefault(); $('#search').focus(); $('#search').select(); } });

(async () => { cfg = await call('config'); Object.assign(look, cfg.look); applyLook(); draw(); await loadList(); L.groups = await call('groups'); drawDock(); SITES = await call('sites'); UPDATE = await call('update'); NEWS = await call('news'); drawList(); if (onPanel()) draw(); })().catch(showError);
