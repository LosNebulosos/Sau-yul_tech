#!/usr/bin/env node
/**
 * Sau Yul-Tech — Generación del conjunto de datos SINTÉTICO del entorno de demostración.
 *
 *   node tools/generar-dataset.js                 → escribe data/bovinos_unan.json (15 perfiles)
 *   node tools/generar-dataset.js --telemetria DIR → además exporta el histórico (3 oct – 1 dic 2026):
 *        DIR/telemetria_el_porvenir.csv   (86.400 lecturas, una por bovino cada 15 min)
 *        DIR/resumen_diario.csv           (900 registros diarios: 15 bovinos × 60 días)
 *        DIR/metadatos.json               (semilla, periodo, fuentes y compatibilidad con el hardware)
 *
 * Mismo resultado en cada ejecución (semilla fija). Ningún dato proviene de sensores físicos.
 */
const fs = require('fs');
const path = require('path');
const D = require(path.join(__dirname, '..', 'demo-datos.js'));
const B = require(path.join(__dirname, '..', 'bovinos-core.js'));

const raiz = path.join(__dirname, '..');
const args = process.argv.slice(2);
const urlBase = (args[args.indexOf('--url') + 1] && args.includes('--url')) ? args[args.indexOf('--url') + 1] : 'https://sauyultech.web.app';

const doc = D.crearDocumentoImportacion(urlBase);
const v = B.validar(doc, { hoy: '2026-12-02' });
if (!v.ok) { console.error('El documento no supera la validación:', v.errores); process.exit(1); }
fs.writeFileSync(path.join(raiz, 'data', 'bovinos_unan.json'), JSON.stringify(doc, null, 2) + '\n', 'utf8');
console.log(`data/bovinos_unan.json: ${doc.bovinos.length} perfiles válidos (${v.avisos.length} avisos)`);

const iTel = args.indexOf('--telemetria');
if (iTel >= 0) {
  const dir = path.resolve(args[iTel + 1] || 'exportacion');
  fs.mkdirSync(dir, { recursive: true });
  const t0 = Date.now();
  const h = D.generarHistorico(D.FIN_HISTORICO_MS - 1);
  const ms = Date.now() - t0;
  const perfiles = D.crearPerfiles();
  const bloques = h.bloques.sort((a, b) => a.animal - b.animal || a.dia - b.dia);
  const csv = fs.createWriteStream(path.join(dir, 'telemetria_el_porvenir.csv'));
  csv.write('bovino_id,collar_id,fecha_hora_managua,ts_utc,temp_superficial_c,actividad_estimada,desplazamiento_m,lat,lng,bateria_pct,rssi_dbm,recarga_solar_mw,conexion,origen\n');
  let filas = 0;
  for (const b of bloques) {
    const p = perfiles[b.animal];
    for (let k = 0; k < b.n; k++) {
      const s = b.dia * D.SLOTS_DIA + k, ts = D.slotATs(s), c = b.con[k] === 1;
      csv.write([p.id, p.collarId, D.textoLocal(ts), new Date(ts).toISOString(), c ? b.temp[k].toFixed(2) : '', c ? b.act[k] : '', c ? b.desp[k] : '',
        c ? b.lat[k] : '', c ? b.lng[k] : '', c ? b.bat[k] : '', c ? b.rssi[k] : '', c ? b.solar[k] : '', b.con[k], 'sintetico'].join(',') + '\n');
      filas++;
    }
  }
  csv.end();
  const res = ['bovino_id,fecha,lecturas,lecturas_con_senal,temp_prom_c,temp_max_c,temp_min_c,actividad_prom,desplazamiento_km,horas_descanso,horas_sin_senal,bateria_min_pct,lecturas_fuera_perimetro,origen'];
  bloques.forEach(b => { const r = b.resumen; res.push([perfiles[b.animal].id, b.fecha, r.lecturas, r.conSenal, r.tempProm, r.tempMax, r.tempMin, r.actProm, r.despKm, r.horasDescanso, r.horasSinSenal, r.batMin, r.lecturasFuera, 'sintetico'].join(',')); });
  fs.writeFileSync(path.join(dir, 'resumen_diario.csv'), res.join('\n') + '\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'metadatos.json'), JSON.stringify(Object.assign({}, D.META, {
    fuentes: D.FUENTES, lecturas: filas, registrosDiarios: bloques.length, bovinos: perfiles.map(p => ({ id: p.id, nombre: p.nombre, collarId: p.collarId, rfid: p.rfid, qr: p.qr })),
    geografia: D.GEO, generadoEnMs: ms
  }), null, 2), 'utf8');
  console.log(`${dir}: ${filas} lecturas, ${bloques.length} registros diarios (generación ${ms} ms)`);
}
