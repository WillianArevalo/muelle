'use strict';
// Ajustes, Proyectos: todos los proyectos en cuadros. Un clic lo muestra u oculta; el pin lo fija arriba.
const GRID = { q: '', f: 'all' };
function projGrid() {
  const n = { all: list.length, on: list.filter((p) => !p.hidden).length, pin: list.filter((p) => p.pinned).length }, q = GRID.q.trim().toLowerCase();
  const l = list.filter((p) => (GRID.f === 'all' || (GRID.f === 'pin' ? p.pinned : GRID.f === 'on' ? !p.hidden : p.hidden)) && (!q || p.rel.toLowerCase().includes(q)));
  const put = async (p, c) => { const was = p.hidden; await setProject(p, c); draw(); if (was && !p.hidden && !brief[p.rel]) loadList(); };
  return h('section.block', h('h2', 'Qué proyectos se ven'), h('p.hint', 'Haz clic en un proyecto para mostrarlo u ocultarlo en la barra. Ocultarlo no borra nada de tu carpeta.'),
    h('div.filters2', h('input', { type: 'text', id: 'gq', value: GRID.q, placeholder: 'Buscar un proyecto', 'aria-label': 'Buscar un proyecto', oninput: (e) => { GRID.q = e.target.value; draw(); } }),
      seg('Cuáles', GRID.f, [['all', `Todos ${n.all}`], ['on', `Visibles ${n.on}`], ['pin', `Fijados ${n.pin}`], ['off', `Ocultos ${n.all - n.on}`]], (v) => { GRID.f = v; draw(); })),
    l.length ? h('div.grid', l.map((p) => {
      const st = p.pinned ? ['pin', 'fijado'] : p.hidden ? ['no', 'oculto'] : ['yes', 'visible'];
      return h('div.card.' + st[0], { oncontextmenu: (e) => { e.preventDefault(); projMenu(p, e.clientX, e.clientY); } },
        h('button.face-b', { id: 'g-' + p.rel, 'aria-pressed': String(!p.hidden), 'aria-label': `${p.name}, ${st[1]}`, title: `${p.rel}\n${p.hidden ? 'Clic para mostrarlo' : 'Clic para ocultarlo'}`, onclick: () => put(p, { hidden: !p.hidden }) }, tile(p), h('span.two', p.name), p.group ? h('small.cut', p.group) : null),
        h('button.icon.pinb', { id: 'gp-' + p.rel, title: p.pinned ? 'Quitar de fijados' : 'Fijar arriba', 'aria-label': `${p.pinned ? 'Quitar de fijados' : 'Fijar arriba'}: ${p.name}`, onclick: () => put(p, { pinned: !p.pinned, hidden: false }) }, ic(p.pinned ? 'unpin' : 'pin')),
        h('span.mark', { 'aria-hidden': 'true' }, ic({ pin: 'pin', no: 'xcircle', yes: 'okcircle' }[st[0]])));
    })) : h('p.none', 'Ningún proyecto coincide.'));
}
