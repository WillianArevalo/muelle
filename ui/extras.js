'use strict';
// Árbol de cambios, iconos, cambio de rama, GitHub Actions y despliegues programados.

// ---------- árbol de carpetas ----------
function buildTree(files) {
  const root = { dirs: new Map(), files: [] };
  for (const f of files) {
    const parts = f.path.split('/'), name = parts.pop();
    let n = root;
    for (const x of parts) { if (!n.dirs.has(x)) n.dirs.set(x, { dirs: new Map(), files: [] }); n = n.dirs.get(x); }
    n.files.push({ f, name });
  }
  const walk = (n, path) => {
    const dirs = [...n.dirs].map(([name, d]) => {
      let p = path ? `${path}/${name}` : name;
      while (!d.files.length && d.dirs.size === 1) { const [k, v] = [...d.dirs][0]; name += '/' + k; p += '/' + k; d = v; } // junta carpetas que solo tienen otra dentro
      return { name, path: p, ...walk(d, p) };
    }).sort((a, b) => a.name.localeCompare(b.name));
    const fs = n.files.sort((a, b) => a.name.localeCompare(b.name));
    return { dirs, files: fs, all: [...dirs.flatMap((d) => d.all), ...fs.map((x) => x.f)] };
  };
  return walk(root, '');
}
// Lo compilado empieza cerrado; lo demás, abierto.
const isOpen = (p, path) => p.flip.has(path) === /^public\/build(\/|$)/.test(path);
function treeRows(p, busy) {
  const out = [];
  const pad = (d) => ({ '--d': d });
  const walk = (n, depth) => {
    for (const d of n.dirs) {
      const on = d.all.filter((f) => checked(p, f)).length, open = isOpen(p, d.path);
      const flip = () => { p.flip.has(d.path) ? p.flip.delete(d.path) : p.flip.add(d.path); draw(); };
      out.push(h('div.file.dir', { vars: pad(depth) }, h('button.icon.chev' + (open ? '.open' : ''), { id: 'x:' + d.path, 'aria-expanded': String(open), 'aria-label': `${open ? 'Cerrar' : 'Abrir'} ${d.name}`, onclick: flip }, ic('right')),
        h('input', { type: 'checkbox', id: 'd:' + d.path, disabled: busy, checked: on > 0 && on === d.all.length, indeterminate: on > 0 && on < d.all.length, 'aria-label': `Incluir la carpeta ${d.path}`, onchange: (e) => { const v = e.target.checked; for (const f of d.all) if (!v || !risky(f)) setCheck(p, f, v); draw(); } }),
        h('button.name', { title: d.path, onclick: flip }, ic('folder'), h('span.grow.cut', d.name), h('small', String(d.all.length)))));
      if (open) walk(d, depth + 1);
    }
    for (const { f, name } of n.files) out.push(h('div.file' + (f.path === p.file ? '.sel' : ''), { vars: pad(depth) }, h('span.chev'),
      h('input', { type: 'checkbox', id: 'f:' + f.path, checked: checked(p, f), disabled: busy, 'aria-label': `Incluir ${f.path}`, onchange: (e) => { setCheck(p, f, e.target.checked); draw(); } }),
      h('button.name', { title: f.path, id: 'b:' + f.path, onclick: () => { p.file = f.path; draw(); loadDiff(); } }, h('span.grow.cut', name), h('span.kind.' + (risky(f) ? 'conflict' : f.kind), f.huge ? 'muy grande' : f.sensitive ? 'privado' : KIND[f.kind]))));
  };
  walk(buildTree(p.data.status.files), 0);
  const max = 1000;
  return out.length > max ? [...out.slice(0, max), h('p.none', `Hay ${out.length - max} líneas más. Cierra carpetas para verlas.`)] : out;
}

// ---------- pasar cambios a otra rama ----------
function moveBox() {
  const p = P[cur], s = p.data.status, sel = picked(p), rest = s.files.length - sel.length;
  let create = true;
  const others = p.data.branches.filter((b) => b !== s.branch);
  let other = others[0];
  const name = h('input', { type: 'text', spellcheck: false, placeholder: 'feat/nueva-seccion' }), pick = picker({ label: 'Rama', value: others[0], opts: others.map((b) => [b, b]), on: (v) => { other = v; } });
  const box = h('div.dlg-steps'), out = h('p.err', { role: 'alert' });
  const go = async () => {
    const to = (create ? name.value : other).trim();
    if (!to) return name.focus();
    closeDlg();
    await act('Pasando los cambios', async (q, rel) => {
      const r = await call('moveChanges', rel, sel, to, create);
      q.off.clear(); q.on.clear(); q.file = null;
      toast(`Estás en ${to} con los cambios. Haz commit para que se queden ahí.${r.apart ? ` ${plural(r.apart, 'archivo quedó apartado', 'archivos quedaron apartados')} de ${s.branch}.` : ''}`);
    });
  };
  name.addEventListener('keydown', (e) => e.key === 'Enter' && go());
  const paint = () => {
    const sg = seg('Rama', create, [[true, 'Rama nueva'], [false, 'Una que ya existe']], (v) => { create = v; paint(); });
    for (const b of sg.children) b.type = 'button';
    box.replaceChildren(...[others.length ? h('div', sg) : null, create ? field('Nombre de la rama', name) : h('div.fld', h('span', 'Rama'), pick)].filter(Boolean));
    (create ? name : pick).focus();
  };
  dialog('Pasar cambios a otra rama', [
    h('p', `${plural(sel.length, 'archivo marcado pasará', 'archivos marcados pasarán')} de ${s.branch} a la otra rama, sin commit, y te quedarás en ella. Haz el commit ahí antes de volver a ${s.branch}.`), box,
    rest ? h('p.hint', `${plural(rest, 'archivo sin marcar no pasa: queda apartado y lo recuperas', 'archivos sin marcar no pasan: quedan apartados y los recuperas')} con un botón cuando vuelvas a ${s.branch}.`) : null, out,
  ], [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'), h('button.btn.pri', { type: 'button', onclick: go }, 'Pasar cambios')], true);
  paint();
}
function apartNotes(p, busy) {
  const { apart, status: s } = p.data;
  return apart.map((a) => h('div.note', h('span.grow', `Tienes ${plural(a.files, 'archivo apartado', 'archivos apartados')} de ${a.branch}, ${ago(a.at)}.${a.branch === s.branch ? '' : ` Vuelve a ${a.branch} para recuperarlos en su lugar.`}`),
    a.branch !== s.branch && p.data.branches.includes(a.branch) && !s.files.length ? h('button.link', { disabled: busy, onclick: () => act('Recuperando', async (_, rel) => { await call('switchTo', rel, a.branch); await call('recover', rel, a.hash); }, `Estás en ${a.branch} con tus archivos de vuelta.`) }, `Volver a ${a.branch} y recuperar`)
      : h('button.link', { disabled: busy, onclick: () => act('Recuperando', (_, rel) => call('recover', rel, a.hash), 'Archivos recuperados.') }, 'Recuperar aquí')));
}

// ---------- iconos ----------
// Reduce cualquier imagen a un PNG cuadrado de 96 px. Si es clara y transparente, le pone fondo oscuro para que se vea.
function shrink(url) {
  return new Promise((ok, no) => {
    const i = new Image();
    i.onload = () => {
      const c = h('canvas', { width: 96, height: 96 }), w = i.naturalWidth || 96, t = i.naturalHeight || 96, k = 96 / Math.max(w, t), x = c.getContext('2d', { willReadFrequently: true });
      const put = (m) => { x.clearRect(0, 0, 96, 96); x.drawImage(i, 48 - (w * k * m) / 2, 48 - (t * k * m) / 2, w * k * m, t * k * m); };
      put(1);
      const d = x.getImageData(0, 0, 96, 96).data;
      let n = 0, light = 0, seen = 0, min = 255, max = 0;
      for (let q = 0; q < d.length; q += 4) if (d[q + 3] > 60) { const v = 0.3 * d[q] + 0.6 * d[q + 1] + 0.1 * d[q + 2]; n++; light += v; if (v < 225) seen++; min = Math.min(min, v); max = Math.max(max, v); }
      if (n < 90 || (n > 8000 && (max - min < 12 || seen < 270))) return no(new Error('Esa imagen está vacía o es de un solo color.'));
      if (n < 8000 && light / n > 200) { put(0.8); x.globalCompositeOperation = 'destination-over'; x.fillStyle = '#20262D'; x.fillRect(0, 0, 96, 96); }
      ok(c.toDataURL('image/png'));
    };
    i.onerror = () => no(new Error('No pude abrir esa imagen. Prueba con un PNG, JPG o SVG.'));
    i.src = url;
  });
}
async function putIcon(it, url) { const icon = url ? await shrink(url) : ''; await saveIcon(it, icon); drawList(); draw(); }
async function saveIcon(it, icon) { await call('setIcon', it.rel, icon); it.icon = icon; const now = proj(it.rel); if (now) now.icon = icon; }
async function iconBox(it) {
  const grid = h('div.icons', h('p.hint', 'Buscando imágenes en el proyecto…'));
  const use = async (url) => { closeDlg(); try { await putIcon(it, url); } catch (e) { showError(e); } };
  dialog(`Icono de ${it.name}`, [h('p.hint', 'Elige una imagen del proyecto o cualquier otra de tu PC.'), grid], [
    it.icon ? h('button.link', { type: 'button', onclick: () => use('') }, 'Quitar icono') : null, h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'),
    h('button.btn.pri', { type: 'button', onclick: async () => { try { const u = await call('pickIcon', it.rel); if (u) await use(u); } catch (e) { closeDlg(); showError(e); } } }, ic('image'), 'Buscar en mi PC')], false);
  let l = [];
  try { l = await call('iconOptions', it.rel); } catch {}
  grid.replaceChildren(...(l.length ? l.map((o) => h('button', { type: 'button', title: o.name, 'aria-label': `Usar ${o.name}`, onclick: () => use(o.url) }, h('img', { src: o.url, alt: '', onerror: (e) => e.target.parentNode.remove() }), h('small.cut', o.name.split('/').pop()))) : [h('p.hint', 'No encontré logos ni iconos en este proyecto.')]));
}
async function autoIcons() {
  const found = new Map(), times = {};
  await pool(list.filter((p) => !p.icon), async (p) => {
    const mine = [];
    try { for (const o of (await call('iconOptions', p.rel)).slice(0, 8)) try { const x = await shrink(o.url); if (!mine.includes(x)) mine.push(x); } catch {} } catch {}
    found.set(p, mine); for (const x of mine) times[x] = (times[x] || 0) + 1;
  }, 3);
  // Una imagen repetida en tres proyectos o más es de plantilla (el favicon de Laravel, por ejemplo) y no ayuda a distinguirlos.
  let n = 0;
  for (const [p, l] of found) { const x = l.find((y) => times[y] < 3); if (x) { await saveIcon(p, x); n++; } }
  drawList(); draw();
  toast(n ? `${plural(n, 'proyecto ya tiene', 'proyectos ya tienen')} icono. Puedes cambiarlo en su menú de opciones.` : 'No encontré logos en los proyectos que faltaban.');
}

// ---------- GitHub Actions ----------
const A = {}; // última consulta por proyecto: { list, error, at }
const RUN = { ok: ['Bien', 'ok'], fail: ['Falló', 'bad'], run: ['En curso', 'warn'], wait: ['En espera', 'warn'], cancel: ['Cancelado', ''], skip: ['Omitido', ''] };
const runSt = (s) => h('span.st' + (RUN[s][1] ? '.' + RUN[s][1] : ''), RUN[s][0]);
const alive = (s) => s === 'run' || s === 'wait';
async function loadRuns(rel) {
  try { A[rel] = { list: await call('runs', rel, 30), at: Date.now() }; } catch (e) { A[rel] = { list: (A[rel] || {}).list || [], error: e, at: Date.now() }; }
  if (rel === cur && P[rel].tab === 'actions') { draw(); loadRun(); } else if (onPanel()) draw();
}
const connect = (e) => h('div.none', h('h2', e.kind === 'gh-access' ? 'Sin acceso a este repositorio' : e.kind ? 'Conecta GitHub' : 'No se pudo consultar'), h('p', e.message),
  e.kind === 'gh-login' || e.kind === 'gh-missing' ? h('p', 'Se abre una ventana y tu navegador para que inicies sesión. Solo hay que hacerlo una vez.') : null,
  h('div.row', e.kind ? h('button.btn.pri', { onclick: () => call('ghLogin').then(() => { V.linking = true; }, showError) }, 'Conectar GitHub') : null, h('button.btn', { onclick: recheck }, 'Volver a revisar')));
function recheck() { V.linking = false; if (!cur && view === 'settings' && SET.tab === 'github') return loadHub(true); if (cur) return loadRuns(cur); return pool(list.filter((p) => !p.hidden && (brief[p.rel] || {}).actions), (p) => loadRuns(p.rel), 3); }
function actionsPane(p) {
  const a = A[cur];
  if (!a) return h('div.page', h('p.none', 'Consultando GitHub…'));
  if (a.error && !a.list.length) return h('div.page', connect(a.error));
  const r = a.list.find((x) => x.id === p.run), d = r && p.runData && p.runData.id === r.id ? p.runData : null;
  const took = (x) => { const s = Math.max(0, Math.round((x.end - x.at) / 1000)); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`; };
  return h('div.cols',
    h('section.left', { 'aria-label': 'Ejecuciones' }, h('div.bar', h('b.grow', a.list.length ? 'Despliegues automáticos' : 'Sin ejecuciones'), h('button.btn', { onclick: () => loadRuns(cur) }, ic('sync'), 'Actualizar')),
      h('div.files', { 'data-keep': 'runs' }, a.list.length ? a.list.map((x) => h('button.commit' + (x.id === p.run ? '.sel' : ''), { id: 'r' + x.id, onclick: () => { p.run = x.id; draw(); loadRun(); } }, h('i.light.' + x.state), h('span.grow', h('span.two', x.title), h('small.cut', `${x.branch}, ${ago(x.at)}`)), runSt(x.state))) : h('p.none', 'Cuando subas cambios, aquí verás si el despliegue de GitHub funcionó.'))),
    h('section.right', { 'data-keep': 'run' }, !r ? h('p.none', 'Elige una ejecución para ver sus pasos.') : h('div.cm', h('div.sec-h', h('h2.grow', r.title), runSt(r.state)), h('p.hint', `${r.name}, rama ${r.branch}, ${r.who}, ${dayName(r.at).toLowerCase()} a las ${hour(r.at)}${alive(r.state) ? '' : `, tardó ${took(r)}`}`), h('div.row', r.state === 'fail' && d ? [d.access && d.access.kind !== 'down' ? h('button.btn.pri', { onclick: () => reconnectBox(cur, r).catch(showError) }, ic('plug'), 'Reponer la conexión') : null,
          problemBtns(cur, 'r' + r.id, { kind: 'run', id: r.id }, !!d.access),
          h('button.btn', { onclick: () => rerun(cur, r) }, ic('sync'), 'Volver a ejecutar')] : null, h('button.btn', { onclick: () => call('runWeb', cur, r.id) }, ic('github'), 'Abrir en GitHub')),
      r.state === 'fail' && d && d.access ? h('p.tip', d.access.text) : null, helpBlock(p, 'r' + r.id),
      !d ? h('p.none', 'Leyendo los pasos…') : [d.jobs.map((j) => h('div.job', h('h3', j.name), h('ol.steps', j.steps.map((s) => h('li.' + ({ run: 'start', wait: 'no', cancel: 'no' }[s.state] || s.state), h('span.dot', s.state === 'ok' ? ic('check') : s.state === 'fail' ? ic('x') : null), h('span', s.name), h('small', s.state === 'ok' ? '' : RUN[s.state][0].toLowerCase())))))), d.log ? [h('h3', 'Qué dijo el error'), h('pre.log', d.log)] : null])));
}
async function loadRun() {
  const rel = cur, p = P[rel], a = A[rel];
  if (!a || !a.list.length) return;
  if (!a.list.some((x) => x.id === p.run)) { p.run = a.list[0].id; draw(); }
  const r = a.list.find((x) => x.id === p.run);
  if (p.runData && p.runData.id === r.id && p.runData.state === r.state && !alive(r.state)) return;
  try { const d = await call('runDetail', rel, r.id); p.runData = { ...d, id: r.id, state: r.state }; if (rel === cur && p.tab === 'actions') draw(); } catch (e) { p.runData = { id: r.id, state: r.state, jobs: [], log: e.message }; if (rel === cur) draw(); }
}
async function rerun(rel, r) {
  if (!(await confirmBox('Volver a ejecutar', [`GitHub va a repetir el despliegue de "${r.title}" en la rama ${r.branch}. Si funciona, actualiza el sitio.`], [{ label: 'Volver a ejecutar', value: 1, cls: '.pri' }]))) return;
  try { await call('rerun', rel, r.id); toast('GitHub está repitiendo el despliegue.'); setTimeout(() => loadRuns(rel), 2500); } catch (e) { showError(e); }
}
async function reconnectBox(rel, r) {
  const n = await call('serverSecrets', rel, r.path);
  if (!n.can) return toast('Este despliegue no guarda su clave SSH en los secretos de GitHub, así que no puedo reponerla.', { bad: true });
  const low = proj(rel).name.toLowerCase();
  let v = [...cfg.hosts].sort((a, b) => b.length - a.length).find((x) => low === x.toLowerCase() || low.startsWith(x.toLowerCase())) || '';
  const out = h('p.err', { role: 'alert' }), key = h('button.btn', { type: 'button', hidden: true, onclick: () => call('keySetup', { host: v }).then(() => { out.textContent = 'Escribe la contraseña en la ventana que se abrió y vuelve a intentarlo aquí.'; }, (e) => { out.textContent = e.message; }) }, 'Autorizar esta PC en el servidor');
  const ok = h('button.btn.pri', { type: 'button', onclick: async () => {
    out.textContent = ''; key.hidden = true; ok.disabled = true; ok.textContent = 'Comprobando…';
    try {
      const x = await call('reconnect', rel, r.path, v); closeDlg();
      toast(`Conexión repuesta con ${x.to}.`); await rerun(rel, r);
    } catch (e) { out.textContent = e.message; key.hidden = e.kind !== 'key'; ok.disabled = false; ok.textContent = 'Comprobar y guardar'; }
  } }, 'Comprobar y guardar');
  dialog('Reponer la conexión', [h('p', 'Elige el servidor de este proyecto, con el mismo nombre que usas en la terminal.'),
    h('div.fld', h('span', 'Servidor'), picker({ id: 'srv', label: 'Servidor', value: v, opts: cfg.hosts.map((x) => [x, x]), on: (x) => { v = x; }, empty: 'Elige uno' })),
    h('p.hint', `Muelle entra con la clave SSH de esta PC${n.folder ? ` y revisa que exista la carpeta ${n.folder}` : ''}. Solo si funciona, reemplaza en GitHub: ${n.names.join(', ')}. Tu clave privada queda guardada ahí, cifrada por GitHub.`), out, h('div', key)],
  [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'), ok], true);
}
setInterval(() => { if (cur && P[cur].tab === 'actions' && !document.hidden && ((A[cur] || {}).list || []).some((x) => alive(x.state))) loadRuns(cur); }, 12000);

// ---------- despliegues programados ----------
let plans = [];
const loadPlans = async () => { plans = await call('schedules'); };
const whenText = (t) => { const n = Math.round((dayStart(t) - dayStart(Date.now())) / DAY); return `${n === 0 ? 'hoy' : n === 1 ? 'mañana' : new Date(t).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' })} a las ${hour(t)}`; };
function planRow(x, link) {
  const it = proj(x.rel);
  return h('div.work', ic('clock'), h('span.grow', h('b.cut', cap(whenText(x.at))), h('small.two', `${link && it ? it.name + ', ' : ''}${x.domain || x.name}${x.subject ? `: ${x.subject}` : ''}`)),
    h('button.link', { onclick: async () => { plans = await call('unschedule', x.id); draw(); toast('Despliegue programado cancelado.'); } }, 'Cancelar'));
}
async function planBox() {
  const rel = cur, p = P[rel], web = hits(p);
  const opts = [...p.data.envs.filter((e) => e.host && e.path).map((e) => [e.id, `${e.name}${e.domain ? `, ${e.domain}` : ''}`]), ...(p.data.actions ? [['github', web ? `Subir a GitHub y que Actions despliegue ${web}` : 'Subir a GitHub y que Actions haga el despliegue']] : [])];
  if (!opts.length) return toast('Completa primero el servidor de un destino para poder programar.', { bad: true });
  let id = opts.some(([v]) => v === p.env) ? p.env : opts[0][0], info = null;
  const pad = (n) => String(n).padStart(2, '0'), d = new Date(Date.now() + 3600e3); d.setMinutes(0);
  const day = h('input', { type: 'date', value: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }), time = h('input', { type: 'time', value: `${pad(d.getHours())}:00` });
  const what = h('div.dlg-steps'), out = h('p.err', { role: 'alert' });
  const read = async () => {
    try { info = await call('planInfo', rel, id); } catch (e) { out.textContent = e.message; return; }
    const { tip, branch, changes } = info;
    what.replaceChildren(...[
      h('p', tip ? tip.pushed ? `La rama ${branch} ya está en GitHub. A esa hora se desplegará lo que tenga.` : `A esa hora se subirá ${branch} hasta este commit: "${tip.subject}". Lo que hagas después no se incluye, salvo que lo subas tú antes.` : `A esa hora se desplegará lo que haya en GitHub en la rama ${branch}.`),
      changes ? h('p.tip', `Tienes ${plural(changes, 'archivo', 'archivos')} sin commit que no se incluirán. Si los quieres, haz primero el commit.`) : null,
      web && id !== 'github' && branch === p.data.status.branch && tip && !tip.pushed ? h('p.tip', `Al subir, GitHub Actions también actualizará ${web}.`) : null].filter(Boolean));
  };
  const sel = picker({ label: 'Destino', value: id, opts, on: (v) => { id = v; out.textContent = ''; read(); } });
  dialog('Programar despliegue', [h('div.fld', h('span', 'Destino'), sel), h('div.pair.eq', field('Día', day), field('Hora', time)), what, h('p.hint', 'La computadora debe estar encendida. Si cierras la ventana, Muelle espera junto al reloj de Windows.'), out],
    [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'), h('button.btn.pri', { type: 'button', onclick: async () => {
      const at = new Date(`${day.value}T${time.value}`).getTime();
      try { plans = await call('schedule', rel, id, at); closeDlg(); draw(); toast(`Programado para ${whenText(at)}.`); } catch (e) { out.textContent = e.message; }
    } }, ic('clock'), 'Programar')], true);
  await read();
}
window.muelle.on('plan', async ({ rel, id, state, ok, text, tab }) => {
  if (state === 'open') return proj(rel) && select(rel, tab);
  const p = (P[rel] ||= fresh());
  if (state === 'start') { p.log = ''; p.runs[id] = { steps: {}, active: true, plan: true }; }
  if (state === 'end') { p.runs[id] = { ...(p.runs[id] || { steps: {} }), active: false, result: { ok, text } }; toast(`${proj(rel) ? proj(rel).name : rel}: ${text}`, { bad: !ok }); }
  await loadPlans(); await reloadProjects(); drawStrip();
  if (state === 'end' && P[rel].data) refresh(rel);
  if (rel === cur || onPanel()) draw();
});
window.muelle.on('runs', ({ rel, list: l }) => { if (!proj(rel)) return; if (!l) return loadRuns(rel); A[rel] = { list: l, at: Date.now() }; if (onPanel()) draw(); else if (rel === cur && P[rel].tab === 'actions') { draw(); loadRun(); } });
