'use strict';
// Ventana para llevar los commits de una rama a otra, en cualquiera de las dos direcciones.
const USUAL = ['main', 'master', 'dev', 'develop', 'desarrollo'];
function ramasBox() {
  const p = P[cur], rel = cur, all = [...new Set([p.data.status.branch, ...p.data.branches])].filter((b) => b && b !== '(detached)');
  if (all.length < 2) return toast('Este proyecto solo tiene una rama.');
  // Lo más común: main y dev. Si la actual no es una de ellas, se compara con la principal.
  const now = p.data.status.branch;
  let a = now, b = USUAL.find((x) => x !== now && all.includes(x)) || all.find((x) => x !== now), seq = 0;
  const box = h('div.sides'), opts = all.map((x) => [x, x]);
  const pa = picker({ id: 'ra', label: 'Primera rama', value: a, opts, on: (v) => { a = v; look(); } }), pb = picker({ id: 'rb', label: 'Segunda rama', value: b, opts, on: (v) => { b = v; look(); } });
  const go = async (from, to, push) => {
    closeDlg();
    let clash = null;
    const ok = await act('Combinando ramas', async () => { try { await call('bring', rel, from, to, push); } catch (e) { if (e.kind !== 'ramas') throw e; clash = e; } });
    if (!ok) return;
    if (!clash) return toast(`${to} ya tiene todo lo de ${from}${push ? ' y está en GitHub' : ''}.`);
    const files = clash.detail.split('\n').slice(0, 12);
    if (await confirmBox('Hay conflictos', [clash.message, files.join(', ') + '.', `Puedo abrir la combinación en ${to} para que elijas qué queda en cada archivo desde VS Code. Si te arrepientes, la cancelas con un botón.`], [{ label: 'Abrir para resolver', value: 1, cls: '.pri' }]) && cur === rel)
      if (await act('Abriendo la combinación', () => call('openMerge', rel, from, to))) { setTab('diff'); call('code', rel).catch(showError); }
  };
  const side = (from, to, x) => {
    const web = [...new Set(p.data.auto.filter((d) => d.branches.includes(to)).map((d) => d.domain))].join(' y ');
    return h('section.side', h('h3', `De ${from} a ${to}`), x.done ? h('p.hint', `${to} ya tiene todo lo de ${from}.`) : [
      h('p.hint', x.count ? `A ${to} le ${x.count === 1 ? 'falta 1 commit' : `faltan ${x.count} commits`} de ${from}.` : `Solo falta registrar una combinación en ${to}.`),
      h('ul.stat', x.commits.slice(0, 6).map((c) => h('li', h('span.grow.cut', { title: c.subject }, c.subject), h('small', ago(c.at)))), x.count > 6 ? h('li', `y ${x.count - 6} más`) : null),
      web ? h('p.tip', `Al subir a ${to} se actualiza solo ${web}.`) : null,
      h('div.row', h('button.btn.pri', { type: 'button', onclick: () => go(from, to, true) }, `Traer a ${to} y subir`), h('button.btn', { type: 'button', onclick: () => go(from, to, false) }, 'Solo en esta PC'))]);
  };
  async function look() {
    const n = ++seq;
    if (a === b) return box.replaceChildren(h('p.none', 'Elige dos ramas distintas.'));
    box.replaceChildren(h('p.none', 'Comparando las ramas…'));
    try {
      const r = await call('compareBranches', rel, a, b);
      if (n === seq) box.replaceChildren(...[r.online ? null : h('p.tip', 'No pude consultar GitHub: comparo con lo último que tengo en esta PC.'), side(a, b, r.ab), side(b, a, r.ba)].filter(Boolean));
    } catch (e) { if (n === seq) box.replaceChildren(h('p.err', e.message)); }
  }
  dialog('Llevar cambios entre ramas', [h('div.pair.eq', h('div.fld', h('span', 'Una rama'), pa), h('div.fld', h('span', 'La otra'), pb)), box], [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cerrar')]);
  look();
}
