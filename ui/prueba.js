'use strict';
// Barra de la ventana de pruebas. La página del proyecto va debajo, en su propia vista.
let st = null, typed = null, listOn = false;
const go = (what, arg) => window.prueba.do(what, arg), $u = () => $('#url');
const btn = (icon, title, what, props) => h('button.icon', { title, 'aria-label': title, onclick: () => go(what), ...props }, ic(icon));
// La división entre la página y las herramientas se arrastra; con el teclado, flechas.
const split = h('div.pw-split', { role: 'separator', tabIndex: 0, 'aria-label': 'Ancho de las herramientas', 'aria-orientation': 'vertical', onkeydown: (e) => { const d = { ArrowLeft: 0.03, ArrowRight: -0.03 }[e.key]; if (d) go('part', st.part + d); },
  onpointerdown: (e) => { split.setPointerCapture(e.pointerId); split.onpointermove = (m) => { const p = 1 - m.clientX / innerWidth; st.part = p; place(); go('part', p); }; }, onpointerup: () => { split.onpointermove = null; }, onlostpointercapture: () => { split.onpointermove = null; } });
const place = () => { const w = innerWidth, t = Math.round(Math.min(w - 260, Math.max(320, w * Math.min(0.8, Math.max(0.2, st.part))))); split.style.setProperty('--x', `${w - t - 6}px`); };
addEventListener('resize', () => st && place());
function paint() {
  if (!st) return; place();
  const s = document.documentElement.style; if (st.look.font) s.setProperty('--font', `"${st.look.font}", "Segoe UI", sans-serif`); if (st.look.hue !== undefined) { s.setProperty('--gh', String(st.look.hue)); s.setProperty('--gc', String(st.look.tint / 1000)); }
  document.title = `${st.name}, pruebas`; const at = document.activeElement === $u(), n = st.bad.length;
  if (!n && listOn) { listOn = false; go('panel', false); }
  $('#bar').replaceChildren(...[h('b.pw-n.cut', { title: 'Estos datos son solo de este proyecto y no se mezclan con los demás' }, st.name), btn('back', 'Atrás', 'back', { disabled: !st.back }), btn('next', 'Adelante', 'next', { disabled: !st.next }), btn('sync', 'Recargar (F5)', 'reload', { className: 'icon' + (st.busy ? ' turn' : '') }),
    h('form.grow', { onsubmit: async (e) => { e.preventDefault(); const ok = await go('go', $u().value); if (ok) { typed = null; $u().blur(); } } }, h('input', { type: 'text', id: 'url', value: typed ?? st.url, spellcheck: false, 'aria-label': 'Dirección', onfocus: (e) => e.target.select(), oninput: (e) => { typed = e.target.value; }, onkeydown: (e) => { if (e.key === 'Escape') { typed = null; e.target.value = st.url; e.target.blur(); } }, onblur: () => { typed = null; } })),
    n ? h('button.btn.pw-bad', { id: 'bad', 'aria-expanded': String(listOn), title: 'Peticiones que fallaron', onclick: () => { listOn = !listOn; go('panel', listOn); paint(); } }, ic('alert'), `${n} ${n === 1 ? 'falló' : 'fallaron'}`) : null,
    h('button.btn', { id: 'tools', 'aria-pressed': String(st.tools), title: 'Application, Network, consola y lo demás (F12)', onclick: () => go('tools') }, ic('tool'), 'Herramientas'),
    btn('eraser', 'Borrar cookies y datos de este proyecto', 'clear', { id: 'clear' }), btn('web', 'Abrir en tu navegador', 'web')].filter(Boolean));
  if (at) $u().focus();
  $('#body').replaceChildren(...(st.tools ? [split] : []), ...(st.fail ? [h('div.none.pw-fail', h('h2', st.fail), h('p', st.url), h('button.btn.pri', { onclick: () => go('reload') }, ic('sync'), 'Recargar'))] : []), ...(listOn ? [h('div.pw-list', [...st.bad].reverse().map((x) => h('div', h('b', x.code || 'Error'), h('span', x.method), h('span.grow.cut', { title: x.url }, x.url), x.error ? h('small', x.error) : null)))] : []));
}
window.prueba.on((d) => { if (d.focus) return $u() && $u().focus(); st = d; paint(); });
go('state');
