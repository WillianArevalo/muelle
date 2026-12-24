'use strict';
// Panel: el resumen de todos los proyectos visibles.
const V = { mine: true, day: null, sync: '' };

function drawPanel() {
  const vis = list.filter((p) => !p.hidden), ready = vis.filter((p) => brief[p.rel] && !brief[p.rel].error);
  const every = ready.flatMap((p) => brief[p.rel].commits.map((c) => ({ ...c, p }))).sort((a, b) => b.at - a.at);
  const all = V.mine ? every.filter((c) => c.mine) : every;
  const month = all.filter((c) => c.at >= dayStart(Date.now()) - 29 * DAY);
  const week = all.filter((c) => c.at >= dayStart(Date.now()) - 6 * DAY);
  const loading = ready.length < vis.filter((p) => !(brief[p.rel] || {}).error).length;

  const work = ready.filter((p) => { const b = brief[p.rel]; return b.changes || b.ahead || b.behind || b.conflict; })
    .sort((a, b) => b.pinned - a.pinned || (brief[b.rel].last || 0) - (brief[a.rel].last || 0));
  const tasks = vis.flatMap((p) => p.tasks.filter((t) => !t.done).map((t) => ({ ...t, p })));
  const ships = vis.flatMap((p) => p.ships.map((s) => ({ ...s, p }))).sort((a, b) => b.at - a.at).slice(0, 6);
  const old = ready.filter((p) => !p.pinned && !brief[p.rel].changes && Date.now() - brief[p.rel].last > 90 * DAY);
  const inYard = [...new Map(month.map((c) => [c.p.rel, c.p])).values()].map((p) => ({ p, n: month.filter((c) => c.p === p).length })).sort((a, b) => b.n - a.n);
  const auto = ready.filter((p) => brief[p.rel].actions), noGh = (auto.map((p) => (A[p.rel] || {}).error).find((e) => e && (e.kind === 'gh-login' || e.kind === 'gh-missing')));
  const risk = ready.filter((p) => brief[p.rel].flows);
  const shown = V.day ? month.filter((c) => dayStart(c.at) === V.day) : all.slice(0, 14);

  return h('div.page', { 'data-keep': 'panel' },
    h('div.head', h('div.grow', h('h1', cap(new Date().toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' }))),
      h('p.lead', loading ? 'Leyendo tus proyectos…' : week.length ? `${V.mine ? 'Llevas' : 'Hay'} ${plural(week.length, 'commit', 'commits')} en ${plural(new Set(week.map((c) => c.p)).size, 'proyecto', 'proyectos')} en los últimos 7 días.` : 'Sin commits en los últimos 7 días.')),
      h('button.btn', { onclick: syncAll, disabled: !!V.sync }, ic('sync'), V.sync || 'Buscar novedades en GitHub'),
      h('button.btn.pri', { onclick: () => reportBox(ready), disabled: !every.length }, ic('spark'), 'Resumir mi trabajo')),

    troubleBlock(vis),
    risk.length && !localStorage.getItem('sinRiesgo') ? h('div.note', ic('shield'), h('span.grow', `${plural(risk.length, 'proyecto puede', 'proyectos pueden')} marcar un despliegue como bueno aunque falle: `, risk.map((p, i) => [i ? ', ' : '', h('button.link', { onclick: () => select(p.rel, 'actions') }, p.name)]), '. Ábrelo y presiona Corregir.'), h('button.icon', { 'aria-label': 'No volver a mostrar', title: 'No volver a mostrar', onclick: () => { localStorage.setItem('sinRiesgo', '1'); draw(); } }, ic('x'))) : null,
    old.length > 2 && !localStorage.getItem('sinSugerencia') ? h('div.note', h('span.grow', `${plural(old.length, 'proyecto lleva', 'proyectos llevan')} más de 90 días sin commits.`),
      h('button.link', { onclick: () => hideMany(old) }, 'Ocultarlos'), h('button.link', { onclick: manage }, 'Elegir cuáles mostrar'),
      h('button.icon', { 'aria-label': 'No volver a sugerir', title: 'No volver a sugerir', onclick: () => { localStorage.setItem('sinSugerencia', '1'); draw(); } }, ic('x'))) : null,

    h('section.block', h('div.sec-h', h('h2.grow', 'Commits de los últimos 30 días'), seg('De quién', V.mine, [[true, 'Míos'], [false, 'De todos']], (v) => { V.mine = v; V.day = null; draw(); })),
      yard(month, 30, { color: (c) => col(c.p), tip: (c) => `${c.p.name}: ${c.subject}`, sel: V.day, pick: (d) => { V.day = d; draw(); } }),
      inYard.length ? h('div.legend', inYard.slice(0, 10).map(({ p, n }) => h('button', { onclick: () => select(p.rel, 'sum') }, h('i', { vars: { '--c': col(p) } }), p.name, h('b', String(n)))), inYard.length > 10 ? h('span.hint', `y ${inYard.length - 10} más`) : null) : null),

    h('div.split',
      h('div',
        h('section.block', h('h2', 'Por terminar'),
          work.length ? h('div.rows', work.map((p) => { const b = brief[p.rel]; return h('button.work', { onclick: () => select(p.rel, 'diff') }, tile(p), h('span.grow', h('b.cut', p.name), h('small.cut', b.branch)),
            b.conflict ? h('span.st.bad', 'Con conflictos') : null, b.behind ? h('span.st', `${b.behind} por traer`) : null, b.ahead ? h('span.st.warn', `${b.ahead} sin subir`) : null, b.changes ? h('span.st', plural(b.changes, 'archivo sin commit', 'archivos sin commit')) : null); }))
            : h('p.none', loading ? 'Leyendo…' : 'Todo tiene commit y está subido.')),
        h('section.block', h('div.sec-h', h('h2.grow', V.day ? `Commits del ${new Date(V.day).toLocaleDateString('es', { day: 'numeric', month: 'long' })}` : 'Últimos commits'), V.day ? h('button.link', { onclick: () => { V.day = null; draw(); } }, 'Ver los últimos') : null),
          shown.length ? h('div.rows', shown.map((c) => h('button.work', { onclick: () => openCommit(c.p.rel, c.hash) }, h('i.sw', { vars: { '--c': col(c.p) } }), h('span.grow', h('span.two', c.subject), h('small.cut', `${c.p.name}${c.mine ? '' : `, ${c.author}`}`)), h('span.when', V.day ? hour(c.at) : ago(c.at)))))
            : h('p.none', loading ? 'Leyendo…' : 'No hay commits en los últimos 90 días.'))),
      h('div',
        plans.length ? h('section.block', h('h2', 'Programados'), h('div.rows', plans.map((x) => planRow(x, true)))) : null,
        sitesBlock(vis),
        auto.length ? h('section.block', h('h2', 'GitHub Actions'), noGh ? connect(noGh) : h('div.rows', auto.filter((p) => A[p.rel] && A[p.rel].list[0]).map((p) => ({ p, r: A[p.rel].list[0] })).sort((a, b) => (b.r.state === 'fail') - (a.r.state === 'fail') || b.r.at - a.r.at).slice(0, 8).map(({ p, r }) => h('button.work', { onclick: () => select(p.rel, 'actions') }, h('i.light.' + r.state), h('span.grow', h('b.cut', p.name), h('small.cut', r.title)), runSt(r.state), h('span.when', ago(r.at)))))) : null,
        h('section.block', h('h2', 'Pendientes'),
          tasks.length ? h('div.rows', tasks.slice(0, 12).map((t) => taskRow(t.p, t, true)), tasks.length > 12 ? h('p.hint', `y ${tasks.length - 12} más`) : null) : h('p.none', 'Anota lo que te falta en la pestaña Pendientes de cada proyecto y lo verás aquí.')),
        h('section.block', h('h2', 'Últimos despliegues'),
          ships.length ? h('div.rows', ships.map((s) => h('button.work', { onclick: () => select(s.p.rel, 'ship') }, h('i.sw', { vars: { '--c': col(s.p) } }), h('span.grow', h('b.cut', s.p.name), h('small.cut', s.domain || s.env)), h('span.st.' + (s.ok ? 'ok' : 'bad'), shipText(s)), h('span.when', ago(s.at))))) : h('p.none', 'Aquí verás lo que despliegues desde Muelle.')))));
}

async function pool(items, fn, n = 4) { const q = [...items]; await Promise.all(Array.from({ length: n }, async () => { for (let x; (x = q.shift());) await fn(x); })); }

async function syncAll() {
  const vis = list.filter((p) => !p.hidden);
  let n = 0, bad = 0;
  V.sync = 'Buscando…'; draw();
  await pool(vis, async (p) => {
    try { if (!(await call('fetch', p.rel))) bad++; brief[p.rel] = await call('brief', p.rel); } catch { bad++; }
    V.sync = `Buscando ${++n} de ${vis.length}`; drawList(); if (onPanel()) draw();
  });
  V.sync = ''; if (onPanel()) draw();
  toast(bad ? `Listo, pero ${plural(bad, 'proyecto no respondió', 'proyectos no respondieron')}.` : 'Todo está al día con GitHub.', { bad: bad > 0 });
}

// Informe con IA de uno o varios proyectos.
function reportBox(projects) {
  let days = 7, mine = true, busy = false, text = '';
  const one = projects.length === 1;
  const paint = () => {
    const from = days === 1 ? dayStart(Date.now()) : dayStart(Date.now()) - (days - 1) * DAY;
    const groups = projects.map((p) => ({ name: p.name, commits: brief[p.rel].commits.filter((c) => c.at >= from && (!mine || c.mine)).map((c) => c.subject) })).filter((g) => g.commits.length);
    const n = groups.reduce((a, g) => a + g.commits.length, 0);
    const name = { 1: 'hoy', 7: 'últimos 7 días', 30: 'últimos 30 días', 90: 'últimos 90 días' }[days];
    dialog(one ? `Resumen de ${projects[0].name}` : 'Resumen de mi trabajo', [
      h('div.row', seg('Periodo', days, [[1, 'Hoy'], [7, '7 días'], [30, '30 días'], [90, '90 días']], (v) => { if (!busy) { days = v; text = ''; paint(); } }), seg('De quién', mine, [[true, 'Míos'], [false, 'De todos']], (v) => { if (!busy) { mine = v; text = ''; paint(); } })),
      h('p.hint', n ? `${plural(n, 'commit', 'commits')} en ${plural(groups.length, 'proyecto', 'proyectos')}. A la IA solo se le envían los títulos de los commits, no el código.` : 'No hay commits en ese periodo.'),
      text ? h('textarea.report', { value: text, 'aria-label': 'Resumen', oninput: (e) => { text = e.target.value; } }) : busy ? h('p.none', { role: 'status' }, 'La IA está escribiendo el resumen…') : null,
    ], [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cerrar'),
      text ? h('button.btn', { type: 'button', onclick: async () => { await navigator.clipboard.writeText(text); toast('Resumen copiado.'); } }, ic('copy'), 'Copiar') : null,
      h('button.btn.pri', { type: 'button', disabled: busy || !n, onclick: async () => {
        busy = true; text = ''; paint();
        try { text = await call('report', groups, name); } catch (e) { closeDlg(); showError(e); }
        busy = false; if ($('#dlg').open) paint();
      } }, ic('spark'), text ? 'Escribir otro' : 'Escribir resumen')]);
    for (const b of $('#dlg').querySelectorAll('.seg button')) b.type = 'button';
  };
  paint();
}

// ---------- qué proyectos se ven ----------
async function setProject(p, c) {
  const put = (x) => { Object.assign(x, c, c.hidden && { pinned: false }); drawList(); };
  put(p);
  try { await call('setProject', p.rel, c); } catch (e) { return showError(e); }
  // Si la lista se releyó mientras se guardaba, trae el valor de antes.
  const now = list.find((x) => x.rel === p.rel);
  if (now && now !== p) put(now);
}
async function hideMany(ps) {
  for (const p of ps) await setProject(p, { hidden: true });
  draw();
  toast(`${plural(ps.length, 'proyecto oculto', 'proyectos ocultos')}. Los archivos siguen en su carpeta.`, { label: 'Deshacer', action: async () => { for (const p of ps) await setProject(p, { hidden: false }); draw(); } });
}
function manage() {
  const on = new Set(list.filter((p) => !p.hidden).map((p) => p.rel)), last = {};
  for (const p of list) if (brief[p.rel] && brief[p.rel].last !== undefined) last[p.rel] = brief[p.rel].last;
  const box = h('div.rows'), n = h('p.hint.grow');
  const count = () => { n.textContent = `Se mostrarán ${on.size} de ${list.length}`; };
  const paint = () => {
    count();
    box.replaceChildren(...[...list].sort((a, b) => (last[b.rel] || 0) - (last[a.rel] || 0)).map((p) => h('label.work', h('input', { type: 'checkbox', checked: on.has(p.rel), onchange: (e) => { e.target.checked ? on.add(p.rel) : on.delete(p.rel); count(); } }), tile(p), h('span.grow', h('b.cut', p.name), p.group ? h('small.cut', p.group) : null),
      h('span.when', last[p.rel] === undefined ? '…' : last[p.rel] ? `último commit ${ago(last[p.rel])}` : 'sin commits'))));
  };
  const only = (f) => { on.clear(); for (const p of list) if (f(p)) on.add(p.rel); paint(); };
  paint();
  dialog('Proyectos en la barra', [h('p.hint', 'Ocultar un proyecto solo lo quita de Muelle. No borra nada de tu carpeta.'),
    h('div.row', h('button.btn', { type: 'button', onclick: () => only((p) => p.pinned || Date.now() - (last[p.rel] || 0) < 90 * DAY) }, 'Solo los activos en 90 días'), h('button.btn', { type: 'button', onclick: () => only(() => true) }, 'Todos'), h('button.btn', { type: 'button', onclick: () => only(() => false) }, 'Ninguno')), box],
  [n, h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'), h('button.btn.pri', { type: 'button', onclick: async () => {
    closeDlg();
    for (const p of list) if (p.hidden === on.has(p.rel)) await setProject(p, { hidden: !on.has(p.rel) });
    draw(); loadList();
  } }, 'Guardar')]);
  pool(list.filter((p) => last[p.rel] === undefined), async (p) => { try { last[p.rel] = await call('lastAt', p.rel); } catch { last[p.rel] = 0; } }).then(paint);
}
