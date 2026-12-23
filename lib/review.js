// Revisión sin IA de lo que se va a subir: restos de depuración, claves y conflictos a medias.
const RULES = [
  [/^\s*(<{7}|>{7}|={7})(\s|$)/, 'bad', 'Marca de un conflicto sin resolver'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'bad', 'Clave privada'],
  [/\b(sk-[A-Za-z0-9_-]{20,}|sk_live_[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,}|AKIA[0-9A-Z]{16}|AIza[\w-]{35}|xox[bap]-[\w-]{20,})/, 'bad', 'Parece una clave de acceso'],
  [/(password|passwd|secret|api_?key|token)["']?\s*(=>|=|:)\s*["'][^"'\s${}]{10,}["']/i, 'warn', 'Contraseña o clave escrita en el código', /\.(php|js|ts|jsx|tsx|vue|py|dart|ya?ml|json)$/, /(test|seed|factory|example|lang\/|\/lang|locale|config\/)/i],
  [/(^|[^\w>$:\\])(dd|dump|ddd|var_dump|print_r|ray)\s*\(/, 'bad', 'Resto de depuración', /\.php$/, /(^|\/)(tests?|vendor)\//],
  [/@(dd|dump)\s*\(/, 'bad', 'Resto de depuración', /\.blade\.php$/],
  [/^\s*debugger\b/, 'bad', 'Resto de depuración', /\.(js|ts|jsx|tsx|vue)$/],
  [/\bconsole\.(log|debug)\s*\(/, 'warn', 'Mensaje de consola', /\.(js|ts|jsx|tsx|vue|blade\.php)$/, /(^|\/)(tests?|scripts?|public\/build)\/|config\.(js|ts)$/],
  [/^\s*APP_DEBUG\s*=\s*true/i, 'warn', 'APP_DEBUG activado', /\.env/, /example/],
];
function scan(patch) {
  const out = []; let file = '', n = 0, on = false;
  for (const l of patch.split('\n')) {
    if (l.startsWith('diff --git')) { on = false; file = ''; continue; }
    if (!on && l.startsWith('+++ ')) { file = l.slice(4).replace(/^"?b\//, '').replace(/"?\t?\r?$/, ''); continue; }
    const m = l.match(/^@@ -\S+ \+(\d+)/); if (m) { n = +m[1]; on = true; continue; }
    if (!on || l[0] === '-' || l[0] === '\\') continue;
    if (l[0] === '+' && !/^public\/build\/|\.min\.(js|css)$|(^|\/)(vendor|node_modules)\//.test(file)) {
      const t = l.slice(1).replace(/\r$/, ''), bare = t.trim();
      if (!/^(\/\/|#|\*|\/\*|\{\{--)/.test(bare)) { const r = RULES.find(([re, , , only, not]) => re.test(t) && (!only || only.test(file)) && (!not || !not.test(file))); if (r) out.push({ file, line: n, level: r[1], what: r[2], text: /clave|contraseña/i.test(r[2]) ? '' : bare.slice(0, 120) }); }
    }
    n++;
  }
  return out.sort((a, b) => (a.level === 'warn') - (b.level === 'warn')).slice(0, 60);
}
// Antes de mandar un registro a una IA se tapan los datos personales y las claves.
const mask = (t) => String(t)
  .replace(/-----BEGIN [\s\S]*?-----END [A-Z ]*-----/g, '[clave]')
  .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[correo]')
  .replace(/\b(Bearer|Basic)\s+[\w.~+/=-]{8,}/gi, '$1 [oculto]')
  .replace(/((?:password|passwd|contraseña|secret|token|api_?key|authorization|cookie)["']?\s*(?:=>|=|:)\s*)(["']?)[^"'\s,;)\]}]+\2/gi, '$1[oculto]')
  .replace(/:\/\/([^:/\s]+):[^@/\s]+@/g, '://$1:[oculto]@')
  .replace(/\b(sk-|gh[pousr]_|eyJ)[\w.-]{16,}/g, '[clave]')
  .replace(/\b\d{8}-\d\b|\b\d{4}-\d{6}-\d{3}-\d\b/g, '[documento]')
  .replace(/\b(?:\d[ -]?){13,16}\b/g, '[número]');
module.exports = { scan, mask };
