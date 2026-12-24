'use strict';
// Cambiar el nombre de una rama o eliminarla, desde la lista de ramas.
const branchTools = (b) => [{ icon: 'pencil', label: `Cambiar nombre de ${b}`, key: 'F2', do: () => renameBox(b) }, { icon: 'trash', label: `Eliminar ${b}`, key: 'Delete', do: () => removeBox(b) }];
const hitsOf = (p, b) => [...new Set(p.data.auto.filter((a) => a.branches.includes(b)).map((a) => a.domain))].join(' y ');

async function askBranch(b) {
  const rel = cur, body = h('div.dlg-steps', h('p.hint', { role: 'status' }, 'Revisando la rama…'));
  let open = true; onClose = () => { open = false; };
  dialog(b, [body], [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar')], true);
  try { const x = await call('aboutBranch', rel, b); return open && cur === rel ? x : null; } catch (e) { if (open) { closeDlg(); showError(e); } return null; }
}
async function renameBox(b) {
  const p = P[cur], x = await askBranch(b);
  if (!x) return;
  if (x.isMain) return dialog(`Cambiar nombre de ${b}`, [h('p', `${b} es la rama principal del proyecto. Su nombre se cambia en GitHub, en los ajustes del repositorio.`)], [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cerrar')], true);
  const i = h('input', { type: 'text', id: 'rn', value: b, spellcheck: false }), web = x.there && hitsOf(p, b), out = h('p.err', { role: 'alert' });
  const envs = p.data.envs.filter((e) => e.branch === b).map((e) => e.name);
  const go = async () => {
    const to = i.value.trim();
    if (!to || to === b) { out.textContent = 'Escribe un nombre distinto.'; return i.focus(); }
    closeDlg();
    await act('Cambiando el nombre', (_, rel) => call('renameBranch', rel, b, to, x.there), `La rama ahora se llama ${to}.`);
  };
  i.addEventListener('keydown', (e) => e.key === 'Enter' && go());
  dialog(`Cambiar nombre de ${b}`, [field('Nombre nuevo', i),
    h('p.hint', !x.there ? 'Solo está en esta PC, así que no afecta a nadie más.' : `También cambia en GitHub. Si alguien más usa ${b}, tendrá que cambiarse a la nueva, y los pull requests abiertos desde ella se cierran.`),
    web ? h('p.tip', `Subir a ${b} actualiza ${web}. Con otro nombre deja de hacerlo hasta que cambies el workflow.`) : null,
    envs.length ? h('p.hint', `${envs.join(' y ')} ${envs.length > 1 ? 'pasarán' : 'pasará'} a usar el nombre nuevo en Desplegar.`) : null, out],
  [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'), h('button.btn.pri', { type: 'button', onclick: go }, 'Cambiar nombre')], true);
  i.focus(); i.select();
}
async function removeBox(b) {
  const p = P[cur], x = await askBranch(b);
  if (!x) return;
  if (x.isMain) return dialog(`Eliminar ${b}`, [h('p', `${b} es la rama principal del proyecto y no se puede eliminar.`)], [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cerrar')], true);
  let both = !x.here; // si está en los dos lugares, por defecto solo se quita de esta PC
  const box = h('div.dlg-steps'), web = hitsOf(p, b), envs = p.data.envs.filter((e) => e.branch === b).map((e) => e.name), ok = h('button.btn.danger', { type: 'button', id: 'rmb' });
  const paint = () => {
    const lost = both ? x.onlyBoth : x.onlyHere, n = lost.length;
    ok.textContent = !both ? 'Eliminar de esta PC' : x.here ? 'Eliminar de los dos' : 'Eliminar de GitHub';
    box.replaceChildren(...[
      x.here && x.there ? h('div', seg('Dónde', both, [[false, 'Solo en esta PC'], [true, 'En esta PC y en GitHub']], (v) => { both = v; paint(); })) : h('p', x.here ? 'Esta rama solo está en esta PC.' : 'Esta rama solo está en GitHub.'),
      x.here && x.there && !both ? h('p.hint', 'Seguirá saliendo en la lista, porque queda en GitHub.') : null,
      n ? h('div.lost', h('b', n >= 50 ? 'Más de 50 commits solo están en esta rama y se perderían:' : `${n === 1 ? '1 commit solo está' : `${n} commits solo están`} en esta rama y se ${n === 1 ? 'perdería' : 'perderían'}:`), h('ul.stat', lost.slice(0, 5).map((t) => h('li', h('span.cut', t))), n > 5 ? h('li', `y ${n >= 50 ? 'más' : `${n - 5} más`}`) : null)) : h('p.hint', 'Todos sus commits están también en otra rama o en GitHub, así que no se pierde nada.'),
      x.current && x.here ? h('p.hint', `Estás en ella: te cambiarás a ${x.main}${x.changes ? ' con tus cambios sin commit' : ''}.`) : null,
      both && web ? h('p.tip', `Subir a ${b} actualiza ${web}.`) : null, both && envs.length ? h('p.tip', `${envs.join(' y ')} ${envs.length > 1 ? 'despliegan' : 'despliega'} esta rama y dejará de funcionar.`) : null,
      x.fetched ? null : h('p.tip', 'No pude consultar GitHub: esto es lo último que sé.')].filter(Boolean));
    for (const y of box.querySelectorAll('button')) y.type = 'button';
  };
  ok.addEventListener('click', async () => {
    closeDlg(); const rel = cur; let r;
    if (!(await act('Eliminando la rama', async () => { r = await call('removeBranch', rel, b, { here: x.here, there: both }); }))) return;
    toast(`Rama ${b} eliminada.`, { label: 'Deshacer', action: () => { if (cur === rel) act('Recuperando la rama', () => call('restoreBranch', rel, b, r), `La rama ${b} volvió.`); else call('restoreBranch', rel, b, r).then(() => toast(`La rama ${b} volvió.`), showError); } });
  });
  paint();
  dialog(`Eliminar ${b}`, [box], [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'), ok], true);
}
