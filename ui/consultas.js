'use strict';
// Consultas de solo lectura, exportar a Excel y cambios que se pueden deshacer, dentro del gestor de datos.
const TQ = { on: false, sql: '', id: '', list: [], r: null, err: null };
async function tqOpen() {
  Object.assign(TQ, { on: true, at: TB.at, sql: TQ.at && TQ.at.name === TB.at.name ? TQ.sql : '', r: TQ.at && TQ.at.name === TB.at.name ? TQ.r : null, id: TQ.at && TQ.at.name === TB.at.name ? TQ.id : '', err: null });
  draw(); await tqLoad(); const e = $('#tqsql'); if (e) e.focus();
}
async function tqLoad() { try { TQ.list = await call('dbQueries', TB.at); } catch (e) { showError(e); } if (tbOn()) draw(); }
async function tqRun() {
  const at = TB.at; if (TQ.busy) return; TQ.busy = true; TQ.err = null; draw();
  try { TQ.r = await call('dbQuery', at, TQ.sql); } catch (e) { TQ.err = e.message; TQ.r = null; }
  TQ.busy = false; if (tbOn() && TB.at === at) { draw(); const e = $('#tqsql'); if (e) e.focus(); }
}
function tqView() {
  const r = TQ.r, one = TQ.list.find((x) => x.id === TQ.id), num = (v) => v !== null && /^-?\d+(\.\d+)?$/.test(v);
  return h('section.tb-main', { 'aria-label': 'Consultas' }, h('div.tb-bar', h('div.row.wrap', TQ.list.length ? h('div.tq-pick', picker({ id: 'tqlist', label: 'Consultas guardadas', value: TQ.id, empty: 'Consultas guardadas', wide: 320, opts: TQ.list.map((x) => [x.id, x.name, x.sql.replace(/\s+/g, ' ').slice(0, 80)]), on: (v) => { const x = TQ.list.find((y) => y.id === v); Object.assign(TQ, { id: v, sql: x.sql, r: null, err: null }); draw(); } })) : h('p.hint.grow', 'Escribe una consulta. Solo se puede leer, así que nada de aquí cambia tus datos.'), TQ.list.length ? h('span.grow') : null,
      one ? h('button.btn', { onclick: async () => { if (!(await confirmBox('Borrar la consulta guardada', [`Se borra "${one.name}" de Muelle. Tus datos no cambian.`], [{ label: 'Borrar', value: 1, cls: '.danger' }]))) return; await call('dbQueryRemove', TB.at, one.id).catch(showError); TQ.id = ''; tqLoad(); } }, ic('trash'), 'Borrar') : null, h('button.btn', { id: 'tqsave', disabled: !TQ.sql.trim(), onclick: tqSave }, ic('save'), 'Guardar')),
    h('textarea.mono', { id: 'tqsql', rows: 6, value: TQ.sql, spellcheck: false, 'aria-label': 'Consulta SQL', placeholder: 'select * from clientes limit 50', oninput: (e) => { TQ.sql = e.target.value; for (const b of ['#tqrun', '#tqsave']) $(b).disabled = !TQ.sql.trim() || (b === '#tqrun' && TQ.busy); }, onkeydown: (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); tqRun(); } } }),
    h('div.row', h('button.btn.pri', { id: 'tqrun', disabled: TQ.busy || !TQ.sql.trim(), title: 'Ctrl + Enter', onclick: tqRun }, ic('play'), TQ.busy ? 'Consultando…' : 'Consultar'), h('span.hint.grow', r ? `${tbRows(r.rows.length)}${r.more ? ', hay más' : ''} en ${(r.ms / 1000).toFixed(2)} s` : 'Ctrl + Enter'), h('button.btn', { id: 'tqxls', disabled: !r || !r.rows.length || !!DBS.now, title: r && r.more ? 'Exporta todas las filas, no solo las que se ven' : '', onclick: () => tbExcel({ sql: TQ.sql, name: one ? one.name : 'consulta' }) }, ic('sheet'), 'Excel')),
    TQ.err ? h('p.tip', { role: 'alert' }, TQ.err) : null),
  r ? h('div.tb-wrap', { 'data-keep': 'tqgrid' }, r.rows.length ? h('table.tb-grid.tq', h('thead', h('tr', r.cols.map((c, i) => h('th' + (r.rows.some((x) => num(x[i])) && r.rows.every((x) => x[i] === null || num(x[i])) ? '.num' : ''), h('span', c))))), h('tbody', r.rows.map((x) => h('tr', x.map((v) => (v === null ? h('td.nil', 'vacío') : h('td' + (num(v) ? '.num' : ''), { title: v.length > 24 ? v.slice(0, 2000) : undefined }, v.length > 160 ? v.slice(0, 160) + '…' : v.replace(/\s+/g, ' ')))))))) : h('p.none', 'La consulta no devolvió filas.')) : null);
}
function tqSave() {
  const one = TQ.list.find((x) => x.id === TQ.id), out = h('p.err', { role: 'alert' }), i = h('input', { type: 'text', id: 'tqname', maxLength: 80, value: one ? one.name : '', placeholder: 'Ventas del mes' });
  const go = async (id) => { try { TQ.id = await call('dbQuerySave', TB.at, { id, name: i.value, sql: TQ.sql }); closeDlg(); toast('Consulta guardada.'); tqLoad(); } catch (e) { out.textContent = e.message; } };
  i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(one && one.id); } });
  dialog('Guardar consulta', [field('Nombre', i), out], [one ? h('button.btn', { type: 'button', onclick: () => go('') }, 'Guardar como nueva') : null, h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'), h('button.btn.pri', { type: 'button', id: 'tqok', onclick: () => go(one && one.id) }, 'Guardar')], true); i.focus();
}
async function tbExcel(o) {
  let r; try { r = await dbDo(() => call('dbExcel', TB.at, o)); } catch (e) { return showError(e); }
  if (r) toast(`${r.file}: ${tbRows(r.rows)}.`, { label: 'Abrir', action: () => call('dbExcelOpen', r.full).catch(showError) });
}

// ---------- deshacer ----------
const cbText = (x) => `${x.kind === 'borrar' ? `Se ${x.n === 1 ? 'borró' : 'borraron'} ${tbRows(x.n)}` : 'Se editó una fila'} de ${x.table}${x.what ? ` (${x.what})` : ''}`;
async function tbUndo(id, at = TB.at) {
  try { const r = await call('dbUndo', at, id); toast(r.kind === 'borrar' ? `${r.n === 1 ? 'Volvió' : 'Volvieron'} ${tbRows(r.n)} a ${r.table}${r.more ? `, y ${tbRows(r.more)} de otras tablas` : ''}.` : `La fila de ${r.table} volvió a como estaba.`); } catch (e) { return showError(e); }
  if (TB.at === at && TB.table) tbFetch();
}
async function tbChanges() {
  const at = TB.at; let l; try { l = await call('dbChanges', at); } catch (e) { return showError(e); }
  dialog('Cambios recientes', [h('p.hint', 'Lo que editaste o borraste desde Muelle en esta base. Las copias se guardan 30 días en esta PC.'), l.length ? h('div.rows', l.map((x) => h('div.work', h('span.grow', h('b.cut', cbText(x)), h('small', [ago(x.at), x.more ? `con ${tbRows(x.more)} de otras tablas` : ''].filter(Boolean).join(', '))), h('button.btn', { type: 'button', onclick: () => { closeDlg(); tbUndo(x.id, at); } }, ic('undo'), 'Deshacer')))) : h('p.none', 'Todavía no hay cambios que deshacer.')], [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cerrar')]);
}
