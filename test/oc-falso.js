// Hace de OpenCode: guarda lo que recibe en FAKE_OC.
const fs = require('fs'), F = process.env.FAKE_OC, a = process.argv.slice(2), put = (x) => fs.appendFileSync(F, JSON.stringify(x) + '\n'); // una línea por llamada
const say = (x) => console.log(JSON.stringify(x)), par = Object.fromEntries(a.flatMap((x, i) => (x === '--param' ? [[a[i + 1].split('=')[0], a[i + 1].slice(a[i + 1].indexOf('=') + 1)]] : []))), body = a.includes('-d') ? JSON.parse(a[a.indexOf('-d') + 1]) : null;
if (a[0] === 'run') {
  const input = fs.readFileSync(0, 'utf8'); put({ run: true, a, input });
  const text = /"commits"/.test(input) ? '{"commits":[{"message":"feat: página de pagos","files":[1,2]},{"message":"docs: guía","files":[3,3,99]}]}' : /"problems"/.test(input) ? '{"problems":[{"file":"app/Pagos.php","text":"Divide entre `cero`."}]}' : /"problem"/.test(input) ? 'Claro:\n{"problem":"Falta un punto y coma en `app/Impuestos.php`","why":"La línea 4 no termina.","steps":["Agrega el punto y coma."],"code":true}' : 'feat: cambio de prueba';
  if (/limite/.test(a.join(' '))) say({ type: 'error', sessionID: 'ses_x1', error: { type: 'provider.free-limit', message: 'Free usage limit reached' } });
  else { say({ type: 'text', sessionID: 'ses_x1', part: { text } }); say({ type: 'step_finish', sessionID: 'ses_x1', part: { cost: 0, tokens: { input: 900, output: 40, reasoning: 10, cache: { read: 50, write: 0 } } } }); }
} else {
  const op = a[1]; put({ op, par, body });
  if (op === 'model.list') say({ data: [{ providerID: 'opencode-go', id: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash', enabled: true, cost: [{ input: 0.15, output: 0.6 }] }, { providerID: 'opencode', id: 'libre-free', name: 'Libre Free', enabled: true, cost: [{ input: 0, output: 0 }] }] });
  else if (op === 'session.list') say({ data: [{ id: 'ses_a', title: 'Cálculo del IVA', time: { updated: Date.now() - 6e5 }, model: { providerID: 'opencode-go', id: 'deepseek-v4.1-flash' }, location: { directory: par.directory } }, { id: 'ses_b', title: 'Archivada', time: { updated: 1, archived: 2 }, location: { directory: par.directory } }, { id: 'ses_c', title: 'Otra carpeta', time: { updated: 1 }, location: { directory: 'C:/otra' } }] });
  else if (op === 'session.active') say({ data: process.env.FAKE_BUSY ? { ses_a: {} } : {} });
  else if (op === 'session.create') say({ data: { id: 'ses_n' } });
  else if (op === 'session.prompt') say({ data: { id: 'msg_1' } });
}
