'use strict';
// Página de un proyecto y sus pestañas.
const KIND = { new: 'nuevo', edit: 'editado', del: 'eliminado', move: 'movido', conflict: 'conflicto' };
const shipText = (s) => (s.missed ? 'No se hizo' : !s.ok ? 'Falló' : s.back ? 'Vuelta atrás' : s.pushed ? 'Subido' : 'Desplegado');
const ibtn = (icon, label, fn) => h('button.btn.sq', { onclick: fn, title: label, 'aria-label': label }, ic(icon));

const gitHub = (d) => /^https:\/\/github\.com\//.test(d.web || '');
function drawProject(p) {
  const it = proj(cur), d = p.data, s = d.status, busy = !!p.busy, todo = it.tasks.filter((t) => !t.done).length;
  const branch = picker({ id: 'branch', label: 'Rama', icon: 'branch', disabled: busy, value: s.branch, opts: [...new Set([s.branch, ...d.branches])].map((b) => [b, b]), on: (b) => b !== s.branch && goBranch(b), tools: branchTools,
    extra: (q) => (d.branches.includes(q) ? null : { label: q ? `Crear rama "${q}"` : 'Crear rama nueva', do: () => newBranch(s.branch, q) }) });
  const tabs = [['sum', 'Resumen'], ['diff', 'Cambios', s.files.length], ['history', 'Commits'], ['ship', 'Desplegar'], ...(gitHub(d) ? [['prs', 'Pull requests', ((PQ[cur] || {}).d || { open: [] }).open.length]] : []), ...(d.actions ? [['actions', 'GitHub Actions']] : []), ...(d.envs.length || d.sites.length ? [['server', 'Servidor']] : []), ...(d.db ? [['db', 'Base de datos']] : []), ['cmds', 'Comandos'], ['tasks', 'Pendientes', todo]];
  if ((p.tab === 'prs' && !gitHub(d)) || (p.tab === 'db' && !d.db) || (p.tab === 'actions' && !d.actions) || (p.tab === 'server' && !d.envs.length && !d.sites.length)) p.tab = 'sum';
  const pane = { prs: prsPane, db: dbPane, server: serverPane, actions: actionsPane, sum: sumPane, diff: diffPane, history: historyPane, ship: shipPane, cmds: cmdPane, tasks: taskPane }[p.tab];
  return h('div.proj-page',
    h('header', h('button.tilebtn', { title: 'Cambiar icono', 'aria-label': 'Cambiar icono', onclick: () => iconBox(it) }, tile(it, true)), h('div.grow', h('h1.cut', it.name), it.group || d.app ? h('p.hint.cut', d.app ? verChip(d.app) : null, it.group) : null), upButton(cur), branch, d.branches.length > 1 ? h('button.btn.sq', { id: 'ramas', disabled: busy || s.merging, onclick: ramasBox, title: 'Llevar cambios entre ramas', 'aria-label': 'Llevar cambios entre ramas' }, ic('merge')) : null,
      s.behind ? h('button.btn', { disabled: busy, onclick: pull }, ic('down'), `Traer ${plural(s.behind, 'commit', 'commits')}`) : null,
      s.ahead || !s.upstream ? h('button.btn', { disabled: busy, title: hits(p) ? `Al subir se actualiza ${hits(p)}` : '', onclick: pushNow }, ic('up'), s.ahead ? `Subir ${plural(s.ahead, 'commit', 'commits')}` : 'Publicar rama') : null,
      h('div.group', ibtn('code', 'Abrir en VS Code', () => call('code', cur).catch(showError)), ibtn('term', 'Abrir terminal', () => call('terminal', cur).catch(showError)), ibtn('folder', 'Abrir carpeta', () => call('folder', cur)), d.web ? ibtn('github', 'Abrir en GitHub', () => call('web', cur).catch(showError)) : null)),
    h('div.tabs', { role: 'tablist' }, tabs.map(([k, t, n]) => h('button', { role: 'tab', id: 'tab-' + k, 'aria-selected': String(p.tab === k), onclick: () => setTab(k) }, t, n ? h('span.n', String(n)) : null))),
    s.merging ? h('div.note.bad', h('span.grow', s.conflict ? 'Hay conflictos por resolver. Ábrelos en VS Code, guarda y haz commit de todo.' : 'Hay una combinación a medias. Haz commit de todo para terminarla.'), h('button.link', { disabled: busy, onclick: () => act('Cancelando', (_, rel) => call('abortMerge', rel), 'Combinación cancelada.') }, 'Cancelar combinación')) : null,
    dbNote(p), p.tab === 'diff' || d.apart.some((a) => a.branch === s.branch) ? apartNotes(p, busy) : null, p.tab === 'actions' ? flowNotes(p, busy) : null,
    pane(p, busy, it));
}
// Los archivos sin commit no son de ninguna rama: al cambiar, se pregunta si van contigo o se quedan.
async function goBranch(b) {
  const p = P[cur], s = p.data.status, n = s.files.length;
  let how = 'switchTo';
  if (n && !s.merging && s.branch !== '(detached)') {
    const names = s.files.slice(0, 3).map((f) => f.path.split('/').pop()).join(', ') + (n > 3 ? ` y ${n - 3} más` : '');
    how = await confirmBox(`Cambiar a ${b}`, [`Tienes ${plural(n, 'archivo', 'archivos')} sin commit: ${names}.`, `Si ${n === 1 ? 'lo dejas, se guarda' : 'los dejas, se guardan'} en ${s.branch} y al volver ${n === 1 ? 'lo' : 'los'} recuperas con un botón. Si ${n === 1 ? 'lo llevas, saldrá' : 'los llevas, saldrán'} en Cambios de ${b}.`],
      [{ label: n === 1 ? 'Llevarlo conmigo' : 'Llevarlos conmigo', value: 'switchTo' }, { label: `Dejar en ${s.branch.length > 18 ? 'esta rama' : s.branch}`, value: 'leave', cls: '.pri' }]);
    if (!how) return draw(); // la lista ya mostraba la otra rama
  }
  if (!(await act('Cambiando de rama', (_, rel) => call(how, rel, b)))) return;
  toast(`Estás en ${b}.${how === 'leave' ? ` ${n === 1 ? 'El archivo quedó' : `Los ${n} archivos quedaron`} en ${s.branch}.` : n ? ` ${n === 1 ? 'El archivo vino' : `Los ${n} archivos vinieron`} contigo, sin commit.` : ''}`);
}
const hits = (p) => [...new Set(p.data.auto.filter((a) => a.branches.includes(p.data.status.branch)).map((a) => a.domain))].join(' y ');
function setTab(k) { const p = P[cur]; p.tab = k; draw(); if (k === 'diff') loadDiff(); if (k === 'history') loadCommit(); if (k === 'actions') loadRuns(cur); if (k === 'server') loadServer(); if (k === 'db') loadDbTab(); if (k === 'prs') loadPrs(cur); }
async function pushNow() { const rel = cur, web = hits(P[rel]); if (await reviewFirst(rel, null, web)) act('Subiendo a GitHub', () => call('push', rel), 'Subido a GitHub.'); }

// ---------- resumen ----------
function sumPane(p, busy, it) {
  const { status: s, activity, envs } = p.data, from = dayStart(Date.now()) - (p.days - 1) * DAY;
  const all = activity.filter((c) => c.at >= from && (!p.mine || c.mine)), b = brief[cur];
  const types = Object.entries(all.reduce((o, c) => { const k = typeOf(c.subject); o[k] = (o[k] || 0) + 1; return o; }, {})).sort((x, y) => y[1] - x[1]);
  const people = Object.entries(all.reduce((o, c) => { o[c.author] = (o[c.author] || 0) + 1; return o; }, {})).sort((x, y) => y[1] - x[1]);
  const active = new Set(all.map((c) => dayStart(c.at))).size;
  const shown = p.day ? all.filter((c) => dayStart(c.at) === p.day) : p.type != null ? all.filter((c) => typeOf(c.subject) === p.type) : all.slice(0, 12);
  const ship = it.ships[0], todo = it.tasks.filter((t) => !t.done);
  return h('div.page', { 'data-keep': 'sum' },
    h('section.block', h('div.sec-h', h('h2.grow', all.length ? `${plural(all.length, 'commit', 'commits')} en ${plural(active, 'día', 'días')} de trabajo` : 'Sin commits en este periodo'),
      seg('Periodo', p.days, [[7, '7 días'], [30, '30 días'], [90, '90 días']], (v) => { p.days = v; p.day = p.type = null; draw(); }), seg('De quién', p.mine, [[false, 'De todos'], [true, 'Míos']], (v) => { p.mine = v; p.day = p.type = null; draw(); }),
      h('button.btn.pri', { onclick: () => reportBox([it]), disabled: !activity.length || !b }, ic('spark'), 'Resumir con IA')),
      yard(all, p.days, { color: () => col(it), tip: (c) => c.subject, sel: p.day, pick: (d) => { p.day = d; p.type = null; draw(); } })),
    h('div.split',
      h('div', h('section.block', h('div.sec-h', h('h2.grow', p.day ? dayName(p.day) : p.type != null ? TYPES[p.type] || 'Otros commits' : 'Lo último'), p.day || p.type != null ? h('button.link', { onclick: () => { p.day = p.type = null; draw(); } }, 'Quitar filtro') : h('button.link', { onclick: () => setTab('history') }, 'Ver todos')),
        shown.length ? h('div.rows', shown.map((c) => h('button.work', { onclick: () => openCommit(cur, c.hash) }, h('span.grow', h('span.two', bare(c.subject)), h('small.cut', `${TYPES[typeOf(c.subject)] || 'Otro'}, ${c.author}`)), h('span.when', ago(c.at))))) : h('p.none', activity.length ? 'Prueba con un periodo más largo.' : 'No hay commits en los últimos 90 días.'))),
      h('div', p.data.app ? appBlock(cur, p.data.app) : null,
        h('section.block', h('h2', 'Estado'), h('div.rows',
          h('button.work', { onclick: () => setTab('diff') }, h('span.grow', 'Archivos sin commit'), h('b', String(s.files.length))),
          h('button.work', { onclick: () => setTab('history') }, h('span.grow', 'Commits sin subir'), h('b', String(s.ahead))),
          p.data.branches.length > 1 && !s.merging ? h('button.work', { disabled: busy, onclick: ramasBox }, h('span.grow', 'Llevar cambios entre ramas'), ic('merge')) : null,
          h('button.work', { onclick: () => setTab('ship') }, h('span.grow', 'Último despliegue'), h('span.st' + (ship ? (ship.ok ? '.ok' : '.bad') : ''), ship ? `${ship.ok ? '' : shipText(ship) + ', '}${ago(ship.at)}` : envs.length ? 'Ninguno desde aquí' : 'Sin destino')))),
        types.length ? h('section.block', h('h2', 'En qué se fue el trabajo'), h('div.bars', types.map(([k, n]) => h('button', { 'aria-pressed': String(p.type === k), onclick: () => { p.type = p.type === k ? null : k; p.day = null; draw(); } }, h('span.grow', TYPES[k] || 'Otros'), h('b', String(n)), h('i', { vars: { '--w': `${(n / types[0][1]) * 100}%` } }))))) : null,
        people.length > 1 ? h('section.block', h('h2', 'Quiénes'), h('div.rows', people.slice(0, 8).map(([a, n]) => h('div.work', h('span.grow.cut', a), h('b', String(n)))))) : null,
        todo.length ? h('section.block', h('h2', 'Pendientes'), h('div.rows', todo.slice(0, 6).map((t) => taskRow(it, t)))) : null)));
}

// ---------- cambios ----------
// Conventional Commits: el tipo y cuándo se usa cada uno.
const KINDS = [
  ['feat', 'Agregas algo que antes no existía: una pantalla, un botón, un reporte, una ruta de la API.'],
  ['fix', 'Corriges algo que funcionaba mal: un error, un cálculo incorrecto, un diseño roto.'],
  ['style', 'Solo cambia la forma del código, no lo que hace: espacios, sangría, comas. Un rediseño que se ve en pantalla suele ir como feat.'],
  ['refactor', 'Reorganizas o reescribes código sin agregar funciones ni corregir errores.'],
  ['perf', 'Haces que algo funcione más rápido o use menos recursos.'],
  ['docs', 'Solo cambias documentación: el README, guías o comentarios.'],
  ['test', 'Agregas o corriges pruebas automáticas.'],
  ['build', 'Cambias la compilación o las dependencias: composer, npm, Vite, assets compilados.'],
  ['ci', 'Cambias los despliegues o revisiones automáticas, como los archivos de GitHub Actions.'],
  ['chore', 'Mantenimiento que no toca el código de la app: configuración, .gitignore, limpieza de archivos.'],
  ['revert', 'Deshaces un commit anterior.'],
];
const PRE = /^([a-z]+)(?:\(([^()\n]*)\))?(!?):[ \t]*/i;
function preOf(msg) { const m = msg.match(PRE), t = m && m[1].toLowerCase(); return t && KINDS.some(([k]) => k === t) ? { type: t, scope: (m[2] || '').trim(), bang: m[3], rest: msg.slice(m[0].length) } : { type: '', scope: '', bang: '', rest: msg }; }
function setKind(p, t) {
  const o = preOf(p.msg), box = $('#msg'), head = t ? `${t}(${o.scope})${o.bang}: ` : '';
  p.msg = box.value = head + o.rest;
  $('#kind').set(t); box.focus();
  // El cursor queda entre los paréntesis para escribir la parte del sistema; vacíos, se quitan al hacer el commit.
  const at = t && !o.scope ? t.length + 1 : box.value.length;
  box.setSelectionRange(at, at);
}
function diffPane(p, busy) {
  const { status: s, tracksBuild, info } = p.data, files = s.files, sel = picked(p);
  const all = h('input', { type: 'checkbox', id: 'all', disabled: busy, checked: files.length > 0 && sel.length === files.length, indeterminate: sel.length > 0 && sel.length < files.length,
    onchange: (e) => { const v = e.target.checked; for (const f of files) if (!v || !risky(f)) setCheck(p, f, v); draw(); } });
  const front = info.build && tracksBuild && files.some((f) => /^resources\/(views|css|js)\//.test(f.path)) && !files.some((f) => f.path.startsWith('public/build/'));
  const web = hits(p), noSel = busy || !sel.length;
  return h('div.cols',
    h('section.left', { 'aria-label': 'Archivos' },
      h('div.bar', h('label.grow', all, files.length ? `${sel.length} de ${plural(files.length, 'archivo', 'archivos')}` : 'Sin cambios'), info.build ? h('button.btn', { disabled: busy, onclick: runBuild }, 'Compilar assets') : null),
      h('div.files', { 'data-keep': 'files' }, files.length ? treeRows(p, busy) : h('p.none', 'Todo está guardado en Git. Cuando edites algo, aparecerá aquí.')),
      h('div.compose',
        front ? h('p.tip', 'Cambiaste vistas o estilos y no has compilado los assets.') : null,
        picker({ id: 'kind', label: 'Tipo de commit', empty: 'Tipo de commit', disabled: busy, value: preOf(p.msg).type, wrap: true, wide: 400, opts: KINDS.map(([k, d]) => [k, k, d]), on: (t) => setKind(p, t), extra: (q) => (!q && preOf(p.msg).type ? { label: 'Quitar el tipo', icon: 'x', do: () => setKind(p, '') } : null) }),
        h('textarea', { id: 'msg', value: p.msg, disabled: busy, 'aria-label': 'Mensaje del commit', placeholder: 'Mensaje del commit. Si lo dejas vacío, lo escribe la IA.', oninput: (e) => { p.msg = e.target.value; $('#kind').set(preOf(p.msg).type); } }),
        web ? h('p.tip', `Al subir a ${s.branch} se actualiza solo ${web}.`) : null,
        h('div.row.cta', h('button.btn.pri', { disabled: noSel, title: `Guarda en ${s.branch} y sube a GitHub`, onclick: () => doCommit(true) }, ic('up'), 'Commit y subir'), h('button.btn.only', { id: 'only', disabled: noSel, title: `Guarda en ${s.branch}, sin subir`, onclick: () => doCommit(false) }, h('span.cut', `Commit en ${s.branch}`)), h('button.btn.sq', { disabled: noSel, onclick: genMessage, title: 'Escribir el mensaje con IA', 'aria-label': 'Escribir el mensaje con IA' }, ic('spark'))),
        files.length ? h('div.links', h('button.link.withic', { disabled: noSel, onclick: reviewBox }, ic('shield'), 'Revisar cambios'), h('button.link.withic', { disabled: noSel || s.merging || sel.length < 2, onclick: () => splitBox().catch(showError) }, ic('layers'), 'Dividir en varios commits'), h('button.link.withic', { disabled: noSel || s.merging, onclick: moveBox }, ic('branch'), 'Pasar cambios a otra rama')) : null,
        p.busy ? h('p.hint', { role: 'status' }, p.busy + '…') : null)),
    h('section.right', { 'data-keep': 'diff' }, p.file ? [h('div.path.cut', p.file), h('pre.diff', { id: 'diff' }, p.diffFor === p.file ? p.diffLines.cloneNode(true) : '')] : h('p.none', 'Elige un archivo para ver qué cambió.')));
}
async function loadDiff() {
  const rel = cur, p = P[rel], f = p.data && p.data.status.files.find((x) => x.path === p.file);
  if (!f) return;
  let t;
  try { t = await call('diff', rel, f); } catch { t = ''; }
  if (p.file !== f.path) return;
  const frag = diffFrag(t);
  if (!frag.childNodes.length) frag.append(h('div.h', { 'data-n': '' }, f.kind === 'move' ? `Movido desde ${f.from}` : 'Sin contenido que mostrar.'));
  p.diffFor = p.file; p.diffLines = frag;
  if (rel === cur && $('#diff')) $('#diff').replaceChildren(frag.cloneNode(true));
}

// ---------- commits ----------
function historyPane(p, busy) {
  const { log, status: s, unsent } = p.data, q = (p.q || '').toLowerCase(), mine = new Set(unsent), marks = p.marks = new Set([...(p.marks || [])].filter((x) => mine.has(x)));
  let day = '';
  const rows = [];
  log.forEach((c, i) => {
    if (q && !`${c.subject} ${c.author} ${c.hash}`.toLowerCase().includes(q)) return;
    const d = dayName(c.at);
    if (d !== day) rows.push(h('h3.day', (day = d)));
    const local = mine.has(c.hash);
    const row = h('button.commit' + (c.hash === p.commit ? '.sel' : ''), { id: 'c' + c.hash, onclick: () => { p.commit = c.hash; draw(); loadCommit(); } }, h('span.grow', h('span.two', c.subject), h('small.cut', `${c.author}, ${hour(c.at)}`)), local ? h('span.st.warn', 'sin subir') : null);
    rows.push(!local ? row : h('div.unsent', h('input', { type: 'checkbox', id: 'm' + c.hash, checked: marks.has(c.hash), disabled: busy || s.merging, 'aria-label': `Marcar: ${c.subject}`, onchange: (e) => { if (e.target.checked) marks.add(c.hash); else marks.delete(c.hash); draw(); } }), row));
  });
  const x = p.shown && p.shown.hash === p.commit ? p.shown : null;
  return h('div.cols',
    h('section.left', { 'aria-label': 'Commits' }, h('div.bar', h('input.grow', { type: 'text', id: 'q', value: p.q || '', placeholder: 'Buscar en los commits', 'aria-label': 'Buscar en los commits', oninput: (e) => { p.q = e.target.value; draw(); } })),
      h('div.files', { 'data-keep': 'log' }, rows.length ? rows : h('p.none', log.length ? 'Ningún commit coincide.' : 'Este proyecto todavía no tiene commits.'), log.length >= 300 && !q ? h('p.none', 'Se muestran los últimos 300. El resto está en GitHub.') : null),
      unsent.length ? h('div.compose', h('p.hint', 'Marca commits sin subir para convertirlos otra vez en cambios. Tus archivos no se tocan.'), h('div.row', h('button.btn', { id: 'uncommit', disabled: busy || s.merging || !marks.size, onclick: () => uncommit([...marks]) }, marks.size ? `Convertir ${plural(marks.size, 'commit', 'commits')} en cambios` : 'Convertir en cambios'), marks.size < unsent.length ? h('button.link', { disabled: busy, onclick: () => { for (const x of unsent) marks.add(x); draw(); } }, 'Marcar todos') : h('button.link', { onclick: () => { marks.clear(); draw(); } }, 'Quitar marcas'))) : null),
    h('section.right', { 'data-keep': 'commit' }, !p.commit ? h('p.none', 'Elige un commit para ver qué cambió.') : !x ? h('p.none', 'Abriendo…') : [
      h('div.cm', h('h2', x.message.split('\n')[0]), x.message.includes('\n') ? h('p.body', x.message.split('\n').slice(1).join('\n').trim()) : null, h('p.hint', `${x.author}, ${dayName(x.at).toLowerCase()} a las ${hour(x.at)}, `, h('code', x.hash)),
        mine.has(x.hash) && !s.merging ? h('div', h('button.btn', { disabled: busy, title: 'Los archivos vuelven a la lista de cambios', onclick: () => uncommit([x.hash]) }, 'Deshacer commit')) : null,
        h('ul.stat', x.files.slice(0, 60).map((f) => h('li', h('span.grow.cut', f.path), f.bin ? h('small', 'binario') : [f.add ? h('b.plus', `+${f.add}`) : null, f.del ? h('b.minus', `−${f.del}`) : null])), x.files.length > 60 ? h('li', `y ${x.files.length - 60} archivos más`) : null)),
      h('pre.diff', x.frag.cloneNode(true))]));
}
async function uncommit(hashes) {
  const p = P[cur], log = p.data.log, last = log.find((c) => hashes.includes(c.hash));
  const ok = await act('Deshaciendo', async (_, rel) => { await call('undo', rel, hashes); p.commit = null; p.marks = new Set(); if (!p.msg && last) p.msg = last.subject; });
  if (!ok) return;
  if (P[cur] === p) setTab('diff');
  toast(`${hashes.length === 1 ? 'El commit volvió' : `Los ${hashes.length} commits volvieron`} a la lista de cambios.`, { label: 'Pasar a otra rama', action: () => { if (P[cur] === p) moveBox(); } });
}
async function loadCommit() {
  const rel = cur, p = P[rel];
  if (!p.data) return;
  if (!p.commit && p.data.log[0]) { p.commit = p.data.log[0].hash; draw(); }
  const want = p.commit;
  if (!want || (p.shown && p.shown.hash === want)) return;
  try { const x = await call('show', rel, want); x.frag = diffFrag(x.patch); if (p.commit === want) { p.shown = x; if (rel === cur && p.tab === 'history') draw(); } } catch (e) { showError(e); }
}
async function openCommit(rel, hash) { P[rel] ||= fresh(); P[rel].commit = hash; await select(rel, 'history'); }

// ---------- desplegar ----------
function shipPane(p, busy, it) {
  const { envs } = p.data;
  const soon = plans.filter((x) => x.rel === cur), web = hits(p);
  const side = [soon.length ? h('section.block', h('h2', 'Programados'), h('div.rows', soon.map((x) => planRow(x)))) : null, h('section.block', h('h2', 'Historial'), it.ships.length ? h('div.rows', it.ships.slice(0, 12).map((s) => h('div.work', h('span.grow', h('b.cut', s.env), h('small', [s.missed ? 'Muelle estaba cerrada' : s.commit ? `commit ${s.commit}` : 'no terminó', s.auto ? 'programado' : ''].filter(Boolean).join(', '))), h('span.st.' + (s.ok ? 'ok' : 'bad'), shipText(s)), h('span.when', ago(s.at))))) : h('p.none', 'Todavía no has desplegado desde aquí.'))];
  if (!envs.length) return h('div.page', { 'data-keep': 'ship' }, h('div.split.ship',
    h('div', p.data.actions ? h('section.block', h('h2', web ? `Se despliega desde GitHub en ${web}` : 'Este proyecto usa GitHub Actions'), h('p.hint', 'Al subir tus commits, GitHub Actions hace su trabajo. También puedes dejar la subida programada.'), h('div.row', h('button.btn', { disabled: busy, onclick: () => planBox().catch(showError) }, ic('clock'), 'Programar'))) : null,
      h('section.block', h('h2', p.data.actions ? 'Desplegar por SSH' : 'Este proyecto no tiene destino'), h('p.hint', 'Dime en qué servidor y carpeta está, y desde ahí se despliega con un botón.'), h('div', h('button.btn' + (p.data.actions ? '' : '.pri'), { onclick: () => editEnv() }, 'Agregar destino')))),
    h('div', side)));
  const e = envs.find((x) => x.id === p.env) || envs[0], run = p.runs[e.id] || { steps: {} }, ready = e.host && e.path;
  const fact = (k, v) => [h('dt', k), h('dd', v)];
  return h('div.page', { 'data-keep': 'ship' },
    h('div.dests', envs.map((x) => h('button', { 'aria-pressed': String(x.id === e.id), onclick: () => { p.env = x.id; draw(); } }, h('b', x.name), h('small', x.domain || x.path || 'sin configurar'))), h('button.add', { onclick: () => editEnv(), disabled: busy }, ic('plus'), 'Agregar destino')),
    h('div.split.ship',
      h('div',
        h('section.block', h('div.row', ready ? h('button.btn.go', { onclick: deploy, disabled: busy || run.active }, `Desplegar en ${e.name}`) : h('button.btn.go', { onclick: () => editEnv(e) }, 'Completar servidor'),
          run.active ? null : h('button.btn', { disabled: busy, onclick: () => planBox().catch(showError) }, ic('clock'), 'Programar'),
          run.active ? h('button.btn', { onclick: () => call('cancel', cur) }, ic('stop'), 'Cancelar') : h('button.btn', { disabled: busy, onclick: () => editEnv(e) }, 'Editar'), ready && !run.active ? h('button.btn', { id: 'check', disabled: busy || ((p.checks || {})[e.id] || {}).busy, title: 'Comprueba que el servidor tenga todo lo que necesita, sin cambiar nada', onclick: () => checkEnv(e) }, ic('shield'), 'Revisar') : null, e.domain ? h('button.btn', { onclick: () => call('site', e.domain) }, ic('web'), 'Ver sitio') : null),
          ready && !run.active ? checkBlock(p, e, busy) : null,
          ready ? entregaBlock(p, e, busy || run.active) : null,
          run.result ? h('div.row', h('p.result.' + (run.result.ok ? 'ok' : 'bad'), { role: 'status' }, run.result.text), run.result.kind === 'key' ? h('button.link', { onclick: () => keySetup(e) }, 'Entrar sin contraseña') : null) : null,
          run.result && !run.result.ok && !run.active ? [h('div.row', problemBtns(cur, 's' + e.id, { kind: 'ship', env: e.id, text: run.result.text, log: p.log }, true)), helpBlock(p, 's' + e.id)] : null,
          h('ol.steps', e.steps.map((st, i) => {
            const x = run.steps[i];
            return h('li' + (x ? '.' + x : '') + (st.on ? '' : '.no'), h('span.dot', x === 'ok' ? ic('check') : x === 'fail' ? ic('x') : null), h('span', st.label), h('small', !st.on ? 'desactivado' : x === 'start' ? 'en curso' : x === 'skip' ? `omitido, ${st.when} no cambió` : x === 'fail' ? 'falló' : st.when && !x ? `solo si cambió ${st.when}` : ''));
          }))),
        p.log ? h('pre.log', { 'data-end': '' }, p.log) : null),
      h('div', h('section.block', h('h2', 'Destino'), h('dl.route', fact('Servidor', e.host ? e.host + (e.port ? `, puerto ${e.port}` : '') : 'Sin elegir'), fact('Carpeta', e.path || 'Sin elegir'), fact('Rama', e.branch))),
        side)));
}
async function deploy() {
  const rel = cur, p = P[rel], s = p.data.status;
  if (p.busy || Object.values(p.runs).some((r) => r.active)) return;
  const env = p.data.envs.find((e) => e.id === p.env);
  if (!env.host || !env.path) return editEnv(env);
  const same = s.branch === env.branch, warn = [];
  if (same && s.files.length) warn.push(`Tienes ${plural(s.files.length, 'archivo', 'archivos')} sin commit. No se van a desplegar.`);
  if (!same) warn.push(`Estás en la rama ${s.branch}, pero este destino trae ${env.branch}. Se desplegará lo que ya esté en GitHub en ${env.branch}.`);
  if (env.production) warn.unshift(`Se actualizará ${env.domain || env.path} con la rama ${env.branch}${env.steps.some((x) => x.on && /artisan migrate/.test(x.cmd)) ? ' y se ejecutarán las migraciones' : ''}.`);
  let first = false;
  if (same && s.ahead) {
    warn.push(`Tienes ${plural(s.ahead, 'commit', 'commits')} sin subir a GitHub.`);
    const v = await confirmBox(`Desplegar en ${env.name}`, warn, [{ label: 'Desplegar sin subir', value: 'no' }, { label: 'Subir y desplegar', value: 'yes', cls: '.pri' }]);
    if (!v) return;
    first = v === 'yes';
  } else if (warn.length && !(await confirmBox(`Desplegar en ${env.name}`, warn, [{ label: 'Desplegar', value: 1, cls: '.pri' }]))) return;
  if (first && !(await reviewFirst(rel, null, env.domain || env.name))) return;
  delete (p.help || {})['s' + env.id]; delete (p.sent || {})['s' + env.id];
  p.tab = 'ship'; p.log = ''; p.runs[env.id] = { steps: {}, active: true };
  await act('Desplegando', async () => {
    try {
      if (first) { phase(p, rel, 'Subiendo a GitHub'); await call('push', rel); phase(p, rel, 'Desplegando'); }
      const r = await call('deploy', rel, env.id);
      p.runs[env.id].result = { ok: true, text: `Desplegado. El servidor quedó en el commit ${r.commit}.` };
      if (rel !== cur) toast(`${proj(rel).name}: desplegado en ${env.name}.`);
    } catch (e) {
      p.runs[env.id].result = { ok: false, text: e.message, kind: e.kind };
      if (e.detail && !p.log) p.log = e.detail;
      if (rel !== cur) toast(`${proj(rel).name}: el despliegue falló. ${e.message}`, { bad: true });
    } finally { p.runs[env.id].active = false; if ((p.inc || {})[env.id]) Object.assign(p.inc[env.id], { key: '', r: null }); }
  });
  await reloadProjects(); draw();
}

// ---------- comandos ----------
function cmdPane(p) {
  const list = p.data.commands, now = list.find((c) => c.id === p.cmd) || list.find((c) => (J[cur + '|' + c.id] || {}).on), j = now && J[cur + '|' + now.id];
  const url = j && j.on && (j.log.match(/http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d+[\w./-]*/) || [])[0];
  const label = h('input', { type: 'text', id: 'nl', placeholder: 'Nombre', 'aria-label': 'Nombre del comando' }), cmd = h('input.grow', { type: 'text', id: 'nc', placeholder: 'php artisan …', 'aria-label': 'Comando', spellcheck: false });
  const add = async () => { try { p.data.commands = await call('addCommand', cur, label.value, cmd.value); label.value = cmd.value = ''; draw(); } catch (e) { showError(e); } };
  cmd.addEventListener('keydown', (e) => e.key === 'Enter' && add());
  return h('div.cols',
    h('section.left', { 'aria-label': 'Comandos' }, h('div.files', { 'data-keep': 'cmds' }, list.map((c) => {
      const k = J[cur + '|' + c.id];
      return h('div.cmd' + (now === c ? '.sel' : ''), h('button.pick', { onclick: () => { p.cmd = c.id; draw(); } }, h('b.cut', c.label), h('code.cut', c.cmd)),
        k && !k.on ? h('span.st.' + (k.ok ? 'ok' : 'bad'), k.stopped ? 'detenido' : k.ok ? 'listo' : 'falló') : null,
        c.own && !(k && k.on) ? h('button.icon', { title: 'Quitar comando', 'aria-label': `Quitar ${c.label}`, onclick: async () => { p.data.commands = await call('removeCommand', cur, c.id); draw(); } }, ic('x')) : null,
        k && k.on ? h('button.btn.sq.on', { title: 'Detener', 'aria-label': `Detener ${c.label}`, onclick: () => call('stopJob', cur, c.id) }, ic('stop')) : h('button.btn.sq', { title: 'Ejecutar', 'aria-label': `Ejecutar ${c.label}`, onclick: () => runCmd(cur, c) }, ic('play')));
    }), !list.length ? h('p.none', 'No encontré comandos en este proyecto. Agrega el tuyo aquí abajo.') : null),
    h('div.compose', h('h3', 'Agregar comando'), label, h('div.row', cmd, h('button.btn', { onclick: add }, 'Agregar')))),
    h('section.right.out', now ? [h('div.bar', h('b.grow.cut', now.label), j && !j.on ? builtBtn(cur, j) : null, url ? h('button.btn', { onclick: () => call('local', url) }, ic('web'), 'Abrir en el navegador') : null), h('pre.log.fill', { 'data-end': '', id: 'job' }, j ? j.log || 'Iniciando…' : 'Todavía no lo has ejecutado.')] : h('p.none', 'Ejecuta un comando y verás aquí lo que responde. Puedes dejar un servidor corriendo y seguir trabajando.')));
}
async function runCmd(rel, c, sure) {
  const b = !sure && P[rel].data.app && BUILDS.find((x) => x.id === c.id); if (b) return buildBox(rel, b);
  if (c.ask && !(await confirmBox(c.label, [c.ask], [{ label: 'Ejecutar', value: 1, cls: '.pri' }]))) return;
  if (/^\s*flutter\s+run\b/.test(c.cmd)) { // con sus botones de recarga
    try { let t = c.cmd, dev = ''; if (needsDevice(t)) { const x = await askDevice(rel); if (!x) return; t += ` -d ${x.id}`; dev = x.name; } const id = await call('freeCommand', rel, t); launch(rel, id, t, dev); openRun(key(rel, id)); } catch (e) { showError(e); }
    return;
  }
  const j = (J[rel + '|' + c.id] = { log: '', on: true, label: c.label, rel }), p = P[rel];
  p.cmd = c.id; draw(); drawStrip();
  let err = null;
  try { j.stopped = !!(await call('runJob', rel, c.id)).stopped; j.ok = true; } catch (e) { j.ok = false; err = e; if (!j.log) j.log = e.detail || e.message; }
  j.on = false; drawStrip();
  if (rel !== cur || p.tab !== 'cmds') { if (err) toast(`${proj(rel).name}: ${err.message}`, { bad: true, label: 'Ver qué pasó', action: () => { p.cmd = c.id; select(rel, 'cmds'); } }); else if (!j.stopped) toast(`${proj(rel).name}: "${c.label}" terminó.`); }
  if (rel === cur) refresh(rel);
  return !err && !j.stopped;
}
const runBuild = () => { const c = P[cur].data.commands.find((x) => x.id === 'npm:build'); return act('Compilando assets', (_, rel) => runCmd(rel, c)); };

// ---------- pendientes ----------
function taskRow(it, t, link) {
  const put = async (tasks) => { await setProject(it, { tasks }); draw(); };
  return h('div.task' + (t.done ? '.done' : ''), h('input', { type: 'checkbox', checked: t.done, 'aria-label': `Hecho: ${t.text}`, onchange: (e) => put(it.tasks.map((x) => (x.id === t.id ? { ...x, done: e.target.checked } : x))) }),
    h('span.grow', t.text, link ? h('button.from', { onclick: () => select(it.rel, 'tasks') }, h('i.sw', { vars: { '--c': col(it) } }), it.name) : null),
    link ? null : h('button.icon', { title: 'Quitar', 'aria-label': `Quitar ${t.text}`, onclick: () => put(it.tasks.filter((x) => x.id !== t.id)) }, ic('x')));
}
function taskPane(p, busy, it) {
  const i = h('input.grow', { type: 'text', id: 'nt', placeholder: 'Qué falta por hacer', 'aria-label': 'Nuevo pendiente' });
  const add = async () => { const text = i.value.trim(); if (!text) return i.focus(); i.value = ''; await setProject(it, { tasks: [{ id: Date.now().toString(36), text, done: false }, ...it.tasks] }); draw(); $('#nt').focus(); };
  i.addEventListener('keydown', (e) => e.key === 'Enter' && add());
  const open = it.tasks.filter((t) => !t.done), done = it.tasks.filter((t) => t.done);
  return h('div.page.narrow', { 'data-keep': 'tasks' }, h('div.row', i, h('button.btn.pri', { onclick: add }, 'Agregar')),
    h('section.block', open.length ? open.map((t) => taskRow(it, t)) : h('p.none', done.length ? 'No queda nada pendiente.' : 'Anota aquí lo que falta. También aparece en el panel.')),
    done.length ? h('section.block', h('div.sec-h', h('h2.grow', 'Hechos'), h('button.link', { onclick: async () => { await setProject(it, { tasks: open }); draw(); } }, 'Quitar los hechos')), done.map((t) => taskRow(it, t))) : null);
}
