'use strict';
// Novedades: lo que cambió en cada versión. La lista sale de docs/novedades.json, la misma que usa la página web.
let NEWS = null;
const NEWS_KINDS = { nuevo: ['Nuevo', 'Nuevos'], mejora: ['Mejora', 'Mejoras'], arreglo: ['Arreglo', 'Arreglos'] };
const newsBtn = () => h('button.side-btn', { 'aria-current': String(!cur && view === 'news'), onclick: news }, ic('news'), h('span.grow', 'Novedades'), NEWS && NEWS.fresh ? h('i.light.new', { title: 'Hay cambios que no has visto' }) : null);
function news() {
  cur = null; view = 'news';
  if (NEWS && NEWS.fresh) { NEWS.fresh = false; call('newsSeen').catch(() => {}); }
  drawList(); draw();
}
const newsDate = (d) => new Date(d + 'T12:00').toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });
function drawNews() {
  const l = (NEWS && NEWS.list) || [];
  return h('div.page.news', h('header', h('h1', 'Novedades'), h('p.hint', `Tienes la versión ${cfg.version}.`)),
    l.map((v) => h('section.ver', h('div.ver-h', h('b', v.version), h('small', newsDate(v.fecha)), h('small', 'por ' + v.por)),
      h('div.grow', h('h2', v.titulo), Object.entries(NEWS_KINDS).map(([k, [one, many]]) => { const c = v.cambios.filter((x) => x.tipo === k); return c.length ? [h('h3.kind.' + k, c.length === 1 ? one : many), h('ul', c.map((x) => h('li', x.texto, x.por && x.por !== v.por ? h('small', ' por ' + x.por) : null)))] : null; })))));
}
