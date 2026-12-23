'use strict';
// La versión y las novedades salen de novedades.json, la misma lista que usa la app.
const KINDS = { nuevo: ['Nuevo', 'Nuevos'], mejora: ['Mejora', 'Mejoras'], arreglo: ['Arreglo', 'Arreglos'] };
const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
const all = (s) => document.querySelectorAll(s);

for (const b of all('[data-copy]')) b.addEventListener('click', async () => {
  const code = b.previousElementSibling;
  try { await navigator.clipboard.writeText(code.innerText.trim()); b.textContent = 'Copiado'; }
  catch { getSelection().selectAllChildren(code); b.textContent = 'Usa Ctrl + C'; }
  setTimeout(() => { b.textContent = 'Copiar'; }, 2000);
});

function draw(list) {
  const box = document.getElementById('news'), stack = document.getElementById('stack'); if (!box) return;
  box.replaceChildren(...list.map((v) => {
    const body = el('div', '', el('h2', '', v.titulo)), pile = el('div');
    pile.style.setProperty('--w', Math.min(4, v.cambios.length));
    for (const [k, [one, many]] of Object.entries(KINDS)) {
      const c = v.cambios.filter((x) => x.tipo === k); if (!c.length) continue;
      body.append(el('h3', k, c.length === 1 ? one : many), el('ul', '', ...c.map((x, i) => {
        const li = el('li', '', x.texto), a = el('a', k); if (x.por && x.por !== v.por) li.append(el('small', '', ' por ' + x.por));
        li.id = `v${v.version}-${k}-${i + 1}`; a.href = '#' + li.id; a.title = x.texto; a.setAttribute('aria-label', x.texto); pile.append(a);
        return li;
      })));
    }
    pile.append(el('span', '', v.version)); stack.append(pile);
    const day = new Date(v.fecha + 'T12:00').toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });
    return el('section', 'ver', el('div', '', el('b', '', v.version), el('div', '', day), el('div', '', 'por ' + v.por)), body);
  }));
  if (location.hash) { const h = location.hash; location.hash = ''; location.hash = h; }
}
fetch('novedades.json').then((r) => { if (!r.ok) throw Error(r.status); return r.json(); }).then((l) => { for (const e of all('[data-version]')) e.textContent = l[0].version; draw(l); })
  .catch(() => { const b = document.getElementById('news'); if (b) b.textContent = 'No se pudieron cargar las novedades. Recarga la página.'; });
// Enlace directo al ZIP y su peso, cuando la versión está publicada.
if (document.querySelector('[data-zip]')) fetch('https://api.github.com/repos/WillianArevalo/muelle/releases/latest').then((r) => (r.ok ? r.json() : null)).then((r) => {
  const z = r && r.assets.find((x) => x.name.endsWith('.zip')); if (!z) return;
  for (const a of all('[data-zip]')) a.href = z.browser_download_url;
  for (const e of all('[data-size]')) e.textContent = Math.round(z.size / 1048576) + ' MB';
}).catch(() => {});
