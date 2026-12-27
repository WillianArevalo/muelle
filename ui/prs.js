'use strict';
// Pestaña de pull requests y ventana para publicar una versión.
const PQ = {}; // por proyecto: { d, error, n, more }
const prState = (x) => (x.state === 'MERGED' ? ['Unido', 'ok'] : x.state === 'CLOSED' ? ['Cerrado', ''] : x.clash ? ['Con conflictos', 'bad'] : x.draft ? ['Borrador', ''] : { fail: ['Fallaron las pruebas', 'bad'], run: ['Probando', 'warn'], ok: ['Listo', 'ok'] }[x.test] || ['Abierto', '']);
const prTag = (x) => { const [t, c] = prState(x); return h('span.st' + (c ? '.' + c : ''), t); };
let prTimer = 0;
async function loadPrs(rel = cur, n) {
  const q = (PQ[rel] ||= { files: new Set() }), seen = () => rel === cur && P[rel].tab === 'prs'; q.busy = true; if (seen()) draw();
  try { q.d = await call('prs', rel); q.error = null; } catch (e) { q.error = e; }
  q.busy = false; if (n) q.n = n; const all = q.d ? [...q.d.open, ...q.d.done] : []; if (!all.some((x) => x.n === q.n)) q.n = (all[0] || {}).n;
  if (seen()) { draw(); loadPr(rel); }
  // Mientras haya pruebas corriendo y la pestaña esté a la vista, se actualiza sola.
  clearTimeout(prTimer); if (q.d && q.d.open.some((x) => x.test === 'run' || x.unsure || (!x.test && Date.now() - x.at < 90000 && P[rel].data.actions))) prTimer = setTimeout(() => { if (seen() && !$('#dlg').open && !document.hidden) loadPrs(rel); else prTimer = 0; }, 12000);
}
addEventListener('focus', () => { if (cur && P[cur] && P[cur].tab === 'prs' && PQ[cur] && !PQ[cur].busy) loadPrs(cur); });
async function loadPr(rel = cur) {
  const q = PQ[rel], x = q && q.d && [...q.d.open, ...q.d.done].find((y) => y.n === q.n); if (!x || (q.more && q.more.n === x.n && q.more.sha === x.sha)) return;
  try { const m = await call('pr', rel, x.n); if (q.n !== x.n) return; q.more = { ...m, sha: x.sha }; q.files.clear(); } catch (e) { q.more = { n: x.n, sha: x.sha, error: e.message, files: [], commits: [] }; }
  if (rel === cur && P[rel].tab === 'prs') draw();
}
function prsPane(p, busy) {
  const rel = cur, q = PQ[rel]; if (!q || (!q.d && !q.error)) return h('div.page', h('p.none', 'Consultando GitHub…'));
  if (q.error && !q.d) return h('div.page', connect(q.error));
  const d = q.d, x = [...d.open, ...d.done].find((y) => y.n === q.n), now = p.data.status.branch;
  const row = (y) => h('button.commit' + (y.n === q.n ? '.sel' : ''), { id: 'pr' + y.n, onclick: () => { q.n = y.n; draw(); loadPr(); } }, h('span.grow', h('span.two', y.title), h('small.cut', `${y.from} hacia ${y.to}, ${ago(y.at)}`)), prTag(y));
  return h('div.cols', h('section.left', { 'aria-label': 'Pull requests' }, h('div.bar', h('button.btn.pri', { id: 'prnew', disabled: busy, onclick: () => prNew().catch(showError) }, ic('plus'), 'Crear'), p.data.release && d.can ? h('button.btn', { id: 'relnew', disabled: busy, onclick: () => relBox().catch(showError) }, ic('news'), 'Publicar versión') : null, h('span.grow'), h('button.icon', { title: 'Actualizar', 'aria-label': 'Actualizar', disabled: q.busy, onclick: () => loadPrs(rel) }, ic('sync'))),
    h('div.files', { 'data-keep': 'prs' }, d.open.length ? d.open.map(row) : h('p.none', 'No hay ninguno abierto. Cuando termines una mejora en su rama, créalo aquí.'), d.done.length ? [h('h3.day', 'Terminados'), d.done.map(row)] : null)),
  h('section.right', { 'data-keep': 'pr' }, !x ? h('p.none', 'Elige uno para ver qué cambia.') : prView(p, q, d, x, busy, now)));
}
function prView(p, q, d, x, busy, now) {
  const rel = cur, m = q.more && q.more.n === x.n ? q.more : null, open = x.state === 'OPEN', web = [...new Set(p.data.auto.filter((a) => a.branches.includes(x.to)).map((a) => a.domain))].join(' y ');
  return h('div.cm', h('div.sec-h', h('h2.grow', x.title), prTag(x)), h('div.way', h('code', x.from), ic('right'), h('code', x.to), h('small', x.who ? `de ${x.who}` : '')),
    open && x.clash ? h('p.tip', `${x.from} y ${x.to} cambiaron las mismas líneas. Hay que elegir qué queda antes de unir.`) : null, open && x.review === 'CHANGES_REQUESTED' ? h('p.tip', 'Alguien pidió cambios antes de unirlo.') : open && x.review === 'REVIEW_REQUIRED' ? h('p.tip', 'Falta que otra persona lo apruebe.') : null,
    open && web ? h('p.tip', `Al unirlo a ${x.to} se actualiza solo ${web}.`) : null,
    h('div.row.wrap', open && d.can && x.clash && !x.fork ? h('button.btn.pri', { disabled: busy, onclick: () => prFix(x) }, ic('merge'), 'Abrir para resolver') : open && d.can ? h('button.btn.pri', { id: 'prmerge', disabled: busy || x.draft || x.clash || x.unsure, onclick: () => prMerge(x).catch(showError) }, ic('merge'), x.unsure ? 'Comprobando…' : `Unir a ${x.to}`) : null,
      !open && x.state === 'MERGED' && x.from === now ? h('button.btn.pri', { disabled: busy, onclick: () => prGo(x.to) }, `Ir a ${x.to}`) : null,
      h('button.btn', { onclick: () => call('prWeb', rel, x.n).catch(showError) }, ic('github'), 'Abrir en GitHub'), open && d.can ? h('button.link', { disabled: busy, onclick: async () => { if (await confirmBox('Cerrar sin unir', [`"${x.title}" se cierra y sus cambios no llegan a ${x.to}. La rama ${x.from} se conserva.`], [{ label: 'Cerrar', value: 1, cls: '.danger' }]) && await act('Cerrando', () => call('prClose', rel, x.n), 'Pull request cerrado.')) loadPrs(rel); } }, 'Cerrar sin unir') : null),
    x.checks.length ? [h('h3', 'Pruebas'), h('ol.steps', x.checks.map((c) => h('li.' + ({ run: 'start', wait: 'no', cancel: 'no' }[c.state] || c.state), h('span.dot', c.state === 'ok' ? ic('check') : c.state === 'fail' ? ic('x') : null), h('span', c.name), h('small', c.state === 'ok' ? '' : RUN[c.state][0].toLowerCase()))))] : open && p.data.actions ? h('p.hint', 'GitHub todavía no empieza las pruebas.') : null,
    x.body ? h('p.body', x.body) : null,
    !m ? h('p.none', 'Leyendo los cambios…') : m.error ? h('p.err', m.error) : [h('h3', plural(m.commits.length, 'commit', 'commits')), h('ul.stat', m.commits.map((c) => h('li', h('span.grow.cut', { title: c.subject }, c.subject), h('small', c.who)))),
      h('h3', `${plural(x.files, 'archivo', 'archivos')}, `, h('span.plus', `+${x.add}`), ' ', h('span.minus', `-${x.del}`)), h('div.prfiles', m.files.map((f) => { const on = q.files.has(f.path); return h('div', h('button.prfile', { 'aria-expanded': String(on), onclick: () => { on ? q.files.delete(f.path) : q.files.add(f.path); draw(); } }, ic(on ? 'chev' : 'right'), h('span.grow.cut', { title: f.path }, f.path), h('small', KIND[f.kind]), h('small', `+${f.add} -${f.del}`)), on ? f.patch ? h('div.scroll', h('pre.diff', diffFrag(f.patch))) : h('p.hint', 'GitHub no muestra los cambios de este archivo.') : null); })), x.files > m.files.length ? h('p.hint', `Se muestran ${m.files.length}. El resto está en GitHub.`) : null]);
}
async function prGo(b) { if (await act('Cambiando de rama', async (_, rel) => { await call('switchTo', rel, b); await call('fetch', rel); })) { if (P[cur].data.status.behind) await pull(); toast(`Estás en ${b}.`); } }
async function prFix(x) { const rel = cur; if (await act('Abriendo la combinación', () => call('openMerge', rel, x.to, x.from))) { setTab('diff'); call('code', rel).catch(showError); toast(`Resuelve los conflictos en VS Code, haz commit y sube ${x.from}. El pull request se actualiza solo.`); } }
async function prMerge(x) {
  const rel = cur, p = P[rel], d = PQ[rel].d, web = [...new Set(p.data.auto.filter((a) => a.branches.includes(x.to)).map((a) => a.domain))].join(' y '), stays = x.fork || d.keep.includes(x.from) || /^(main|master|dev|develop|desarrollo|staging|production|produccion)$/i.test(x.from); let drop = !stays;
  const go = () => { closeDlg(); run(); }, bad = x.test === 'fail' ? 'Las pruebas fallaron. Si lo unes, ese error llega a los demás.' : x.test === 'run' ? 'Las pruebas todavía no terminan. Conviene esperar.' : '';
  dialog(`Unir a ${x.to}`, [h('div.way', h('code', x.from), ic('right'), h('code', x.to)), h('p', `"${x.title}" lleva ${plural(x.commits || 1, 'commit', 'commits')} a ${x.to}.`), bad ? h('p.tip', bad) : null, web ? h('p.tip', `Se actualiza solo ${web}.`) : null,
    x.to === d.main && d.join && x.from !== d.join && !/^version\//.test(x.from) ? h('p.tip', `Va directo a ${d.main}. Sueles juntar las mejoras en ${d.join}.`) : null, x.from === d.join && x.to === d.main ? h('p.hint', p.data.release ? `Pasa todo lo de ${x.from} a ${x.to}. No publica una versión: para eso usa "Publicar versión".` : `Pasa todo lo de ${x.from} a ${x.to}.`) : null,
    stays ? null : check(`Borrar la rama ${x.from}`, drop, (v) => { drop = v; }, 'Ya no hace falta después de unirla.')], [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'), h('button.btn' + (bad ? '.danger' : '.pri'), { type: 'button', id: 'prok', onclick: go }, bad ? 'Unir de todos modos' : 'Unir')], true);
  async function run() {
    let r; if (!(await act('Uniendo', async () => { r = await call('prMerge', rel, { n: x.n, sha: x.sha, how: d.how, drop }); }))) return loadPrs(rel);
    loadPrs(rel); const join = d.join && r.to === d.main && x.from !== d.join && p.data.branches.includes(d.join);
    toast(`${x.title}: unido a ${r.to}.`, join ? { label: `Poner ${d.join} al día`, action: () => act('Combinando ramas', () => call('bring', rel, d.main, d.join, true), `${d.join} ya tiene todo lo de ${d.main}.`) } : p.data.status.branch === x.from ? { label: `Ir a ${r.to}`, action: () => prGo(r.to) } : {});
  }
}

// ---------- crear ----------
async function prNew() {
  const rel = cur, p = P[rel], d = PQ[rel].d, all = [...new Set([p.data.status.branch, ...p.data.branches])].filter((b) => b && b !== '(detached)'), now = p.data.status.branch;
  let from = now, to = from === d.main || (d.join && from !== d.join) ? d.join || d.main : d.main, seq = 0, c = null, mine = false; if (from === to) to = d.main; if (from === d.main) from = all.find((b) => b !== d.main) || now, to = from === d.join ? d.main : d.join || d.main;
  const out = h('p.err', { role: 'alert' }), info = h('div'), t = h('input', { type: 'text', id: 'prt', maxLength: 250, oninput: () => { mine = true; } }), b = h('textarea', { id: 'prb', rows: 6, oninput: () => { mine = true; } }), ok = h('button.btn.pri', { type: 'button', id: 'prcreate', disabled: true, onclick: () => go() }, 'Crear pull request'), opts = all.map((x) => [x, x]);
  const wise = h('button.btn', { type: 'button', disabled: true, onclick: async () => { wise.disabled = true; wise.lastChild.textContent = 'Escribiendo…'; try { const r = await call('prText', rel, c.commits); t.value = r.title; b.value = r.body; mine = true; } catch (e) { out.textContent = e.message; } wise.disabled = false; wise.lastChild.textContent = 'Escribir con IA'; } }, ic('spark'), h('span', 'Escribir con IA'));
  async function look() {
    const n = ++seq; ok.disabled = wise.disabled = true; out.textContent = ''; if (from === to) return info.replaceChildren(h('p.none', 'Elige dos ramas distintas.'));
    info.replaceChildren(h('p.hint', 'Comparando las ramas…'));
    try {
      const r = await call('prDraft', rel, from, to); if (n !== seq) return; c = r; const had = d.open.find((x) => x.from === from && x.to === to);
      if (had) return info.replaceChildren(h('p.tip', `Ya hay uno abierto con estas ramas: "${had.title}". Lo que subas a ${from} se agrega solo.`));
      if (r.same) return info.replaceChildren(h('p.none', `${to} ya tiene todo lo de ${from}.`));
      info.replaceChildren(...[h('p.hint', `Lleva ${plural(r.commits.length, 'commit', 'commits')} a ${to}.${r.push ? ` Antes sube ${from} a GitHub.` : ''}`), from === now && p.data.status.files.length ? h('p.tip', `Tienes ${plural(p.data.status.files.length, 'archivo', 'archivos')} sin commit que no van incluidos.`) : null, to === d.main && d.join && from !== d.join ? h('p.tip', `Va directo a ${d.main}. Sueles juntar las mejoras en ${d.join}.`) : null, h('ul.stat', r.commits.slice(0, 6).map((x) => h('li', h('span.cut', x.subject))), r.commits.length > 6 ? h('li', `y ${r.commits.length - 6} más`) : null)].filter(Boolean));
      if (!mine) { t.value = r.commits.length ? bare(r.commits[r.commits.length - 1].subject) : `De ${from} a ${to}`; b.value = r.commits.length > 1 ? r.commits.map((x) => `- ${x.subject}`).reverse().join('\n') : (r.commits[0] || {}).body || ''; }
      ok.disabled = false; wise.disabled = !r.commits.length;
    } catch (e) { if (n === seq) info.replaceChildren(h('p.err', e.message)); }
  }
  async function go() { ok.disabled = true; ok.textContent = 'Creando…'; out.textContent = ''; try { const r = await call('prCreate', rel, { from, to, title: t.value, body: b.value }); closeDlg(); toast('Pull request creado. GitHub empieza las pruebas en unos segundos.'); refresh(rel); loadPrs(rel, r.n); } catch (e) { ok.disabled = false; ok.textContent = 'Crear pull request'; out.textContent = e.message; } }
  dialog('Crear pull request', [h('div.pair.eq', h('div.fld', h('span', 'Llevar los cambios de'), picker({ id: 'prf', label: 'Rama de origen', value: from, opts, on: (v) => { from = v; look(); } })), h('div.fld', h('span', 'hacia'), picker({ id: 'prto', label: 'Rama de destino', value: to, opts, on: (v) => { to = v; look(); } }))), info, field('Título', t), field('Descripción', b), out], [wise, h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'), ok]); look();
}

// ---------- publicar una versión ----------
const NEWSK = [['nuevo', 'Nuevo', 'Algo que antes no existía'], ['mejora', 'Mejora', 'Algo que ahora funciona mejor'], ['arreglo', 'Arreglo', 'Un error corregido']];
async function relBox() {
  const rel = cur, p = P[rel], d = PQ[rel].d, had = d.open.find((x) => /^version\//.test(x.from)); if (had) { PQ[rel].n = had.n; draw(); loadPr(); return toast(`Ya hay una versión lista para unir: ${had.title}.`); }
  let from = d.join || d.main, kind = 'minor', c = null, l = [], seq = 0, por = '', typed = false; const out = h('p.err', { role: 'alert' }), info = h('div'), nums = h('div'), news = h('div.relnews'), who = h('div'), t = h('input', { type: 'text', id: 'relt', maxLength: 80, placeholder: 'De qué trata esta versión' }), ok = h('button.btn.pri', { type: 'button', id: 'relok', disabled: true, onclick: () => go() }, 'Preparar versión');
  const next = (k) => { const [a, b, x] = c.version.split('.').map(Number); return k === 'major' ? `${a + 1}.0.0` : k === 'minor' ? `${a}.${b + 1}.0` : `${a}.${b}.${x + 1}`; };
  const drawNums = () => nums.replaceChildren(seg('Tipo de versión', kind, [['patch', `Arreglo, ${next('patch')}`], ['minor', `Función nueva, ${next('minor')}`], ['major', `Cambio grande, ${next('major')}`]], (v) => { kind = v; typed = true; drawNums(); }));
  nums.addEventListener('click', (e) => e.preventDefault());
  const drawNews = () => news.replaceChildren(...l.map((x, i) => h('div.row', picker({ label: `Tipo de la novedad ${i + 1}`, value: x.tipo, opts: NEWSK, on: (v) => { x.tipo = v; }, cls: '.short' }), h('input.grow', { type: 'text', value: x.texto, 'aria-label': `Novedad ${i + 1}`, oninput: (e) => { x.texto = e.target.value; } }), h('button.icon', { type: 'button', title: 'Quitar', 'aria-label': `Quitar la novedad ${i + 1}`, onclick: () => { l.splice(i, 1); drawNews(); } }, ic('x')))), h('div', h('button.link', { type: 'button', id: 'reladd', onclick: () => { l.push({ tipo: 'nuevo', texto: '' }); drawNews(); news.querySelectorAll('input')[l.length - 1].focus(); } }, 'Agregar novedad')));
  const wise = h('button.btn', { type: 'button', disabled: true, onclick: async () => { wise.disabled = true; wise.lastChild.textContent = 'Escribiendo…'; out.textContent = ''; try { const r = await call('relNotes', rel, c.commits); l = r.changes; if (r.title) t.value = r.title; if (!typed) { kind = l.some((x) => x.tipo === 'nuevo') ? 'minor' : 'patch'; drawNums(); } drawNews(); } catch (e) { out.textContent = e.message; } wise.disabled = false; wise.lastChild.textContent = 'Escribir con IA'; } }, ic('spark'), h('span', 'Escribir con IA'));
  async function look() {
    const n = ++seq; ok.disabled = wise.disabled = true; info.replaceChildren(h('p.hint', 'Viendo qué cambió…'));
    try {
      const r = await call('relPlan', rel, from, d.main); if (n !== seq) return; c = r; drawNums(); por ||= r.people[0] || ''; who.replaceChildren(h('div.fld', h('span', 'Publica'), picker({ id: 'relwho', label: 'Quién publica', value: por, free: true, opts: r.people.map((x) => [x, x]), on: (v) => { por = v; } })));
      info.replaceChildren(...[h('p.hint', r.commits.length ? `${plural(r.commits.length, 'cambio', 'cambios')} desde la ${r.version}:` : `No hay cambios desde la ${r.version}.`), h('ul.stat', r.commits.slice(0, 8).map((x) => h('li', h('span.grow.cut', { title: x.subject }, x.subject), h('small', x.who))), r.commits.length > 8 ? h('li', `y ${r.commits.length - 8} más`) : null), r.unsent ? h('p.tip', `${from} tiene ${plural(r.unsent, 'commit', 'commits')} sin subir que no van incluidos.`) : null].filter(Boolean)); ok.disabled = wise.disabled = !r.commits.length;
    } catch (e) { if (n === seq) info.replaceChildren(h('p.err', e.message)); }
  }
  async function go() { ok.disabled = true; ok.textContent = 'Preparando…'; out.textContent = ''; try { const r = await call('relPublish', rel, { from, version: next(kind), title: t.value, por, changes: l }, d.main); closeDlg(); toast(`La ${r.version} está lista. Cuando las pruebas terminen bien, únela y se publica.`); loadPrs(rel, r.n); } catch (e) { ok.disabled = false; ok.textContent = 'Preparar versión'; out.textContent = e.message; } }
  drawNews(); dialog('Publicar versión', [h('div.pair.eq', h('div.fld', h('span', 'Con lo que está en'), picker({ id: 'relf', label: 'Rama', value: from, opts: [...new Set([d.join, d.main].filter(Boolean))].map((x) => [x, x]), on: (v) => { from = v; look(); } })), who), info, nums, field('Título', t), h('div.fld', h('span', 'Novedades'), news), out], [wise, h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'), ok]); look();
}
