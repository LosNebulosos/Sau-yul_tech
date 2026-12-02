/**
 * Sau Yul-Tech — Generador de datos SINTÉTICOS del entorno de demostración pecuario
 * Finca ficticia "El Porvenir" (Jinotega, Nicaragua) · 15 bovinos · telemetría cada 15 min.
 *
 * - Determinista: la misma semilla produce exactamente los mismos datos (sin Math.random).
 * - Cada lectura depende de la anterior (posición, batería) y de patrones diarios,
 *   diferencias individuales y eventos programados (celo, incidencia térmica, fuga, etc.).
 * - Sin DOM: funciona en el navegador (window.SauDatosDemo) y en Node (pruebas, exportación).
 * NINGÚN dato de este archivo proviene de sensores físicos ni de animales reales.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SauDatosDemo = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ------------------------------------------------------------------ constantes
  const VERSION = 2;   // 2: batería con consumo y panel propios de cada collar
  const SEMILLA = 'SAU-EL-PORVENIR-2026-v1';
  const ZONA_HORARIA = 'America/Managua';
  const OFFSET_H = -6;                       // Managua: UTC-6 todo el año (sin horario de verano)
  const PASO_MIN = 15;
  const SLOT_MS = PASO_MIN * 60000;
  const SLOTS_DIA = 96;
  const INICIO_MS = Date.UTC(2026, 9, 3, 6, 0);    // 2026-10-03 00:00 hora de Managua
  const DIAS_HISTORICO = 60;                        // 3 oct – 1 dic 2026
  const FIN_HISTORICO_MS = INICIO_MS + DIAS_HISTORICO * SLOTS_DIA * SLOT_MS; // 2026-12-02 00:00 Managua (exclusivo)
  const HOY_REFERENCIA = '2026-12-01';              // fecha de los registros manuales

  const META = {
    origen: 'sintetico',
    aviso: 'Datos sintéticos generados para el entorno de demostración. No provienen de sensores físicos ni de animales reales.',
    generador: 'demo-datos.js',
    version: VERSION,
    revisionPerfiles: 4,   // sube cuando cambian textos de los perfiles (los navegadores los reinstalan)
    semilla: SEMILLA,
    zonaHoraria: ZONA_HORARIA,
    pasoMinutos: PASO_MIN,
    periodoHistorico: { desde: '2026-10-03', hasta: '2026-12-01' }
  };

  // Qué variable se simula y si el hardware actual del proyecto puede medirla
  const FUENTES = {
    temp:   { nombre: 'Temperatura superficial', unidad: '°C', tipo: 'sensor-simulado', compatibleHardware: true, nota: 'MAX30205 (contacto con la piel). Valor simulado.' },
    act:    { nombre: 'Actividad física', unidad: 'índice 0–100', tipo: 'estimado', compatibleHardware: false, nota: 'El collar actual no tiene acelerómetro.' },
    desp:   { nombre: 'Desplazamiento', unidad: 'm / 15 min', tipo: 'estimado', compatibleHardware: false, nota: 'Derivado de la posición simulada.' },
    gps:    { nombre: 'Ubicación GPS', unidad: 'lat/lng', tipo: 'sensor-simulado', compatibleHardware: false, nota: 'El firmware actual no tiene módulo GPS.' },
    bat:    { nombre: 'Nivel de batería', unidad: '%', tipo: 'sensor-simulado', compatibleHardware: false, nota: 'El firmware actual no mide la batería (requiere divisor de voltaje en ADC).' },
    rssi:   { nombre: 'Intensidad de señal', unidad: 'dBm', tipo: 'sensor-simulado', compatibleHardware: true, nota: 'Compatible con WiFi.RSSI() del ESP32. Valor simulado.' },
    con:    { nombre: 'Estado de conexión', unidad: '1/0', tipo: 'derivado', compatibleHardware: true, nota: 'Se deriva de la llegada de lecturas.' },
    solar:  { nombre: 'Recarga solar', unidad: 'mW', tipo: 'sensor-simulado', compatibleHardware: false, nota: 'El collar actual no tiene panel ni medición solar.' },
    ts:     { nombre: 'Última actualización', unidad: 'fecha-hora', tipo: 'derivado', compatibleHardware: true, nota: 'NTP del ESP32.' }
  };

  // ------------------------------------------------------------------ azar determinista
  function fnv1a(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return h >>> 0;
  }
  const SEMILLA_INT = fnv1a(SEMILLA);
  function mezclar(x) {
    x ^= x >>> 16; x = Math.imul(x, 0x7feb352d);
    x ^= x >>> 15; x = Math.imul(x, 0x846ca68b);
    x ^= x >>> 16; return x >>> 0;
  }
  // Uniforme [0,1) a partir de (animal, canal, i, j)
  function u(a, canal, i, j) {
    let x = mezclar(SEMILLA_INT ^ (a + 1));
    x = mezclar(x ^ Math.imul(canal + 1, 0x9e3779b1));
    x = mezclar(x ^ Math.imul((i | 0) + 7, 0x85ebca77));
    x = mezclar(x ^ Math.imul((j | 0) + 13, 0xc2b2ae3d));
    return x / 4294967296;
  }
  function gauss(a, canal, i) {
    const u1 = Math.max(u(a, canal, i, 1), 1e-9), u2 = u(a, canal, i, 2);
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  }
  // Ruido suave en [-0.5, 0.5] con periodo en horas
  function ruidoSuave(a, canal, horas, periodo) {
    const x = horas / periodo, i = Math.floor(x), f = x - i, s = f * f * (3 - 2 * f);
    return (u(a, canal, i, 0) - 0.5) * (1 - s) + (u(a, canal, i + 1, 0) - 0.5) * s;
  }
  const limitar = (v, a, b) => Math.min(b, Math.max(a, v));
  const campana = (h, centro, ancho) => Math.exp(-0.5 * Math.pow((h - centro) / ancho, 2));

  // ------------------------------------------------------------------ tiempo (America/Managua)
  const slotATs = s => INICIO_MS + s * SLOT_MS;
  const tsASlot = ts => Math.floor((ts - INICIO_MS) / SLOT_MS);
  function fechaLocal(ts) { // 'AAAA-MM-DD'
    const d = new Date(ts + OFFSET_H * 3600000);
    return d.toISOString().slice(0, 10);
  }
  function horaLocal(ts) { const d = new Date(ts + OFFSET_H * 3600000); return d.getUTCHours() + d.getUTCMinutes() / 60; }
  function textoLocal(ts) { const d = new Date(ts + OFFSET_H * 3600000); return d.toISOString().slice(0, 16).replace('T', ' '); }
  // 'AAAA-MM-DD HH:MM' (hora de Managua) → ms UTC
  function L(texto) {
    const [f, h = '00:00'] = texto.split(' ');
    const [y, m, d] = f.split('-').map(Number); const [hh, mm] = h.split(':').map(Number);
    return Date.UTC(y, m - 1, d, hh - OFFSET_H, mm);
  }
  const diaDeSlot = s => Math.floor(s / SLOTS_DIA);
  const fechaDeDia = d => fechaLocal(INICIO_MS + d * SLOTS_DIA * SLOT_MS);

  // ------------------------------------------------------------------ geografía ficticia (metros locales)
  // Origen cerca de la casa de la finca. x = este, y = norte. Coordenadas inventadas.
  const ORIGEN = { lat: 13.1235, lng: -85.9734 };
  const M_LAT = 1 / 110600, M_LNG = 1 / 108413;
  const aLatLng = (x, y) => [+(ORIGEN.lat + y * M_LAT).toFixed(6), +(ORIGEN.lng + x * M_LNG).toFixed(6)];
  const PERIMETRO_M = [[-320, 280], [330, 300], [350, -270], [-340, -300]];   // ≈ 39 ha
  const CORRAL_M = [0, -235];       // corral, sala de ordeño y gateway del collar
  const POTREROS = [
    // Rectángulos interiores al perímetro (dejan ~15 m de margen a la cerca exterior)
    { id: 'A', nombre: 'Potrero A (La Loma)',   x0: -305, x1: -10, y0: 10,   y1: 265 },
    { id: 'B', nombre: 'Potrero B (El Roble)',  x0: 10,   x1: 315, y0: 10,   y1: 280 },
    { id: 'C', nombre: 'Potrero C (La Quebrada)', x0: 10, x1: 325, y0: -260, y1: -10 },
    { id: 'D', nombre: 'Potrero D (El Jícaro)', x0: -315, x1: -10, y0: -270, y1: -10 }
  ];
  function dentroPoligono(x, y, pol) {
    let dentro = false;
    for (let i = 0, j = pol.length - 1; i < pol.length; j = i++) {
      const [xi, yi] = pol[i], [xj, yj] = pol[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) dentro = !dentro;
    }
    return dentro;
  }
  const latLngAM = (lat, lng) => [(lng - ORIGEN.lng) / M_LNG, (lat - ORIGEN.lat) / M_LAT];
  const potreroDeDia = d => POTREROS[Math.floor(d / 7) % 4];
  // El hato cambia de potrero cada 7 días a las 07:00 (no a medianoche)
  const CAMBIO_POTRERO_SLOTS = 28;
  const potreroDeSlot = s => POTREROS[Math.floor(Math.max(0, s - CAMBIO_POTRERO_SLOTS) / (7 * SLOTS_DIA)) % 4];

  const GEO = {
    origen: ORIGEN,
    perimetro: PERIMETRO_M.map(([x, y]) => aLatLng(x, y)),
    corral: aLatLng(CORRAL_M[0], CORRAL_M[1]),
    potreros: POTREROS.map(p => ({ id: p.id, nombre: p.nombre, poligono: [[p.x0, p.y0], [p.x1, p.y0], [p.x1, p.y1], [p.x0, p.y1]].map(([x, y]) => aLatLng(x, y)) }))
  };
  function fueraDePerimetro(lat, lng) { const [x, y] = latLngAM(lat, lng); return !dentroPoligono(x, y, PERIMETRO_M); }

  // ------------------------------------------------------------------ rebaño (ficticio)
  // Escenarios (horas de Managua). Ver docs/ENTORNO_DEMO_PECUARIO.md.
  const VACUNAS_HATO = [
    { nombre: 'Clostridiales (pierna negra, edema maligno)', fecha: '2026-10-10', proximaDosis: '2027-04-10' },
    { nombre: 'Ántrax (carbunco bacteridiano)', fecha: '2026-10-20', proximaDosis: '2027-10-20' }
  ];
  const RABIA = { nombre: 'Rabia paresiante', fecha: '2026-10-24', proximaDosis: '2027-10-24' };
  const DESPARASITACION = { producto: 'Ivermectina 1 % (subcutánea)', fecha: '2026-10-06', proximaDosis: '2027-01-04' };

  const A = (o) => Object.assign({
    sexo: 'H', proposito: 'doble', lactando: false, partoReciente: null, celos: [], cicloActivo: false,
    eventos: [], baseTemp: 36.7, factorAct: 1, panel: 1, batInicial: 88, pesajes: [], leche: null,
    vacunas: VACUNAS_HATO.concat([RABIA]), desparasitaciones: [DESPARASITACION], tratamientos: [],
    reproduccion: { estado: 'no_aplica' }, observaciones: [], condicionCorporal: 3
  }, o);

  const REBANO = [
    A({ nombre: 'Luna', raza: 'Pardo Suizo × Brahman', nacimiento: '2020-04-12', pesos: [468, 476, 484], baseTemp: 36.8, factorAct: 0.95,
      reproduccion: { estado: 'gestante', fechaUltimoServicio: '2026-03-05', tipoServicio: 'IA', toroOSemen: 'Pajilla Pardo Suizo', fechaUltimoParto: '2025-03-30', numeroPartos: 3, diagnosticoGestacion: { fecha: '2026-04-16', resultado: 'positivo' } },
      eventos: [{ tipo: 'preparto', desde: L('2026-11-24 00:00'), fpp: L('2026-12-13 00:00') }],
      observaciones: [['2026-10-15', 'Secada para preparar el parto.'], ['2026-11-28', 'Ubre en desarrollo; se trasladará al potrero de maternidad la próxima semana.']] }),
    A({ nombre: 'Canela', raza: 'Reyna (criollo nicaragüense)', nacimiento: '2021-02-20', pesos: [386, 392, 397], baseTemp: 36.6, factorAct: 1.08, lactando: true, partoReciente: '2026-06-01', leche: { pico: 7.5 },
      celos: [L('2026-10-17 07:00'), L('2026-11-07 18:00'), L('2026-11-28 05:00')],
      reproduccion: { estado: 'servida', fechaUltimoCelo: '2026-11-28', fechaUltimoServicio: '2026-11-29', tipoServicio: 'IA', toroOSemen: 'Pajilla Brahman rojo', fechaUltimoParto: '2026-06-01', numeroPartos: 2 },
      observaciones: [['2026-11-28', 'Monta entre vacas y mucosa cristalina. Coincide con alta actividad registrada.'], ['2026-11-29', 'Inseminada a las 07:30.']] }),
    A({ nombre: 'Estrella', raza: 'Brahman', nacimiento: '2019-09-03', pesos: [508, 515, 522], proposito: 'carne', baseTemp: 36.9, factorAct: 0.9,
      reproduccion: { estado: 'gestante', fechaUltimoServicio: '2026-06-20', tipoServicio: 'monta', toroOSemen: 'SYT-BOV-004 Sultán', fechaUltimoParto: '2025-09-28', numeroPartos: 4, diagnosticoGestacion: { fecha: '2026-08-05', resultado: 'positivo' } },
      observaciones: [['2026-11-02', 'Gestación de 4 meses y medio. Buena condición.']] }),
    A({ nombre: 'Sultán', raza: 'Brahman', sexo: 'M', proposito: 'reproductor', nacimiento: '2018-11-15', pesos: [815, 822, 826], baseTemp: 37.0, factorAct: 1.05, batInicial: 92,
      vacunas: VACUNAS_HATO.concat([RABIA]),
      observaciones: [['2026-11-08', 'Acompañó a Canela durante el celo.']] }),
    A({ nombre: 'Mora', raza: 'Pardo Suizo', nacimiento: '2020-10-01', pesos: [452, 449, 441], proposito: 'leche', lactando: true, partoReciente: '2026-08-10', leche: { pico: 11.5 }, baseTemp: 36.7,
      celos: [L('2026-10-28 16:00')],
      reproduccion: { estado: 'lactando', fechaUltimoCelo: '2026-10-28', fechaUltimoParto: '2026-08-10', numeroPartos: 3 },
      eventos: [{ tipo: 'incidencia', desde: L('2026-11-18 04:00'), pico: L('2026-11-19 02:00'), tratamiento: L('2026-11-19 10:00'), hasta: L('2026-11-21 20:00'), deltaTemp: 1.45, factorAct: 0.42 }],
      tratamientos: [{ diagnostico: 'Revisión veterinaria por temperatura y baja actividad', medicamento: 'Tratamiento indicado por el veterinario', fechaInicio: '2026-11-19', fechaFin: '2026-11-23', retiroHasta: '2026-11-26' }],
      observaciones: [['2026-11-18', 'Come poco y se aparta del grupo.'], ['2026-11-19', 'Revisada por el veterinario. Leche descartada durante el retiro.'], ['2026-11-22', 'Vuelve a pastar con normalidad.']] }),
    A({ nombre: 'Paloma', raza: 'Holstein × Brahman', nacimiento: '2022-01-18', pesos: [398, 401, 405], proposito: 'leche', lactando: true, partoReciente: '2026-09-02', leche: { pico: 12.5 }, baseTemp: 36.6, factorAct: 1.02,
      celos: [L('2026-10-20 06:00'), L('2026-11-10 10:00'), L('2026-12-01 15:00')], cicloActivo: true,
      vacunas: VACUNAS_HATO.concat([{ nombre: 'Rabia paresiante', fecha: '2025-11-24', proximaDosis: '2026-11-24' }]),
      reproduccion: { estado: 'lactando', fechaUltimoCelo: '2026-11-10', fechaUltimoParto: '2026-09-02', numeroPartos: 1 },
      observaciones: [['2026-10-24', 'No se vacunó contra rabia: estaba fuera del corral durante la jornada.']] }),
    A({ nombre: 'Negra', raza: 'Reyna (criollo nicaragüense)', nacimiento: '2016-05-30', pesos: [431, 418, 404], baseTemp: 36.5, factorAct: 0.92, condicionCorporal: 2,
      reproduccion: { estado: 'vacia', fechaUltimoParto: '2025-12-12', numeroPartos: 6 },
      eventos: [{ tipo: 'decaimiento', desde: L('2026-11-01 00:00'), hasta: L('2026-12-01 23:59'), factorFinal: 0.8 }],
      desparasitaciones: [DESPARASITACION, { producto: 'Albendazol 10 % (oral)', fecha: '2026-11-30', proximaDosis: '2027-02-28' }],
      observaciones: [['2026-11-02', 'Bajó 13 kg desde el pesaje anterior.'], ['2026-11-30', 'Sigue perdiendo peso. Desparasitada y apartada para revisión veterinaria.']] }),
    A({ nombre: 'Chispa', raza: 'Brahman × Pardo Suizo', nacimiento: '2024-03-10', pesos: [286, 300, 313], proposito: 'reproductor', baseTemp: 36.8, factorAct: 1.15,
      vacunas: VACUNAS_HATO.concat([RABIA, { nombre: 'Brucelosis (cepa RB51)', fecha: '2026-10-10' }]),
      reproduccion: { estado: 'vacia' },
      eventos: [{ tipo: 'fuga', desde: L('2026-11-30 02:15'), afuera: L('2026-11-30 03:15'), regreso: L('2026-11-30 04:00'), hasta: L('2026-11-30 04:45'), destino: [575, 30] }],
      observaciones: [['2026-11-30', 'Amaneció cerca de la cerca este, que tenía un alambre caído. Se reparó a las 08:00.']] }),
    A({ nombre: 'Bonita', raza: 'Pardo Suizo', nacimiento: '2021-07-07', pesos: [444, 446, 449], proposito: 'leche', lactando: true, partoReciente: '2026-07-20', leche: { pico: 10.5 }, baseTemp: 36.7,
      celos: [L('2026-10-29 05:00')],
      reproduccion: { estado: 'servida', fechaUltimoCelo: '2026-10-29', fechaUltimoServicio: '2026-10-30', tipoServicio: 'IA', toroOSemen: 'Pajilla Pardo Suizo', fechaUltimoParto: '2026-07-20', numeroPartos: 2 },
      eventos: [{ tipo: 'sin_senal', desde: L('2026-11-26 10:00'), hasta: L('2026-11-26 16:00') }],
      observaciones: [['2026-11-26', 'Collar sin reportar unas horas; el animal se veía bien en el potrero.']] }),
    A({ nombre: 'Pinta', raza: 'Holstein × Brahman', nacimiento: '2019-12-01', pesos: [462, 451, 457], proposito: 'leche', lactando: true, partoReciente: '2026-10-08', leche: { pico: 13 }, baseTemp: 36.6,
      eventos: [{ tipo: 'parto', desde: L('2026-10-08 03:30') }],
      reproduccion: { estado: 'lactando', fechaUltimoParto: '2026-10-08', numeroPartos: 3 },
      tratamientos: [{ diagnostico: 'Revisión posparto', medicamento: 'Vitaminas ADE', fechaInicio: '2026-10-09', fechaFin: '2026-10-09' }],
      observaciones: [['2026-10-08', 'Parto normal en la madrugada; becerra sana.'], ['2026-10-09', 'Revisión posparto sin novedad.']] }),
    A({ nombre: 'Rubia', raza: 'Simbrah', nacimiento: '2020-06-22', pesos: [498, 503, 507], lactando: true, partoReciente: '2026-06-15', leche: { pico: 9 }, baseTemp: 36.8,
      celos: [L('2026-10-25 06:00')],
      reproduccion: { estado: 'servida', fechaUltimoCelo: '2026-10-25', fechaUltimoServicio: '2026-10-26', tipoServicio: 'monta', toroOSemen: 'SYT-BOV-004 Sultán', fechaUltimoParto: '2026-06-15', numeroPartos: 2 },
      observaciones: [['2026-10-26', 'Servida por monta natural.']] }),
    A({ nombre: 'Perla', raza: 'Reyna (criollo nicaragüense)', nacimiento: '2024-08-02', pesos: [258, 271, 284], proposito: 'reproductor', baseTemp: 36.7, factorAct: 1.1,
      celos: [L('2026-11-15 08:00')], cicloActivo: true,
      vacunas: VACUNAS_HATO.concat([RABIA, { nombre: 'Brucelosis (cepa RB51)', fecha: '2026-10-10' }]),
      reproduccion: { estado: 'vacia', fechaUltimoCelo: '2026-11-15' },
      observaciones: [['2026-11-15', 'Primer celo observado. Aún no tiene la edad ni el peso para el servicio.']] }),
    A({ nombre: 'Trueno', raza: 'Brahman × Pardo Suizo', sexo: 'M', proposito: 'carne', nacimiento: '2025-09-28', pesos: [214, 232, 250], baseTemp: 36.9, factorAct: 1.2, madreId: 'SYT-BOV-003',
      eventos: [{ tipo: 'destete', desde: L('2026-10-20 06:00'), hasta: L('2026-10-23 18:00') }],
      desparasitaciones: [DESPARASITACION, { producto: 'Albendazol 10 % (oral)', fecha: '2026-11-05', proximaDosis: '2027-02-03' }],
      observaciones: [['2026-10-20', 'Destetado. Se separó de Estrella.'], ['2026-10-24', 'Ya come bien en el potrero.']] }),
    A({ nombre: 'Dulce', raza: 'Pardo Suizo', nacimiento: '2017-03-14', pesos: [519, 524, 531], proposito: 'leche', baseTemp: 36.6, factorAct: 0.9,
      reproduccion: { estado: 'seca', fechaUltimoServicio: '2026-04-02', tipoServicio: 'IA', toroOSemen: 'Pajilla Pardo Suizo', fechaUltimoParto: '2025-05-20', numeroPartos: 5, diagnosticoGestacion: { fecha: '2026-05-14', resultado: 'positivo' } },
      observaciones: [['2026-10-15', 'Secada. Parto esperado para enero.']] }),
    A({ nombre: 'Gitana', raza: 'Reyna × Brahman', nacimiento: '2021-11-11', pesos: [409, 412, 416], baseTemp: 36.7, factorAct: 1.05, batInicial: 90,
      celos: [L('2026-10-12 06:00'), L('2026-11-02 17:00'), L('2026-11-23 05:00')], cicloActivo: true,
      reproduccion: { estado: 'vacia', fechaUltimoCelo: '2026-11-23' },
      eventos: [{ tipo: 'panel_degradado', desde: L('2026-11-10 00:00'), eficiencia: 0.58 }, { tipo: 'nocturno', desde: L('2026-11-22 01:00'), hasta: L('2026-11-22 02:30') }],
      observaciones: [['2026-11-22', 'Por la madrugada se oyeron perros cerca del potrero.'], ['2026-11-25', 'El panel solar del collar está sucio; pendiente de limpiar.']] })
  ];

  // Collar de 15 animales: ids propios del entorno demo (nunca los de los collares reales, Collar_XX)
  const idBovino = i => 'SYT-BOV-' + String(i + 1).padStart(3, '0');
  const idCollar = i => 'SYT-COL-' + String(i + 1).padStart(2, '0');
  const rfid = i => '558000000' + String(100001 + i * 37).padStart(6, '0'); // 558 = Nicaragua (ISO 3166). Ficticio.
  // Cinco animales con QR impreso para la demostración (escenarios más ilustrativos)
  const QR_DEMO = ['SYT-BOV-001', 'SYT-BOV-002', 'SYT-BOV-005', 'SYT-BOV-008', 'SYT-BOV-009'];

  // ------------------------------------------------------------------ producción de leche (registro manual simulado)
  function diasEntre(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 86400000); }
  function sumarDias(f, n) { return new Date(Date.parse(f) + n * 86400000).toISOString().slice(0, 10); }
  function lecheDe(i, a) {
    if (!a.leche || !a.partoReciente) return [];
    const out = [];
    const b = 0.2, c = 0.0045, base = a.leche.pico / (Math.pow(b / c, b) * Math.exp(-b));
    for (let d = 0; d < DIAS_HISTORICO; d++) {
      const fecha = fechaDeDia(d);
      const dim = diasEntre(a.partoReciente, fecha);
      if (dim < 1) continue;
      let litros = base * Math.pow(dim, b) * Math.exp(-c * dim) * (1 + gauss(i, 40, d) * 0.04);
      let descartada = false;
      const inc = a.eventos.find(e => e.tipo === 'incidencia');
      if (inc) {
        const fi = fechaLocal(inc.desde), fh = fechaLocal(inc.hasta);
        if (fecha >= fi && fecha <= fh) litros *= 0.62;
        else if (fecha > fh && diasEntre(fh, fecha) <= 4) litros *= 0.85 + 0.035 * diasEntre(fh, fecha);
        if (fecha >= '2026-11-19' && fecha <= '2026-11-26') descartada = true;
      }
      out.push({ fecha, litros: +limitar(litros, 0.5, 30).toFixed(1), ordenos: 2, descartada, fuente: 'registro-manual-sintetico' });
    }
    return out;
  }

  // ------------------------------------------------------------------ perfiles (formato sauyultech-bovinos v1 + extensiones)
  function crearPerfiles() {
    return REBANO.map((a, i) => {
      const id = idBovino(i);
      const pesajes = [['2026-10-05', a.pesos[0]], ['2026-11-02', a.pesos[1]], ['2026-11-30', a.pesos[2]]]
        .map(([fecha, pesoKg]) => ({ fecha, pesoKg, metodo: 'báscula', fuente: 'registro-manual-sintetico' }));
      const repro = Object.assign({}, a.reproduccion);
      if (a.sexo === 'M') repro.estado = 'no_aplica';
      const potreros = [];
      for (let d = 0; d < DIAS_HISTORICO; d += 7) potreros.push({ desde: fechaDeDia(d), potrero: potreroDeDia(d).nombre, fuente: 'registro-manual-sintetico' });
      return {
        id, nombre: a.nombre, arete: 'EP-' + String(i + 1).padStart(3, '0'), rfid: rfid(i), collarId: idCollar(i),
        raza: a.raza, sexo: a.sexo, proposito: a.proposito, fechaNacimiento: a.nacimiento, pesoKg: a.pesos[2],
        color: ['Bayo', 'Canela', 'Blanco', 'Gris', 'Pardo oscuro', 'Overo negro', 'Negro', 'Gris claro', 'Pardo', 'Overo', 'Rojo claro', 'Bayo claro', 'Gris', 'Pardo', 'Rojo'][i],
        zona: potreroDeDia(DIAS_HISTORICO - 1).nombre,
        madreId: a.madreId || undefined,
        signosVitalesBase: { temperaturaC: +(a.baseTemp + 1.8).toFixed(1) },
        sanidad: {
          condicionCorporal: a.condicionCorporal,
          vacunas: a.vacunas.map(v => Object.assign({ fuente: 'registro-manual-sintetico' }, v)),
          desparasitaciones: a.desparasitaciones.map(v => Object.assign({ fuente: 'registro-manual-sintetico' }, v)),
          tratamientos: a.tratamientos.map(v => Object.assign({ fuente: 'registro-manual-sintetico' }, v)),
          observaciones: a.observaciones.length ? a.observaciones[a.observaciones.length - 1][1] : ''
        },
        reproduccion: repro,
        pesajes,
        produccionLeche: lecheDe(i, a),
        movimientosPotrero: potreros,
        observacionesProductor: a.observaciones.map(([fecha, texto]) => ({ fecha, texto, fuente: 'registro-manual-sintetico' })),
        dispositivo: { collarId: idCollar(i), modelo: 'Collar Sau Yul-Tech ESP32', instaladoEl: '2026-10-02', gateway: 'SYT-GW-01' },
        qr: QR_DEMO.includes(id),
        origen: 'sintetico'
      };
    });
  }

  function crearDocumentoImportacion(baseUrl) {
    const perfiles = crearPerfiles().map(p => { const c = Object.assign({}, p); if (c.madreId === undefined) delete c.madreId; return c; });
    return {
      formato: 'sauyultech-bovinos', version: 1,
      nota: META.aviso,
      generado_por: 'demo-datos.js (Claude, Los Nebulosos)',
      fecha_generacion: HOY_REFERENCIA,
      meta: Object.assign({}, META, { fuentes: FUENTES, qrUrlBase: baseUrl || 'https://sauyultech.web.app' }),
      finca: { nombre: 'El Porvenir', ubicacion: 'Jinotega, Nicaragua', lat: ORIGEN.lat, lng: ORIGEN.lng },
      bovinos: perfiles
    };
  }

  // ------------------------------------------------------------------ modelo de telemetría
  function celoActivo(a, ts) {
    let lista = a.celos;
    if (a.cicloActivo && a.celos.length) { // ciclos futuros (motor continuo): cada 21 días ± 1 día determinista
      const ultimo = a.celos[a.celos.length - 1];
      if (ts > ultimo + 20 * 86400000) {
        const n = Math.floor((ts - ultimo) / (21 * 86400000));
        lista = [];
        for (let k = Math.max(1, n - 1); k <= n + 1; k++) lista.push(ultimo + k * 21 * 86400000 + Math.round((u(REBANO.indexOf(a), 50, k, 0) - 0.5) * 2) * 86400000);
      }
    }
    for (const inicio of lista) {
      const h = (ts - inicio) / 3600000;
      if (h >= -2 && h <= 16) return h < 0 ? 0.4 : (h < 12 ? 1 : 1 - (h - 12) / 4);
    }
    return 0;
  }
  const algunaEnCelo = ts => REBANO.some(a => a.sexo === 'H' && celoActivo(a, ts) > 0.5);
  const enOrdeno = (a, h) => a.lactando && ((h >= 4.75 && h < 6) || (h >= 14.75 && h < 15.75));
  const esNoche = h => h >= 19.5 || h < 5;

  function anclaDe(i, a, s, ts, h) {
    const p = potreroDeSlot(s);
    const cx = (p.x0 + p.x1) / 2, cy = (p.y0 + p.y1) / 2;
    const ang = 2 * Math.PI * u(i, 1, 0, 0), rad = 25 + 85 * u(i, 2, 0, 0);
    let x = cx + Math.cos(ang) * rad + 120 * ruidoSuave(i, 3, s / 4, 5);
    let y = cy + Math.sin(ang) * rad + 110 * ruidoSuave(i, 4, s / 4, 6);
    if (esNoche(h)) { // dormidero: esquina del potrero más cercana al corral
      const ex = Math.abs(p.x0 - CORRAL_M[0]) < Math.abs(p.x1 - CORRAL_M[0]) ? p.x0 + 40 : p.x1 - 40;
      const ey = Math.abs(p.y0 - CORRAL_M[1]) < Math.abs(p.y1 - CORRAL_M[1]) ? p.y0 + 40 : p.y1 - 40;
      x = ex + Math.cos(ang) * (8 + rad * 0.3); y = ey + Math.sin(ang) * (8 + rad * 0.3);
    }
    if (enOrdeno(a, h)) { x = CORRAL_M[0] + 6 * Math.cos(ang); y = CORRAL_M[1] + 10 + 6 * Math.sin(ang); }
    if (a.nombre === 'Sultán' && algunaEnCelo(ts)) { // el toro sigue a la vaca en celo
      const j = REBANO.findIndex(o => o.sexo === 'H' && celoActivo(o, ts) > 0.5);
      if (j >= 0) { const [ox, oy] = anclaDe(j, REBANO[j], s, ts, h); x = ox + 12; y = oy + 6; }
    }
    x = limitar(x, p.x0 + 5, p.x1 - 5); y = limitar(y, p.y0 + 5, p.y1 - 5);
    if (enOrdeno(a, h)) { x = CORRAL_M[0] + 6 * Math.cos(ang); y = CORRAL_M[1] + 10 + 6 * Math.sin(ang); }
    return [x, y];
  }

  function actividadBase(h, a) {
    let v = 7 + 4 * campana(h, 2, 1.2)
      + 55 * campana(h, 6.6, 1.5) + 28 * campana(h, 9.4, 1.1)
      + 12 * campana(h, 12.5, 1) + 58 * campana(h, 16.9, 1.4) + 18 * campana(h, 19.6, 0.9);
    if (a.lactando) v += 22 * campana(h, 5, 0.35) + 22 * campana(h, 15, 0.35);
    return v;
  }

  const ESTADO_INICIAL = (i) => ({ s: -1, wx: 0, wy: 0, x: null, y: null, bat: REBANO[i].batInicial });

  /**
   * Genera las lecturas del animal i para los slots [desde, hasta) partiendo de `estado`.
   * Devuelve { lecturas: [...], estado }. Cada lectura: { s, ts, temp, act, desp, lat, lng, bat, rssi, con, solar }.
   */
  function generarSlots(i, desde, hasta, estado) {
    const a = REBANO[i];
    const est = Object.assign({}, estado || ESTADO_INICIAL(i));
    if (est.s !== desde - 1) throw new Error(`Estado del animal ${i} en slot ${est.s}; se esperaba ${desde - 1}`);
    const lecturas = [];
    for (let s = desde; s < hasta; s++) {
      const ts = slotATs(s), h = horaLocal(ts), d = diaDeSlot(s), horas = s / 4;
      // --- factores de eventos
      let fAct = a.factorAct * (1 + 0.3 * ruidoSuave(i, 10, horas, 9)), dTemp = 0, panel = a.panel, sinSenal = false, nocturno = false;
      const celo = a.sexo === 'H' ? celoActivo(a, ts) : 0;
      if (celo) { fAct *= 1 + 1.35 * celo; dTemp += 0.28 * celo; }
      if (a.nombre === 'Sultán' && algunaEnCelo(ts)) fAct *= 1.45;
      let fuga = null;
      for (const e of a.eventos) {
        if (e.tipo === 'incidencia' && ts >= e.desde && ts <= e.hasta) {
          const p = ts <= e.pico ? (ts - e.desde) / (e.pico - e.desde) : (ts <= e.tratamiento ? 1 : Math.max(0, 1 - (ts - e.tratamiento) / (e.hasta - e.tratamiento)));
          const k = Math.pow(limitar(p, 0, 1), 0.8);
          dTemp += e.deltaTemp * k; fAct *= 1 - (1 - e.factorAct) * k;
        }
        if (e.tipo === 'decaimiento' && ts >= e.desde) fAct *= 1 - (1 - e.factorFinal) * limitar((ts - e.desde) / (e.hasta - e.desde), 0, 1);
        if (e.tipo === 'preparto' && ts >= e.desde) {
          const faltan = (e.fpp - ts) / 86400000;
          fAct *= faltan > 10 ? 0.93 : 0.82; dTemp -= faltan < 2 ? 0.25 : 0;
        }
        if (e.tipo === 'parto') { const hh = (ts - e.desde) / 3600000; if (hh > -10 && hh < 36) { fAct *= hh < 0 ? 0.7 : 0.55 + 0.45 * hh / 36; dTemp += hh > 0 && hh < 24 ? 0.25 : 0; } }
        if (e.tipo === 'destete' && ts >= e.desde && ts <= e.hasta) fAct *= 1.35;
        if (e.tipo === 'panel_degradado' && ts >= e.desde) panel = e.eficiencia;
        if (e.tipo === 'sin_senal' && ts >= e.desde && ts < e.hasta) sinSenal = true;
        if (e.tipo === 'nocturno' && ts >= e.desde && ts < e.hasta) nocturno = true;
        if (e.tipo === 'fuga' && ts >= e.desde && ts <= e.hasta) fuga = e;
      }
      // --- actividad (índice estimado)
      let act = actividadBase(h, a) * fAct * (1 + 0.12 * gauss(i, 11, s));
      if (nocturno) act = 72 + 10 * gauss(i, 12, s);
      // --- posición (paseo aleatorio con memoria alrededor de un ancla)
      let [ax, ay] = anclaDe(i, a, s, ts, h);
      if (fuga) {
        const [dx, dy] = fuga.destino;
        const ida = limitar((ts - fuga.desde) / (fuga.afuera - fuga.desde), 0, 1);
        const vuelta = limitar((ts - fuga.regreso) / (fuga.hasta - fuga.regreso), 0, 1);
        const px = est.x === null ? ax : est.x, py = est.y === null ? ay : est.y;
        const k = ts <= fuga.afuera ? ida : (ts <= fuga.regreso ? 1 : 1 - vuelta);
        ax = (ts <= fuga.afuera ? px : ax) * (1 - k) + dx * k; ay = (ts <= fuga.afuera ? py : ay) * (1 - k) + dy * k;
        act = 64 + 9 * gauss(i, 13, s);
      }
      act = limitar(Math.round(act), 0, 100);
      const sigma = (1 + act * 0.25) * (nocturno ? 3.2 : 1);   // perturbación nocturna: carreras cortas
      est.wx = est.wx * 0.78 + gauss(i, 20, s) * sigma;
      est.wy = est.wy * 0.78 + gauss(i, 21, s) * sigma;
      let x = ax + est.wx, y = ay + est.wy;
      if (enOrdeno(a, h)) { // dentro del corral de ordeño
        const cx = limitar(x, CORRAL_M[0] - 25, CORRAL_M[0] + 25), cy = limitar(y, CORRAL_M[1] - 10, CORRAL_M[1] + 30);
        est.wx += cx - x; est.wy += cy - y; x = cx; y = cy;
      } else if (!fuga) { // la cerca del potrero contiene al animal
        const p = potreroDeSlot(s);
        const cx = limitar(x, p.x0 + 3, p.x1 - 3), cy = limitar(y, p.y0 + 3, p.y1 - 3);
        est.wx += cx - x; est.wy += cy - y; x = cx; y = cy;
      }
      const desp = est.x === null ? 0 : Math.round(Math.hypot(x - est.x, y - est.y));
      est.x = x; est.y = y;
      const gpsX = x + gauss(i, 22, s) * 2.5, gpsY = y + gauss(i, 23, s) * 2.5;
      const [lat, lng] = aLatLng(gpsX, gpsY);
      // --- temperatura superficial (MAX30205, contacto)
      const nube = limitar(0.25 + 0.5 * u(0, 30, d, 0) + (d < 29 ? 0.12 : 0), 0, 0.9);
      let temp = a.baseTemp + 0.5 * Math.sin(2 * Math.PI * (h - 9) / 24) - 0.18 * nube
        + 0.28 * (act / 100) + 0.3 * ruidoSuave(i, 31, horas, 7) + 0.05 * gauss(i, 32, s) + dTemp;
      temp = Math.round(temp * 100) / 100;
      // --- energía: consumo constante y recarga solar diurna
      const irr = h >= 6 && h <= 17.5 ? Math.sin(Math.PI * (h - 6) / 11.5) : 0;
      const solar = Math.round(450 * irr * (1 - 0.75 * nube) * panel * (0.9 + 0.2 * u(i, 33, s, 0)));
      // Cada collar tiene su propio consumo (≈ 16–23 %/día, algo más con actividad por los fijos GPS),
      // su propio rendimiento de panel (suciedad, orientación, sombra del pelaje) y su propio techo de
      // carga según el desgaste de la celda. La carga se reduce al acercarse a ese techo, como en un
      // cargador real, de modo que cada collar se estabiliza en un nivel distinto.
      // El collar con panel degradado (Gitana) conserva el modelo calibrado de su escenario.
      const degradado = a.eventos.some(e => e.tipo === 'panel_degradado');
      const consumo = degradado ? 0.2 : 0.165 + 0.07 * u(i, 40, 0, 0) + 0.0003 * (act - 40);
      const rendimiento = degradado ? 1 : 0.86 + 0.3 * u(i, 41, 0, 0);
      const techo = degradado ? 100 : 70 + 28 * u(i, 42, 0, 0);
      const absorcion = degradado ? 1 : limitar((techo - est.bat) / 12, 0.05, 1);
      est.bat = limitar(est.bat - consumo + 1.6 * irr * (1 - 0.75 * nube) * panel * rendimiento * absorcion, 0, 100);
      const encendido = est.bat >= 2;
      // --- señal Wi-Fi hacia el gateway del corral
      const dist = Math.hypot(x - CORRAL_M[0], y - CORRAL_M[1]);
      let rssi = Math.round(-45 - 22 * Math.log10(Math.max(dist, 5) / 5) + 2.5 * gauss(i, 34, s));
      const caida = rssi < -93 && u(i, 35, s, 0) < 0.5;
      const con = encendido && !sinSenal && !caida ? 1 : 0;
      lecturas.push(con
        ? { s, ts, temp, act, desp, lat, lng, bat: Math.round(est.bat), rssi, con: 1, solar }
        : { s, ts, temp: null, act: null, desp: null, lat: null, lng: null, bat: null, rssi: null, con: 0, solar: null });
      est.s = s;
    }
    return { lecturas, estado: est };
  }

  // ------------------------------------------------------------------ bloques diarios (900 registros diarios en el histórico)
  const COLS = ['temp', 'act', 'desp', 'lat', 'lng', 'bat', 'rssi', 'con', 'solar'];
  function bloqueVacio(i, d) {
    return { animal: i, dia: d, fecha: fechaDeDia(d), n: 0, temp: new Float32Array(96).fill(NaN), act: new Int16Array(96).fill(-1), desp: new Int32Array(96).fill(-1),
      lat: new Float64Array(96).fill(NaN), lng: new Float64Array(96).fill(NaN), bat: new Int16Array(96).fill(-1), rssi: new Int16Array(96).fill(0),
      con: new Int8Array(96).fill(-1), solar: new Int32Array(96).fill(-1), resumen: null, origen: 'sintetico', version: VERSION };
  }
  function escribirEnBloque(b, l) {
    const k = l.s - b.dia * SLOTS_DIA;
    b.con[k] = l.con;
    if (l.con) { b.temp[k] = l.temp; b.act[k] = l.act; b.desp[k] = l.desp; b.lat[k] = l.lat; b.lng[k] = l.lng; b.bat[k] = l.bat; b.rssi[k] = l.rssi; b.solar[k] = l.solar; }
    b.n = Math.max(b.n, k + 1);
  }
  function resumirBloque(b) {
    let t = 0, tn = 0, tmax = -Infinity, tmin = Infinity, act = 0, an = 0, desp = 0, desc = 0, sin = 0, bmin = 101, fuera = 0;
    for (let k = 0; k < b.n; k++) {
      if (b.con[k] !== 1) { sin++; continue; }
      t += b.temp[k]; tn++; tmax = Math.max(tmax, b.temp[k]); tmin = Math.min(tmin, b.temp[k]);
      act += b.act[k]; an++; desp += b.desp[k]; if (b.act[k] < 18) desc++;
      bmin = Math.min(bmin, b.bat[k]);
      if (fueraDePerimetro(b.lat[k], b.lng[k])) fuera++;
    }
    b.resumen = {
      lecturas: b.n, conSenal: b.n - sin,
      tempProm: tn ? +(t / tn).toFixed(2) : null, tempMax: tn ? +tmax.toFixed(2) : null, tempMin: tn ? +tmin.toFixed(2) : null,
      actProm: an ? +(act / an).toFixed(1) : null, despKm: +(desp / 1000).toFixed(2),
      horasDescanso: +(desc / 4).toFixed(2), horasSinSenal: +(sin / 4).toFixed(2), batMin: bmin <= 100 ? bmin : null, lecturasFuera: fuera
    };
    return b;
  }

  /** Genera el histórico completo (o hasta `hastaTs`) como bloques diarios. */
  function generarHistorico(hastaTs) {
    const hastaSlot = Math.min(tsASlot(Math.min(hastaTs || FIN_HISTORICO_MS - 1, Date.now())) + 1, DIAS_HISTORICO * SLOTS_DIA);
    return extender(REBANO.map((_, i) => ESTADO_INICIAL(i)), [], hastaSlot);
  }

  /** Avanza todos los animales hasta `hastaSlot` (exclusivo). Devuelve bloques nuevos/actualizados y estados. */
  function extender(estados, bloquesAbiertos, hastaSlot) {
    const cambiados = new Map();
    const nuevosEstados = estados.map((est, i) => {
      if (est.s + 1 >= hastaSlot) return est;
      const { lecturas, estado } = generarSlots(i, est.s + 1, hastaSlot, est);
      for (const l of lecturas) {
        const d = diaDeSlot(l.s), clave = i + ':' + d;
        let b = cambiados.get(clave) || bloquesAbiertos.find(x => x.animal === i && x.dia === d);
        if (!b) b = bloqueVacio(i, d);
        escribirEnBloque(b, l);
        cambiados.set(clave, b);
      }
      return estado;
    });
    const bloques = Array.from(cambiados.values()).map(resumirBloque);
    return { bloques, estados: nuevosEstados, ultimoSlot: hastaSlot - 1 };
  }

  return {
    VERSION, SEMILLA, META, FUENTES, ZONA_HORARIA, PASO_MIN, SLOT_MS, SLOTS_DIA, INICIO_MS, FIN_HISTORICO_MS, DIAS_HISTORICO, HOY_REFERENCIA, QR_DEMO,
    GEO, POTREROS, COLS, REBANO_TAMANO: REBANO.length,
    slotATs, tsASlot, fechaLocal, horaLocal, textoLocal, fechaDeDia, diaDeSlot, potreroDeDia, potreroDeSlot, fueraDePerimetro,
    idBovino, idCollar, crearPerfiles, crearDocumentoImportacion,
    generarSlots, generarHistorico, extender, resumirBloque, ESTADO_INICIAL,
    _interno: { u, gauss, L, dentroPoligono, PERIMETRO_M, latLngAM }
  };
});
