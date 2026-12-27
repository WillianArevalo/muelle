'use strict';
// Panel de datos de la ventana de pruebas: ver, editar y borrar lo que guarda la página, y revisar sus peticiones.
const PD = { tab: 'local', d: null, sig: '', q: '', marks: new Set(), ed: null, undo: null, only: 'data', reqs: [], req: null, seen: -1, err: '' };
const TABS = [['local', 'Local Storage'], ['session', 'Session Storage'], ['cookies', 'Cookies'], ['net', 'Peticiones']];
const ask = async (what, arg) => { const r = await window.prueba.data(what, arg); if (r.error) throw Error(r.error); return r.value; };
const many = (n, a, b) => `${n} ${n === 1 ? a : b}`;
const weigh = (n) => (n < 1000 ? `${n} B` : n < 1e6 ? `${(n / 1000).toFixed(1)} KB` : `${(n / 1e6).toFixed(1)} MB`);
const store = () => PD.tab === 'local' || PD.tab === 'session', noun = () => (PD.tab === 'cookies' ? ['cookie', 'cookies'] : ['dato', 'datos']);

// ---------- JSON ----------
// Solo se acomoda si al volver a juntarlo queda idéntico: así un número muy largo no pierde cifras.
function pretty(v) { try { const j = JSON.parse(v); if (j && typeof j === 'object' && JSON.stringify(j) === v) return JSON.stringify(j, null, 2); } catch {} return null; }
const isJson = (v) => { try { const j = JSON.parse(v); return !!j && typeof j === 'object'; } catch { return false; } };
// Quita los espacios de fuera de los textos, sin tocar los valores.
const tight = (v) => v.replace(/"(?:[^"\\]|\\.)*"|\s+/g, (m) => (m[0] === '"' ? m : ''));

// ---------- piezas fijas ----------
// Cada parte se actualiza por separado para no perder lo que se está escribiendo.
const pdTabs = h('nav.pd-tabs', { 'aria-label': 'Datos' }), pdActs = h('div.row'), pdDone = h('div.pd-done', { role: 'status' }), pdList = h('div.tb-wrap.pd-list'), pdEdit = h('section.pd-edit', { hidden: true });
const pdFind = h('input.grow', { type: 'text', id: 'pdq', placeholder: 'Buscar', 'aria-label': 'Buscar', spellcheck: false, oninput: (e) => { PD.q = e.target.value; PD.marks.clear(); pdPaint(); } });
const panel = h('aside.pd', { 'aria-label': 'Datos de la página' }, pdTabs, h('div.pd-bar', pdFind, pdActs), pdDone, pdList, pdEdit);

const rows = () => {
  const q = PD.q.trim().toLowerCase(), d = PD.d; if (!d) return [];
  return (PD.tab === 'cookies' ? d.cookies.map((c) => ({ id: c.id, k: c.name, v: c.value, c })) : d[PD.tab].map(([k, v]) => ({ id: k, k, v }))).filter((r) => !q || (r.k + '\n' + r.v).toLowerCase().includes(q));
};
const reqRows = () => { const q = PD.q.trim().toLowerCase(); return PD.reqs.filter((x) => (PD.only === 'bad' ? x.bad : PD.only === 'all' || x.data || x.bad) && (!q || `${x.method} ${x.code} ${x.url}`.toLowerCase().includes(q))); };
async function pdLoad() {
  if (!st || st.side !== 'data') return; if (PD.busy) { PD.again = true; return; } PD.busy = true; let same = false;
  try {
    if (PD.tab === 'net') { PD.seen = st.seen; PD.reqs = await ask('reqs'); PD.err = ''; }
    const d = await ask('read'), sig = JSON.stringify(d); PD.err = '';
    if (sig !== PD.sig) { PD.d = d; PD.sig = sig; } else same = PD.tab !== 'net';
  } catch (e) { PD.err = e.message; }
  PD.busy = false; if (!same || PD.err) pdPaint(); if (PD.again) { PD.again = false; await pdLoad(); }
}
function pdTab(t, only) { if (PD.tab !== t) { Object.assign(PD, { tab: t, q: '', req: null, undo: null }); PD.marks.clear(); pdFind.value = ''; pdClose(); pdList.scrollTop = 0; } if (only) PD.only = only; pdPaint(); pdLoad(); }

// ---------- lista ----------
function pdPaint() {
  const d = PD.d, count = { local: d ? d.local.length : 0, session: d ? d.session.length : 0, cookies: d ? d.cookies.length : 0, net: st.bad };
  pdTabs.replaceChildren(...TABS.map(([id, label]) => h('button', { 'aria-current': String(PD.tab === id), 'data-tab': id, onclick: () => pdTab(id) }, label, count[id] ? h('small' + (id === 'net' ? '.no' : ''), String(count[id])) : null)));
  const net = PD.tab === 'net', l = net ? reqRows() : rows(), n = PD.marks.size;
  pdActs.replaceChildren(...(net ? [h('div.seg', [['data', 'Datos'], ['bad', 'Fallidas'], ['all', 'Todas']].map(([v, t]) => h('button', { 'aria-pressed': String(PD.only === v), onclick: () => { PD.only = v; pdPaint(); } }, t))), h('button.icon', { title: 'Vaciar la lista', 'aria-label': 'Vaciar la lista', disabled: !PD.reqs.length, onclick: async () => { PD.req = null; pdClose(); await ask('clearReqs').catch(say); pdLoad(); } }, ic('eraser'))]
    : [n ? h('button.btn.danger', { id: 'pddel', onclick: () => pdDrop([...PD.marks]) }, ic('trash'), `Borrar ${n}`) : h('button.btn', { id: 'pdnew', disabled: !d || !d.origin, onclick: () => pdForm() }, ic('plus'), 'Agregar')]));
  pdDone.replaceChildren(...(PD.undo ? [h('span.grow', PD.undo.text), h('button.link', { id: 'pdundo', onclick: pdUndo }, 'Deshacer'), h('button.link', { onclick: () => { PD.undo = null; pdPaint(); go('reload'); } }, 'Recargar página'), h('button.icon', { 'aria-label': 'Cerrar aviso', onclick: () => { PD.undo = null; pdPaint(); } }, ic('x'))] : [])); pdDone.hidden = !PD.undo;
  const top = pdList.scrollTop; pdList.replaceChildren(PD.err ? h('p.tip', PD.err) : !l.length ? h('p.none', PD.q ? 'Nada coincide con lo que buscas.' : net ? (st.net ? (PD.only === 'bad' ? 'Ninguna petición ha fallado.' : 'Aquí salen las peticiones que hace la página. Úsala o recárgala.') : 'No pude escuchar las peticiones. Cierra las herramientas de Chromium y recarga.') : d && !d.origin ? 'La página no está abierta.' : PD.tab === 'cookies' ? 'Este proyecto no tiene cookies.' : 'La página no guarda nada aquí.') : net ? netTable(l) : dataTable(l)); pdList.scrollTop = top;
}
function dataTable(l) {
  const ck = PD.tab === 'cookies', all = l.every((r) => PD.marks.has(r.id)), box = (on, label, set) => h('input', { type: 'checkbox', checked: on, 'aria-label': label, onclick: (e) => e.stopPropagation(), onchange: (e) => { set(e.target.checked); pdPaint(); } });
  return h('table.tb-grid', h('thead', h('tr', h('th.pickc', box(all, 'Marcar todo', (on) => l.forEach((r) => (on ? PD.marks.add(r.id) : PD.marks.delete(r.id))))), h('th', h('span', ck ? 'Nombre' : 'Clave')), h('th', h('span', 'Valor')), h('th', h('span', ck ? 'Vence' : 'Tamaño')))),
    h('tbody', l.map((r) => h('tr.can' + (PD.marks.has(r.id) ? '.sel' : '') + (PD.ed && PD.ed.id === r.id ? '.now' : ''), { tabIndex: 0, onclick: () => pdForm(r), onkeydown: (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) pdForm(r); } }, h('td.pickc', { onclick: (e) => e.stopPropagation() }, box(PD.marks.has(r.id), `Marcar ${r.k}`, (on) => (on ? PD.marks.add(r.id) : PD.marks.delete(r.id)))), h('td.pd-k', { title: r.k }, r.k || h('span.nil', 'sin nombre')), h('td.pd-v', r.v === '' ? h('span.nil', 'vacío') : r.v.slice(0, 300)), h('td.nil', ck ? until(r.c) : weigh(new Blob([r.v]).size))))));
}
function until(c) { if (!c.expirationDate) return 'Al cerrar'; const m = (c.expirationDate * 1000 - Date.now()) / 60000; return m < 1 ? 'Ya' : m < 90 ? `${Math.round(m)} min` : m < 2880 ? `${Math.round(m / 60)} horas` : `${Math.round(m / 1440)} días`; }
const pathOf = (u) => { try { const x = new URL(u), y = new URL(st.url); return (x.origin === y.origin ? '' : x.host) + x.pathname + x.search; } catch { return u; } };
const codeOf = (x) => (x.state === 'run' ? '…' : x.state === 'off' ? 'Cancelada' : x.code || 'Error'), took = (ms) => (ms === undefined ? '' : ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);
const netTable = (l) => h('table.tb-grid.pd-net', h('thead', h('tr', ['Estado', 'Método', 'Dirección', 'Tiempo'].map((t) => h('th', h('span', t))))), h('tbody', l.map((x) => h('tr.can' + (x.bad ? '.bad' : '') + (PD.req === x.id ? '.now' : '') + (x.now ? '' : '.past'), { tabIndex: 0, onclick: () => netOpen(x.id), onkeydown: (e) => { if (e.key === 'Enter') netOpen(x.id); } }, h('td', h('b', String(codeOf(x)))), h('td', x.method), h('td.pd-v', { title: x.url }, pathOf(x.url)), h('td.nil', took(x.ms))))));

// ---------- editar ----------
const say = (e) => { const p = $('.err', pdEdit); if (p && !pdEdit.hidden) p.textContent = e.message; else { PD.err = e.message; pdPaint(); } };
function pdClose() { PD.ed = null; PD.req = null; pdEdit.hidden = true; pdEdit.replaceChildren(); }
function pdForm(r) {
  const ck = PD.tab === 'cookies', area = PD.tab, nice = r ? pretty(r.v) : null, out = h('p.err', { role: 'alert' }); let force = false; PD.ed = { id: r ? r.id : null };
  const key = h('input', { type: 'text', id: 'pdkey', value: r ? r.k : '', spellcheck: false, readOnly: !!(ck && r) }), val = h('textarea.mono', { id: 'pdval', value: r ? nice ?? r.v : '', spellcheck: false, oninput: () => { force = false; save.textContent = r ? 'Guardar' : 'Agregar'; out.textContent = ''; } });
  const save = h('button.btn.pri', { id: 'pdsave', onclick: () => send() }, r ? 'Guardar' : 'Agregar');
  const send = async () => {
    const k = ck ? key.value.trim() : key.value; let v = val.value; if (!k) { out.textContent = `Escribe ${ck ? 'el nombre' : 'la clave'}.`; return; }
    if (r && isJson(r.v) && !force) { if (!isJson(v)) { force = true; out.textContent = 'Antes era un JSON válido y ahora tiene un error. La página podría fallar al leerlo.'; save.textContent = 'Guardar así'; return; } }
    if (nice !== null && isJson(v)) v = tight(v);
    if (r && k === r.k && v === r.v) { out.textContent = 'No cambiaste nada.'; return; }
    save.disabled = true;
    try {
      if (ck) { if (!r && PD.d.cookies.some((c) => c.name === k)) throw Error(`Ya hay una cookie "${k}". Ábrela para cambiarla.`); await ask('cookie', r ? { ...r.c, value: v } : { name: k, value: v }); PD.undo = { text: `${r ? 'Se guardó' : 'Se agregó'} ${k}.`, ...(r ? { put: [r.c] } : { drop: k }) }; }
      else { if ((!r || k !== r.k) && PD.d[area].some(([x]) => x === k)) throw Error(`Ya existe "${k}". Ábrela para cambiarla.`); const was = await ask('write', { area, set: { ...(r && k !== r.k && { [r.k]: null }), [k]: v }, old: r ? { [r.k]: r.v } : {} }); PD.undo = { text: `${r ? 'Se guardó' : 'Se agregó'} ${k}.`, area, set: was }; }
      pdClose(); PD.sig = ''; await pdLoad();
    } catch (e) { save.disabled = false; out.textContent = e.message; }
  };
  val.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } });
  const note = ck && r && [r.c.httpOnly ? 'La página no puede leerla, solo el servidor.' : '', /session|XSRF|remember/i.test(r.k) ? 'Laravel la cifra: si la cambias, puede cerrarse tu sesión.' : ''].filter(Boolean).join(' ');
  pdEdit.replaceChildren(h('div.row', h('label.pd-l', { htmlFor: 'pdkey' }, ck ? 'Nombre' : 'Clave'), key), val, ...(note ? [h('p.hint', note)] : []), out, h('div.row', r ? h('button.btn.danger', { onclick: () => pdDrop([r.id]) }, ic('trash'), 'Borrar') : null, r ? h('button.btn', { onclick: (e) => copy(val.value, e.currentTarget) }, ic('copy'), 'Copiar') : null, h('span.grow'), h('button.btn', { onclick: () => { pdClose(); pdPaint(); } }, 'Cancelar'), save));
  pdEdit.hidden = false; pdPaint(); (r ? val : key).focus(); if (r) { val.setSelectionRange(0, 0); val.scrollTop = 0; }
}
const copy = (t, b) => navigator.clipboard.writeText(t).then(() => { const s = b.lastChild, was = s.textContent; s.textContent = 'Copiado'; setTimeout(() => { s.textContent = was; }, 1200); }, () => say(Error('No pude copiarlo.')));
async function pdDrop(ids) {
  const [one, more] = noun(), area = PD.tab;
  try {
    if (area === 'cookies') { const l = await ask('dropCookies', ids); PD.undo = { text: `${l.length === 1 ? 'Se borró' : 'Se borraron'} ${many(l.length, one, more)}.`, put: l }; }
    else { const was = await ask('write', { area, set: Object.fromEntries(ids.map((k) => [k, null])) }); PD.undo = { text: `${ids.length === 1 ? 'Se borró' : 'Se borraron'} ${many(ids.length, one, more)}.`, area, set: was }; }
    PD.marks.clear(); pdClose(); PD.sig = ''; await pdLoad();
  } catch (e) { say(e); }
}
async function pdUndo() {
  const u = PD.undo; PD.undo = null;
  try { if (u.put) for (const c of u.put) await ask('cookie', c); else if (u.drop) await ask('dropCookies', PD.d.cookies.filter((c) => c.name === u.drop).map((c) => c.id)); else await ask('write', { area: u.area, set: u.set }); } catch (e) { say(e); }
  PD.sig = ''; pdPaint(); pdLoad();
}

// ---------- detalle de una petición ----------
async function netOpen(id) {
  let x; try { x = await ask('req', id); } catch (e) { return say(e); } if (PD.tab !== 'net') return; PD.req = id;
  const text = (v) => { try { const j = JSON.parse(v); return j && typeof j === 'object' ? JSON.stringify(j, null, 2) : v; } catch { return v; } };
  const form = (v) => (/^[\w.%[\]+*-]+=/.test(v) && !/[\n{<]/.test(v) ? [...new URLSearchParams(v)].map(([k, y]) => `${k}: ${y}`).join('\n') : text(v)), heads = (o) => Object.entries(o || {}).map(([k, v]) => `${k}: ${v}`).join('\n');
  let q = ''; try { q = [...new URL(x.url).searchParams].map(([k, v]) => `${k}: ${v}`).join('\n'); } catch {}
  const part = (t, v, open) => (v ? h('details', { open }, h('summary', t), h('pre.log', v)) : null);
  pdEdit.replaceChildren(h('div.row', h('b' + (x.code >= 400 || x.error ? '.minus' : ''), String(x.code || 'Error')), h('span.grow.pd-url', `${x.method} ${x.url}`), h('button.icon', { 'aria-label': 'Cerrar', onclick: () => { pdClose(); pdPaint(); } }, ic('x'))),
    h('div.pd-parts', x.note ? h('p.hint', x.note) : null, part('Respuesta', x.body && text(x.body), true), part('Lo que se envió', x.post && form(x.post), true), part('Parámetros de la dirección', q, true), part('Encabezados de la respuesta', heads(x.got)), part('Encabezados enviados', heads(x.sent))), h('p.err', { role: 'alert' }),
    h('div.row', h('button.btn', { onclick: (e) => copy(x.url, e.currentTarget) }, ic('copy'), 'Copiar dirección'), x.body ? h('button.btn', { onclick: (e) => copy(x.body, e.currentTarget) }, ic('copy'), 'Copiar respuesta') : null));
  pdEdit.hidden = false; pdPaint();
}
// La página puede guardar algo en cualquier momento y no avisa.
setInterval(() => { if (st && st.side === 'data' && !document.hidden && PD.tab !== 'net') pdLoad(); }, 1200);
document.addEventListener('visibilitychange', () => { if (!document.hidden) pdLoad(); });
