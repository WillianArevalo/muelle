'use strict';
// Ventanas: ramas y destino.
// ---------- ramas ----------
function newBranch(from, name) {
  const i = h('input', { type: 'text', id: 'nb', value: name || '', spellcheck: false, placeholder: 'feat/nueva-seccion' });
  const go = () => { const n = i.value.trim(); if (!n) return i.focus(); closeDlg(); act('Creando rama', () => call('switchTo', cur, n, true), `Rama ${n} creada.`); };
  i.addEventListener('keydown', (e) => e.key === 'Enter' && go());
  dialog('Crear rama', [h('label.fld', h('span', 'Nombre'), i), h('p.hint', `Sale de ${from} y se lleva tus cambios sin commit.`)], [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'), h('button.btn.pri', { type: 'button', onclick: go }, 'Crear rama')], true);
  i.focus();
}

// ---------- destino ----------
const hostPick = (value, on) => picker({ label: 'Servidor', value, free: true, empty: 'Elige o escribe uno', opts: cfg.hosts.map((x) => [x, x]), on });
const field = (label, el) => h('label.fld', h('span', label), el);
async function keySetup(e) { try { await call('keySetup', e); toast('Se abrió una ventana. Escribe ahí la contraseña SSH una sola vez.'); } catch (x) { showError(x); } }

async function editEnv(env) {
  const rel = cur, p = P[rel], isNew = !env;
  const e = structuredClone(env || (await call('newEnv', rel)));
  const T = (k, props) => h('input', { type: 'text', spellcheck: false, value: e[k] || '', oninput: (x) => { e[k] = x.target.value; }, ...props });
  const pathIn = T('path', { placeholder: 'domains/midominio.com/public_html' });
  const dom = T('domain', { placeholder: 'midominio.com', onchange: () => { const v = e.domain.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, ''); dom.value = e.domain = v; if (v && !e.path) pathIn.value = e.path = `domains/${v}/public_html`; } });
  const steps = h('div'), out = h('p.hint', { role: 'status' });
  const drawSteps = () => steps.replaceChildren(...e.steps.map((s, i) => h('div.stepedit',
    h('input', { type: 'checkbox', checked: s.on, 'aria-label': `Usar ${s.label}`, onchange: (x) => { s.on = x.target.checked; } }),
    h('input', { type: 'text', value: s.label, 'aria-label': 'Nombre del paso', oninput: (x) => { s.label = x.target.value; } }),
    h('textarea', { value: s.cmd, rows: s.cmd.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 38)), 0), spellcheck: false, 'aria-label': 'Comando', oninput: (x) => { s.cmd = x.target.value; } }),
    h('button.btn', { type: 'button', onclick: () => { e.steps.splice(i, 1); drawSteps(); } }, 'Quitar'))));
  steps.className = 'dlg-steps';
  drawSteps();
  const test = async (b) => {
    b.disabled = true; out.textContent = 'Conectando…';
    try { const r = await call('testEnv', e); out.textContent = `Conexión correcta. El servidor está en la rama ${r.branch || 'desconocida'}${r.dirty ? ` y tiene ${plural(r.dirty, 'archivo modificado', 'archivos modificados')} a mano` : ''}.`; }
    catch (x) { out.textContent = x.message; }
    b.disabled = false;
  };
  const saveIt = async (del) => {
    const l = p.data.envs.filter((x) => x.id !== e.id || isNew);
    const at = p.data.envs.findIndex((x) => x.id === e.id);
    if (!del) isNew ? l.push(e) : l.splice(at, 0, e);
    try {
      p.data.envs = await call('saveEnvs', rel, l);
      p.env = (del ? p.data.envs[0] : isNew ? p.data.envs.at(-1) : e) && (del ? (p.data.envs[0] || {}).id : isNew ? p.data.envs.at(-1).id : e.id);
      p.tab = 'ship'; closeDlg(); draw(); refresh(rel);
    } catch (x) { out.textContent = x.message; }
  };
  dialog(isNew ? 'Agregar destino' : `Destino: ${e.name}`, [
    h('div.pair.eq', field('Nombre', T('name')), field('Dominio', dom)),
    h('div.pair', h('div.fld', h('span', 'Servidor (alias de SSH o usuario@ip)'), hostPick(e.host, (v) => { e.host = v; })), field('Puerto', T('port', { placeholder: 'del alias' }))),
    h('div.pair', field('Carpeta en el servidor', pathIn), field('Rama', T('branch'))),
    h('label.opt', h('input', { type: 'checkbox', checked: e.production, onchange: (x) => { e.production = x.target.checked; } }), h('span', 'Es producción', h('small', 'Pide confirmación antes de desplegar.'))),
    h('div.row', h('button.btn', { type: 'button', onclick: (x) => test(x.target) }, 'Probar conexión'), h('button.btn', { type: 'button', onclick: () => keySetup(e) }, 'Entrar sin contraseña')), out,
    h('h3.sec', 'Pasos, en orden'), h('p.hint', 'Si uno falla, los siguientes no se ejecutan. {rama} se cambia por la rama de arriba.'), steps,
    h('div', h('button.btn', { type: 'button', onclick: () => { e.steps.push({ label: '', cmd: '', on: true }); drawSteps(); steps.lastChild.querySelectorAll('input')[1].focus(); } }, 'Agregar paso')),
  ], [isNew ? null : h('button.link', { type: 'button', onclick: () => saveIt(true) }, 'Quitar destino'), h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'), h('button.btn.pri', { type: 'button', onclick: () => saveIt() }, 'Guardar')]);
}

// ---------- carpeta de trabajo ----------
async function pickRoot() {
  try { const old = cfg.root; cfg = await call('chooseRoot'); if (cfg.root !== old) { cur = null; list = []; brief = {}; for (const k in P) delete P[k]; view = 'panel'; draw(); loadList(); } } catch (e) { showError(e); }
}
const PRESETS = [['Gemini', 'https://generativelanguage.googleapis.com/v1beta/openai'], ['OpenAI', 'https://api.openai.com/v1'], ['OpenRouter', 'https://openrouter.ai/api/v1'], ['Ollama', 'http://localhost:11434/v1']];
