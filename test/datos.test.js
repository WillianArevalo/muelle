const test = require('node:test'), assert = require('node:assert'), { inflateRawSync } = require('zlib');
const { ruleOf } = require('../lib/ocultar'), { clean, parse, xlsx } = require('../lib/consultas');

test('reconoce qué columnas guardan datos personales', () => {
  for (const [t, c, type, want] of [['users', 'email', 'varchar', 'correos'], ['facturas', 'correo_receptor', 'varchar', 'correos'], ['users', 'email_verified_at', 'timestamp', ''], ['clientes', 'nombre', 'varchar', 'nombres'], ['productos', 'nombre', 'varchar', ''], ['clientes', 'telefono', 'varchar', 'teléfonos'], ['clientes', 'dui', 'varchar', 'documentos'], ['clientes', 'tipo_documento', 'varchar', ''], ['empresas', 'direccion', 'text', 'direcciones'], ['logs', 'ip_address', 'varchar', ''], ['users', 'password', 'varchar', 'contraseñas']]) assert.equal(ruleOf(t, c, type), want, `${t}.${c}`);
});
test('las consultas solo leen', () => {
  for (const q of ['select 1', ' (select 1) union (select 2);', 'with x as (select 1) select * from x', 'show tables', "select 'delete into outfile'"]) assert.ok(clean(q));
  for (const q of ['', 'delete from t', '/* select */ drop table t', '/*!50000 drop */ table t', '-- select\ndelete from t', "select 1 into outfile 'x'", 'set @a = 1', 'call borrar()']) assert.throws(() => clean(q), undefined, q);
});
test('lee vacíos y símbolos del resultado', () => {
  assert.deepEqual(parse('<row>\n<field name="a&lt;b">x &amp; y</field><field name="c" xsi:nil="true" /></row>'), { cols: ['a<b'].concat('c'), rows: [['x & y', null]] });
});
test('el Excel cuida códigos, fechas y símbolos', () => {
  const b = xlsx({ cols: ['dui', 'n', 'f', 't'], kinds: ['str', 'num', 'date', 'str'], rows: [['01234567', '10.5', '2026-01-02', '<a>&'], [null, '3', null, '']] }, 'Hoja/1');
  assert.equal(b.readUInt32LE(0), 0x04034b50); const at = b.indexOf('xl/worksheets/sheet1.xml'), n = b.readUInt32LE(at - 12), s = inflateRawSync(b.subarray(at + 24, at + 24 + n)).toString();
  assert.match(s, /r="A2" t="inlineStr"><is><t xml:space="preserve">01234567/); assert.match(s, /r="B2"><v>10\.5</); assert.match(s, /r="C2" s="2"><v>46024</); assert.match(s, /&lt;a&gt;&amp;/); assert.ok(!s.includes('r="A3"'));
});
