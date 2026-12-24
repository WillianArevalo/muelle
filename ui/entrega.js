'use strict';
// "Ver cambios" en Desplegar: los commits que llegarían al servidor, con sus archivos.
function entregaBlock(p, e, busy) {
  const o = (p.inc ||= {})[e.id] ||= { open: false, flip: new Set() }, now = `${p.data.status.branch}|${(p.data.log[0] || {}).hash}|${p.data.status.ahead}|${e.host}|${e.path}|${e.branch}`;
  if (o.open && !busy && o.key !== now && !o.wait) loadEntrega(cur, e.id, now);
  return h('div.incoming', h('button.link.withic', { id: 'inc', 'aria-expanded': String(o.open), onclick: () => { o.open = !o.open; if (o.open) o.key = ''; draw(); } }, ic('chev'), 'Ver cambios', o.r && !o.r.unknown ? h('small', o.r.total ? plural(o.r.total, 'commit', 'commits') : 'nada nuevo') : null),
    o.open ? h('div.inc-b', o.wait && !o.r ? h('p.hint', { role: 'status' }, 'Preguntando al servidor en qué versión está…') : o.err ? h('p.err', o.err) : o.r ? entregaList(o, e) : null) : null);
}
function entregaList(o, e) {
  const r = o.r, files = new Set(r.commits.flatMap((c) => c.files.map((f) => f.path))).size;
  return [
    r.guess ? h('p.tip', r.server ? `No pude entrar al servidor (${r.why}) Comparo con el último despliegue hecho desde aquí.` : `No pude saber qué versión tiene el servidor. ${r.why}`) : null,
    r.online ? null : h('p.tip', 'No pude consultar GitHub, así que podrían faltar commits recientes.'),
    r.unknown ? (r.guess ? null : h('p.hint', `El servidor está en el commit ${r.server}, que no existe en esta PC ni en GitHub.`))
      : r.total ? h('p.hint', `${plural(r.total, 'commit', 'commits')} en ${r.total > r.commits.length ? 'más de ' : ''}${plural(files, 'archivo', 'archivos')}. El servidor pasa de ${r.server} a ${r.target}, rama ${r.branch}.`)
        : h('p.hint', `El servidor ya tiene lo último de ${r.branch}.`),
    r.extra ? h('p.tip', `El servidor tiene ${plural(r.extra, 'commit que no está', 'commits que no están')} en ${r.branch}. Puede estar en otra rama.`) : null,
    r.commits.map((c, i) => {
      const open = o.flip.has(c.hash) ? i >= 3 : i < 3; // los tres más nuevos empiezan abiertos
      return h('div.inc-c', h('button.commit', { id: 'i' + c.hash, 'aria-expanded': String(open), onclick: () => { if (o.flip.has(c.hash)) o.flip.delete(c.hash); else o.flip.add(c.hash); draw(); } }, ic('chev'), h('span.grow', h('span.two', c.subject), h('small.cut', `${c.author}, ${ago(c.at)}, ${plural(c.files.length + c.more, 'archivo', 'archivos')}`)), c.local ? h('span.st.warn', 'sin subir') : null),
        open ? h('ul.stat', c.files.slice(0, 40).map((f) => h('li', h('span.grow.cut', { title: f.path }, f.path), f.bin ? h('small', 'binario') : [f.add ? h('b.plus', `+${f.add}`) : null, f.del ? h('b.minus', `−${f.del}`) : null])), c.files.length + c.more > 40 ? h('li', `y ${c.files.length + c.more - 40} archivos más`) : null) : null);
    }),
    r.total > r.commits.length ? h('p.hint', `Y ${r.total - r.commits.length} commits más.`) : null,
  ];
}
async function loadEntrega(rel, id, key) {
  const p = P[rel], o = p.inc[id]; o.key = key; o.wait = true; o.err = '';
  try { o.r = await call('pending', rel, id); } catch (e) { o.r = null; o.err = e.message; }
  o.wait = false;
  if (rel === cur && p.tab === 'ship') draw();
}
