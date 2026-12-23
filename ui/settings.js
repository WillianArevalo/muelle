'use strict';
// Personalización y página de ajustes.
const FONTS = ['Archivo', 'Inter', 'Figtree', 'Manrope', 'Nunito Sans', 'Atkinson Hyperlegible Next'];
const PRIS = [['', 'Tinta'], ['#2F6FDE', 'Azul'], ['#0E8C7F', 'Turquesa'], ['#2E8B4F', 'Verde'], ['#C98A00', 'Ámbar'], ['#D95B2B', 'Naranja'], ['#CC3D5C', 'Frambuesa'], ['#7B57D1', 'Violeta']];
const GREYS = [['Pizarra', 255, 12], ['Neutro', 255, 0], ['Cálido', 70, 10], ['Bosque', 155, 14], ['Océano', 230, 26], ['Ciruela', 320, 16]];
const LOOK = { font: 'Archivo', mono: 'Cascadia Mono', pri: '', hue: 255, tint: 12 };
let look = { ...LOOK };

// ---------- aplicar ----------
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hexOf = (c) => '#' + c.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('');
const lum = (c) => { const [r, g, b] = c.map((x) => { x /= 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const dark = matchMedia('(prefers-color-scheme: dark)');
function solid(name) { const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(name); c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3); }
let barTimer;
function applyLook() {
  const s = document.documentElement.style, set = (k, v) => (v === null ? s.removeProperty(k) : s.setProperty(k, v));
  set('--font', `"${look.font}", "Segoe UI", sans-serif`); set('--mono', `"${look.mono}", Consolas, monospace`);
  set('--gh', String(look.hue)); set('--gc', String(look.tint / 1000));
  const bg = solid('--bg');
  if (look.pri) {
    // Si el color no se distingue del fondo, se aclara u oscurece lo justo.
    let c = rgb(look.pri); const to = dark.matches ? 255 : 0;
    for (let i = 0; i < 20 && contrast(c, bg) < 3.2; i++) c = c.map((x) => x + (to - x) * 0.1);
    set('--pri', hexOf(c)); set('--on-pri', contrast(c, [255, 255, 255]) >= contrast(c, [23, 27, 32]) ? '#FFFFFF' : '#171B20');
  } else { set('--pri', null); set('--on-pri', null); }
  clearTimeout(barTimer);
  barTimer = setTimeout(() => call('setBar', hexOf(solid('--side')), hexOf(solid('--ink'))).catch(() => {}), 150);
}
dark.addEventListener('change', applyLook);
let lookTimer;
function setLook(c) { Object.assign(look, c); applyLook(); clearTimeout(lookTimer); lookTimer = setTimeout(() => call('setLook', look).catch(showError), 250); }

// ---------- página ----------
const SET = { tab: 'look', q: '', mono: false, fonts: null, c: null, out: '' };
const aiDraft = () => ({ baseUrl: '', fix: '', ...cfg.ai, models: { ...cfg.ai.models }, key: '' });
async function settings(tab) {
  cfg = await call('config');
  SET.c = { host: cfg.host, port: cfg.port, ai: aiDraft() };
  SET.out = ''; if (typeof tab === 'string') SET.tab = tab;
  cur = null; view = 'settings'; drawList(); draw();
}
function drawSettings() {
  const tabs = [['look', 'Apariencia'], ['projects', 'Proyectos'], ['ports', 'Puertos'], ['server', 'Servidor'], ['ai', 'IA'], ['github', 'GitHub'], ['start', 'Inicio']];
  return h('div.proj-page.settings', h('header', h('h1', 'Ajustes')),
    h('div.tabs', { role: 'tablist' }, tabs.map(([k, t]) => h('button', { role: 'tab', id: 'set-' + k, 'aria-selected': String(SET.tab === k), onclick: () => { SET.tab = k; SET.out = ''; draw(); } }, t))),
    h('div.page', { 'data-keep': 'set-' + SET.tab }, { look: setLookPane, projects: setProjects, ports: setPorts, server: setServer, ai: setAi, github: setGithub, start: setStart }[SET.tab]()));
}

function setLookPane() {
  const slider = (label, k, max) => h('label.slide', h('span', label), h('input', { type: 'range', min: 0, max, value: look[k], oninput: (e) => setLook({ [k]: +e.target.value }), onchange: draw }));
  const custom = look.pri && !PRIS.some(([c]) => c.toLowerCase() === look.pri.toLowerCase());
  if (!SET.fonts) { SET.fonts = []; call('fonts').then((l) => { SET.fonts = l; if (view === 'settings' && !cur && SET.tab === 'look') draw(); }).catch(() => {}); }
  const k = SET.mono ? 'mono' : 'font', q = SET.q.toLowerCase(), base = SET.mono ? ['Cascadia Mono', 'Consolas'] : FONTS;
  const own = SET.fonts.filter((f) => !base.includes(f) && (!SET.mono || /mono|code|consol|courier|console|typewriter|terminal/i.test(f)));
  const row = (f) => h('button.font', { 'aria-pressed': String(look[k] === f), id: 'font-' + f, vars: { '--f': `"${f}"` }, onclick: () => { setLook({ [k]: f }); draw(); } }, h('b.cut', f), h('span.cut', SET.mono ? '$total => 1024;' : 'Desplegar cambios 0123'), look[k] === f ? ic('check') : null);
  const fit = (l) => l.filter((f) => f.toLowerCase().includes(q));
  const a = fit(base), b = fit(own);
  return h('div.look',
    h('div',
      h('section.block', h('h2', 'Tema'), h('div', seg('Tema', cfg.theme, [['system', 'Como Windows'], ['light', 'Claro'], ['dark', 'Oscuro']], (v) => { cfg.theme = v; call('setTheme', v).catch(showError); draw(); }))),
      h('section.block', h('h2', 'Color primario'), h('p.hint', 'Botones principales, casillas y contadores.'), h('div.swatches', PRIS.map(([c, n]) => h('button', { title: n, 'aria-label': n, id: 'pri-' + n, 'aria-pressed': String(look.pri === c), vars: { '--c': c || 'var(--ink)' }, onclick: () => { setLook({ pri: c }); draw(); } })),
        h('label.own' + (custom ? '.on' : ''), { title: 'Elegir otro color' }, h('input', { type: 'color', value: look.pri || '#2F6FDE', 'aria-label': 'Otro color', oninput: (e) => setLook({ pri: e.target.value }), onchange: draw }), 'Otro'))),
      h('section.block', h('h2', 'Escala de grises'), h('p.hint', 'El tono de los fondos, líneas y textos secundarios.'), h('div.greys', GREYS.map(([n, hue, tint]) => h('button', { id: 'grey-' + n, 'aria-pressed': String(look.hue === hue && look.tint === tint), vars: { '--gh2': hue, '--gc2': tint / 1000 }, onclick: () => { setLook({ hue, tint }); draw(); } }, h('span.ramp', [95, 82, 66, 48, 34, 24].map((l) => h('i', { vars: { '--l': `${l}%` } }))), n))),
        slider('Tono', 'hue', 360), slider('Intensidad', 'tint', 40)),
      h('div', h('button.btn', { onclick: () => { setLook({ ...LOOK }); draw(); } }, 'Volver al diseño original'))),
    h('section.block', h('div.sec-h', h('h2.grow', 'Fuente'), seg('Dónde', SET.mono, [[false, 'De la app'], [true, 'Del código']], (v) => { SET.mono = v; SET.q = ''; draw(); })),
      h('input', { type: 'text', id: 'fq', value: SET.q, placeholder: 'Buscar una fuente', 'aria-label': 'Buscar una fuente', oninput: (e) => { SET.q = e.target.value; draw(); } }),
      h('div.fonts', { 'data-keep': 'fonts' }, a.length ? [h('h3.day', SET.mono ? 'Recomendadas' : 'Incluidas en Muelle'), a.map(row)] : null, b.length ? [h('h3.day', 'Instaladas en tu PC'), b.map(row)] : null, !a.length && !b.length ? h('p.none', 'Ninguna fuente coincide.') : null)));
}
const setProjects = () => h('div.form', h('section.block', h('h2', 'Carpeta de trabajo'), h('div.row', h('span.grow.cut', { title: cfg.root }, cfg.root || 'Sin elegir'), h('button.btn', { onclick: pickRoot }, 'Cambiar'))),
  h('section.block', h('h2', 'Qué proyectos se ven'), h('p.hint', `Se muestran ${list.filter((p) => !p.hidden).length} de ${list.length}.`), h('div', h('button.btn', { onclick: manage }, 'Elegir proyectos'))),
  h('section.block', h('h2', 'Iconos'), h('p.hint', 'Busca el logo o favicon de cada proyecto que todavía no tenga icono.'), h('div', h('button.btn', { onclick: async (e) => { e.target.disabled = true; await autoIcons(); } }, 'Buscar iconos automáticamente'))));
const saveRow = () => h('div.row', h('button.btn.pri', { onclick: async () => { try { cfg = await call('saveConfig', SET.c); SET.c.ai = aiDraft(); SET.out = ''; draw(); toast('Ajustes guardados.'); } catch (e) { SET.out = e.message; draw(); } } }, 'Guardar'), h('p.hint', { role: 'status' }, SET.out));
const setServer = () => { const c = SET.c; return h('div.form', h('section.block', h('h2', 'Servidor habitual'), h('p.hint', 'Se usa en los proyectos donde no hayas elegido otro.'),
  h('div.pair', h('div.fld', h('span', 'Alias de SSH o usuario@ip'), hostPick(c.host, (v) => { c.host = v; })), field('Puerto', h('input', { type: 'text', id: 'sp', value: c.port, placeholder: 'del alias', oninput: (e) => { c.port = e.target.value; } }))), saveRow())); };
const CLAUDES = [['haiku', 'Haiku', 'El que menos gasta. Suficiente para commits y errores comunes'], ['sonnet', 'Sonnet', 'Más preciso. En una prueba con un error real gastó unas 24 veces más que Haiku'], ['opus', 'Opus', 'El que más gasta. No hace falta para revisar']];
const PROV = { 'claude-code': 'Claude Code', opencode: 'OpenCode', anthropic: 'Claude con clave de API', compatible: 'Otro servicio' };
const TASKS = { commits: 'mensajes', resumen: 'resúmenes', errores: 'errores', dividir: 'divisiones', revisar: 'revisiones' };
const tok = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : n >= 1000 ? `${Math.round(n / 1000)} mil` : String(n));
function usageBlock() {
  const l = Object.entries(cfg.usage).map(([k, u]) => { const i = k.indexOf('|'); return { p: k.slice(0, i), m: k.slice(i + 1), ...u }; }).sort((a, b) => b.n - a.n);
  return h('section.block', h('h2', 'Gasto de este mes'), l.length ? h('div.rows', l.map((u) => h('div.work', h('span.grow', h('b.cut', u.m.split('/').pop()), h('small.two', `${PROV[u.p] || u.p}, ${plural(u.n, 'consulta', 'consultas')}: ${Object.entries(u.tasks).map(([t, n]) => `${n} de ${TASKS[t] || t}`).join(', ')}`)), h('span.when', `${tok(u.in + u.out)} tokens${u.usd ? `, US$${u.usd < 0.01 ? u.usd.toFixed(4) : u.usd.toFixed(2)}` : ''}`)))) : h('p.none', 'Todavía no has usado la IA este mes.'),
    h('p.hint', 'Solo cuenta lo que pide Muelle. En Claude Code el monto es lo que costaría por API; con una suscripción no se cobra aparte, se descuenta de tu límite de uso. OpenCode no siempre informa el costo.'));
}
function setAi() {
  const a = SET.c.ai, saved = cfg.ai.hasKey && a.provider === cfg.ai.provider && a.baseUrl === (cfg.ai.baseUrl || ''), set = (v) => { a.models[a.provider] = v; draw(); };
  const opt = (v, t, s, off) => h('label.opt', h('input', { type: 'radio', name: 'ai', id: 'ai-' + v, disabled: off && a.provider !== v, checked: (a.provider || '') === v, onchange: () => { Object.assign(a, { provider: v, key: '', baseUrl: v === cfg.ai.provider ? cfg.ai.baseUrl || '' : '' }); if (v === 'anthropic') a.models.anthropic ||= 'claude-haiku-5-5'; if (v === 'opencode') a.models.opencode ||= 'opencode-go/deepseek-v4.1-flash'; SET.out = ''; draw(); } }), h('span', t, h('small', s)));
  if (cfg.opencode && !SET.oc) { SET.oc = []; ocModels().then((l) => { SET.oc = l; if (view === 'settings' && SET.tab === 'ai') draw(); }, (e) => { SET.oc = []; SET.ocErr = e.message; if (view === 'settings' && SET.tab === 'ai') draw(); }); }
  const oc = SET.oc && SET.oc.length ? modelOpts(SET.oc) : [], m = a.models[a.provider] || '';
  return h('div.form', h('section.block', h('h2', 'Qué IA usa Muelle'), h('p.hint', 'Para escribir commits, resumir, explicar errores y dividir cambios. Solo lee el texto que Muelle le manda, no tus archivos. El contenido de .env, llaves y archivos SQL nunca se envía.'),
    opt('claude-code', 'Claude Code', cfg.claude ? 'Detectado. Usa tu sesión, sin clave de API.' : 'No lo encuentro en la terminal. La app de escritorio sola no basta.', !cfg.claude), opt('opencode', 'OpenCode', cfg.opencode ? 'Detectado. Usa las cuentas que ya conectaste. Estas consultas no aparecen en tu lista de sesiones.' : 'No encuentro su app de escritorio.', !cfg.opencode), opt('anthropic', 'Claude con clave de API', 'Se paga aparte, por uso.'), opt('compatible', 'Otro servicio', 'Gemini, OpenAI, OpenRouter u Ollama en tu PC.'),
    a.provider === 'claude-code' ? h('div.fld', h('span', 'Modelo de Claude Code'), picker({ id: 'am', label: 'Modelo', value: m || 'haiku', free: true, wrap: true, opts: CLAUDES, on: set })) : null,
    a.provider === 'opencode' ? h('div.fld', h('span', 'Modelo de OpenCode'), picker({ id: 'am', label: 'Modelo', value: m, free: true, wrap: true, empty: 'Elige uno', opts: oc, on: set }), h('p.hint', SET.ocErr || (oc.length ? 'Ordenados del más barato al más caro.' : 'Leyendo tus modelos…'))) : null,
    a.provider === 'anthropic' || a.provider === 'compatible' ? [
      a.provider === 'compatible' ? h('div.fld', h('span', 'Dirección'), h('input', { type: 'text', id: 'au', value: a.baseUrl, spellcheck: false, placeholder: 'https://…/v1', oninput: (e) => { a.baseUrl = e.target.value; } }), h('div.row', PRESETS.map(([n, u]) => h('button.link', { onclick: () => { a.baseUrl = u; draw(); } }, n)))) : null,
      field('Clave de API', h('input', { type: 'password', id: 'ak', value: a.key, autocomplete: 'off', placeholder: saved ? 'Guardada. Escribe otra para cambiarla.' : '', oninput: (e) => { a.key = e.target.value; } })),
      h('div.fld', h('span', 'Modelo'), picker({ id: 'am', label: 'Modelo', value: m, free: true, empty: 'Elige o escribe uno', opts: (SET.models || []).map((x) => [x, x]), on: set })),
      h('div', h('button.btn', { onclick: async () => { SET.out = 'Buscando modelos…'; draw(); try { SET.models = await call('models', a); SET.out = `La clave funciona. Hay ${plural(SET.models.length, 'modelo', 'modelos')}: elige uno en la lista Modelo.`; } catch (e) { SET.out = e.message; } draw(); } }, 'Probar clave y buscar modelos'))] : null),
  cfg.opencode ? h('section.block', h('h2', 'Para corregir en OpenCode'), h('p.hint', 'Cuando mandas un error a una sesión, OpenCode lo corrige con este modelo. Puedes cambiarlo en cada envío.'), h('div.fld', h('span', 'Modelo'), picker({ id: 'af', label: 'Modelo para corregir', value: a.fix || '', opts: [['', 'El que ya usa la sesión'], ...oc], on: (v) => { a.fix = v; draw(); } }))) : null,
  saveRow(), usageBlock());
}
const setGithub = () => h('div.form', h('section.block', h('h2', 'Cuenta de GitHub'), h('p', 'Sirve para ver si los despliegues automáticos de GitHub Actions funcionaron. Subir y traer cambios no lo necesita.'), h('p.hint', 'La sesión la guarda GitHub CLI. Muelle no ve tu contraseña ni tu clave.'), h('div', h('button.btn.pri', { onclick: () => call('ghLogin').then(() => { V.linking = true; }, showError) }, 'Conectar GitHub'))));
async function lookNow(e) {
  const b = e.currentTarget; b.disabled = true;
  try { UPDATE = await call('checkUpdate'); drawList(); draw(); toast(UPDATE ? `Está lista la ${UPDATE.version}.` : 'Ya tienes la versión más reciente.'); } catch (x) { showError(x); b.disabled = false; }
}
const setStart = () => h('div.form', h('section.block', h('h2', 'Versión'), h('p.hint', `Muelle ${cfg.version}. ${UPDATE ? `Está lista la ${UPDATE.version}.` : 'Cuando haya una nueva, aparece un botón en la barra izquierda.'}`), h('div', h('button.btn', { id: 'upd', onclick: lookNow }, ic('sync'), 'Buscar versión nueva'))), h('section.block', h('h2', 'Al encender la computadora'), h('label.opt', h('input', { type: 'checkbox', id: 'auto', checked: cfg.autostart, onchange: async (e) => { try { cfg.autostart = await call('setAutostart', e.target.checked); } catch (x) { showError(x); } draw(); } }), h('span', 'Abrir Muelle con Windows', h('small', 'Empieza junto al reloj, sin ventana. Así los despliegues programados se hacen aunque reinicies.')))),
  h('section.block', h('h2', 'Despliegues programados'), plans.length ? h('div.rows', plans.map((x) => planRow(x, true))) : h('p.none', 'No hay ninguno. Se crean en la pestaña Desplegar de cada proyecto.')));
