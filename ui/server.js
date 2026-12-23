'use strict';
// Errores (explicar, mandar a OpenCode, copiar), revisión, commits por partes, servidor, sitios y grupos.

// ---------- un error: qué hacer con él ----------
// q dice de dónde sale: { kind: 'run', id } | { kind: 'server', env, error } | { kind: 'ship', env, text, log }
const redraw = (rel) => { if (rel === cur) draw(); };
function problemBtns(rel, k, q, quiet) {
  const p = P[rel], a = (p.help ||= {})[k], sent = (p.sent ||= {})[k], code = a && a.code;
  return [cfg.opencode ? h('button.btn' + (!quiet && code ? '.pri' : ''), { id: 'send-' + k, onclick: () => sendBox(rel, k, q).catch(showError) }, ic('send'), sent ? 'Mandar otra vez' : 'Mandar a OpenCode') : null,
    h('button.btn' + (quiet || a ? '' : '.pri'), { id: 'ask-' + k, disabled: a === 'wait', onclick: () => explain(rel, k, q) }, ic('spark'), a && a !== 'wait' ? 'Preguntar otra vez' : 'Preguntar cómo arreglarlo'),
    h('button.btn', { onclick: async () => { try { const r = await call('problem', rel, { ...q, help: a === 'wait' ? null : a }); await navigator.clipboard.writeText(r.text); toast('Informe copiado. Pégalo en el chat donde lo vayas a corregir.'); } catch (e) { showError(e); } } }, ic('copy'), 'Copiar informe')];
}
async function explain(rel, k, q) {
  const p = P[rel]; p.help = { ...p.help, [k]: 'wait' }; redraw(rel);
  try { p.help[k] = await call('explain', rel, q); } catch (e) { delete p.help[k]; showError(e); }
  redraw(rel);
}
const ticks = (t) => t.split(/`([^`\n]+)`/).map((x, i) => (i % 2 ? h('code', x) : x));
function helpBlock(p, k) {
  const a = (p.help || {})[k], sent = (p.sent || {})[k];
  return [sent ? h('p.tip.calm', `Enviado a OpenCode, en "${sent}". Los cambios aparecerán en la pestaña Cambios.`) : null,
    a === 'wait' ? h('section.help', { role: 'status' }, h('p.hint', 'La IA está leyendo el error. Puedes seguir usando Muelle.'))
      : a ? h('section.help', h('h3', ticks(a.problem)), a.why ? h('p', ticks(a.why)) : null, a.steps.length ? [h('h3', 'Cómo arreglarlo'), h('ol.todo-l', a.steps.map((s) => h('li', ticks(s))))] : null) : null];
}

// ---------- mandar a una sesión de OpenCode ----------
let OCM = null; // modelos de OpenCode, se piden una sola vez
async function ocModels() { return (OCM ||= await call('ocModels')); }
const priceOf = (m) => (m.in === null ? 'usa tu sesión de Claude' : m.in || m.out ? `US$${m.in} y US$${m.out} por millón de tokens` : m.provider === 'opencode' ? 'gratis, con límite de uso' : /free/i.test(m.id) ? 'gratis' : 'incluido en tu plan');
const rank = (m) => (m.in === null ? 1e6 : m.in + m.out);
const modelOpts = (l) => [...l].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)).map((m) => [m.id, m.name, `${m.provider}, ${priceOf(m)}`]);
async function sendBox(rel, k, q) {
  const p = P[rel], a = p.help[k];
  const out = h('p.err', { role: 'alert' }), text = h('textarea.report', { 'aria-label': 'Mensaje' }), who = h('div.fld', h('span', 'Sesión'), h('p.hint', 'Buscando tus sesiones de este proyecto…')), what = h('div.fld', h('span', 'Modelo'), h('p.hint', '…'));
  const go = h('button.btn.pri', { type: 'button', disabled: true }, ic('send'), 'Enviar');
  dialog('Mandar a OpenCode', [h('p.hint', 'Llega como un mensaje tuyo. OpenCode corrige en esa sesión y los cambios quedan sin commit para que los revises.'), h('div.pair.eq', who, what), h('div.fld', h('span', 'Mensaje'), text), out], [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'), go]);
  let ses = '', model = cfg.ai.fix || '', l = [], r;
  try { [r, l] = await Promise.all([call('problem', rel, { ...q, help: a === 'wait' ? null : a }), call('ocSessions', rel)]); } catch (e) { out.textContent = e.message; who.lastChild.textContent = ''; what.lastChild.textContent = ''; return; }
  text.value = r.text; ses = l[0] ? l[0].id : '';
  who.replaceChildren(h('span', 'Sesión'), picker({ id: 'oc-s', label: 'Sesión', value: ses, wrap: true, opts: [...l.map((s) => [s.id, s.title, s.busy ? 'trabajando ahora; el mensaje espera su turno' : ago(s.at)]), ['', 'Sesión nueva', 'Empieza sin contexto y gasta menos']], on: (v) => { ses = v; } }));
  const models = (list) => what.replaceChildren(h('span', 'Modelo'), picker({ id: 'oc-m', label: 'Modelo', value: model, opts: [['', 'El que ya usa la sesión'], ...list], on: (v) => { model = v; } }));
  models(model ? [[model, model]] : []); ocModels().then((x) => models(modelOpts(x)), () => {});
  go.disabled = false;
  go.onclick = async () => {
    go.disabled = true; out.textContent = '';
    try {
      const x = await call('ocSend', rel, { session: ses, model, text: text.value, title: r.title });
      p.sent = { ...p.sent, [k]: ses ? l.find((s) => s.id === ses).title : r.title }; closeDlg(); redraw(rel);
      toast(x.queued ? 'Enviado. OpenCode lo hará cuando termine lo que está haciendo.' : 'Enviado. OpenCode ya está trabajando en eso.', { label: 'Abrir OpenCode', action: () => call('ocOpen').catch(showError) });
    } catch (e) { out.textContent = e.message; go.disabled = false; }
  };
}

// ---------- revisar antes de subir ----------
const findRow = (f) => h('div.work.find', h('i.light.' + (f.level === 'bad' ? 'fail' : 'run')), h('span.grow', h('b', f.what), h('small', `${f.file}${f.line ? `, línea ${f.line}` : ''}`), f.text ? h('code.cut', f.text) : null));
// Reglas locales, sin IA. Si hay algo, pregunta; devuelve si se sigue adelante.
async function reviewFirst(rel, files, web) {
  let l; try { l = await call('review', rel, files); } catch { return true; }
  if (!l.some((x) => x.level === 'bad') && !(web && l.length)) return true;
  return new Promise((ok) => {
    let v = false; onClose = () => ok(v);
    dialog('Antes de subir, mira esto', [web ? h('p', `Al subir se actualiza ${web}.`) : null, h('div.rows', l.map(findRow))], [h('div.grow'), h('button.btn', { type: 'button', onclick: () => { v = true; closeDlg(); } }, 'Subir de todos modos'), h('button.btn.pri', { type: 'button', onclick: closeDlg }, 'Volver y corregir')]);
    $('#dlg .dlg-f').lastChild.focus(); // Enter no debe subir
  });
}
async function reviewBox() {
  const rel = cur, files = picked(P[rel]), box = h('div.rows', h('p.hint', 'Revisando…')), ai = h('div.rows');
  const ask = h('button.btn', { type: 'button', onclick: async () => {
    ask.disabled = true; ai.replaceChildren(h('p.hint', { role: 'status' }, 'La IA está leyendo los cambios…'));
    try { const l = await call('reviewAi', rel, files); ai.replaceChildren(h('h3.sec', 'Lo que ve la IA'), ...(l.length ? l.map((x) => h('div.work.find', h('i.light.run'), h('span.grow', h('span', ticks(x.what)), h('small', x.file)))) : [h('p.hint', 'No encontró problemas.')])); } catch (e) { ai.replaceChildren(h('p.err', e.message)); }
    ask.disabled = false;
  } }, ic('spark'), 'Revisar también con IA');
  dialog(`Revisar ${plural(files.length, 'archivo', 'archivos')}`, [h('p.hint', 'Busca restos de depuración, claves escritas en el código y conflictos a medias. Esta parte no usa IA.'), box, ai], [ask, h('div.grow'), h('button.btn.pri', { type: 'button', onclick: closeDlg }, 'Cerrar')]);
  try { const l = await call('review', rel, files); box.replaceChildren(...(l.length ? l.map(findRow) : [h('p.none', 'Nada raro en estos cambios.')])); } catch (e) { box.replaceChildren(h('p.err', e.message)); }
}

// ---------- dividir en varios commits ----------
async function splitBox() {
  const rel = cur, files = picked(P[rel]); let g = null;
  if (!(await act('La IA está agrupando los cambios', async () => { g = await call('split', rel, files); })) || !g || rel !== cur) return;
  g = g.map((x) => ({ ...x, on: !!x.message }));
  const box = h('div.groups'), go = h('button.btn.pri', { type: 'button' });
  const paint = () => {
    const n = g.filter((x) => x.on && x.files.length).length;
    go.textContent = `Hacer ${plural(n, 'commit', 'commits')}`; go.disabled = !n;
    box.replaceChildren(...g.filter((x) => x.files.length).map((x) => h('section.grp' + (x.on ? '' : '.no'), h('div.row.tight', h('input', { type: 'checkbox', checked: x.on, 'aria-label': 'Hacer este commit', onchange: (e) => { x.on = e.target.checked; paint(); } }), h('input.grow', { type: 'text', value: x.message, placeholder: 'Sin agrupar: escribe un mensaje si lo quieres', 'aria-label': 'Mensaje', oninput: (e) => { x.message = e.target.value; } })),
      h('details', { open: x.files.length < 7 }, h('summary', plural(x.files.length, 'archivo', 'archivos')), h('ul.stat', x.files.map((f) => h('li', h('span.grow.cut', { title: f }, f), h('button.icon', { type: 'button', title: 'Sacar de este commit', 'aria-label': `Sacar ${f}`, onclick: () => { x.files = x.files.filter((y) => y !== f); paint(); } }, ic('x')))))))));
  };
  paint();
  go.onclick = async () => {
    const l = g.filter((x) => x.on && x.files.length); if (l.some((x) => !x.message.trim())) return toast('Hay un commit sin mensaje.', { bad: true });
    closeDlg();
    let done = 0;
    await act('Haciendo los commits', async (p) => {
      try { for (const x of l) { phase(p, rel, `Commit ${done + 1} de ${l.length}`); await call('commit', rel, files.filter((f) => x.files.includes(f.path)), x.message); done++; } } catch (e) { e.message = `${done ? `Se hicieron ${done} de ${l.length} commits. ` : ''}${e.message}`; throw e; }
      p.on.clear(); p.off.clear(); p.commit = null; toast(`${plural(done, 'commit hecho', 'commits hechos')}. Cuando quieras, súbelos a GitHub.`);
    });
  };
  dialog('Dividir en varios commits', [h('p.hint', 'Cambia los mensajes, quita archivos o desmarca lo que no quieras. Lo que saques queda sin commit. No se sube nada todavía.'), box], [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'), go]);
}

// ---------- workflows que no se detienen ----------
function flowNotes(p, busy) {
  return p.data.flows.filter((f) => !f.stop || !f.backup).map((f) => h('div.note', ic('shield'), h('span.grow', !f.stop ? `Si un comando falla en el servidor, GitHub puede marcar este despliegue como bueno.${f.backup ? '' : ' Tampoco respalda la base de datos antes de migrar.'}` : 'Este despliegue migra la base de datos sin respaldarla antes.'),
    h('button.link', { disabled: busy, onclick: () => flowBox(f) }, 'Corregir')));
}
function flowBox(f) {
  const rel = cur, w = { stop: !f.stop, backup: !f.backup };
  const opt = (k, t, s) => (w[k] ? h('label.opt', h('input', { type: 'checkbox', checked: true, onchange: (e) => { w[k] = e.target.checked; } }), h('span', t, h('small', s))) : null);
  dialog('Corregir el despliegue', [h('p', `Se cambia ${f.file} en esta PC. Tú revisas el cambio, haces el commit y lo subes; al subirlo, GitHub despliega ya con la corrección.`),
    opt('stop', 'Detenerse si algo falla', 'Un error que antes pasaba en silencio ahora saldrá en rojo.'), opt('backup', 'Respaldar la base de datos antes de migrar', 'Guarda las últimas 5 copias en el servidor, en respaldos-muelle, fuera de la carpeta pública. Solo MySQL. Si el respaldo falla, no se migra.')],
  [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'), h('button.btn.pri', { type: 'button', onclick: async () => { closeDlg(); try { await call('fixFlow', rel, f.file, w); P[rel].tab = 'diff'; P[rel].file = f.file; await refresh(rel); toast('Listo. Revisa el cambio y haz el commit.'); } catch (e) { showError(e); } } }, 'Corregir')], true);
}

// ---------- despliegues que llevan tiempo fallando ----------
function trouble(rel) {
  const l = ((A[rel] || {}).list || []).filter((r) => !alive(r.state)), out = [];
  for (const k of new Set(l.map((r) => r.name + '|' + r.branch))) {
    const g = l.filter((r) => r.name + '|' + r.branch === k && ['ok', 'fail'].includes(r.state)); if (!g.length || g[0].state !== 'fail') continue;
    const i = g.findIndex((r) => r.state === 'ok'), first = i < 0 ? g.at(-1) : g[i - 1];
    if (localStorage.getItem('visto:' + rel) === String(g[0].id)) continue;
    out.push({ rel, run: g[0], n: i < 0 ? g.length : i, days: Math.floor((Date.now() - first.at) / DAY), more: i < 0 });
  }
  return out.sort((a, b) => b.run.at - a.run.at);
}
const troubleText = (t) => `${t.days > 0 ? `lleva ${plural(t.days, 'día', 'días')} sin desplegar bien` : 'falló el último despliegue'} en ${t.run.branch}${t.n > 1 ? `, ${t.more ? 'al menos ' : ''}${t.n} fallos seguidos` : ''}`;
function troubleBlock(vis) {
  const l = vis.map((p) => trouble(p.rel)[0]).filter(Boolean);
  if (!l.length) return null;
  return h('section.block.alarm', h('h2', l.length === 1 ? 'Un proyecto no se está desplegando' : `${l.length} proyectos no se están desplegando`), h('div.rows', l.map((t) => h('div.work', tile(proj(t.rel)), h('button.grow', { onclick: () => { const p = (P[t.rel] ||= fresh()); p.run = t.run.id; select(t.rel, 'actions'); } }, h('b.cut', proj(t.rel).name), h('small.two', cap(troubleText(t)))), h('button.link', { title: 'No avisar hasta que vuelva a fallar', onclick: () => { localStorage.setItem('visto:' + t.rel, String(t.run.id)); draw(); } }, 'Ocultar')))));
}

// ---------- sitios ----------
let SITES = [];
const certDays = (s) => (s.cert ? Math.floor((s.cert - Date.now()) / DAY) : null);
function siteText(s) { const c = certDays(s); return !s.up ? s.why : c !== null && c < 15 ? `El certificado vence en ${plural(c, 'día', 'días')}` : `${(s.ms / 1000).toFixed(1).replace('.', ',')} s`; }
const siteState = (s) => (!s.up ? 'fail' : (certDays(s) !== null && certDays(s) < 15) || s.ms > 4000 ? 'run' : 'ok');
function sitesBlock(vis) {
  const on = new Set(vis.map((p) => p.rel)), l = SITES.filter((s) => on.has(s.rel)).sort((a, b) => ['fail', 'run', 'ok'].indexOf(siteState(a)) - ['fail', 'run', 'ok'].indexOf(siteState(b)) || b.ms - a.ms);
  if (!l.length) return null;
  const odd = l.filter((s) => siteState(s) !== 'ok').length, shown = V.allSites ? l : l.slice(0, Math.max(5, Math.min(odd, 12)));
  return h('section.block', h('div.sec-h', h('h2.grow', 'Sitios'), h('span.hint', odd ? `${plural(odd, 'necesita', 'necesitan')} atención` : 'Todos responden')), h('div.rows', shown.map((s) => h('button.work', { onclick: () => select(s.rel, 'server') }, h('i.light.' + siteState(s)), h('span.grow.cut', s.domain), h('span.when', siteText(s))))),
    l.length > shown.length || V.allSites ? h('button.link', { onclick: () => { V.allSites = !V.allSites; draw(); } }, V.allSites ? 'Ver menos' : `Ver los ${l.length}`) : null);
}
window.muelle.on('sites', (l) => { SITES = l; if (onPanel() || (cur && P[cur].tab === 'server')) draw(); });

// ---------- pestaña Servidor ----------
async function loadServer(force) {
  const rel = cur, p = P[rel], e = p.data && (p.data.envs.find((x) => x.id === p.env) || p.data.envs[0]);
  if (!e || !e.host || !e.path) return;
  p.srv ||= {}; if (p.srv[e.id] && !force) return;
  p.srv[e.id] = 'wait'; redraw(rel);
  try { p.srv[e.id] = { ...(await call('server', rel, e.id)), at: Date.now() }; } catch (x) { p.srv[e.id] = { fail: x }; }
  redraw(rel);
}
const bytes = (n) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.ceil(n / 1000)} KB`);
function serverPane(p, busy) {
  const { envs, sites } = p.data, e = envs.find((x) => x.id === p.env) || envs[0], s = e && (p.srv || {})[e.id], ok = s && s !== 'wait' && !s.fail;
  const state = h('section.block', h('div.sec-h', h('h2.grow', 'Sitio'), h('button.link', { onclick: () => call('checkSites', cur).catch(showError) }, 'Revisar ahora')),
    sites.length ? h('div.rows', sites.map((d) => { const x = SITES.find((y) => y.domain === d), c = x && certDays(x); return h('button.work', { title: `Abrir ${d}`, onclick: () => call('site', d) }, h('i.light' + (x ? '.' + siteState(x) : '')), h('span.grow', h('b.cut', d), h('small', !x ? 'Todavía no se ha revisado' : [x.up ? `Responde en ${(x.ms / 1000).toFixed(1).replace('.', ',')} s` : x.why, c !== null ? (c < 0 ? 'certificado vencido' : `certificado hasta en ${plural(c, 'día', 'días')}`) : ''].filter(Boolean).join(', '))), ic('web')); })) : h('p.none', 'No hay ningún dominio en este proyecto.'));
  if (!e || !e.host || !e.path) return h('div.page', { 'data-keep': 'server' }, h('div.split.ship', h('div', h('section.block', h('h2', 'Falta decir cuál es el servidor'), h('p.hint', 'Con eso puedes ver aquí los errores de Laravel, comparar el .env y volver a una versión anterior.'), h('div', h('button.btn.pri', { onclick: () => editEnv(e) }, e ? 'Completar servidor' : 'Agregar destino')))), h('div', state)));
  const E = ok ? s.errors : [], sel = E.find((x) => x.id === p.err), v = ok ? s.env : null, li = (l) => h('div.vars', l.map((k) => h('code', k)));
  return h('div.page', { 'data-keep': 'server' },
    h('div.head', envs.length > 1 ? h('div.dests.grow', envs.map((x) => h('button', { 'aria-pressed': String(x.id === e.id), onclick: () => { p.env = x.id; draw(); loadServer(); } }, h('b', x.name), h('small', x.domain || x.path)))) : h('p.lead.grow', e.domain || e.path), h('button.btn', { disabled: s === 'wait', onclick: () => loadServer(true) }, ic('sync'), s === 'wait' ? 'Leyendo el servidor…' : 'Actualizar')),
    s && s.fail ? h('div.note.bad', h('span.grow', s.fail.message), s.fail.kind === 'key' ? h('button.link', { onclick: () => keySetup(e) }, 'Entrar sin contraseña') : null) : null,
    ok && s.info.APP_DEBUG === 'true' && e.production ? h('div.note.bad', h('span.grow', 'APP_DEBUG está activado en producción: si algo falla, cualquiera puede ver datos internos del sitio. Cámbialo a false en el .env del servidor.')) : null,
    ok && s.dirty.length ? h('div.note', h('span.grow', `${plural(s.dirty.length, 'archivo fue modificado', 'archivos fueron modificados')} a mano en el servidor: ${s.dirty.slice(0, 3).map((x) => x.slice(3)).join(', ')}${s.dirty.length > 3 ? '…' : ''}. Pueden hacer fallar el próximo despliegue.`)) : null,
    h('div.split.ship',
      h('div', h('section.block', h('div.sec-h', h('h2.grow', 'Errores recientes'), ok ? h('span.hint', `leído ${ago(s.at)}`) : null),
        !ok ? h('p.none', s === 'wait' ? 'Leyendo laravel.log…' : 'Todavía no se ha leído el servidor.') : !E.length ? h('p.none', 'El registro de Laravel no tiene errores recientes.')
          : h('div.rows', E.map((x) => [h('button.work' + (x === sel ? '.open' : ''), { id: 'e' + x.id, 'aria-expanded': String(x === sel), onclick: () => { p.err = x === sel ? null : x.id; draw(); } }, h('span.grow', h('span.two', x.msg), h('small.cut', x.file || 'Sin archivo del proyecto')), x.count > 1 ? h('span.n', { title: `${x.count} veces` }, String(x.count)) : null, h('span.when', ago(new Date(x.last.replace(' ', 'T')).getTime()))),
            x === sel ? h('div.errbox', h('div.row', problemBtns(cur, 'e' + x.id, { kind: 'server', env: e.id, error: x })), helpBlock(p, 'e' + x.id), h('pre.log', x.trace)) : null])))),
      h('div', state,
        ok && s.versions.length ? h('section.block', h('h2', 'Versiones en el servidor'), h('div.rows', s.versions.slice(0, 6).map((x, i) => h('div.work', h('span.grow', h('span.two', x.subject), h('small', `${x.hash.slice(0, 7)}, ${ago(x.at)}`)), i ? h('button.link', { disabled: busy, onclick: () => backBox(e, x, s) }, 'Volver a esta') : h('span.st.ok', 'Actual'))))) : null,
        v ? h('section.block', h('h2', 'Variables del .env'), h('p.hint', 'Se comparan solo los nombres. Los valores no salen del servidor.'), !v.has ? h('p.none', 'Este proyecto no tiene .env en esta PC.') : !v.missing.length && !v.empty.length ? h('p.none', 'No falta ninguna en el servidor.') : [v.missing.length ? [h('h3.sec', 'Faltan en el servidor'), li(v.missing)] : null, v.empty.length ? [h('h3.sec', 'Están vacías en el servidor'), li(v.empty)] : null],
          v.extra.length ? h('details', h('summary', `${v.extra.length} solo están en el servidor`), li(v.extra)) : null) : null,
        ok ? h('section.block', h('h2', 'Respaldos de la base de datos'), s.backups.length ? h('div.rows', s.backups.map((b) => h('div.work', h('span.grow.cut', { title: b.file }, b.file.replace(/^.*-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)\d\d\.sql\.gz$/, '$3/$2/$1, $4:$5')), h('span.when', bytes(b.size))))) : h('p.none', 'Se crea uno antes de cada migración que hagas desde Muelle.'), s.disk ? h('p.hint', `Disco del servidor usado: ${s.disk}`) : null) : null)));
}
async function backBox(e, x, s) {
  const rel = cur, p = P[rel];
  if (!(await confirmBox('Volver a una versión anterior', [`${e.domain || e.path} volverá al commit ${x.hash.slice(0, 7)}: "${x.subject}".`, `Solo cambia el código. La base de datos queda como está${s.backups.length ? '; los respaldos siguen en el servidor' : ''}. Si esa versión no conoce las tablas nuevas, algo podría fallar.`, 'El siguiente despliegue vuelve a traer lo último de GitHub.'], [{ label: 'Volver a esta versión', value: 1, cls: '.pri' }]))) return;
  p.log = '';
  if (await act('Volviendo a la versión anterior', async () => { const r = await call('back', rel, e.id, x.hash); toast(`${proj(rel).name}: el servidor quedó en ${r.commit}.`); })) { await reloadProjects(); if (rel === cur) loadServer(true); }
}

// ---------- grupos para levantar ----------
async function upGroup(g) {
  const l = g.rels.filter((r) => proj(r) && !isUp(r));
  if (!l.length) return toast(`${g.name}: todo está levantado.`);
  for (const rel of l) try {
    const r = await call('recipe', rel);
    if (!r.parts.some((x) => x.on) || (r.phone && !r.device)) { toast(`${nameOf(rel)}: elige primero cómo se levanta.`, { label: 'Elegir', action: () => upBox(rel, true).catch(showError) }); continue; }
    await begin(rel, { prep: r.prep.length > 0 });
  } catch (e) { showError(e); }
}
async function downGroup(g) { for (const r of g.rels) if (isUp(r)) await down(r); }
function groupRow(g) {
  const l = g.rels.filter(proj), n = l.filter(isUp).length;
  return h('div.grow-row', h('button.moor-n', { title: 'Cambiar el grupo', onclick: () => groupBox(g) }, h('span.grow', h('b.cut', g.name), h('small', n ? `${n} de ${l.length} levantados` : plural(l.length, 'proyecto', 'proyectos')))),
    n ? h('button.icon.halt', { title: 'Detener el grupo', 'aria-label': `Detener ${g.name}`, onclick: () => downGroup(g) }, ic('stop')) : null, n < l.length ? h('button.icon', { title: 'Levantar el grupo', 'aria-label': `Levantar ${g.name}`, onclick: () => upGroup(g) }, ic('play')) : null);
}
function groupBox(g) {
  const on = new Set(g ? g.rels : []), name = h('input', { type: 'text', value: g ? g.name : '', placeholder: 'Facturación' }), out = h('p.err', { role: 'alert' });
  const put = async (fn) => { try { L.groups = await fn(); closeDlg(); drawDock(); } catch (e) { out.textContent = e.message; } };
  dialog(g ? 'Cambiar grupo' : 'Grupo nuevo', [field('Nombre', name), h('p.hint', 'Los proyectos que se levantan juntos, cada uno en su puerto.'), h('div.rows.pick-l', [...list].sort((a, b) => on.has(b.rel) - on.has(a.rel) || a.hidden - b.hidden).map((p) => h('label.work', h('input', { type: 'checkbox', checked: on.has(p.rel), onchange: (e) => { e.target.checked ? on.add(p.rel) : on.delete(p.rel); } }), tile(p), h('span.grow.cut', p.name)))), out],
    [g ? h('button.link', { type: 'button', onclick: () => put(() => call('removeGroup', g.id)) }, 'Quitar grupo') : null, h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'), h('button.btn.pri', { type: 'button', onclick: () => put(() => call('saveGroup', { id: g && g.id, name: name.value, rels: [...on] })) }, 'Guardar')], true);
}

// ---------- actualización ----------
let UPDATE = null;
window.muelle.on('update', (u) => { UPDATE = u; drawList(); });
const updateBtn = () => (UPDATE ? h('button.side-btn.fresh', { disabled: !!UPDATE.busy, onclick: updateBox }, ic('download'), h('span.grow', UPDATE.busy ? 'Descargando…' : 'Actualizar Muelle'), h('small', UPDATE.version)) : null);
function updateBox() {
  const u = UPDATE, go = async () => {
    closeDlg(); u.busy = true; drawList();
    try { await call('install'); } catch (e) { showError(e); }
    u.busy = false; drawList();
  };
  dialog(`Actualizar a la ${u.version}`, [u.title ? h('p', h('b', u.title)) : null, u.changes && u.changes.length ? h('ul.changes', u.changes.map((c) => h('li', c))) : null,
    h('p.hint', u.manual ? 'Esta versión trae cambios internos y hay que bajarla completa: descomprime el ZIP y reemplaza la carpeta app. Tu configuración se conserva.' : 'Muelle la descarga, se cierra y se vuelve a abrir sola. Tu configuración se conserva.')],
  [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Ahora no'), h('button.btn.pri', { type: 'button', onclick: go }, u.manual ? 'Abrir la descarga' : 'Actualizar ahora')], true);
}
