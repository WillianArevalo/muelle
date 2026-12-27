'use strict';
// Resultado de revisar el servidor y aviso de un .env que usa una base real.
const CHK = { ok: ['Bien', 'check'], warn: ['Conviene mirarlo', 'alert'], bad: ['Hay que arreglarlo', 'x'], skip: ['No aplica', ''] };
async function checkEnv(e) {
  const p = P[cur], rel = cur; p.checks ||= {}; p.checks[e.id] = { busy: true }; draw();
  try { p.checks[e.id] = { list: await call('checkEnv', rel, e.id), at: Date.now() }; } catch (x) { p.checks[e.id] = { error: x.message }; }
  if (rel === cur && p.tab === 'ship') draw();
}
function checkBlock(p, e, busy) {
  const c = (p.checks || {})[e.id]; if (!c) return null;
  if (c.busy) return h('section.block', h('p.hint', { role: 'status' }, 'Revisando el servidor. No cambia nada, solo lee…'));
  if (c.error) return h('section.block', h('p.err', { role: 'alert' }, c.error));
  const n = (s) => c.list.filter((x) => x.state === s).length, bad = n('bad'), warn = n('warn');
  const fix = (x) => (x.fix === 'edit' ? h('button.link', { disabled: busy, onclick: () => editEnv(e) }, 'Editar destino') : x.fix === 'key' ? h('button.link', { onclick: () => keySetup(e) }, 'Entrar sin contraseña') : x.fix === 'github' ? h('button.link', { onclick: () => keyBox(p, e, x) }, 'Cómo darle acceso') : null);
  return h('section.block', { id: 'checks' }, h('p.result.' + (bad ? 'bad' : 'ok'), { role: 'status' }, bad ? `${plural(bad, 'cosa haría', 'cosas harían')} fallar el despliegue.` : warn ? `Se puede desplegar. ${plural(warn, 'punto', 'puntos')} por mirar.` : 'Todo listo para desplegar.'),
    h('ul.checks', [...c.list].sort((a, b) => 'bad warn ok skip'.indexOf(a.state) - 'bad warn ok skip'.indexOf(b.state)).map((x) => h('li.' + x.state, h('span.dot', { title: CHK[x.state][0], 'aria-label': CHK[x.state][0], role: 'img' }, CHK[x.state][1] ? ic(CHK[x.state][1]) : null), h('div.grow', h('b', x.label), h('span', x.text), x.list && x.list.length ? h('small', x.list.join(', ')) : null, x.detail ? h('small.mono', x.detail) : null), fix(x)))));
}
function keyBox(p, e, x) {
  const web = p.data.web, m = web.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)$/), code = (t) => h('div.row', h('code.copy.grow', t), h('button.btn.sq', { type: 'button', title: 'Copiar', 'aria-label': 'Copiar', onclick: () => navigator.clipboard.writeText(t).then(() => toast('Copiado.')) }, ic('copy')));
  dialog('Darle acceso a GitHub al servidor', [h('p', 'Lo más seguro es una llave de despliegue: solo sirve para leer este repositorio y no vence.'),
    h('ol.guide', h('li', x.key ? 'Copia la llave pública del servidor:' : 'Crea una llave en el servidor. Entra por SSH y ejecuta:', code(x.key || 'ssh-keygen -t ed25519 -N "" -f ~/.ssh/id_ed25519 && cat ~/.ssh/id_ed25519.pub')),
      h('li', 'En GitHub, agrégala en las llaves de despliegue del repositorio. No marques "Allow write access".', m ? h('div', h('button.btn', { type: 'button', onclick: () => call('repoKeys', cur).catch(showError) }, ic('github'), 'Abrir llaves de despliegue')) : null),
      x.https && m ? h('li', 'El servidor usa la dirección https, que no funciona con llaves. En la carpeta del proyecto, por SSH, ejecuta:', code(`git remote set-url origin git@github.com:${m[1]}.git`)) : null, h('li', 'Vuelve aquí y presiona Revisar.')),
    h('p.hint', 'GitHub no acepta la misma llave en dos repositorios. Si te dice que ya está en uso, crea otra para este proyecto.')], [h('div.grow'), h('button.btn.pri', { type: 'button', onclick: closeDlg }, 'Entendido')]);
}
// Una base sin punto en el nombre suele ser de Docker, no un servidor.
const realDb = (d) => { const e = d.db && d.db.env; return e && !e.local && /[.:]/.test(e.host || '') && !/\.(internal|local|test|localhost)$/i.test(e.host) ? e : null; };
function dbNote(p) { const e = realDb(p.data); return e ? h('div.note.bad', { id: 'realdb' }, ic('alert'), h('span.grow', `En esta PC, este proyecto usa la base ${e.name} de un servidor (${e.host}). Lo que pruebes aquí cambia esos datos.`), p.tab === 'db' ? null : h('button.link', { onclick: () => setTab('db') }, 'Usar una copia')) : null; }
