'use strict';
// Ver y editar los datos de una base de esta PC.
const TB = { at: null, list: null, table: '', d: null, marks: new Map(), where: [], page: 0, seq: 0 };
const TBOPS = { has: 'contiene', eq: 'es igual a', ne: 'es distinto de', starts: 'empieza con', gt: 'desde', lt: 'hasta', null: 'está vacío', some: 'tiene algún valor' };
const tbOps = (c) => (c.kind === 'bin' ? ['some', 'null'] : c.ref || c.kind === 'bool' || c.kind === 'enum' ? ['eq', 'ne', 'null', 'some'] : /^(num|date|datetime|time)$/.test(c.kind) ? ['eq', 'gt', 'lt', 'ne', 'null', 'some'] : ['has', 'eq', 'starts', 'ne', 'null', 'some']);
const tbNum = (n) => Number(n).toLocaleString('es');
const tbRows = (n) => `${tbNum(n)} ${+n === 1 ? 'fila' : 'filas'}`;
const tbYes = (v) => (v === null ? null : v === '0' ? 'No' : v === '1' ? 'Sí' : v);

// Abre la base `name`; con `rel` usa la conexión del .env de ese proyecto.
function tbOpen(name, rel = '') {
  Object.assign(TB, { at: { name, rel }, from: cur ? { rel: cur } : null, was: TQ.on = false, list: null, table: '', d: null, tq: '', err: null });
  tbReset(); cur = null; view = 'db'; drawList(); draw(); tbLoad();
}
function tbBack() { const f = TB.from; TB.at = null; TB.seq++; if (f) return select(f.rel, 'db'); dbPage(); }
function tbReset() { TB.marks.clear(); Object.assign(TB, { q: '', where: [], page: 0, sort: '', desc: false }); }
const tbOn = () => onDb() && TB.at;
async function tbLoad() {
  const at = TB.at; TB.err = null;
  try { const l = await call('dbTables', at); if (TB.at !== at) return; TB.list = l; } catch (e) { if (TB.at !== at) return; TB.err = e; TB.list = []; return tbOn() && draw(); }
  if (!TB.table && TB.list.length) return tbGo(TB.list[0].name);
  if (tbOn()) draw(); if (TB.table) tbFetch();
}
function tbGo(table, where) { TQ.on = false; tbReset(); TB.table = table; TB.d = null; if (where) TB.where = where; draw(); return tbFetch(); }
async function tbFetch() {
  const n = ++TB.seq, at = TB.at; TB.busy = true; TB.err = null; if (tbOn()) draw();
  try {
    const d = await call('dbRows', at, TB.table, { q: TB.q, where: TB.where, page: TB.page, sort: TB.sort, desc: TB.desc }); if (n !== TB.seq) return;
    if (!d.rows.length && TB.page && d.total) { TB.page = Math.ceil(d.total / d.size) - 1; return tbFetch(); }
    TB.d = d;
  } catch (e) { if (n !== TB.seq) return; TB.err = e; }
  TB.busy = false; if (tbOn()) draw();
}
const tbAgain = (o) => { TB.marks.clear(); Object.assign(TB, { page: 0 }, o); return tbFetch(); };
let tbWait = 0;
const tbSearch = (v) => { TB.q = v; clearTimeout(tbWait); tbWait = setTimeout(() => tbAgain({}), 350); };

// ---------- pantalla ----------
function tbView() {
  const l = TB.list || [], low = (TB.tq || '').toLowerCase(), shown = l.filter((x) => x.name.toLowerCase().includes(low)), d = TB.d;
  return h('div.tb', h('header.tb-h', h('button.icon', { title: 'Volver', 'aria-label': 'Volver', onclick: tbBack }, ic('back')), h('div.grow', h('h1.cut', TB.at.name), h('p.hint', TB.list ? `${tables(l.length)} en esta PC` : 'Abriendo…')), h('button.btn', { id: 'tbchg', onclick: tbChanges }, ic('history'), 'Cambios recientes'), h('button.btn', { id: 'tbqry', 'aria-pressed': String(TQ.on), onclick: () => (TQ.on ? ((TQ.on = false), draw()) : tqOpen()) }, ic('sql'), 'Consultas'), h('button.btn', { onclick: tbLoad, disabled: TB.busy }, ic('sync'), 'Actualizar')),
    h('div.cols', h('section.left', { 'aria-label': 'Tablas' }, h('div.bar', h('input.grow', { type: 'text', id: 'tbq', value: TB.tq || '', placeholder: 'Buscar tabla', 'aria-label': 'Buscar tabla', spellcheck: false, oninput: (e) => { TB.tq = e.target.value; draw(); } })),
      h('nav.tb-list', { 'data-keep': 'tbl', 'aria-label': 'Tablas' }, shown.length ? shown.map((x) => h('button.tb-t', { 'aria-current': String(!TQ.on && x.name === TB.table), title: x.view ? 'Vista: solo se puede ver' : `Unas ${tbRows(x.rows)}, ${bytes(x.size)}`, onclick: () => tbGo(x.name) }, ic(x.view ? 'show' : 'table'), h('span.grow.cut', x.name), x.view ? h('small', 'vista') : x.rows ? h('small', tbNum(x.rows)) : null)) : h('p.none', l.length ? 'Ninguna coincide.' : TB.list && !TB.err ? 'Esta base no tiene tablas.' : ''))),
    TQ.on ? tqView() : h('section.tb-main', { 'aria-label': TB.table || 'Datos' }, TB.table ? tbBar(d) : null, TB.err ? h('p.tip', TB.err.message) : null, !d ? (TB.err || (TB.list && !TB.table) ? null : h('p.none', 'Leyendo los datos…')) : tbGrid(d), d ? tbFoot(d) : null)));
}
function tbBar(d) {
  const n = TB.marks.size, can = d && !d.view, sql = (part) => tbSql(part);
  return h('div.tb-bar', h('div.row', h('input.grow', { type: 'text', id: 'tbs', value: TB.q || '', placeholder: `Buscar en ${TB.table}`, 'aria-label': `Buscar en ${TB.table}`, spellcheck: false, oninput: (e) => tbSearch(e.target.value) }),
    h('button.btn', { disabled: !d, onclick: () => tbFilter() }, ic('filter'), 'Filtrar'),
    h('button.btn', { disabled: !d || !!DBS.now, title: 'Descargar esta tabla', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); const xls = { icon: 'sheet', label: TB.q || TB.where.length ? 'Excel, solo lo filtrado' : 'Excel', do: () => tbExcel({ table: TB.table, q: TB.q, where: TB.where, sort: TB.sort, desc: TB.desc }) }; openMenu(r.left, r.bottom + 4, d.view ? [xls, { icon: 'code', label: 'SQL, solo la estructura', do: () => sql('make') }] : [xls, { icon: 'download', label: 'SQL, estructura y datos', do: () => sql('all') }, { icon: 'code', label: 'SQL, solo la estructura', do: () => sql('make') }, { icon: 'list', label: 'SQL, solo los datos', do: () => sql('data') }]); } }, ic('download'), 'Descargar'),
    n ? h('button.btn.danger', { id: 'tbdel', onclick: () => tbRemove([...TB.marks.values()]) }, ic('trash'), `Borrar ${tbRows(n)}`) : h('button.btn.pri', { id: 'tbnew', disabled: !can, onclick: () => tbForm() }, ic('plus'), 'Agregar')),
    TB.where.length ? h('div.chips', TB.where.map((f, i) => h('span.chip', h('button', { title: 'Cambiar filtro', onclick: () => tbFilter(i) }, `${f.col} ${TBOPS[f.op]}${/^(null|some)$/.test(f.op) ? '' : ` ${f.show || f.value}`}`), h('button.icon', { title: 'Quitar filtro', 'aria-label': `Quitar filtro de ${f.col}`, onclick: () => tbAgain({ where: TB.where.filter((_, j) => j !== i) }) }, ic('x')))), TB.where.length > 1 ? h('button.link', { onclick: () => tbAgain({ where: [] }) }, 'Quitar todos') : null) : null,
    d && !d.view && !d.key.length ? h('p.tip', 'Esta tabla no tiene una llave que distinga cada fila. Puedes ver y agregar, pero no editar ni borrar.') : d && d.view ? h('p.hint', 'Es una vista: muestra datos de otras tablas y no se edita aquí.') : null);
}
function tbCell(c, r, i) {
  const v = r.v[i], cls = c.kind === 'num' && !c.ref ? '.num' : '';
  if (v === null) return h('td.nil', 'vacío');
  if (c.kind === 'bin') return h('td.nil', bytes(+v));
  if (c.kind === 'bool') return h('td', h('i.light' + (v === '0' ? '' : '.ok')), ' ', tbYes(v));
  if (c.ref && r.names[c.name]) return h('td', { title: `${r.names[c.name]} (${v})` }, r.names[c.name], h('small', ` ${v}`));
  return h('td' + cls, { title: v.length > 24 ? v : undefined }, v === '' ? h('span.nil', 'texto vacío') : v.replace(/\s+/g, ' '));
}
function tbGrid(d) {
  const id = (r) => JSON.stringify(r.key), can = d.key.length > 0, all = can && d.rows.length > 0 && d.rows.every((r) => TB.marks.has(id(r)));
  const box = (on, label, set) => h('input', { type: 'checkbox', checked: on, 'aria-label': label, onclick: (e) => e.stopPropagation(), onchange: (e) => { set(e.target.checked); draw(); } });
  return h('div.tb-wrap' + (TB.busy ? '.busy' : ''), { 'data-keep': 'tbgrid' }, h('table.tb-grid', h('thead', h('tr', can ? h('th.pickc', box(all, 'Marcar todas las de esta página', (on) => d.rows.forEach((r) => (on ? TB.marks.set(id(r), r.key) : TB.marks.delete(id(r)))))) : null,
    d.cols.map((c) => { const on = d.sort && d.sort[0] === c.name; return h('th' + (c.kind === 'num' && !c.ref ? '.num' : ''), { 'aria-sort': on ? (d.sort[1] ? 'descending' : 'ascending') : 'none' }, h('button', { title: `${c.full}${c.note ? `\n${c.note}` : ''}\nOrdenar`, onclick: () => tbAgain({ sort: c.name, desc: on ? !d.sort[1] : false }) }, c.name, on ? ic(d.sort[1] ? 'down' : 'up') : null)); }))),
    h('tbody', d.rows.map((r) => { const open = () => tbForm(r.key).catch(showError); return h('tr' + (can && TB.marks.has(id(r)) ? '.sel' : '') + (can ? '.can' : ''), can ? { tabIndex: 0, onclick: open, onkeydown: (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) open(); } } : {}, can ? h('td.pickc', { onclick: (e) => e.stopPropagation() }, box(TB.marks.has(id(r)), 'Marcar fila', (on) => (on ? TB.marks.set(id(r), r.key) : TB.marks.delete(id(r))))) : null, d.cols.map((c, i) => tbCell(c, r, i))); }))),
    d.rows.length ? null : h('p.none', TB.q || TB.where.length ? 'Ninguna fila coincide.' : 'Esta tabla está vacía.'));
}
function tbFoot(d) {
  const a = d.page * d.size, last = Math.max(0, Math.ceil(d.total / d.size) - 1), to = (p) => { TB.page = p; const g = $('.tb-wrap'); if (g) g.scrollTop = 0; tbFetch(); };
  return h('footer.tb-f', h('span.grow', d.total ? `${tbNum(a + 1)} a ${tbNum(a + d.rows.length)} de ${tbRows(d.total)}` : tbRows(0)), last ? [h('button.btn', { disabled: TB.busy || !d.page, onclick: () => to(d.page - 1) }, 'Anterior'), h('small', `Página ${d.page + 1} de ${tbNum(last + 1)}`), h('button.btn', { disabled: TB.busy || d.page >= last, onclick: () => to(d.page + 1) }, 'Siguiente')] : null);
}
async function tbSql(part) {
  let r; try { r = await dbDo(() => call('dbTableSql', TB.at, TB.table, part)); } catch (e) { return showError(e); }
  if (r) toast(`Se descargó ${r.file} (${bytes(r.size)}).`, { label: 'Ver archivo', action: () => call('dbShow', r.full).catch(showError) });
}

// ---------- campos ----------
const tbLocal = (v) => (v || '').replace(' ', 'T');
const tbNow = () => new Date().toLocaleString('sv').slice(0, 19);
// Control según el tipo de dato. `on(v)` recibe el texto o null.
function tbInput(table, c, v, on, { id, name, hint } = {}) {
  const lab = c.name, nul = c.nullable ? 'Vacío' : '', put = (x) => on(x === '' && (c.nullable || !/^(str|text)$/.test(c.kind)) ? null : x), base = { id, 'aria-label': lab, placeholder: hint || nul, oninput: (e) => put(e.target.value) };
  if (c.ref) {
    const text = ([a, b]) => [a, b === null ? a : b, b === null ? '' : a], first = c.nullable ? [['', 'Vacío']] : [];
    return picker({ id, label: lab, value: v ?? '', empty: hint || nul || `Elegir de ${c.ref.table}`, opts: [...first, ...(v != null ? [text([v, name ?? null])] : [])], load: async (q) => [...(q ? [] : first), ...(await call('dbChoices', TB.at, table, c.name, q)).map(text)], free: true, on: put });
  }
  if (c.kind === 'bool') return picker({ id, label: lab, value: v ?? '', empty: hint || nul || 'Elegir', opts: [...(c.nullable ? [['', 'Vacío']] : []), ['1', 'Sí'], ['0', 'No']], on: put });
  if (c.kind === 'enum') return picker({ id, label: lab, value: v ?? '', empty: hint || nul || 'Elegir', opts: [...(c.nullable ? [['', 'Vacío']] : []), ...c.opts.map((x) => [x, x || 'Texto vacío'])], on: put });
  if (c.kind === 'date') return h('input', { ...base, type: 'date', value: v || '' });
  if (c.kind === 'datetime') return h('input', { ...base, type: 'datetime-local', step: '1', value: tbLocal(v), oninput: (e) => { const x = e.target.value.replace('T', ' '); put(x.length === 16 ? x + ':00' : x); } });
  if (c.kind === 'text' || c.kind === 'json' || c.max > 255) return h('textarea' + (c.kind === 'json' ? '.mono' : ''), { ...base, rows: Math.min(10, Math.max(3, (v || '').split('\n').length)), value: v || '', spellcheck: false });
  return h('input', { ...base, type: 'text', value: v || '', spellcheck: false, ...(c.kind === 'num' && { inputMode: 'decimal' }), ...(c.max && { maxLength: c.max }) });
}

// ---------- filtro ----------
function tbFilter(i = -1) {
  const d = TB.d, was = TB.where[i], first = d.cols.find((c) => /^(str|text)$/.test(c.kind)) || d.cols[0]; let f = was ? { ...was } : { col: first.name, op: tbOps(first)[0], value: '' };
  const box = h('div.fld'), out = h('p.err', { role: 'alert' }), opb = h('div.fld'), col = () => d.cols.find((c) => c.name === f.col);
  const paint = () => {
    const c = col(); opb.replaceChildren(h('span', 'Condición'), picker({ id: 'tbop', label: 'Condición', value: f.op, opts: tbOps(c).map((x) => [x, TBOPS[x]]), on: (v) => { f.op = v; paint(); } }));
    if (/^(null|some)$/.test(f.op)) return box.replaceChildren();
    const el = tbInput(TB.table, { ...c, nullable: false, max: 0, kind: /^(text|json|set)$/.test(c.kind) ? 'str' : c.kind === 'datetime' ? 'date' : c.kind }, f.value || null, (v) => { f.value = v ?? ''; f.show = ''; }, { id: 'tbval', name: f.show, hint: 'Valor' });
    box.replaceChildren(h('span', 'Valor'), el);
  };
  const go = () => {
    if (!/^(null|some)$/.test(f.op) && !String(f.value).trim()) { out.textContent = 'Escribe o elige un valor.'; return; }
    const c = col(), b = $('#tbval .cut'); if (b && (c.ref || c.kind === 'bool')) f.show = b.textContent;
    const w = [...TB.where]; if (was) w[i] = f; else w.push(f); closeDlg(); tbAgain({ where: w });
  };
  paint();
  dialog(was ? 'Cambiar filtro' : `Filtrar ${TB.table}`, [h('div.fld', h('span', 'Columna'), picker({ id: 'tbcol', label: 'Columna', value: f.col, opts: d.cols.map((c) => [c.name, c.name, c.full]), on: (v) => { f = { col: v, op: tbOps(d.cols.find((c) => c.name === v))[0], value: '' }; paint(); } })), opb, box, out], [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'), h('button.btn.pri', { type: 'button', id: 'tbapply', onclick: go }, 'Filtrar')], true);
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); go(); } });
}

// ---------- crear y editar ----------
async function tbForm(key) {
  const at = TB.at, table = TB.table, d = key ? await call('dbRow', at, table, key) : TB.d; if (TB.at !== at || TB.table !== table) return;
  const old = key ? d.v : {}, set = {}, out = h('p.err', { role: 'alert' }), named = {}; let first = null;
  // Laravel llena estas fechas solo; desde aquí hay que ponerlas.
  if (!key) for (const c of d.cols) if (/^(created_at|updated_at)$/.test(c.name) && c.kind === 'datetime' && c.def === null) set[c.name] = tbNow();
  const norm = (v) => (v === undefined ? null : v);
  const rows = d.cols.map((c) => {
    if (c.auto && !key) return null;
    const long = key && d.long.includes(c.name);
    if (c.made || c.kind === 'bin' || long || (c.auto && key)) return h('div.fld.ro', h('span', c.name), h('p.hint', c.made && !key ? 'Se calcula sola al guardar.' : c.kind === 'bin' ? (key && old[c.name] !== null ? `Archivo de ${bytes(+old[c.name])}. No se edita aquí.` : 'Guarda archivos. No se edita aquí.') : long ? 'Es demasiado grande para editarlo aquí.' : old[c.name] ?? 'Vacío'));
    const id = 'tbf-' + c.name, need = !c.nullable && c.def === null, hint = !key && c.def !== null ? `Por defecto: ${c.kind === 'bool' ? tbYes(c.def) : c.def || 'texto vacío'}` : '';
    const el = tbInput(table, c, key ? old[c.name] : set[c.name] ?? null, (v) => { if (key ? norm(v) === old[c.name] || (v === '' && old[c.name] === null) : v === null) delete set[c.name]; else set[c.name] = v; out.textContent = ''; }, { id, name: key ? d.names[c.name] : null, hint });
    if (!first) first = id; named[c.name] = el;
    return h('div.fld', h('label', { htmlFor: id }, c.name, need && !key ? h('small', ' obligatorio') : null, c.ref ? h('small', ` de ${c.ref.table}`) : null), el,
      /^(password|contrasena|contraseña|clave)$/i.test(c.name) ? h('small', 'Los sistemas la guardan cifrada. Si escribes la contraseña tal cual, no servirá para entrar.') : c.note ? h('small', c.note) : null);
  });
  const text = (c, v) => (v === null || v === undefined ? 'vacío' : c.kind === 'bool' ? tbYes(v) : v === '' ? 'texto vacío' : v.length > 300 ? v.slice(0, 300) + '…' : v);
  const lab = (c, v) => { const b = c.ref && v != null && $('.cut', named[c.name]); return b && b.textContent !== v ? `${b.textContent} (${v})` : text(c, v); };
  const title = key ? `${table}, ${d.key.map((n) => key[n]).join(' y ')}`.slice(0, 90) : `Agregar a ${table}`;
  const send = async (btn) => {
    btn.disabled = true; out.textContent = '';
    let r; try { r = await call('dbSave', at, table, { key, set, old: key ? Object.fromEntries(Object.keys(set).map((n) => [n, old[n]])) : undefined }); } catch (e) { btn.disabled = false; if (!$('#dlg').open) return showError(e); form(); out.textContent = e.message; return; }
    closeDlg(); toast(key ? 'Cambios guardados.' : `Fila agregada a ${table}.`, r.undo ? { label: 'Deshacer', action: () => tbUndo(r.undo, at) } : {}); if (TB.at === at) { if (!key) TB.page = 0; tbFetch(); }
  };
  const review = () => {
    const l = d.cols.filter((c) => c.name in set); if (!l.length) { out.textContent = 'No cambiaste nada.'; return; }
    const up = d.cols.find((c) => c.name === 'updated_at' && c.kind === 'datetime'); if (up && !(up.name in set)) { set[up.name] = tbNow(); l.push(up); }
    dialog('Revisa antes de guardar', [h('p.hint', `${plural(l.length, 'campo cambia', 'campos cambian')} en ${title}.`), h('dl.tb-diff', l.map((c) => [h('dt', c.name), h('dd', h('del', c.ref && d.names[c.name] ? `${d.names[c.name]} (${old[c.name]})` : text(c, old[c.name])), h('ins', lab(c, set[c.name])))]))], [h('div.grow'), h('button.btn', { type: 'button', onclick: form }, 'Seguir editando'), h('button.btn.pri', { type: 'button', id: 'tbok', onclick: (e) => send(e.currentTarget) }, 'Guardar cambios')]);
    $('#tbok').focus();
  };
  const body = h('div.tb-form', rows), back = key && d.back.length ? h('div.links', h('span.hint', 'Ver lo relacionado:'), [...new Map(d.back.map((b) => [b.table + b.col, b])).values()].map((b) => h('button.link', { type: 'button', onclick: () => { closeDlg(); tbGo(b.table, [{ col: b.col, op: 'eq', value: old[b.ref], show: title }]); } }, b.table))) : null;
  function form() { dialog(title, [back, body, out], [key ? h('button.btn.danger', { type: 'button', onclick: () => { closeDlg(); tbRemove([key]); } }, ic('trash'), 'Borrar') : null, h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'), h('button.btn.pri', { type: 'button', id: 'tbsave', onclick: (e) => (key ? review() : send(e.currentTarget)) }, key ? 'Guardar' : 'Agregar')]); }
  form(); const f = first && document.getElementById(first); if (f && !key) f.focus();
}
async function tbRemove(keys) {
  const at = TB.at, table = TB.table; let l; try { l = await call('dbImpact', at, table, keys); } catch (e) { return showError(e); }
  const n = keys.length, stop = l.filter((x) => /RESTRICT|NO ACTION/i.test(x.rule));
  const ok = await confirmBox(`¿Borrar ${tbRows(n)} de ${table}?`, [...l.map((x) => (/CASCADE/i.test(x.rule) ? `También se ${x.n === 1 ? 'borra' : 'borran'} ${tbRows(x.n)} de ${x.table}, y lo que dependa de ellas.` : /SET/i.test(x.rule) ? `${tbRows(x.n)} de ${x.table} ${x.n === 1 ? 'queda' : 'quedan'} sin esta relación.` : `${tbRows(x.n)} de ${x.table} ${x.n === 1 ? 'depende' : 'dependen'} de esto. MySQL no dejará borrar hasta que ${x.n === 1 ? 'la quites' : 'las quites'}.`)), stop.length ? '' : 'Muelle guarda una copia y podrás deshacerlo.'].filter(Boolean), stop.length ? [] : [{ label: `Borrar ${tbRows(n)}`, value: 1, cls: '.danger' }]);
  if (!ok) return;
  let r; try { r = await call('dbRemove', at, table, keys); } catch (e) {
    if (e.kind !== 'noundo') return showError(e);
    if (!(await confirmBox('Esto no se podrá deshacer', [e.message, 'Si no estás seguro, descarga antes el SQL de la base.'], [{ label: 'Borrar sin copia', value: 1, cls: '.danger' }]))) return;
    try { r = await call('dbRemove', at, table, keys, true); } catch (x) { return showError(x); }
  }
  { const k = r.n; toast(k === n ? `Se borraron ${tbRows(k)}.`.replace('borraron 1 fila', 'borró 1 fila') : `Se borraron ${tbRows(k)} de ${n}. Las demás ya no existían.`, r.undo ? { label: 'Deshacer', action: () => tbUndo(r.undo, at) } : {}); }
  if (TB.at === at) { TB.marks.clear(); tbFetch(); }
}
