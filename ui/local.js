'use strict';
// Levantar proyectos, puertos, herramientas y la barra derecha.
const L = { ports: null, groups: [], fixed: [], tools: null, wait: {} };
const key = (rel, id) => `${rel}|${id}`;
const isLocal = (j) => /^(local|libre|tool|ngrok|scrcpy):/.test(j.id || '');
const upJobs = (rel) => Object.values(J).filter((j) => j.rel === rel && j.on && (/^local:/.test(j.id || '') || isFl(j)));
const portsOf = (rel) => (L.ports || []).filter((x) => x.rel === rel && x.kind && x.kind !== 'ngrok');
const webOf = (rel) => { const l = portsOf(rel).filter((x) => x.kind !== 'Flutter'); return l.find((x) => x.kind !== 'Vite') || (upJobs(rel).some((j) => j.id === 'local:web' && !l.length) ? null : l[0]); };
const isUp = (rel) => upJobs(rel).length > 0 || portsOf(rel).length > 0;

async function readPorts() {
  let l; try { l = await call('ports'); } catch { return; }
  if (!l) return;
  const old = JSON.stringify(L.ports);
  L.ports = l;
  for (const [rel, w] of Object.entries(L.wait)) { const x = webOf(rel); if (x && x.port === w) { delete L.wait[rel]; toast(`${nameOf(rel)} está listo en el puerto ${w}.`, { label: 'Abrir', action: () => call('local', x.url) }); } }
  if (JSON.stringify(l) !== old) { drawDock(); drawList(); if (cur) drawUp(); }
}
const nameOf = (rel) => (proj(rel) || { name: rel }).name;
// Cada 4 s, o cada segundo mientras algo se está levantando o deteniendo.
let tock = 0, hurry = 0;
setInterval(() => { if (++tock % 4 === 0 ? !document.hidden : Object.keys(L.wait).length || Date.now() < hurry) readPorts(); }, 1000);

// ---------- ejecutar ----------
async function launch(rel, id, label, dev) {
  const k = key(rel, id), j = (J[k] = { log: '', on: true, label, rel, id, at: Date.now(), dev });
  paintRuns();
  try { j.stopped = !!(await call('runJob', rel, id)).stopped; j.ok = true; } catch (e) { j.ok = false; if (!j.log) j.log = e.detail || e.message; if (/^local:/.test(id)) delete L.wait[rel]; if (id !== 'local:prep') toast(`${rel ? nameOf(rel) + ': ' : ''}${e.message}`, { bad: true, label: 'Ver qué pasó', action: () => openRun(k) }); }
  j.on = false; paintRuns(); readPorts();
  return j.ok && !j.stopped;
}
function paintRuns() { drawDock(); drawStrip(); drawList(); if (cur) drawUp(); else if (view === 'runs') draw(); }

async function up(rel, opt = {}) {
  if (L.busy === rel) return;
  const x = webOf(rel);
  if (x && !opt.port) return call('local', x.url);
  const fl = flJobs(rel), other = fl.length && fl.length === fl.filter((j) => onWin(j) !== !!opt.win).length && (opt.win || opt.phone); // en Windows y en un celular a la vez
  if (upJobs(rel).length && !other) return openRun(key(rel, upJobs(rel)[0].id));
  L.busy = rel;
  try {
    const r = await call('recipe', rel);
    if (r.phone && r.parts.some((p) => p.on)) return await flUp(rel, { ...opt, ...(flJob(rel) && !opt.win && { phone: true }) });
    if (!r.saved || !r.parts.some((p) => p.on)) return upBox(rel);
    await begin(rel, opt);
  } catch (e) { showError(e); } finally { L.busy = null; drawUp(); }
}
async function begin(rel, opt) {
  if (String(opt.device || '').startsWith('avd:')) toast('Encendiendo el emulador. Puede tardar un minuto.');
  const x = await call('prepareLocal', rel, opt);
  if (x.busy) return busyBox(rel, x.busy, opt);
  if (x.prep && !(await launch(rel, 'local:prep', 'Instalar dependencias'))) return toast(`${nameOf(rel)}: no se pudieron instalar las dependencias.`, { bad: true, label: 'Ver qué pasó', action: () => openRun(key(rel, 'local:prep')) });
  if (x.port) L.wait[rel] = x.port;
  for (const p of x.parts) launch(rel, p.id, p.label, /^local:(app|win)$/.test(p.id) ? opt.name || opt.device : '');
  if (x.term) call('terminal', rel).catch(showError);
  toast(`Levantando ${nameOf(rel)}${x.port ? ` en el puerto ${x.port}` : opt.name ? ` en ${opt.name}` : ''}…`);
  hurry = Date.now() + 15000;
}
async function busyBox(rel, b, opt) {
  const w = b.who, who = w && (w.rel ? nameOf(w.rel) : w.folder || w.service || w.name) || 'otro programa', can = w && w.can, odd = can && isOdd(w);
  const v = await confirmBox(`El puerto ${b.port} está ocupado`, [`Lo está usando ${who}${w && w.from ? `, desde ${w.from}` : ''}.`, odd ? `No reconozco de qué proyecto es. Su comando: ${w.cmd}` : null].filter(Boolean), [...(can ? [{ label: `Detener ${who}`, value: 'stop' }] : []), { label: `Usar el ${b.free}`, value: 'free', cls: '.pri' }]);
  if (v === 'stop') { await stopOne(w, odd); await new Promise((ok) => setTimeout(ok, 700)); return begin(rel, { ...opt, port: b.port }); }
  if (v === 'free') return begin(rel, { ...opt, port: b.free });
}
const stopOne = (x, any) => (x.job ? call('stopJob', ...split(x.job)) : call('stopPort', x.port, x.pid, any));
// Servidores que nadie reclama: no se sabe de qué proyecto son, pero ocupan un puerto.
const isOdd = (x) => x.can && !x.build && !x.rel && !x.folder && !x.job && x.kind !== 'ngrok';
async function stopOdd(x) {
  if (!(await confirmBox(`Detener ${x.name}`, [`Ocupa el puerto ${x.port}${x.from ? `, desde ${x.from}` : ''}. No reconozco de qué proyecto es, así que revisa que no lo necesites.`, `Su comando: ${x.cmd}`], [{ label: 'Detener', value: 1, cls: '.pri' }]))) return;
  try { await stopOne(x, true); toast(`El puerto ${x.port} quedó libre.`); } catch (e) { showError(e); }
  readPorts();
}
const oddRow = (x) => h('div.berth.off', h('button.port', { title: `Abrir ${x.url}`, 'aria-label': `Abrir el puerto ${x.port}`, onclick: () => call('local', x.url) }, String(x.port)), h('span.grow.cut', { title: x.cmd }, x.name), h('button.icon.halt', { title: 'Detener', 'aria-label': `Detener ${x.name} en el puerto ${x.port}`, onclick: () => stopOdd(x) }, ic('stop')));
const split = (k) => { const i = k.indexOf('|'); return [k.slice(0, i), k.slice(i + 1)]; };
async function down(rel) {
  const out = portsOf(rel).filter((x) => !x.job);
  if (out.length && !(await confirmBox(`Detener ${nameOf(rel)}`, [`Lo levantaste desde ${[...new Set(out.map((x) => x.from || 'otra ventana'))].join(' y ')}. Se detendrá ${out.map((x) => `${x.kind} en el ${x.port}`).join(' y ')}.`], [{ label: 'Detener', value: 1, cls: '.pri' }]))) return;
  delete L.wait[rel];
  try { for (const j of upJobs(rel)) await call('stopJob', rel, j.id); for (const x of out) await call('stopPort', x.port, x.pid); } catch (e) { showError(e); }
  hurry = Date.now() + 6000; setTimeout(readPorts, 500);
}

// ---------- ventana: qué levantar ----------
const check = (label, on, set, small) => h('label.opt', h('input', { type: 'checkbox', checked: on, onchange: (e) => set(e.target.checked) }), h('span', label, small ? h('small', small) : null));
async function upBox(rel, onlySave) {
  const r = await call('recipe', rel), it = proj(rel), c = { port: r.port, term: r.term, target: r.target, vals: { ...r.vals }, parts: r.parts.map((p) => ({ ...p })) };
  if (!c.parts.length) c.parts.push({ id: '', own: true, on: true, label: 'Servidor', cmd: '' });
  let prep = r.prep.length > 0, once = '';
  const parts = h('div.dlg-steps'), out = h('p.err', { role: 'alert' }), need = () => c.parts.some((p) => p.on && (p.cmd || p.base || '').includes('{puerto}'));
  const portBox = h('div');
  const drawPort = () => portBox.replaceChildren(...(need() ? [h('div.pair.eq', h('div.fld', h('span', 'Puerto'), picker({ label: 'Puerto', value: c.port ? 'fijo' : 'auto', opts: [['auto', 'El primero libre', 'Desde el 8000, sin tocar los reservados'], ['fijo', 'Siempre el mismo', 'Queda reservado para este proyecto']], on: (v) => { c.port = v === 'fijo' ? c.port || 8000 : null; drawPort(); } })),
    field(c.port ? 'Puerto fijo' : 'Solo esta vez', h('input', { type: 'text', inputMode: 'numeric', value: c.port || once, placeholder: c.port ? '' : 'automático', oninput: (e) => { const v = e.target.value.replace(/\D/g, ''); e.target.value = v; if (c.port !== null) c.port = +v || 0; else once = v; } })))] : []));
  const drawParts = () => { parts.replaceChildren(...c.parts.map((p, i) => h('div.stepedit', h('input', { type: 'checkbox', checked: p.on, 'aria-label': `Levantar ${p.label}`, onchange: (e) => { p.on = e.target.checked; drawPort(); } }),
    h('input', { type: 'text', value: p.label, disabled: !p.own, 'aria-label': 'Nombre', oninput: (e) => { p.label = e.target.value; } }), h('input.mono', { type: 'text', value: p.cmd, spellcheck: false, 'aria-label': 'Comando', placeholder: 'npm run dev --port {puerto}', oninput: (e) => { p.cmd = e.target.value; }, onchange: drawPort }),
    p.own ? h('button.btn.sq', { type: 'button', title: 'Quitar', 'aria-label': `Quitar ${p.label}`, onclick: () => { c.parts.splice(i, 1); drawParts(); } }, ic('x')) : p.cmd !== p.base ? h('button.btn.sq', { type: 'button', title: 'Volver al comando original', 'aria-label': 'Volver al comando original', onclick: () => { p.cmd = p.base; drawParts(); } }, ic('sync')) : h('span')))); drawPort(); };
  drawParts();
  const save = async () => { await call('saveLocal', rel, c); L.fixed = await call('fixedPorts'); drawDock(); };
  const go = async (run) => { out.textContent = ''; try { if (c.port === 0) throw new Error('Escribe el puerto fijo.'); await save(); closeDlg(); if (run) await (r.phone ? flUp(rel, { prep }) : begin(rel, { prep, ...(once && !c.port && { port: +once }) })); } catch (e) { if ($('#dlg').open) out.textContent = e.message; else showError(e); } };
  const devBox = h('div.fld');
  if (r.phone) {
    const fill = async () => {
      const d = await call('devices').catch(() => ({ list: [], avds: [] })), opts = [['', 'Automático', 'el celular conectado por WiFi; si no hay ninguno, te pregunta'], ...d.list.map((x) => [x.key, x.name, x.state !== 'device' ? 'sin autorizar o desconectado' : x.emulator ? 'emulador encendido' : x.wifi ? 'por WiFi' : 'por USB']), ...d.avds.map((x) => ['avd:' + x, x.replace(/_/g, ' '), 'emulador, se enciende solo']), ...(r.windows ? [['windows', 'Windows', 'como app de escritorio']] : []), ...(r.web ? [['chrome', 'Chrome', 'como página web']] : [])];
      if (c.target && !opts.some(([v]) => v === c.target)) opts.push([c.target, ((d.saved || []).find((x) => x.serial === c.target) || { name: c.target }).name, 'no está conectado']);
      devBox.replaceChildren(h('span', 'Dispositivo'), h('div.row', picker({ label: 'Dispositivo', value: c.target, opts, on: (v) => { c.target = v; }, cls: '.grow' }), h('button.btn', { type: 'button', onclick: fill }, ic('sync'), 'Buscar')));
    };
    devBox.replaceChildren(h('span', 'Dispositivo'), h('p.hint', 'Buscando celulares y emuladores…')); fill();
  }
  dialog(onlySave ? `Cómo levantar ${it.name}` : `Levantar ${it.name}`, [
    h('p.hint', r.kind ? `Es un proyecto de ${r.kind}. ${r.saved ? 'Lo que elijas queda guardado para la próxima vez.' : 'Solo te lo pregunto esta vez; luego se levanta con un clic.'}` : 'No reconozco este tipo de proyecto. Escribe el comando que usas para levantarlo; {puerto} se cambia por el número.'),
    r.missing ? h('p.tip', r.missing) : null, r.phone ? devBox : null, h('h3.sec', 'Qué se levanta'), parts,
    h('div', h('button.link.withic', { type: 'button', onclick: () => { c.parts.push({ id: '', own: true, on: true, label: '', cmd: '' }); drawParts(); parts.lastChild.querySelectorAll('input')[1].focus(); } }, ic('plus'), 'Agregar otro comando')), portBox,
    r.defs.length ? [h('h3.sec', 'Valores de la app'), h('p.hint', 'Déjalos vacíos para usar los del código. Si apuntas a esta PC (127.0.0.1), el celular se conecta solo.'), r.defs.map((n) => field(n, h('input', { type: 'text', value: c.vals[n] || '', spellcheck: false, placeholder: /URL/.test(n) ? 'http://127.0.0.1:8000/api/v1' : '', oninput: (e) => { c.vals[n] = e.target.value; } })))] : null,
    prep ? check(`Instalar antes: ${r.prep.map((p) => p.label).join(' y ')}`, true, (v) => { prep = v; }, r.prep.map((p) => p.cmd).join(' && ')) : null,
    check('Abrir también una terminal en la carpeta', c.term, (v) => { c.term = v; }, 'Para cualquier otro comando.'), out,
  ], [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'), h('button.btn' + (onlySave ? '.pri' : ''), { type: 'button', onclick: () => go(false) }, onlySave ? 'Guardar' : 'Solo guardar'), onlySave ? null : h('button.btn.pri', { type: 'button', onclick: () => go(true) }, ic('play'), 'Levantar')]);
}

const tryOut = (rel) => call('tryOut', rel, webOf(rel).url, nameOf(rel)).catch(showError);
// ---------- botón en el encabezado del proyecto ----------
function upButton(rel) {
  const x = webOf(rel), on = isUp(rel);
  const fl = flJobs(rel), app = ((P[rel] || {}).data || {}).app, wb = (label) => h('button.btn', { id: 'upwin', disabled: L.busy === rel, title: 'Abrir la app en Windows', onclick: () => up(rel, { win: true }) }, ic('windows'), label);
  if (fl.length) return h('div.group', { id: 'up' }, flKeys(fl), !app || fl.length > 1 ? null : onWin(fl[0]) ? (app.android ? h('button.btn', { id: 'upphone', disabled: L.busy === rel, title: 'Abrir también en un celular o emulador', onclick: () => up(rel, { phone: true }) }, ic('phone'), 'Celular') : null) : app.windows ? wb('Windows') : null, h('button.btn.sq', { title: 'Detener', 'aria-label': 'Detener', onclick: () => down(rel) }, ic('stop')));
  return h('div.group', { id: 'up' }, on ? [x ? [h('button.btn.on', { onclick: () => call('local', x.url), title: `Abrir ${x.url}` }, ic('web'), `Abrir :${x.port}`), h('button.btn.sq', { id: 'uptry', title: 'Abrir en Muelle, con sus datos al lado', 'aria-label': 'Abrir en Muelle, con sus datos al lado', onclick: () => tryOut(rel) }, ic('window')) ] : h('button.btn.on', { onclick: () => (upJobs(rel)[0] ? openRun(key(rel, upJobs(rel)[0].id)) : null) }, L.wait[rel] ? 'Levantando…' : 'Corriendo'), h('button.btn.sq', { title: 'Detener', 'aria-label': 'Detener', onclick: () => down(rel) }, ic('stop'))]
    : [h('button.btn', { onclick: () => up(rel), disabled: L.busy === rel, title: 'Ctrl + Shift + S' }, ic('play'), 'Levantar'), app && app.windows ? wb('Windows') : null, h('button.btn.sq', { title: 'Cómo se levanta', 'aria-label': 'Cómo se levanta', onclick: () => upBox(rel, true).catch(showError) }, ic('tune'))]);
}
function drawUp() { const e = $('#up'); if (e && cur) e.replaceWith(upButton(cur)); }
addEventListener('keydown', (e) => { if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 's' && cur && !$('#dlg').open) { e.preventDefault(); up(cur); } });

// ---------- barra derecha: un amarre por puerto ----------
// Cada puerto es un botón que lo abre; el primero es el principal.
const berth = (x, i) => h('button.dockport' + (i ? '' : '.main'), { title: `Abrir ${x.url}`, 'aria-label': `Abrir ${x.kind || x.service} en el puerto ${x.port}`, onclick: () => call('local', x.url) }, h('b', String(x.port)), h('span.cut', x.kind || x.service), i ? null : ic('web'));
const fromText = (l) => { const f = [...new Set(l.map((x) => (x.job ? 'Muelle' : x.from)).filter(Boolean))]; return f.length ? `Desde ${f.join(' y ')}` : 'Desde otra ventana'; };
function moor(name, mark, sub, acts, ports, open) {
  return h('div.moor', h('div.moor-h', h('button.moor-n', { onclick: open, disabled: !open, title: open ? `Ir a ${name}` : name }, mark, h('span.grow', h('b.cut', name), h('small.cut', sub))), acts), h('div.ports', ports));
}
function dockProject(rel) {
  const it = proj(rel), fls = flJobs(rel), fl = fls[0], l = portsOf(rel).filter((x) => x.kind !== 'Flutter').sort((a, b) => (a.kind === 'Vite') - (b.kind === 'Vite') || a.port - b.port), jobs = upJobs(rel), idle = jobs.filter((j) => !fls.includes(j) && !l.some((x) => x.job === key(rel, j.id)));
  const busy = L.wait[rel] || idle.some((j) => j.id === 'local:prep');
  return moor(it ? it.name : rel, it ? tile(it) : null, busy ? (idle.some((j) => j.id === 'local:prep') ? 'Instalando dependencias…' : 'Levantando…') : fls.length > 1 ? `En ${fls.length} dispositivos` : fl ? flText(fl) : l.length ? fromText(l) : isUp(rel) && !jobs.length ? fromText(portsOf(rel)) : 'Desde Muelle',
    [it && webOf(rel) ? h('button.icon', { title: 'Abrir en Muelle, con sus datos al lado', 'aria-label': `Abrir ${nameOf(rel)} en Muelle`, onclick: () => tryOut(rel) }, ic('window')) : null, jobs.length ? h('button.icon', { title: 'Ver lo que responde', 'aria-label': `Ver lo que responde ${nameOf(rel)}`, onclick: () => openRun(key(rel, jobs[0].id)) }, ic('term')) : null, h('button.icon.halt', { title: 'Detener', 'aria-label': `Detener ${nameOf(rel)}`, onclick: () => down(rel) }, ic('stop'))],
    [fls.length > 1 ? fls.map((j) => h('div.flone', h('div.moor-h', ic(onWin(j) ? 'windows' : 'phone'), h('small.grow.cut', flText(j)), h('button.icon.halt', { title: 'Detener', 'aria-label': `Detener en ${flName(j)}`, onclick: () => call('stopJob', rel, j.id) }, ic('stop'))), h('div.flkeys', flKeys(j)))) : fl ? h('div.flkeys', flKeys(fl)) : null, l.map(berth), idle.map((j) => h('button.dockport' + (busy ? '.wait' : ''), { title: 'Ver lo que responde', onclick: () => openRun(key(rel, j.id)) }, h('i.light.' + (busy ? 'run' : 'ok')), h('span.cut', j.label)))], it ? () => select(rel) : null);
}
function toolRow(j) {
  const k = key(j.rel, j.id), url = (j.log.match(/url=(https:\/\/\S+)/) || [])[1];
  return h('div.toolrun', h('i.light.' + (j.on ? 'ok' : j.ok ? 'skip' : 'fail')), h('button.grow', { onclick: () => openRun(k) }, h('span.cut', j.label), url ? h('small.cut', url.replace('https://', '')) : j.on ? null : h('small', 'falló')),
    url && j.on ? h('button.icon', { title: 'Copiar la dirección', 'aria-label': 'Copiar la dirección', onclick: () => navigator.clipboard.writeText(url).then(() => toast('Dirección copiada.')) }, ic('copy')) : null,
    j.on ? h('button.icon', { title: 'Detener', 'aria-label': `Detener ${j.label}`, onclick: () => call('stopJob', j.rel, j.id) }, ic('stop')) : h('button.icon', { title: 'Quitar', 'aria-label': `Quitar ${j.label}`, onclick: () => { delete J[k]; paintRuns(); } }, ic('x')));
}
function drawDock() {
  const d = $('#dock'); if (!d) return;
  const all = L.ports || [], top = d.querySelector('.dock-b')?.scrollTop || 0;
  const rels = [...new Set([...all.filter((x) => x.rel && x.kind && x.kind !== 'ngrok').map((x) => x.rel), ...Object.values(J).filter((j) => j.on && (/^local:/.test(j.id || '') || (isFl(j) && proj(j.rel)))).map((j) => j.rel)])];
  const first = (rel) => Math.min(99999, ...portsOf(rel).filter((x) => x.kind !== 'Vite').map((x) => x.port));
  rels.sort((a, b) => first(a) - first(b));
  const other = all.filter((x) => !x.rel && x.folder), used = new Set(all.map((x) => x.port)), free = L.fixed.filter((f) => !isUp(f.rel) && proj(f.rel));
  const srv = [...new Map(all.filter((x) => x.service).reverse().map((x) => [x.service, x])).values()].reverse(), runs = Object.values(J).filter((j) => isLocal(j) && !/^local:/.test(j.id) && !(j.on && isFl(j) && proj(j.rel)) && (j.on || !j.ok) && !j.stopped), bad = Object.values(J).filter((j) => /^local:/.test(j.id || '') && !j.on && !j.ok && !j.stopped);
  const t = L.tools || { own: [] }, odd = all.filter(isOdd);
  d.replaceChildren(h('div.dock-top'), h('div.dock-b',
    h('section', h('div.dock-h', h('h2.grow', 'Levantado'), h('button.icon', { title: 'Ver todo lo que corre en Muelle', 'aria-label': 'Ver todo lo que corre en Muelle', onclick: () => openRun() }, ic('term')), h('button.icon', { title: 'Asignar puertos', 'aria-label': 'Asignar puertos', onclick: () => settings('ports').catch(showError) }, ic('tune'))),
      L.ports ? null : h('p.hint', 'Revisando los puertos…'), rels.map(dockProject), other.map((x) => moor(x.folder, h('span.moor-f', ic('folder')), fromText([x]), h('button.icon.halt', { title: 'Detener', 'aria-label': `Detener ${x.folder}`, onclick: async () => { if (await confirmBox(`Detener ${x.folder}`, [`Está en el puerto ${x.port}${x.from ? `, desde ${x.from}` : ''}.`], [{ label: 'Detener', value: 1, cls: '.pri' }])) stopOne(x).then(() => setTimeout(readPorts, 600), showError); } }, ic('stop')), berth(x, 0))),
      L.ports && !rels.length && !other.length ? h('p.hint', 'No hay ningún proyecto levantado.') : null, bad.map(badRow),
      picker({ id: 'dock-up', label: 'Levantar un proyecto', value: '', empty: 'Levantar un proyecto', icon: 'play', opts: list.filter((p) => !isUp(p.rel)).sort((a, b) => a.hidden - b.hidden || b.pinned - a.pinned).map((p) => [p.rel, p.name, [(L.fixed.find((f) => f.rel === p.rel) || {}).port && `puerto ${L.fixed.find((f) => f.rel === p.rel).port}`, p.group].filter(Boolean).join(', ')]), on: (v) => { up(v); drawDock(); } })),
    h('section', h('div.dock-h', h('h2.grow', 'Grupos'), h('button.icon', { title: 'Grupo nuevo', 'aria-label': 'Grupo nuevo', onclick: () => groupBox() }, ic('plus'))), L.groups.length ? L.groups.map(groupRow) : h('p.hint', 'Junta proyectos para levantarlos con un solo clic.')),
    free.length ? h('section', h('h2', 'Puertos reservados'), free.map((f) => h('div.berth.off', h('span.port', String(f.port)), h('span.grow.cut', nameOf(f.rel)), used.has(f.port) ? h('small', 'ocupado') : h('button.icon', { title: 'Levantar', 'aria-label': `Levantar ${nameOf(f.rel)}`, onclick: () => up(f.rel) }, ic('play'))))) : null,
    h('section', h('h2', 'Herramientas'), runs.map(toolRow), h('div.tools',
      t.adb ? h('button.btn', { onclick: () => phoneBox() }, ic('phone'), 'Celulares') : null, t.ngrok ? h('button.btn', { onclick: ngrokBox }, ic('share'), 'ngrok') : null, h('button.btn', { onclick: sshBox }, ic('ssh'), 'SSH'),
      t.own.map((x) => h('button.btn', { title: x.cmd, onclick: () => tool('own', x.id), oncontextmenu: (e) => { e.preventDefault(); openMenu(e.clientX, e.clientY, [{ icon: 'x', label: 'Quitar botón', do: async () => { L.tools.own = await call('removeTool', x.id); drawDock(); } }]); } }, ic('play'), h('span.cut', x.label))), h('button.btn.dash', { onclick: toolBox }, ic('plus'), 'Agregar'))),
    odd.length ? h('section', h('h2', 'Otros puertos ocupados'), odd.map(oddRow)) : null,
    srv.length ? h('section', h('h2', 'Servicios'), srv.map((x) => h('div.berth.off', h('span.port', String(x.port)), h('span.grow', x.service)))) : null));
  d.querySelector('.dock-b').scrollTop = top;
}
const badRow = (j) => h('div.toolrun', h('i.light.fail'), h('button.grow', { onclick: () => openRun(key(j.rel, j.id)) }, h('span.cut', `${nameOf(j.rel)}, ${j.label}`), h('small', 'Falló. Ver qué pasó')), h('button.icon', { title: 'Quitar', 'aria-label': 'Quitar', onclick: () => { delete J[key(j.rel, j.id)]; paintRuns(); } }, ic('x')));

// ---------- herramientas ----------
async function tool(kind, arg) { try { const x = await call('prepareTool', kind, arg); if ((J[key(x.rel, x.id)] || {}).on) return openRun(key(x.rel, x.id)); launch(x.rel, x.id, x.label); } catch (e) { showError(e); } }
function ngrokBox() {
  const web = (L.ports || []).filter((x) => (x.rel || x.folder) && x.kind !== 'Vite' && x.kind !== 'ngrok');
  let v = String((web[0] || { port: 8000 }).port);
  dialog('Compartir con ngrok', [h('p', 'Crea una dirección pública de internet para un puerto de esta PC. Cualquiera que la tenga podrá entrar.'), h('div.fld', h('span', 'Puerto'), picker({ label: 'Puerto', value: v, free: true, opts: web.map((x) => [String(x.port), `${x.port}`, x.rel ? nameOf(x.rel) : x.folder]), on: (n) => { v = n; } }))],
    [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'), h('button.btn.pri', { type: 'button', onclick: () => { closeDlg(); tool('ngrok', v); } }, 'Compartir')], true);
}
function sshBox() {
  let v = cfg.hosts.includes(cfg.host) ? cfg.host : cfg.hosts[0] || '';
  dialog('Entrar a un servidor', [h('div.fld', h('span', 'Servidor'), picker({ label: 'Servidor', value: v, free: true, opts: cfg.hosts.map((x) => [x, x]), on: (n) => { v = n; }, empty: 'Elige o escribe uno' })), h('p.hint', 'Se abre en tu terminal.')],
    [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'), h('button.btn.pri', { type: 'button', onclick: () => { closeDlg(); call('sshOpen', v).catch(showError); } }, 'Entrar')], true);
}
const placeOpts = () => [['', 'Carpeta de trabajo'], ...list.map((p) => [p.rel, p.name, p.group])];
function toolBox() {
  const label = h('input', { type: 'text', placeholder: 'Mi comando' }), cmd = h('input.mono', { type: 'text', spellcheck: false, placeholder: 'adb logcat' }), out = h('p.err', { role: 'alert' }); let rel = '';
  dialog('Agregar botón', [field('Nombre', label), field('Comando', cmd), h('div.fld', h('span', 'Dónde se ejecuta'), picker({ label: 'Dónde se ejecuta', value: '', opts: placeOpts(), on: (v) => { rel = v; } })), h('p.hint', 'Para quitarlo después, haz clic derecho sobre el botón.'), out],
    [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'), h('button.btn.pri', { type: 'button', onclick: async () => { try { L.tools.own = await call('addTool', label.value, cmd.value, rel); closeDlg(); drawDock(); } catch (e) { out.textContent = e.message; } } }, 'Agregar')], true);
}

// ---------- página: todo lo que corre ----------
const RUNS = { key: '', rel: '' };
function openRun(k) { RUNS.key = k || RUNS.key; cur = null; view = 'runs'; drawList(); draw(); }
function drawRuns() {
  const l = Object.values(J).filter(isLocal).sort((a, b) => b.on - a.on || b.at - a.at), j = J[RUNS.key] || l[0], k = j && key(j.rel, j.id);
  if (j) RUNS.key = k;
  const cmd = h('input.grow.mono', { type: 'text', id: 'nc', placeholder: 'Cualquier comando', 'aria-label': 'Comando', spellcheck: false });
  const go = async () => { try { let t = cmd.value.trim(), dev = ''; if (RUNS.rel && needsDevice(t)) { const x = await askDevice(RUNS.rel); if (!x) return; t += ` -d ${x.id}`; dev = x.name; } const id = await call('freeCommand', RUNS.rel, t); cmd.value = ''; RUNS.key = key(RUNS.rel, id); launch(RUNS.rel, id, t, dev); } catch (e) { showError(e); } };
  cmd.addEventListener('keydown', (e) => e.key === 'Enter' && go());
  const say = h('input.grow.mono', { type: 'text', id: 'say', placeholder: 'Responder al programa', 'aria-label': 'Responder al programa', spellcheck: false, onkeydown: (e) => { if (e.key === 'Enter') { call('jobInput', j.rel, j.id, e.target.value + '\n'); e.target.value = ''; } } });
  const url = j && j.on && (j.log.match(/https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d+[\w./-]*/) || [])[0];
  return h('div.proj-page', h('header', h('h1', 'En marcha')), h('div.cols.runs',
    h('section.left', { 'aria-label': 'Lo que corre' }, h('div.files', { 'data-keep': 'runs' }, l.length ? l.map((x) => h('div.cmd' + (x === j ? '.sel' : ''), h('button.pick', { onclick: () => { RUNS.key = key(x.rel, x.id); draw(); } }, h('b.cut', x.label), h('small.cut', x.rel ? nameOf(x.rel) : 'Carpeta de trabajo')), x.on ? null : h('span.st.' + (x.ok ? 'ok' : 'bad'), x.stopped ? 'detenido' : x.ok ? 'listo' : 'falló'),
      x.on ? h('button.btn.sq', { title: 'Detener', 'aria-label': `Detener ${x.label}`, onclick: () => call('stopJob', x.rel, x.id) }, ic('stop')) : h('button.icon', { title: 'Quitar', 'aria-label': `Quitar ${x.label}`, onclick: () => { delete J[key(x.rel, x.id)]; paintRuns(); } }, ic('x')))) : h('p.none', 'Aquí verás lo que responde cada proyecto o herramienta que levantes desde Muelle.')),
      h('div.compose', h('h3', 'Ejecutar un comando'), picker({ label: 'Dónde', value: RUNS.rel, opts: placeOpts(), on: (v) => { RUNS.rel = v; } }), h('div.row.tight', cmd, h('button.btn', { onclick: go }, 'Ejecutar')))),
    h('section.right.out', j ? [h('div.bar', h('b.grow.cut', `${j.rel ? nameOf(j.rel) + ', ' : ''}${j.label}`), j.on && isFl(j) ? [h('small.hint', { id: 'flst' }, flText(j)), h('div.group', { id: 'flbar' }, flKeys(j))] : null, url && !isFl(j) ? h('button.btn', { onclick: () => call('local', url) }, ic('web'), 'Abrir') : null),
      h('pre.log.fill', { 'data-end': '', id: 'job' }, j.log || (j.on ? 'Iniciando…' : 'No respondió nada.')), j.on ? h('div.say', say) : null] : h('p.none', 'No hay nada corriendo.'))));
}

// ---------- ajustes: puertos ----------
function setPorts() {
  const st = (SET.np ||= { rel: '', port: '' });
  const put = async (rel, port) => { try { L.fixed = await call('setPort', rel, port); SET.out = ''; SET.np = null; drawDock(); } catch (e) { SET.out = e.message; } draw(); };
  return h('div.form', h('section.block', h('h2', 'Puertos fijos'), h('p.hint', 'Cada proyecto de esta lista usa siempre su puerto. Los demás toman el primero libre desde el 8000, saltando estos.'),
    L.fixed.length ? h('div.rows', L.fixed.map((f) => h('div.berth', { vars: { '--c': proj(f.rel) ? col(proj(f.rel)) : 'var(--field)' } }, h('span.port', String(f.port)), h('b.grow.cut', nameOf(f.rel)), h('button.link', { onclick: () => put(f.rel, null) }, 'Quitar')))) : h('p.none', 'Todavía no hay ninguno.')),
  h('section.block', h('h2', 'Asignar un puerto'), h('div.pair', h('div.fld', h('span', 'Proyecto'), picker({ id: 'np-rel', label: 'Proyecto', value: st.rel, empty: 'Elige un proyecto', opts: list.map((p) => [p.rel, p.name, p.group]), on: (v) => { st.rel = v; } })), field('Puerto', h('input', { type: 'text', id: 'np-port', value: st.port, placeholder: '8004', oninput: (e) => { st.port = e.target.value; } }))),
    h('div.row', h('button.btn.pri', { onclick: () => (st.rel ? put(st.rel, st.port) : ((SET.out = 'Elige un proyecto.'), draw())) }, 'Asignar'), h('p.err', { role: 'alert' }, SET.out))));
}
(async () => { [L.fixed, L.tools] = await Promise.all([call('fixedPorts'), call('tools')]); drawDock(); await readPorts(); })().catch(showError);
