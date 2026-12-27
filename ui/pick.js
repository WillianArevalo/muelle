'use strict';
// Lista desplegable propia, con buscador. opts: [[valor, texto, detalle?]].
// tools(v): botones de cada fila, { icon, label, key, do }.
// load(q): trae las opciones según lo escrito, para listas largas.
// free: permite escribir un valor que no está. extra(q): opción adicional según lo escrito, { label, do }.
let pop = null;
function closePick(back) { if (!pop) return; const { el, btn } = pop; pop = null; el.remove(); if (btn.isConnected) { btn.setAttribute('aria-expanded', 'false'); if (back) btn.focus(); } }
function picker({ id, label, value, opts, on, free, extra, tools, disabled, empty = 'Elegir', icon, cls = '', wrap, wide = 230, load }) {
  const seen = new Map();
  const text = (v) => { const o = opts.find((x) => x[0] === v); if (o && v) seen.set(v, o[1]); return o ? o[1] : seen.get(v) || v || ''; };
  const name = h('span.grow.cut', text(value) || empty);
  const btn = h('button.pickr' + cls + (text(value) ? '' : '.void'), { type: 'button', id, disabled, role: 'combobox', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-label': `${label}: ${text(value) || empty}`, title: text(value),
    onclick: () => (pop && pop.btn === btn ? closePick(true) : open()), onkeydown: (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); open(); } } }, icon ? ic(icon) : null, name, ic('chev'));
  const set = (v) => { value = v; name.textContent = text(v) || empty; btn.classList.toggle('void', !text(v)); btn.title = text(v); btn.setAttribute('aria-label', `${label}: ${text(v) || empty}`); };
  btn.set = set; btn.fill = (l) => { opts = l; set(value); };
  function open() {
    closePick();
    const q = h('input', { type: 'text', spellcheck: false, placeholder: free ? 'Buscar o escribir' : 'Buscar', 'aria-label': `Buscar en ${label}`, 'aria-controls': 'pick-list' }), ul = h('div.opts', { role: 'listbox', id: 'pick-list', 'aria-label': label });
    const el = h('div.pop', { popover: 'manual' }, h('div.find', ic('find'), q), ul);
    // Dentro de una ventana, lo que queda fuera de ella no recibe clics.
    (btn.closest('dialog') || document.body).append(el);
    pop = { el, btn };
    let rows = [], at = 0;
    const go = (r) => { closePick(true); if (r.do) return r.do(); set(r.v); on(r.v); };
    const mark = (n) => { at = Math.max(0, Math.min(rows.length - 1, n)); rows.forEach((r, i) => r.el.classList.toggle('at', i === at)); if (rows[at]) { rows[at].el.scrollIntoView({ block: 'nearest' }); q.setAttribute('aria-activedescendant', rows[at].el.id); } };
    const paint = () => {
      const t = q.value.trim(), low = t.toLowerCase();
      rows = opts.filter((o) => load || `${o[1]} ${o[2] || ''}`.toLowerCase().includes(low)).map(([v, s, d]) => ({ v, s, d }));
      if (free && t && !opts.some((o) => o[0] === t)) rows.unshift({ v: t, s: `Usar "${t}"` });
      const x = extra && extra(t);
      if (x) rows.push({ do: x.do, s: x.label, plus: true, icon: x.icon });
      rows.forEach((r, i) => { r.el = h('div.optn', { role: 'option', id: 'pick-' + i, 'aria-selected': String(!r.do && r.v === value), onclick: () => go(r), onpointermove: () => at !== i && mark(i) }, r.plus ? ic(r.icon || 'plus') : null, h('span.grow', h('span.cut', r.s), r.d ? h(wrap ? 'small.wrap' : 'small.cut', r.d) : null), tools && !r.do ? h('span.tools', tools(r.v).map((t) => h('button.icon', { type: 'button', tabIndex: -1, title: `${t.label} (${t.key === 'Delete' ? 'Supr' : t.key})`, 'aria-label': t.label, onclick: (e) => { e.stopPropagation(); closePick(true); t.do(); } }, ic(t.icon)))) : null, !r.do && r.v === value ? ic('check') : null); });
      ul.replaceChildren(...(rows.length ? rows.map((r) => r.el) : [h('p.none', 'Nada coincide.')]));
      mark(t ? 0 : Math.max(0, rows.findIndex((r) => !r.do && r.v === value)));
    };
    let turn = 0, wait = 0;
    const bring = async () => { const n = ++turn; try { const l = await load(q.value.trim()); if (n !== turn || !el.isConnected) return; opts = l; paint(); } catch (e) { if (n === turn && el.isConnected) ul.replaceChildren(h('p.none', e.message)); } };
    q.addEventListener('input', () => { if (!load) return paint(); clearTimeout(wait); wait = setTimeout(bring, 180); });
    q.addEventListener('keydown', (e) => {
      const t = tools && rows[at] && !rows[at].do && (e.key !== 'Delete' || !q.value) && tools(rows[at].v).find((x) => x.key === e.key);
      if (t) { e.preventDefault(); closePick(true); return t.do(); }
      if (e.key === 'ArrowDown') mark(at + 1); else if (e.key === 'ArrowUp') mark(at - 1); else if (e.key === 'Enter') rows[at] && go(rows[at]); else if (e.key === 'Escape') closePick(true); else if (e.key === 'Tab') return closePick(true); else return;
      e.preventDefault(); e.stopPropagation();
    });
    paint(); el.showPopover();
    const r = btn.getBoundingClientRect(), w = Math.max(r.width, wide), below = innerHeight - r.bottom - 12, up = below < 230 && r.top > below;
    el.style.width = w + 'px'; el.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
    el.style.maxHeight = Math.min(wrap ? 520 : 360, up ? r.top - 12 : below) + 'px';
    if (up) el.style.bottom = innerHeight - r.top + 4 + 'px'; else el.style.top = r.bottom + 4 + 'px';
    btn.setAttribute('aria-expanded', 'true'); q.focus(); mark(at); if (load) bring();
  }
  return btn;
}
addEventListener('pointerdown', (e) => { if (pop && !pop.el.contains(e.target) && !pop.btn.contains(e.target)) closePick(); }, true);
addEventListener('resize', () => closePick());
