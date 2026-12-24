'use strict';
// Ajustes, GitHub: perfil, contribuciones, repositorios para clonar y proyectos por subir.
const HUB = { me: null, repos: null, links: {}, loose: [], error: null, year: 0, q: '', who: '', where: 'all', max: 30, busy: new Set(), wait: false };
const hubDraw = () => { if (!cur && view === 'settings' && SET.tab === 'github') draw(); };
async function loadHub(again) {
  if (HUB.wait) return;
  HUB.wait = true; HUB.error = null; hubDraw();
  try {
    HUB.me = await call('ghAccount', HUB.year); hubDraw();
    const [repos, local] = await Promise.all([again || !HUB.repos ? call('ghRepos') : HUB.repos, call('ghLocal')]);
    Object.assign(HUB, { repos }, local);
  } catch (e) { HUB.error = e; if (e.kind) HUB.me = HUB.repos = null; }
  HUB.wait = false; hubDraw();
}
async function pickYear(y) { const old = HUB.year; HUB.year = y; hubDraw(); try { const me = await call('ghAccount', y); if (HUB.year === y) HUB.me = me; } catch (e) { HUB.year = old; showError(e); } hubDraw(); }

function calendar(me) {
  const day = (d) => new Date(d + 'T12:00'), full = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' };
  let last = -1, gap = 9;
  const months = me.weeks.map((w, i) => { const m = day(w[0][0]).getMonth(); gap++; if (m === last || gap < 3 || i > me.weeks.length - 3) return null; last = m; gap = 0; return h('span', { vars: { '--x': i + 1 } }, day(w[0][0]).toLocaleDateString('es', { month: 'short' }).replace('.', '')); });
  return h('div.cal', { 'data-keep': 'cal' }, h('div.cal-in', { vars: { '--n': me.weeks.length } },
    h('div.cal-m', { 'aria-hidden': 'true' }, months), h('div.cal-d', { 'aria-hidden': 'true' }, h('span', 'lun'), h('span', 'mié'), h('span', 'vie')),
    h('div.cal-g', { role: 'img', 'aria-label': `${me.total} contribuciones` }, me.weeks.map((w, i) => [i ? null : Array.from({ length: 7 - w.length }, () => h('i.void')), w.map(([d, n, l]) => h('i.l' + l, { title: `${cap(day(d).toLocaleDateString('es', full))}: ${n ? plural(n, 'contribución', 'contribuciones') : 'nada'}` }))])),
    h('div.cal-k', h('span', 'Menos'), [0, 1, 2, 3, 4].map((l) => h('i.l' + l)), h('span', 'Más'))));
}
const linkGh = () => call('ghLogin').then(() => { V.linking = true; }, showError);
function setGithub() {
  const me = HUB.me;
  if (!me && !HUB.wait && !HUB.error) setTimeout(loadHub);
  if (!me && HUB.error) return HUB.error.kind ? h('div.form', h('section.block', h('h2', 'Cuenta de GitHub'), h('p', 'Conéctala para ver tu perfil, clonar tus repositorios, subir proyectos nuevos y saber si los despliegues automáticos funcionaron.'), h('p.hint', 'La sesión la guarda GitHub CLI. Muelle no ve tu contraseña ni tu clave.'), h('div.row', h('button.btn.pri', { onclick: linkGh }, 'Conectar GitHub'), h('button.btn', { onclick: () => loadHub(true) }, 'Volver a revisar')))) : h('div.none', h('p', HUB.error.message), h('button.btn', { onclick: () => loadHub(true) }, 'Reintentar'));
  if (!me) return h('p.none', { role: 'status' }, 'Consultando tu cuenta…');
  return h('div.hub',
    h('section.me', me.avatar ? h('img', { src: me.avatar, alt: '' }) : h('span.face', { 'aria-hidden': 'true' }, me.name.slice(0, 1).toUpperCase()), h('div.grow', h('h2', me.name), h('p.hint', [`@${me.login}`, HUB.repos ? plural(HUB.repos.length, 'repositorio', 'repositorios') : '', plural(me.followers, 'seguidor', 'seguidores')].filter(Boolean).join(', ')), me.bio ? h('p.two', me.bio) : null),
      h('button.btn', { onclick: () => call('ghWeb', me.login).catch(showError) }, ic('github'), 'Ver perfil'), h('button.btn', { onclick: linkGh }, 'Cambiar de cuenta'), ibtn('sync', 'Actualizar', () => loadHub(true))),
    HUB.error ? h('p.err', HUB.error.message) : null,
    h('section.block', h('div.sec-h', h('h2.grow', `${me.total.toLocaleString('es')} ${me.total === 1 ? 'contribución' : 'contribuciones'} ${HUB.year ? `en ${HUB.year}` : 'en el último año'}`), seg('Año', HUB.year, [[0, 'Último año'], ...me.years.slice(0, 5).map((y) => [y, String(y)])], pickYear)), calendar(me)),
    pendingRepos(me), repoList(me));
}

// ---------- proyectos de esta PC que no están en GitHub ----------
function pendingRepos(me) {
  const l = [...list.filter((p) => HUB.links[p.rel] === '').map((p) => ({ rel: p.rel, name: p.name, p, git: true })), ...HUB.loose.map((rel) => ({ rel, name: rel.split('/').pop(), git: false }))];
  if (!HUB.repos || !l.length) return null;
  return h('section.block', h('h2', 'En esta PC, sin subir a GitHub'), h('p.hint', `${plural(l.length, 'proyecto', 'proyectos')} de tu carpeta de trabajo solo ${l.length === 1 ? 'existe' : 'existen'} aquí.`),
    h('div.rows', l.map((x) => h('div.work', x.p ? tile(x.p) : ic('folder'), h('span.grow', h('b.cut', x.name), h('small.cut', x.git ? x.rel : `${x.rel}, todavía sin Git`)), h('button.btn', { id: 'pub-' + x.rel, disabled: HUB.busy.has(x.rel), onclick: () => publishBox(x, me).catch(showError) }, HUB.busy.has(x.rel) ? 'Subiendo…' : 'Subir a GitHub')))));
}
async function publishBox(x, me) {
  const c = x.git ? await call('ghCheck', x.rel) : null, owners = [[me.login, me.login, 'Tu perfil'], ...me.orgs.filter((o) => o.create).map((o) => [o.login, o.name, 'Organización'])];
  let owner = me.login, priv = true;
  const name = h('input', { type: 'text', id: 'pn', spellcheck: false, value: x.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '-') }), out = h('p.err', { role: 'alert' }), vis = h('div'), ok = h('button.btn.pri', { type: 'button' }, 'Crear y subir');
  const paint = () => { const s = seg('Quién lo ve', priv, [[true, 'Privado'], [false, 'Público']], (v) => { priv = v; paint(); }); for (const b of s.children) b.type = 'button'; vis.replaceChildren(h('div.fld', h('span', 'Quién lo ve'), h('div', s), h('p.hint', priv ? 'Solo tú y las personas que invites. En una organización, también quienes ella permita.' : 'Cualquier persona en internet podrá ver el código y todo su historial.'))); };
  ok.addEventListener('click', async () => {
    const n = name.value.trim(); if (!n) return name.focus();
    if (c && c.secret.length && !ok.sure) { ok.sure = true; ok.textContent = 'Subir de todos modos'; out.textContent = `El historial incluye archivos que suelen tener claves: ${c.secret.slice(0, 5).join(', ')}${c.secret.length > 5 ? ` y ${c.secret.length - 5} más` : ''}. Quedarían en GitHub aunque ya los hayas borrado.`; return; }
    closeDlg(); HUB.busy.add(x.rel); hubDraw();
    try {
      const r = await call('ghPublish', x.rel, { owner, name: n, isPrivate: priv });
      toast(`${x.name} ya está en ${r.full}.${r.left.length ? ` ${plural(r.left.length, 'archivo con claves quedó', 'archivos con claves quedaron')} fuera.` : ''}`, { label: 'Ver en GitHub', action: () => call('ghWeb', r.full).catch(showError) });
      HUB.repos = null;
    } catch (e) { showError(e); }
    HUB.busy.delete(x.rel); await loadList(); loadHub(true);
  });
  paint();
  dialog(`Subir ${x.name} a GitHub`, [h('div.fld', h('span', 'Dónde'), picker({ id: 'po', label: 'Dónde', value: owner, opts: owners, on: (v) => { owner = v; } })), field('Nombre del repositorio', name), vis,
    !c || !c.commits ? h('p.hint', 'Se guarda todo en un primer commit y se sube. Quedan fuera .env, claves, bases de datos y dependencias como node_modules.') : h('p.hint', `Se ${c.commits === 1 ? 'sube 1 commit' : `suben ${c.commits} commits`} de la rama ${c.branch}.${c.changes ? ` ${plural(c.changes, 'archivo sin commit no se sube', 'archivos sin commit no se suben')}.` : ''}`), out],
  [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'), ok], true);
}

// ---------- repositorios ----------
function repoList(me) {
  if (!HUB.repos) return h('section.block', h('h2', 'Repositorios'), h('p.none', { role: 'status' }, HUB.wait ? 'Leyendo tus repositorios…' : 'No pude leerlos.'));
  const here = {}; for (const [rel, s] of Object.entries(HUB.links)) if (s && s !== 'otro') (here[s] ||= []).push(rel);
  const at = (r) => here[r.full.toLowerCase()], q = HUB.q.trim().toLowerCase(), owners = [...new Set(HUB.repos.map((r) => r.owner))].sort((a, b) => (b === me.login) - (a === me.login) || a.localeCompare(b));
  const l = HUB.repos.filter((r) => (!HUB.who || r.owner === HUB.who) && (HUB.where === 'all' || (HUB.where === 'here') === !!at(r)) && (!q || `${r.full} ${r.about}`.toLowerCase().includes(q)));
  const nameOf = (o) => (o === me.login ? 'Tu perfil' : (me.orgs.find((x) => x.login === o) || {}).name || o), set = (k) => (v) => { HUB[k] = v; HUB.max = 30; draw(); };
  return h('section.block', h('h2', 'Repositorios'),
    h('div.filters', h('input', { type: 'text', id: 'rq', value: HUB.q, placeholder: 'Buscar un repositorio', 'aria-label': 'Buscar un repositorio', oninput: (e) => set('q')(e.target.value) }),
      picker({ id: 'rw', label: 'De quién', value: HUB.who, opts: [['', 'Todas las cuentas', plural(HUB.repos.length, 'repositorio', 'repositorios')], ...owners.map((o) => [o, nameOf(o), plural(HUB.repos.filter((r) => r.owner === o).length, 'repositorio', 'repositorios')])], on: set('who') }),
      seg('Dónde están', HUB.where, [['all', 'Todos'], ['away', 'Faltan en esta PC'], ['here', 'En esta PC']], set('where'))),
    l.length ? h('div.rows', l.slice(0, HUB.max).map((r) => {
      const rels = at(r);
      return h('div.work', h('span.grow', h('b.cut', r.name, r.private ? ic('lock') : null), h('small.cut', [r.owner, r.private ? 'privado' : 'público', r.lang, r.archived ? 'archivado' : '', r.at ? ago(r.at) : ''].filter(Boolean).join(', '))),
        ibtn('github', `Abrir ${r.name} en GitHub`, () => call('ghWeb', r.full).catch(showError)),
        rels ? h('button.btn', { onclick: () => select(rels[0]) }, ic('check'), 'Abrir') : h('button.btn', { id: 'cl-' + r.full, disabled: HUB.busy.has(r.full), onclick: () => cloneBox(r) }, ic('download'), HUB.busy.has(r.full) ? 'Clonando…' : 'Clonar'));
    })) : h('p.none', 'Ningún repositorio coincide.'),
    l.length > HUB.max ? h('div', h('button.btn', { onclick: () => { HUB.max += 50; draw(); } }, `Ver más (faltan ${l.length - HUB.max})`)) : null);
}
function cloneBox(r) {
  let group = '';
  const groups = [...new Set(list.map((p) => p.group.split('/')[0]).filter(Boolean))].sort(), root = cfg.root.split(/[\\/]/).pop();
  dialog(`Clonar ${r.name}`, [h('p', `Se descarga una copia de ${r.full} en tu carpeta de trabajo${r.size > 1024 ? `, unos ${Math.round(r.size / 1024)} MB` : ''}.`), groups.length ? h('div.fld', h('span', 'Carpeta'), picker({ id: 'cg', label: 'Carpeta', value: '', opts: [['', root, 'Tu carpeta de trabajo'], ...groups.map((g) => [g, `${root} / ${g}`])], on: (v) => { group = v; } })) : null],
    [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'), h('button.btn.pri', { type: 'button', onclick: async () => {
      closeDlg(); HUB.busy.add(r.full); hubDraw();
      try {
        const rel = await call('ghClone', r.full, group);
        await loadList(); Object.assign(HUB, await call('ghLocal'));
        toast(`${r.name} ya está en tu carpeta de trabajo.`, { label: 'Abrir', action: () => select(rel) });
      } catch (e) { showError(e); }
      HUB.busy.delete(r.full); hubDraw();
    } }, 'Clonar')], true);
}
