// Pruebas del generador sintético. Ejecutar: node tests/demo-datos.test.js
const assert = require('assert');
const path = require('path');
const D = require(path.join(__dirname, '..', 'demo-datos.js'));
const B = require(path.join(__dirname, '..', 'bovinos-core.js'));

let pasadas = 0;
const prueba = (nombre, fn) => { fn(); pasadas++; console.log('  ✅', nombre); };
const tiempo = (fn) => { const t = process.hrtime.bigint(); const r = fn(); return [r, Number(process.hrtime.bigint() - t) / 1e6]; };

console.log('Generador sintético — pruebas');
const FIN = D.FIN_HISTORICO_MS - 1;
const [h1, ms1] = tiempo(() => D.generarHistorico(FIN));
const [h2, ms2] = tiempo(() => D.generarHistorico(FIN));
console.log(`  (generación del histórico: ${ms1.toFixed(0)} ms y ${ms2.toFixed(0)} ms)`);

const total = h1.bloques.reduce((n, b) => n + b.n, 0);
const serie = (i) => h1.bloques.filter(b => b.animal === i).sort((a, b) => a.dia - b.dia);
const lecturasDe = (i) => serie(i).flatMap(b => Array.from({ length: b.n }, (_, k) => ({
  s: b.dia * 96 + k, ts: D.slotATs(b.dia * 96 + k), con: b.con[k], temp: b.temp[k], act: b.act[k], desp: b.desp[k], lat: b.lat[k], lng: b.lng[k], bat: b.bat[k], rssi: b.rssi[k]
})));
const enRango = (l, desde, hasta) => l.filter(x => x.ts >= D._interno.L(desde) && x.ts < D._interno.L(hasta));
const prom = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

prueba('86.400 lecturas y 900 registros diarios en el histórico', () => {
  assert.strictEqual(total, 15 * 96 * 60);
  assert.strictEqual(h1.bloques.length, 900);
  assert.ok(h1.bloques.every(b => b.n === 96 && b.resumen));
});

prueba('determinista: dos ejecuciones producen datos idénticos', () => {
  const firma = h => h.bloques.map(b => [b.animal, b.dia, Array.from(b.temp).join(), Array.from(b.lat).join(), Array.from(b.bat).join()].join('|')).sort().join('\n');
  assert.strictEqual(firma(h1), firma(h2));
});

prueba('sin duplicados ni lecturas posteriores al fin del periodo', () => {
  const claves = new Set();
  h1.bloques.forEach(b => { for (let k = 0; k < b.n; k++) { const c = b.animal + ':' + (b.dia * 96 + k); assert.ok(!claves.has(c)); claves.add(c); assert.ok(D.slotATs(b.dia * 96 + k) <= FIN); } });
  assert.strictEqual(D.fechaDeDia(0), '2026-10-03');
  assert.strictEqual(D.fechaDeDia(59), '2026-12-01');
});

prueba('generar por partes (motor continuo) da lo mismo que de una vez', () => {
  const a = D.generarSlots(4, 0, 3000, null);
  const b1 = D.generarSlots(4, 0, 1234, null);
  const b2 = D.generarSlots(4, 1234, 3000, b1.estado);
  assert.deepStrictEqual(b1.lecturas.concat(b2.lecturas), a.lecturas);
  assert.throws(() => D.generarSlots(4, 1500, 1600, b1.estado), /se esperaba/);
});

prueba('valores dentro de rangos físicos plausibles', () => {
  for (let i = 0; i < 15; i++) {
    const l = lecturasDe(i).filter(x => x.con === 1);
    assert.ok(l.every(x => x.temp > 34.5 && x.temp < 40.5), 'temp ' + i);
    assert.ok(l.every(x => x.act >= 0 && x.act <= 100));
    assert.ok(l.every(x => x.bat >= 0 && x.bat <= 100));
    assert.ok(l.every(x => x.rssi <= -35 && x.rssi >= -100)); // −35 dBm: junto al gateway en el ordeño
    assert.ok(l.every(x => x.desp >= 0 && x.desp < 900), 'desp ' + i + ' ' + Math.max(...l.map(x => x.desp)));
  }
});

prueba('patrón diario: más actividad al amanecer que a medianoche', () => {
  const l = lecturasDe(2).filter(x => x.con === 1);
  const hora = x => D.horaLocal(x.ts);
  assert.ok(prom(l.filter(x => hora(x) >= 6 && hora(x) < 7.5).map(x => x.act)) > 3 * prom(l.filter(x => hora(x) >= 0 && hora(x) < 2).map(x => x.act)));
});

prueba('Mora: temperatura y actividad alteradas del 18 al 21 de nov., luego recuperación', () => {
  const l = lecturasDe(4).filter(x => x.con === 1);
  // Mismas horas (18:00–10:00) en días comparables, para descontar el ciclo diario
  const ventana = (d1, d2) => prom([0, 1, 2, 3].flatMap(k => {
    const f = D.fechaDeDia(d1 + k), g = D.fechaDeDia(d1 + k + 1);
    return enRango(l, f + ' 18:00', g + ' 10:00').map(x => x.temp);
  }));
  const dia = f => Math.round((Date.parse(f) - Date.parse('2026-10-03')) / 86400000);
  const antes = ventana(dia('2026-11-11'));
  const pico = prom(enRango(l, '2026-11-18 18:00', '2026-11-19 10:00').map(x => x.temp));
  const despues = ventana(dia('2026-11-24'));
  assert.ok(pico - antes > 1.0, `pico ${pico} vs ${antes}`);
  assert.ok(Math.abs(despues - antes) < 0.25, `recuperación ${despues} vs ${antes}`);
  const actAntes = prom(enRango(l, '2026-11-11 00:00', '2026-11-17 00:00').map(x => x.act));
  const actPico = prom(enRango(l, '2026-11-18 12:00', '2026-11-19 12:00').map(x => x.act));
  assert.ok(actPico < 0.7 * actAntes);
});

prueba('Canela: celos con actividad alta el 7 y el 28 de nov.', () => {
  const l = lecturasDe(1).filter(x => x.con === 1);
  const normal = prom(enRango(l, '2026-11-20 05:00', '2026-11-20 17:00').map(x => x.act));
  const celo = prom(enRango(l, '2026-11-28 05:00', '2026-11-28 17:00').map(x => x.act));
  assert.ok(celo > 1.6 * normal, `${celo} vs ${normal}`);
});

prueba('Chispa: sale del perímetro el 30 de nov. y regresa', () => {
  const l = lecturasDe(7).filter(x => x.con === 1);
  const fuera = l.filter(x => D.fueraDePerimetro(x.lat, x.lng));
  assert.ok(fuera.length >= 3, 'lecturas fuera: ' + fuera.length);
  assert.ok(fuera.every(x => D.fechaLocal(x.ts) === '2026-11-30'));
  const ultima = l[l.length - 1];
  assert.ok(!D.fueraDePerimetro(ultima.lat, ultima.lng));
});

prueba('Bonita: 6 h sin señal el 26 de nov. y recuperación', () => {
  const l = enRango(lecturasDe(8), '2026-11-26 10:00', '2026-11-26 16:00');
  assert.strictEqual(l.length, 24);
  assert.ok(l.every(x => x.con === 0));
  const tras = enRango(lecturasDe(8), '2026-11-26 16:00', '2026-11-26 18:00');
  assert.ok(tras.some(x => x.con === 1));
});

prueba('Gitana: batería baja al final del periodo por panel degradado', () => {
  const l = lecturasDe(14).filter(x => x.con === 1);
  const fin = l[l.length - 1].bat;
  const otros = [0, 2, 3].map(i => { const m = lecturasDe(i).filter(x => x.con === 1); return m[m.length - 1].bat; });
  console.log(`     batería final Gitana ${fin}% · otros ${otros.join('%, ')}%`);
  assert.ok(fin < 30, 'batería Gitana ' + fin);
  assert.ok(otros.every(b => b > 40));
});

prueba('perfiles: válidos en formato sauyultech-bovinos v1, ids, RFID y 5 QR', () => {
  const doc = D.crearDocumentoImportacion();
  const r = B.validar(doc, { hoy: '2026-12-02' });
  assert.deepStrictEqual(r.errores, []);
  assert.strictEqual(doc.bovinos.length, 15);
  assert.deepStrictEqual(doc.bovinos.map(b => b.id), Array.from({ length: 15 }, (_, i) => 'SYT-BOV-' + String(i + 1).padStart(3, '0')));
  assert.strictEqual(new Set(doc.bovinos.map(b => b.rfid)).size, 15);
  assert.strictEqual(doc.bovinos.filter(b => b.qr).length, 5);
  assert.ok(doc.bovinos.every(b => b.collarId.startsWith('DEMO-COL-')));
});

prueba('alertas de perfil esperadas al 1 de dic.', () => {
  const doc = D.crearDocumentoImportacion();
  const cod = id => B.alertasDe(doc.bovinos.find(b => b.id === id), { hoy: '2026-12-01' }).map(a => a.codigo);
  assert.ok(cod('SYT-BOV-001').includes('PARTO_PROXIMO'));      // Luna
  assert.ok(cod('SYT-BOV-006').includes('VACUNA_VENCIDA'));     // Paloma, rabia
  assert.ok(cod('SYT-BOV-007').includes('CONDICION_BAJA'));     // Negra
  assert.ok(cod('SYT-BOV-011').includes('DIAGNOSTICO_PENDIENTE')); // Rubia
});

console.log(`\n${pasadas} pruebas pasadas.`);
