'use strict';
// Cambia los datos personales de una base recién importada por datos inventados. Solo se usa en esta PC, antes de entregar la base.
const crypto = require('crypto');
const tick = (n) => '`' + String(n).replace(/`/g, '``') + '`', hex = (s) => `convert(x'${Buffer.from(s).toString('hex')}' using utf8mb4)`;
// Contraseña "password", la misma que usan los datos de prueba de Laravel.
const HASH = '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi';
const NAMES = ['Ana', 'Beto', 'Carla', 'Diego', 'Elena', 'Fabio', 'Gloria', 'Hugo', 'Irene', 'Julio', 'Karla', 'Luis', 'Marta', 'Nico', 'Olga', 'Pablo'], LAST = ['Rivas', 'Molina', 'Campos', 'Vega', 'Paz', 'Luna', 'Soto', 'Reyes', 'Cruz', 'Mejía', 'Flores', 'Ayala', 'Ramos'];
const STR = /char|text/, NUM = /^(int|bigint|mediumint|decimal|double)$/;
const PEOPLE = /(^|_)(users?|usuarios?|clientes?|customers?|clients?|empleados?|employees?|pacientes?|patients?|personas?|people|contactos?|contacts?|proveedor(es)?|suppliers?|alumnos?|students?|vendedor(es)?|leads?|miembros?|members?|receptor(es)?|suscriptor(es)?|subscribers?)$/i;
// Sesiones, llaves de acceso y tareas en cola: con una copia no hacen falta y podrían escribirle a alguien de verdad.
const EMPTY = /^(sessions|personal_access_tokens|password_resets|password_reset_tokens|jobs|failed_jobs|job_batches|oauth_access_tokens|oauth_refresh_tokens|oauth_auth_codes)$/i;
const RULES = [
  ['correos', /(^|_)(e?_?mail|correo)(s|_electronico|_address|_\d)?$|^(e?mail|correo)_/i, STR, /verif|_at$|template|subject|asunto|enviad|sent|status|estado/i],
  ['contraseñas', /^(password|contrasena|contraseña|passwd|user_password|password_hash)$/i, STR],
  ['teléfonos', /(^|_)(telefonos?|teléfono|phones?|celular|movil|mobile|whatsapp|tel|fax)(_number|_numero|_\d|_contacto|_fijo)?$/i, /char|text|int|decimal/, /verif|_at$|country|pais|code|codigo|_id$/i],
  ['documentos', /(^|_)(dui|nit|nrc|dpi|cedula|cédula|pasaporte|passport|curp|rfc|ssn|num(ero)?_?documento|documento_identidad)(_\d)?$/i, /char|text|int|decimal/, /tipo|type|_id$/i],
  ['direcciones', /(^|_)(direccion|dirección|address|domicilio)(_\d|_complemento|_line_?\d)?$/i, STR, /ip_|mac_|e?mail|_id$/i],
  ['tokens', /(^|_)(remember_token|api_token|access_token|refresh_token|fcm_token|device_token|push_token|two_factor_secret|two_factor_recovery_codes)$/i, STR],
  ['nombres', /^(name|names|nombres?|full_?name|nombre_completo|first_?name|last_?name|apellidos?|primer_nombre|segundo_nombre|primer_apellido|segundo_apellido|razon_social|nombre_comercial)$/i, STR],
];
function ruleOf(table, col, type) {
  for (const [kind, re, types, not] of RULES) if (re.test(col) && types.test(type) && !(not && not.test(col))) return kind === 'nombres' && !PEOPLE.test(table) ? '' : kind;
  return '';
}
// El mismo dato da siempre el mismo reemplazo dentro de la copia, así lo repetido entre tablas sigue coincidiendo.
function put(kind, c, salt) {
  const q = tick(c.name), m = `md5(concat(${hex(salt)}, lower(trim(cast(${q} as char)))))`, max = c.max || 255, num = NUM.test(c.type), some = `${q} is not null and cast(${q} as char) <> ''`;
  const digits = (n) => `left(concat(${[1, 9, 17].map((i) => `lpad(mod(conv(substr(${m}, ${i}, 8), 16, 10), 100000000), 8, '0')`).join(', ')}), ${n})`;
  const fit = (x) => `left(${x}, ${max})`, pick = (l, at) => `elt(1 + mod(conv(substr(${m}, ${at}, 6), 16, 10), ${l.length}), ${l.map(hex).join(', ')})`;
  if (num && /telef|docum/.test(kind)) return [`concat('7', ${digits(c.type === 'int' ? 8 : 9)}) + 0`, some];
  if (kind === 'correos') return [fit(`concat(left(${m}, ${Math.max(4, Math.min(16, max - 12))}), '@example.com')`), some];
  if (kind === 'contraseñas') return [max >= 60 ? hex(HASH) : fit("'password'"), some];
  if (kind === 'teléfonos') return [fit(c.unique ? `concat('7', ${digits(14)})` : `concat('7', ${digits(7)})`), some];
  if (kind === 'documentos') return [fit(digits(c.unique ? 24 : 9)), some];
  if (kind === 'direcciones') return [fit(hex('Dirección de prueba')), some];
  if (kind === 'tokens') return [c.nullable ? 'null' : fit(m), some];
  const n = c.name.toLowerCase(), base = /apellido|last/.test(n) ? pick(LAST, 1) : /razon|comercial/.test(n) ? `concat('Empresa ', left(${m}, 6))` : /first|primer_n|segundo_n|nombres$/.test(n) ? pick(NAMES, 9) : `concat(${pick(NAMES, 9)}, ' ', ${pick(LAST, 1)})`;
  return [fit(c.unique ? `concat(left(${m}, 12), ' ', ${base})` : base), some];
}
async function hide(k, db, ask) {
  const D = hex(db), l = await ask(k, `select c.table_name, c.column_name, c.data_type, coalesce(c.character_maximum_length, 0), c.is_nullable, c.extra, (select count(*) from information_schema.statistics s where s.table_schema = c.table_schema and s.table_name = c.table_name and s.column_name = c.column_name and s.non_unique = 0) from information_schema.columns c join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name where c.table_schema = ${D} and t.table_type = 'BASE TABLE' order by c.table_name, c.ordinal_position;`);
  const all = {}, salt = crypto.randomBytes(12).toString('hex'), sql = [], did = {}, count = {}; let part = 0;
  for (const [t, name, type, max, nul, extra, uni] of l) (all[t] ||= []).push({ name, type: type.toLowerCase(), max: Math.min(+max, 255), nullable: nul === 'YES', made: /VIRTUAL|STORED|PERSISTENT/i.test(extra || ''), unique: +uni > 0 });
  for (const [t, cols] of Object.entries(all)) {
    const at = `${tick(db)}.${tick(t)}`; if (EMPTY.test(t)) { sql.push([`delete from ${at};`]); did['sesiones y tareas en cola'] = 1; continue; }
    for (const c of cols) { const kind = !c.made && ruleOf(t, c.name, c.type); if (!kind) continue; const [v, w] = put(kind, c, salt); sql.push([`update ${at} set ${tick(c.name)} = ${v} where ${w};\nselect 'N', row_count();`, kind]); }
  }
  for (const [q, kind] of sql) { const r = await ask(k, `set session sql_mode = 'NO_ENGINE_SUBSTITUTION', foreign_key_checks = 0;\n${q}`, { timeout: 600000 }); if (kind) { const n = r.filter((x) => x[0] === 'N').reduce((a, x) => a + +x[1], 0); count[kind] = (count[kind] || 0) + n; } part++; }
  return { count: Object.fromEntries(Object.entries(count).filter(([, n]) => n)), emptied: !!did['sesiones y tareas en cola'], steps: part };
}
module.exports = { hide, ruleOf, HASH };
