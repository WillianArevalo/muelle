'use strict';
// Piezas comunes: creación de elementos, iconos, fechas, avisos y ventanas.
const $ = (s, r = document) => r.querySelector(s);

// h('div.clase', {attr}, hijos...): siempre texto plano, nunca HTML. "vars" son variables de CSS.
function h(tag, props, ...kids) {
  const [t, ...cls] = tag.split('.');
  const el = document.createElement(t || 'div');
  if (cls.length) el.className = cls.join(' ');
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null) continue;
    if (k === 'vars') for (const [n, x] of Object.entries(v)) el.style.setProperty(n, x);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k.includes('-') || k === 'list' || k === 'role') el.setAttribute(k, v);
    else el[k] = v;
  }
  el.append(...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false && k !== ''));
  return el;
}

function ic(name) {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', ICON[name]); s.append(p);
  return s;
}

async function call(name, ...a) {
  const r = await window.muelle.call(name, ...a);
  if (r.error) throw Object.assign(new Error(r.error.message), r.error);
  return r.value;
}
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const DAY = 864e5;
function ago(t) {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'hace un momento';
  if (m < 60) return `hace ${m} min`;
  if (m < 1440) return `hace ${Math.round(m / 60)} h`;
  if (m < 43200) return `hace ${plural(Math.round(m / 1440), 'día', 'días')}`;
  return new Date(t).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });
}
const dayStart = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const cap = (s) => s[0].toUpperCase() + s.slice(1);
function dayName(t) {
  const n = Math.round((dayStart(Date.now()) - dayStart(t)) / DAY);
  if (n === 0) return 'Hoy';
  if (n === 1) return 'Ayer';
  return cap(new Date(t).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long', ...(n > 300 && { year: 'numeric' }) }));
}
const hour = (t) => new Date(t).toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit' });

// ---------- avisos ----------
function toast(text, { bad, action, label } = {}) {
  const t = h('div.toast' + (bad ? '.bad' : ''), h('p.grow', text), action && h('button', { onclick: () => { t.remove(); action(); } }, label), h('button.icon', { onclick: () => t.remove(), 'aria-label': 'Cerrar aviso' }, ic('x')));
  $('#toasts').append(t);
  while ($('#toasts').children.length > 3) $('#toasts').firstChild.remove();
  setTimeout(() => t.remove(), bad ? 15000 : action ? 9000 : 5000);
}
function showError(e) {
  if (e.kind === 'ai') return toast(e.message, { bad: true, label: 'Abrir ajustes', action: () => settings('ai').catch(showError) });
  if (e.kind === 'behind' && cur) return toast(e.message, { bad: true, label: 'Traer cambios', action: pull });
  toast(e.message, { bad: true, ...(e.detail && { label: 'Ver detalle', action: () => detail(e) }) });
}

// ---------- ventanas ----------
let onClose = null;
function dialog(title, body, foot, small) {
  const d = $('#dlg');
  d.className = small ? 'small' : '';
  d.replaceChildren(h('form', { onsubmit: (e) => e.preventDefault() }, h('h2.dlg-h', title), h('div.dlg-b', body), h('div.dlg-f', foot)));
  if (!d.open) d.showModal();
}
// No se espera al evento "close": con la ventana en segundo plano puede no llegar. Queda solo para la tecla Escape.
const settle = () => { const f = onClose; onClose = null; f && f(); };
const closeDlg = () => { $('#dlg').close(); settle(); };
$('#dlg').addEventListener('close', () => { if (!$('#dlg').open) settle(); });
const detail = (e) => dialog(e.message, h('pre.detail', e.detail), [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cerrar')]);
function confirmBox(title, text, buttons) {
  return new Promise((ok) => {
    let v = null;
    onClose = () => ok(v);
    dialog(title, text.map((t) => h('p', t)), [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'),
      buttons.map((b) => h('button.btn' + (b.cls || ''), { type: 'button', onclick: () => { v = b.value; closeDlg(); } }, b.label))], true);
  });
}

// ---------- menú de un proyecto ----------
function openMenu(x, y, items) {
  const m = $('#menu'), back = document.activeElement;
  m.replaceChildren(...items.filter(Boolean).map((i) => (i instanceof Node ? i : h('button', { role: 'menuitem', onclick: () => { closeMenu(); i.do(); } }, ic(i.icon), i.label))));
  m.hidden = false;
  m.style.left = Math.min(x, innerWidth - m.offsetWidth - 8) + 'px';
  m.style.top = Math.min(y, innerHeight - m.offsetHeight - 8) + 'px';
  m.back = back;
  $('button', m).focus();
}
function closeMenu() { const m = $('#menu'); if (!m.hidden) { m.hidden = true; m.back && m.back.isConnected && m.back.focus(); } }
addEventListener('pointerdown', (e) => { if (!$('#menu').contains(e.target)) $('#menu').hidden = true; });
addEventListener('blur', () => { $('#menu').hidden = true; });
$('#menu').addEventListener('keydown', (e) => {
  const b = [...$('#menu').querySelectorAll('button')], i = b.indexOf(document.activeElement);
  if (e.key === 'Escape') closeMenu();
  else if (e.key === 'ArrowDown') b[(i + 1) % b.length].focus();
  else if (e.key === 'ArrowUp') b[(i - 1 + b.length) % b.length].focus();
  else return;
  e.preventDefault();
});

// ---------- patio de commits: cada bloque es un commit apilado en su día ----------
function yard(commits, days, { color, tip, sel, pick }) {
  const today = dayStart(Date.now()), cols = [];
  for (let i = days - 1; i >= 0; i--) { const d = new Date(today); d.setDate(d.getDate() - i); cols.push({ t: d.getTime(), list: [] }); }
  const at = new Map(cols.map((c) => [c.t, c]));
  for (const c of commits) { const k = at.get(dayStart(c.at)); if (k) k.list.push(c); }
  const max = Math.max(1, ...cols.map((c) => c.list.length)), unit = Math.ceil(max / 16);
  const every = days > 45 ? 14 : 7;
  let since = every;
  return h('figure.yard' + (days > 45 ? '.dense' : days < 10 ? '.wide' : ''),
    h('div.stacks', cols.map((c) => {
      const d = new Date(c.t), n = c.list.length, name = d.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });
      const l = [...c.list].sort((a, b) => String(color(a)).localeCompare(String(color(b))));
      since++;
      const tick = days < 10 ? d.toLocaleDateString('es', { weekday: 'short', day: 'numeric' }) : d.getDay() === 1 && since >= every ? ((since = 0), d.toLocaleDateString('es', { day: 'numeric', month: 'short' })) : '';
      return h('button.stack' + (sel === c.t ? '.sel' : '') + (d.getDay() % 6 ? '' : '.off'), { disabled: !n, 'aria-pressed': String(sel === c.t), 'aria-label': `${name}: ${plural(n, 'commit', 'commits')}`, title: `${cap(name)}: ${plural(n, 'commit', 'commits')}${n ? '\n' + l.slice(0, 8).map(tip).join('\n') : ''}`, onclick: () => pick(sel === c.t ? null : c.t) },
        h('span.pile', l.filter((_, i) => i % unit === 0).map((x) => h('i', { vars: { '--c': color(x) } }))), h('span.tick', tick));
    })),
    unit > 1 ? h('figcaption.hint', `Cada bloque son ${unit} commits.`) : null);
}

const TYPES = { feat: 'Funciones nuevas', fix: 'Correcciones', style: 'Estilos', refactor: 'Reorganización', perf: 'Rendimiento', build: 'Compilación', docs: 'Documentación', test: 'Pruebas', ci: 'Automatización', revert: 'Reversiones', chore: 'Mantenimiento' };
function typeOf(s) { const m = s.match(/^(\w+)(\(.+?\))?!?\s*[:;]/), k = m && m[1].toLowerCase(); return TYPES[k] ? k : ''; }
const bare = (s) => (typeOf(s) ? cap(s.replace(/^[^:;]+[:;]\s*/, '') || s) : s);

const seg = (name, value, opts, pick) => h('div.seg', { role: 'group', 'aria-label': name }, opts.map(([v, t]) => h('button', { 'aria-pressed': String(v === value), onclick: () => pick(v) }, t)));

// Muestra un texto en vista previa de diferencias, con número de línea.
function diffFrag(text, limit = 3000) {
  const frag = document.createDocumentFragment(), files = /^diff --git/m.test(text) && text.split('\ndiff --git').length > 1;
  let a = 0, b = 0, on = false, n = 0;
  for (const l of text.split('\n')) {
    if (l.startsWith('diff --git')) { on = false; if (files) frag.append(h('div.f', l.replace(/^diff --git "?a\/.*? "?b\/(.*?)"?$/, '$1'))); continue; }
    const m = l.match(/^@@ -(\d+)\S* \+(\d+)\S* @@(.*)/);
    if (m) { a = +m[1]; b = +m[2]; on = true; frag.append(h('div.h', { 'data-n': '' }, m[3].trim() || ' ')); continue; }
    if (!on) { if (/^Binary files/.test(l)) frag.append(h('div.h', { 'data-n': '' }, 'Archivo binario, sin vista previa.')); continue; }
    if (!l) continue;
    if (++n > limit) { frag.append(h('div.h', { 'data-n': '' }, 'El resto se ve en VS Code.')); break; }
    const k = l[0];
    frag.append(h('div' + (k === '+' ? '.a' : k === '-' ? '.d' : k === '\\' ? '.h' : ''), { 'data-n': k === '\\' ? '' : String(k === '-' ? a : b) }, l.slice(1) || ' '));
    if (k !== '+') a++;
    if (k !== '-') b++;
  }
  return frag;
}
