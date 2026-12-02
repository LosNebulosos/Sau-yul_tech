// Pruebas del núcleo de perfiles bovinos. Ejecutar: node tests/bovinos-core.test.js
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const B = require(path.join(__dirname, '..', 'bovinos-core.js'));

let pasadas = 0;
const prueba = (nombre, fn) => { fn(); pasadas++; console.log('  ✅', nombre); };
const ejemplo = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'bovinos_unan.ejemplo.json'), 'utf8'));
const HOY = '2026-12-01';
const codigos = (p, extra) => B.alertasDe(p, Object.assign({ hoy: HOY }, extra)).map(a => a.codigo);

console.log('Núcleo bovinos — pruebas');

prueba('el ejemplo valida sin errores (con aviso por no ser 15)', () => {
  const r = B.validar(ejemplo, { hoy: HOY });
  assert.deepStrictEqual(r.errores, []);
  assert.ok(r.avisos.some(a => a.includes('se esperaban 15')));
});

prueba('detecta id inválido, duplicados, sexo y fecha futura', () => {
  const malo = JSON.parse(JSON.stringify(ejemplo));
  malo.bovinos[1].id = 'SYT-BOV-001';
  malo.bovinos[2].rfid = '982000000000001';
  malo.bovinos[0].sexo = 'hembra';
  malo.bovinos[0].fechaNacimiento = '2030-01-01';
  malo.bovinos[0].rfid = '123';
  const r = B.validar(malo, { hoy: HOY });
  assert.ok(!r.ok);
  const t = r.errores.join('\n');
  assert.ok(t.includes('repetido'));
  assert.ok(t.includes('sexo'));
  assert.ok(t.includes('no puede ser futura'));
  assert.ok(t.includes('15 dígitos'));
});

prueba('rechaza HTML en textos importados', () => {
  const malo = JSON.parse(JSON.stringify(ejemplo));
  malo.bovinos[0].nombre = '<img src=x onerror=alert(1)>';
  const r = B.validar(malo, { hoy: HOY });
  assert.ok(!r.ok && r.errores.some(e => e.includes('< o >')));
});

prueba('rechaza formato y fechas imposibles', () => {
  assert.ok(!B.validar({ formato: 'x', version: 1, bovinos: [] }).ok);
  assert.strictEqual(B.parseFecha('2026-02-30'), null);
});

prueba('alertas de SYT-BOV-001: vacuna próxima, desparasitación vencida, parto próximo', () => {
  const c = codigos(ejemplo.bovinos[0]);
  assert.ok(c.includes('VACUNA_PROXIMA'), c);
  assert.ok(c.includes('DESPARASITACION_VENCIDA'), c);
  assert.ok(c.includes('PARTO_PROXIMO'), c); // servicio 2026-03-10 + 283 d = 2026-12-18 → en 17 d
});

prueba('parto probable = servicio + 283 días', () => {
  const a = B.alertasDe(ejemplo.bovinos[0], { hoy: HOY }).find(x => x.codigo.startsWith('PARTO') || x.codigo === 'GESTACION');
  assert.ok(a.mensaje.includes('2026-12-18'), a.mensaje);
  assert.strictEqual(a.codigo, 'PARTO_PROXIMO');
});

prueba('alertas de SYT-BOV-002: fiebre, retiro, tratamiento, condición, diagnóstico pendiente', () => {
  const c = codigos(ejemplo.bovinos[1]);
  ['FIEBRE', 'PERIODO_RETIRO', 'TRATAMIENTO_ACTIVO', 'CONDICION_BAJA', 'DIAGNOSTICO_PENDIENTE'].forEach(k => assert.ok(c.includes(k), k + ' en ' + c));
});

prueba('la lectura del collar tiene prioridad sobre la línea base', () => {
  assert.ok(!codigos(ejemplo.bovinos[1], { temperaturaActual: 38.7 }).includes('FIEBRE'));
  assert.ok(codigos(ejemplo.bovinos[0], { temperaturaActual: 36.5 }).includes('HIPOTERMIA'));
});

prueba('macho sin alertas reproductivas', () => {
  assert.deepStrictEqual(B.alertasDe(ejemplo.bovinos[2], { hoy: HOY }).filter(a => a.tipo === 'reproductiva'), []);
});

prueba('celo esperado cada 21 días', () => {
  const vaca = { id: 'SYT-BOV-010', nombre: 'x', sexo: 'H', reproduccion: { estado: 'vacia', fechaUltimoCelo: '2026-10-12' } };
  // 2026-10-12 + 21 = 11-02, + 21 = 11-23, + 21 = 12-14 → el 2026-12-13 avisa
  assert.ok(B.alertasDe(vaca, { hoy: '2026-12-13' }).some(a => a.codigo === 'CELO_ESPERADO'));
  assert.ok(!B.alertasDe(vaca, { hoy: '2026-12-05' }).some(a => a.codigo === 'CELO_ESPERADO'));
});

prueba('QR: URL y resolución por id, RFID, arete y collar', () => {
  const url = B.urlQR('SYT-BOV-001', 'https://ecomercado-clientes.web.app/');
  assert.strictEqual(url, 'https://ecomercado-clientes.web.app/#bovino/SYT-BOV-001');
  const p = ejemplo.bovinos;
  assert.strictEqual(B.buscar(p, url).id, 'SYT-BOV-001');
  assert.strictEqual(B.buscar(p, '982 000 000 000 002').id, 'SYT-BOV-002');
  assert.strictEqual(B.buscar(p, 'unan-0003').id, 'SYT-BOV-003');
  assert.strictEqual(B.buscar(p, 'collar_01').id, 'SYT-BOV-001');
  assert.strictEqual(B.buscar(p, 'NO-EXISTE'), null);
});

prueba('conversión a ficha de plataforma con posición determinista', () => {
  const f1 = B.aFichaPlataforma(ejemplo.bovinos[1], 1, [12.855, -85.98]);
  const f2 = B.aFichaPlataforma(ejemplo.bovinos[1], 1, [12.855, -85.98]);
  assert.strictEqual(f1.status, 'FIEBRE');
  assert.strictEqual(f1.collarId, 'Sin collar');
  assert.deepStrictEqual([f1.lat, f1.lng], [f2.lat, f2.lng]);
  assert.ok(f1.perfil === ejemplo.bovinos[1]);
});

console.log(`\n${pasadas} pruebas pasadas.`);
