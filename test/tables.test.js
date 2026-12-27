const test = require('node:test'), assert = require('node:assert');
const T = require('../lib/tables');
test('gestor: solo abre bases de esta PC', async () => {
  const c = { host: 'srv.example.com', port: 3306, user: 'x', pass: '' };
  for (const f of [() => T.tables(c, 'tienda'), () => T.rows(c, 'tienda', 'ventas'), () => T.save(c, 'tienda', 'ventas', { set: {} }), () => T.remove(c, 'tienda', 'ventas', [{ id: '1' }])]) await assert.rejects(f, /bases de esta PC/);
});
test('gestor: no abre las bases propias de MySQL', () => { for (const n of ['mysql', 'SYS', '', 'information_schema']) assert.throws(() => T.own(n)); assert.equal(T.own('mi base'), 'mi base'); });
test('gestor: explica los errores de MySQL', () => {
  const f = (detail) => T.explain(Object.assign(new Error('original'), { detail })).message;
  assert.match(f("ERROR 1062 (23000) at line 2: Duplicate entry 'a' for key 'correo'"), /Ya existe otra fila/);
  assert.match(f("ERROR 1048 (23000) at line 2: Column 'nombre' cannot be null"), /Falta llenar nombre/);
  assert.match(f('ERROR 1451 (23000) at line 3: Cannot delete or update a parent row: a foreign key constraint fails (`t`.`facturas`, CONSTRAINT `f` FOREIGN KEY (`venta_id`) REFERENCES `ventas` (`id`))'), /en la tabla facturas/);
  assert.equal(f('otra cosa'), 'original');
});
