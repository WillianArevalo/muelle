'use strict';
// Apps Flutter: en qué dispositivo se abren, recarga en caliente y celulares por WiFi.
const isFl = (j) => j.id === 'local:app' || j.id === 'local:win' || (/^(libre|tool):/.test(j.id || '') && /\bflutter\s+run\b/.test(j.label || ''));
const flJobs = (rel) => Object.values(J).filter((j) => j.rel === rel && j.on && isFl(j));
const flJob = (rel) => flJobs(rel)[0];
const onWin = (j) => j.id === 'local:win' || flName(j).toLowerCase() === 'windows';
const needsDevice = (cmd) => /^\s*flutter\s+run\b/.test(cmd) && !/\s(-d|--device-id)[\s=]/.test(cmd);
const flName = (j) => j.dev || ((j.label || '').match(/\s-d\s+"?([^"]+?)"?(\s|$)/) || [])[1] || '';

// ---------- estado y botones de la app que corre ----------
const flText = (j) => j.note || (j.ready ? `En ${flName(j) || 'el dispositivo'}` : `Compilando${flName(j) ? ` para ${flName(j)}` : ''}…`);
function flRead(j, text) {
  j.scan = ((j.scan || '') + text).slice(-1500);
  const hit = (re) => re.test(j.scan), set = (o) => { Object.assign(j, o); j.scan = ''; flPaint(j); };
  if (!j.ready && hit(/Flutter run key commands|Hot reload\./)) set({ ready: true, note: '' });
  else if (j.ready && hit(/Reloaded \d+/)) set({ note: `Recargada a las ${hour(Date.now())}` });
  else if (j.ready && hit(/Restarted application/)) set({ note: `Reiniciada a las ${hour(Date.now())}` });
  else if (j.ready && hit(/Try again after fixing the above error|Hot (reload|restart) (was )?rejected|Hot reload (failed|not performed)/i)) {
    set({ note: 'No se pudo recargar' });
    toast(`${nameOf(j.rel)}: hay un error en el código y no se pudo recargar.`, { bad: true, label: 'Ver el error', action: () => openRun(key(j.rel, j.id)) });
  }
}
function flPaint(j) {
  drawDock(); if (cur === j.rel) drawUp();
  if ($('#flst') && RUNS.key === key(j.rel, j.id)) { $('#flst').textContent = flText(j); $('#flbar').replaceChildren(...flKeys(j)); }
}
const flSend = (j, k, note) => { if (note) { j.note = note; flPaint(j); } call('jobInput', j.rel, j.id, k).catch(showError); };
// Con varias (celular y Windows), los botones actúan en todas las que ya abrieron.
function flKeys(x) {
  const all = [].concat(x), j = all[0], off = !all.some((y) => y.ready), b = (icon, label, k, note, title) => h('button.btn', { disabled: off, title: off ? 'Disponible cuando la app termine de abrir' : all.length > 1 ? `${title}, en todos los dispositivos` : title, onclick: () => all.filter((y) => y.ready).forEach((y) => flSend(y, k, note)) }, ic(icon), label);
  return [b('bolt', 'Recargar', 'r', 'Recargando…', 'Aplica tus cambios sin perder lo que tienes en pantalla'), b('again', 'Reiniciar', 'R', 'Reiniciando…', 'Vuelve a empezar la app desde el inicio'),
    all.length > 1 ? null : h('button.btn.sq', { disabled: off, title: 'Más opciones de Flutter', 'aria-label': 'Más opciones de Flutter', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); openMenu(r.left, r.bottom + 4, flMenu(j)); } }, ic('dots'))];
}
const flMenu = (j) => [
  { icon: 'term', label: 'Ver lo que responde', do: () => openRun(key(j.rel, j.id)) },
  { icon: 'web', label: 'Abrir DevTools', do: () => flSend(j, 'v') },
  { icon: 'image', label: 'Guardar captura de pantalla', do: () => { flSend(j, 's'); toast('La captura se guarda en la carpeta del proyecto.'); } },
  { icon: 'sync', label: 'Cambiar entre claro y oscuro', do: () => flSend(j, 'b') },
  { icon: 'phone', label: 'Cambiar entre Android y iOS', do: () => flSend(j, 'o') },
  { icon: 'layers', label: 'Mostrar bordes de los elementos', do: () => flSend(j, 'p') },
  { icon: 'clock', label: 'Mostrar rendimiento', do: () => flSend(j, 'P') },
];
// Al terminar de compilar, abre la carpeta donde quedó el archivo.
function builtBtn(rel, j) {
  const m = [...(j.log || '').matchAll(/Built (build[\\/][^\s(]+)/g)].pop();
  return m ? h('button.btn', { onclick: () => call('showBuilt', rel, m[1].replace(/\.$/, '')).catch(showError) }, ic('folder'), 'Ver archivo') : null;
}

// ---------- elegir dónde abrir la app ----------
async function askDevice(rel, phone) {
  const slow = setTimeout(() => toast('Buscando tu celular…'), 900);
  let t; try { t = await call('flutterTarget', rel, phone); } finally { clearTimeout(slow); }
  return t.ask ? deviceBox(rel, phone) : t;
}
async function flUp(rel, opt = {}) {
  const x = opt.win ? { id: 'windows', name: 'Windows' } : await askDevice(rel, opt.phone); if (!x) return;
  await begin(rel, { ...opt, device: x.id, name: x.name });
}
const phoneSub = (x) => (x.state !== 'device' ? 'Acepta la conexión en el celular' : x.emulator ? 'Emulador encendido' : x.wifi ? 'Por WiFi' : 'Por USB');
function deviceBox(rel, phone) {
  return new Promise((ok) => {
    let moving = false, always = false, r = {};
    const box = h('div.rows', h('p.hint', 'Buscando celulares y emuladores…')), out = h('p.err', { role: 'alert' });
    const take = async (x, target) => { moving = true; if (always) await call('setTarget', rel, target || x.id).catch(showError); closeDlg(); ok(x); };
    const row = (icon, name, sub, act, off) => h('button.work', { type: 'button', disabled: off, onclick: act }, ic(icon), h('span.grow', h('b.cut', name), h('small', sub)), off ? null : ic('play'));
    const fill = async () => {
      const d = await call('devices').catch(() => ({ list: [], avds: [], saved: [] })), gone = d.saved.filter((p) => !p.on);
      box.replaceChildren(...[
        !d.list.some((x) => x.state === 'device') ? h('p.tip', d.adb ? 'No hay ningún celular conectado. Conecta uno o usa un emulador.' : 'No encontré adb en esta PC. Viene con Android Studio, en "SDK Platform-Tools".') : null,
        ...d.list.map((x) => row('phone', x.name, phoneSub(x), () => take({ id: x.id, name: x.name }, x.key), x.state !== 'device')),
        ...gone.map((p) => row('phone', p.name, `Guardado, ${p.ip}. Se intentará conectar`, async () => { out.textContent = `Conectando con ${p.name}…`; const got = await call('phoneWake', p.id).catch(() => []); if (got[0]) take({ id: got[0], name: p.name }, p.serial || got[0]); else out.textContent = `${p.name} no responde. Activa su depuración inalámbrica o usa "Conectar un celular" con el puerto que muestra ahora.`; })),
        ...d.avds.map((x) => row('image', x.replace(/_/g, ' '), 'Emulador, se enciende solo', () => take({ id: 'avd:' + x, name: x.replace(/_/g, ' ') }))),
        r.windows && !phone ? row('panel', 'Windows', 'Como app de escritorio', () => take({ id: 'windows', name: 'Windows' })) : null, r.web && !phone ? row('web', 'Chrome', 'Como página web', () => take({ id: 'chrome', name: 'Chrome' })) : null,
      ].filter(Boolean));
    };
    dialog(`¿Dónde abro ${nameOf(rel)}?`, [box, out, check('Usar siempre este en este proyecto', false, (v) => { always = v; }, 'Lo cambias en el botón de ajustes junto a Levantar.')],
      [h('button.btn', { type: 'button', onclick: () => { moving = true; closeDlg(); phoneBox((x) => ok(x)); } }, ic('plus'), 'Conectar un celular'), h('div.grow'), h('button.btn', { type: 'button', onclick: fill }, ic('sync'), 'Buscar'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar')]);
    onClose = () => { if (!moving) ok(null); };
    call('recipe', rel).then((x) => { r = x; return fill(); }).catch(showError);
  });
}

// ---------- celulares: vincular, conectar y guardados ----------
// Con `done`, se cierra al conectar uno y lo entrega (lo usa "Levantar"); sin él, solo se administran.
function phoneBox(done) {
  let sent = false, touched = false, busy = false;
  const now = h('div.rows'), saved = h('div'), out = h('p.err', { role: 'alert' }), inp = (ph, label, x = {}) => h('input', { type: 'text', placeholder: ph, spellcheck: false, 'aria-label': label, ...x });
  const pa = inp('192.168.1.20:41235', 'IP y puerto para vincular', { oninput: () => { touched = true; } }), code = inp('123456', 'Código de 6 números', { inputMode: 'numeric', maxLength: 7 }), ca = inp('192.168.1.20:37607', 'IP y puerto para conectar');
  const take = (x) => { sent = true; closeDlg(); done({ id: x.id, name: x.name }); };
  const fill = async () => {
    const d = await call('devices').catch(() => ({ list: [], saved: [] })), gone = d.saved.filter((p) => !p.on), t = L.tools || {};
    now.replaceChildren(...(d.list.length ? d.list.map((x) => h('div.phone', ic('phone'), h('span.grow', h('b.cut', x.name), h('small', phoneSub(x) + (x.wifi && /^\d/.test(x.id) ? `, ${x.id}` : ''))),
      x.state === 'device' && done ? h('button.btn.pri', { type: 'button', onclick: () => take(x) }, 'Usar este') : null,
      x.state === 'device' && !done && t.scrcpy ? h('button.btn', { type: 'button', onclick: () => { closeDlg(); tool('scrcpy', x.id); } }, ic('play'), 'Ver pantalla') : null,
      x.wifi && !done ? h('button.icon', { type: 'button', title: 'Desconectar', 'aria-label': `Desconectar ${x.name}`, onclick: () => work('Desconectando…', () => call('phoneOff', x.id)) }, ic('x')) : null)) : [h('p.none', 'No hay ningún celular conectado.')]));
    saved.replaceChildren(...(gone.length ? [h('h3.sec', 'Guardados'), h('div.rows', gone.map((p) => h('div.phone', ic('phone'), h('span.grow', h('b.cut', p.name), h('small', p.ip + (p.port ? `:${p.port}` : ''))),
      h('button.btn', { type: 'button', onclick: () => work(`Conectando con ${p.name}…`, async () => { const got = await call('phoneWake', p.id); if (!got[0]) { ca.value = p.ip + ':'; ca.focus(); throw new Error(`${p.name} no responde en el último puerto. Escribe abajo, en "Conectar", el puerto que muestra ahora.`); } if (done) take({ id: got[0], name: p.name }); }) }, 'Conectar'),
      h('button.icon', { type: 'button', title: 'Olvidar', 'aria-label': `Olvidar ${p.name}`, onclick: () => work('', () => call('phoneForget', p.id)) }, ic('trash')))))] : []));
    return d;
  };
  const work = async (text, fn) => { if (busy) return; busy = true; out.textContent = text; try { await fn(); out.textContent = ''; } catch (e) { out.textContent = e.message; } finally { busy = false; } if (!sent) await fill(); };
  const ready = async (id) => { const x = (await fill()).list.find((y) => y.id === id) || { id, name: 'el celular' }; if (done) take(x); else toast(`${x.name} está conectado.`); };
  const pairIt = () => work('Vinculando…', async () => { const r = await call('phonePair', pa.value, code.value); code.value = ''; if (r.id) return ready(r.id); ca.value = r.ip + ':'; ca.focus(); toast('Celular vinculado. Falta conectarlo: escribe el puerto que sale en la pantalla principal de Depuración inalámbrica.'); });
  const joinIt = () => work('Conectando…', async () => ready(await call('phoneConnect', ca.value.trim())));
  for (const [e, f] of [[pa, pairIt], [code, pairIt], [ca, joinIt]]) e.addEventListener('keydown', (k) => { if (k.key === 'Enter') { k.preventDefault(); f(); } });
  dialog(done ? 'Conectar un celular' : 'Celulares', [now, saved, out,
    h('h3.sec', 'Vincular por primera vez'), h('p.hint', 'En el celular: Opciones de desarrollador, Depuración inalámbrica, "Vincular dispositivo con código". Copia de esa ventana la dirección y el código.'),
    h('div.paircode', field('IP y puerto', pa), field('Código', code), h('button.btn', { type: 'button', onclick: pairIt }, 'Vincular')),
    h('h3.sec', 'Conectar uno ya vinculado'), h('p.hint', 'Usa la dirección de la pantalla principal de Depuración inalámbrica. Su puerto es distinto al de vincular.'),
    h('div.paircode.one', field('IP y puerto', ca), h('button.btn', { type: 'button', onclick: joinIt }, 'Conectar'))],
  [h('button.btn', { type: 'button', onclick: () => work('Buscando…', () => call('phoneWake')) }, ic('sync'), 'Buscar guardados'), h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, done ? 'Cancelar' : 'Cerrar')]);
  // Si el celular anuncia la ventana del código, su dirección se escribe sola.
  const look = setInterval(async () => { if (touched || busy || pa.value) return; const s = (await call('phoneServices').catch(() => [])).find((x) => x.kind === 'pairing'); if (s && !touched && !pa.value) { pa.value = s.addr; code.focus(); } }, 3000);
  onClose = () => { clearInterval(look); if (done && !sent) done(null); };
  fill();
}

// ---------- versión y archivos para instalar ----------
const BUILDS = [
  { id: 'fl:debug', icon: 'bug', name: 'APK debug', sub: 'Para probar', needs: 'android' },
  { id: 'apk', icon: 'phone', name: 'APK release', sub: 'Para instalar', needs: 'android' },
  { id: 'fl:win', icon: 'windows', name: '.exe', sub: 'Para Windows', needs: 'windows', note: 'El .exe necesita los archivos que quedan a su lado. Para llevarlo a otra PC, copia toda la carpeta Release.' },
  { id: 'fl:aab', icon: 'store', name: 'Appbundle', sub: 'Para Google Play', needs: 'android', note: 'Google Play rechaza un número de compilación que ya subiste. Auméntalo en cada envío.' },
];
const verText = (a) => a.full || 'sin versión';
const verChip = (a) => h('button.appver', { title: 'Versión de la app. Clic para cambiarla', onclick: () => buildBox(cur) }, `v${verText(a)}`);
function appBlock(rel, a) {
  const l = BUILDS.filter((b) => a[b.needs]);
  return h('section.block', { id: 'app' }, h('div.sec-h', h('h2.grow', 'App'), h('b.verbig', verText(a)), h('button.btn', { onclick: () => buildBox(rel) }, 'Cambiar')),
    l.length ? h('div.builds', l.map((b) => { const on = (J[key(rel, b.id)] || {}).on; return h('button.btn', { title: `${b.name}: ${b.sub.toLowerCase()}`, onclick: () => (on ? showCmd(rel, b.id) : buildBox(rel, b)) }, ic(b.icon), h('span.grow', h('b.cut', b.name), h('small.cut', on ? 'Generando…' : b.sub))); })) : null);
}
const showCmd = (rel, id) => { P[rel].cmd = id; return select(rel, 'cmds'); };
// Sin `b` solo cambia la versión; con él, además genera ese archivo.
function buildBox(rel, b) {
  const p = P[rel], a = p.data.app, out = h('p.err', { role: 'alert' }), now = h('p.vernow'), old = a.full;
  const name = h('input', { type: 'text', value: a.name, spellcheck: false, 'aria-label': 'Versión', oninput: () => show() }), num = h('input', { type: 'text', inputMode: 'numeric', value: a.build, 'aria-label': 'Número de compilación', oninput: () => { num.value = num.value.replace(/\D/g, ''); show(); } });
  const next = () => `${name.value.trim()}+${num.value || 0}`, show = () => { out.textContent = ''; now.replaceChildren(...(next() === old ? [h('span', 'Versión actual'), h('b', verText(a))] : [h('span', 'Pasa de'), h('b', verText(a)), h('span', 'a'), h('b.new', next())])); };
  const bump = (i) => { const v = name.value.split(/[.-]/).slice(0, 3).map((x) => +x || 0); while (v.length < 3) v.push(0); v[i]++; for (let k = i + 1; k < 3; k++) v[k] = 0; name.value = v.join('.'); if (+num.value === a.build) num.value = a.build + 1; show(); };
  const go = async () => {
    try { if (next() !== old) { p.data.app = await call('setAppVersion', rel, next()); } } catch (e) { out.textContent = e.message; return; }
    closeDlg();
    if (!b) { toast(`La versión quedó en ${p.data.app.full}.`); return refresh(rel); }
    const c = p.data.commands.find((x) => x.id === b.id); await showCmd(rel, b.id); runCmd(rel, c, true);
  };
  const vals = b && b.id !== 'fl:debug' && Object.values(p.data.vals || {}).length;
  dialog(b ? `Generar ${b.name}` : 'Versión de la app', [now,
    h('div.verpair', field('Compilación', num), h('button.btn', { type: 'button', id: 'bump', onclick: () => { num.value = (+num.value || 0) + 1; show(); } }, ic('plus'), 'Aumentar'), field('Versión', name)),
    h('div.verbump', h('span.hint', 'Subir la versión por un'), [['arreglo', 2], ['función nueva', 1], ['cambio grande', 0]].map(([t, i]) => h('button.btn', { type: 'button', onclick: () => bump(i) }, t))),
    b && b.note ? h('p.hint', b.note) : null, b && a.unsigned && b.id !== 'fl:win' && b.id !== 'fl:debug' ? h('p.tip', 'Esta app no tiene su clave de firma (android/key.properties). Saldrá firmada como prueba y Google Play la rechazará.') : null,
    vals ? h('p.tip', 'No se incluyen los valores que usas para levantar la app, como la dirección de la API. Se usan los que trae el código.') : null,
    h('p.hint', 'El cambio de versión se guarda en pubspec.yaml y queda sin commit.'), out],
  [h('div.grow'), h('button.btn', { type: 'button', onclick: closeDlg }, 'Cancelar'), h('button.btn.pri', { type: 'button', id: 'gen', onclick: go }, b ? 'Generar' : 'Guardar')], true);
  show();
}
