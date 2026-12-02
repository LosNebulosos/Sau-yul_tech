/**
 * Sau Yul-Tech — Núcleo de perfiles bovinos (Demo UNAN Pecuario)
 * Lógica pura sin DOM: validación del JSON de importación, conversión a la ficha
 * usada por la plataforma, alertas sanitarias/reproductivas y resolución QR/RFID.
 * Funciona en navegador (window.SauBovinos) y en Node (module.exports) para pruebas.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SauBovinos = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const FORMATO = 'sauyultech-bovinos';
  const VERSION = 1;
  const ID_REGEX = /^SYT-BOV-\d{3}$/;
  const RFID_REGEX = /^\d{15}$/; // ISO 11784/11785 FDX-B (15 dígitos)
  const FECHA_REGEX = /^\d{4}-\d{2}-\d{2}$/;
  const QR_PREFIJO_HASH = '#bovino/';

  // Parámetros de referencia. Deben ser validados por el médico veterinario del proyecto.
  const UMBRALES = {
    fiebreC: 39.5,              // igual que el módulo IoT existente
    hipotermiaC: 37.0,          // igual que el módulo IoT existente
    gestacionDias: 283,         // duración media de la gestación bovina
    cicloEstralDias: 21,        // duración media del ciclo estral
    avisoCeloDias: 2,           // avisar celo esperado con N días de anticipación
    diagnosticoGestacionDias: 35, // días post-servicio para diagnóstico de preñez
    avisoPartoDias: 30,         // avisar parto probable con N días de anticipación
    avisoDosisDias: 7,          // avisar vacuna/desparasitación próxima
    diasAbiertosMax: 90,        // días posparto sin nuevo servicio
    condicionCorporalMin: 2     // escala 1–5
  };

  const ENUMS = {
    sexo: ['H', 'M'],
    proposito: ['leche', 'carne', 'doble', 'reproductor', 'otro'],
    estadoReproductivo: ['vacia', 'servida', 'gestante', 'lactando', 'seca', 'no_aplica'],
    tipoServicio: ['monta', 'IA'],
    resultadoDiagnostico: ['positivo', 'negativo']
  };

  // ---------------------------------------------------------------- fechas
  function parseFecha(s) {
    if (typeof s !== 'string' || !FECHA_REGEX.test(s)) return null;
    const [y, m, d] = s.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
    return dt;
  }
  function hoyUTC(ref) {
    if (typeof ref === 'string') return parseFecha(ref);
    // "Hoy" según el calendario LOCAL del dispositivo (Nicaragua UTC-6), expresado como fecha UTC
    const d = ref instanceof Date ? ref : new Date();
    return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  }
  function diasEntre(a, b) { return Math.round((b - a) / 86400000); }
  function sumarDias(d, n) { return new Date(d.getTime() + n * 86400000); }
  function fmt(d) { return d.toISOString().slice(0, 10); }

  // ---------------------------------------------------------------- validación
  function validar(data, opciones) {
    const opts = Object.assign({ cantidadEsperada: 15 }, opciones || {});
    const errores = [];
    const avisos = [];
    const err = (ruta, msg) => errores.push(`${ruta}: ${msg}`);
    const avi = (ruta, msg) => avisos.push(`${ruta}: ${msg}`);

    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { ok: false, errores: ['raíz: debe ser un objeto JSON'], avisos };
    }
    if (data.formato !== FORMATO) err('formato', `debe ser "${FORMATO}"`);
    if (data.version !== VERSION) err('version', `debe ser ${VERSION}`);
    if (!Array.isArray(data.bovinos)) {
      err('bovinos', 'debe ser una lista');
      return { ok: false, errores, avisos };
    }
    if (data.bovinos.length === 0) err('bovinos', 'la lista está vacía');
    if (data.bovinos.length > 200) err('bovinos', 'máximo 200 perfiles por archivo');
    if (opts.cantidadEsperada && data.bovinos.length !== opts.cantidadEsperada) {
      avi('bovinos', `se esperaban ${opts.cantidadEsperada} perfiles y llegaron ${data.bovinos.length}`);
    }
    if (data.finca) {
      const f = data.finca;
      if (f.lat !== undefined && (typeof f.lat !== 'number' || f.lat < -90 || f.lat > 90)) err('finca.lat', 'latitud inválida');
      if (f.lng !== undefined && (typeof f.lng !== 'number' || f.lng < -180 || f.lng > 180)) err('finca.lng', 'longitud inválida');
    }

    // La plataforma inserta estos textos como HTML: se rechazan los caracteres < y >
    (function revisarTextos(v, ruta) {
      if (typeof v === 'string') { if (/[<>]/.test(v)) err(ruta, 'no se permiten los caracteres < o >'); }
      else if (Array.isArray(v)) v.forEach((x, k) => revisarTextos(x, `${ruta}[${k}]`));
      else if (v && typeof v === 'object') Object.keys(v).forEach(k => revisarTextos(v[k], `${ruta}.${k}`));
    })(data.bovinos, 'bovinos');

    const hoy = hoyUTC(opts.hoy);
    const vistos ={ id: new Set(), rfid: new Set(), arete: new Set(), collarId: new Set() };
    const unico = (campo, valor, ruta) => {
      if (valor === undefined || valor === null || valor === '') return;
      const k = String(valor).toLowerCase();
      if (vistos[campo].has(k)) err(ruta, `"${valor}" está repetido`);
      vistos[campo].add(k);
    };
    const fecha = (valor, ruta, { requerida = false, noFutura = true } = {}) => {
      if (valor === undefined || valor === null || valor === '') {
        if (requerida) err(ruta, 'es obligatoria (AAAA-MM-DD)');
        return null;
      }
      const d = parseFecha(valor);
      if (!d) { err(ruta, `fecha inválida "${valor}" (use AAAA-MM-DD)`); return null; }
      if (noFutura && d > hoy) err(ruta, `no puede ser futura (${valor})`);
      return d;
    };
    const texto = (valor, ruta, requerido) => {
      if (valor === undefined || valor === null || valor === '') {
        if (requerido) err(ruta, 'es obligatorio');
        return;
      }
      if (typeof valor !== 'string') err(ruta, 'debe ser texto');
    };

    data.bovinos.forEach((b, i) => {
      const r = `bovinos[${i}]`;
      if (!b || typeof b !== 'object') { err(r, 'debe ser un objeto'); return; }
      const rid = b.id ? `${r} (${b.id})` : r;

      if (typeof b.id !== 'string' || !ID_REGEX.test(b.id)) err(`${rid}.id`, 'obligatorio con formato SYT-BOV-001');
      unico('id', b.id, `${rid}.id`);
      texto(b.nombre, `${rid}.nombre`, true);
      texto(b.raza, `${rid}.raza`, true);
      if (!ENUMS.sexo.includes(b.sexo)) err(`${rid}.sexo`, 'debe ser "H" (hembra) o "M" (macho)');
      if (b.proposito !== undefined && !ENUMS.proposito.includes(b.proposito)) err(`${rid}.proposito`, `valores: ${ENUMS.proposito.join(', ')}`);

      texto(b.arete, `${rid}.arete`, false);
      unico('arete', b.arete, `${rid}.arete`);
      if (b.rfid !== undefined && b.rfid !== null && b.rfid !== '') {
        if (typeof b.rfid !== 'string' || !RFID_REGEX.test(b.rfid)) err(`${rid}.rfid`, 'debe ser texto de 15 dígitos (ISO 11784/11785)');
        unico('rfid', b.rfid, `${rid}.rfid`);
      }
      texto(b.collarId, `${rid}.collarId`, false);
      unico('collarId', b.collarId, `${rid}.collarId`);

      fecha(b.fechaNacimiento, `${rid}.fechaNacimiento`);
      if (b.pesoKg !== undefined && (typeof b.pesoKg !== 'number' || b.pesoKg < 20 || b.pesoKg > 1500)) err(`${rid}.pesoKg`, 'número entre 20 y 1500');
      const tieneLat = b.lat !== undefined, tieneLng = b.lng !== undefined;
      if (tieneLat !== tieneLng) err(`${rid}.lat/lng`, 'deben venir ambos o ninguno');
      if (tieneLat && (typeof b.lat !== 'number' || b.lat < -90 || b.lat > 90)) err(`${rid}.lat`, 'latitud inválida');
      if (tieneLng && (typeof b.lng !== 'number' || b.lng < -180 || b.lng > 180)) err(`${rid}.lng`, 'longitud inválida');
      if (b.foto !== undefined && (typeof b.foto !== 'string' || !/^(https?:\/\/|img\/|data\/)/.test(b.foto))) err(`${rid}.foto`, 'URL http(s) o ruta relativa img/… o data/…');

      const sv = b.signosVitalesBase;
      if (sv !== undefined) {
        if (sv.temperaturaC !== undefined && (typeof sv.temperaturaC !== 'number' || sv.temperaturaC < 30 || sv.temperaturaC > 45)) err(`${rid}.signosVitalesBase.temperaturaC`, 'número entre 30 y 45');
        if (sv.frecuenciaCardiaca !== undefined && (typeof sv.frecuenciaCardiaca !== 'number' || sv.frecuenciaCardiaca < 20 || sv.frecuenciaCardiaca > 200)) err(`${rid}.signosVitalesBase.frecuenciaCardiaca`, 'número entre 20 y 200');
      }

      const s = b.sanidad || {};
      if (s.condicionCorporal !== undefined && (typeof s.condicionCorporal !== 'number' || s.condicionCorporal < 1 || s.condicionCorporal > 5)) err(`${rid}.sanidad.condicionCorporal`, 'número entre 1 y 5');
      ['vacunas', 'desparasitaciones', 'tratamientos'].forEach(lista => {
        if (s[lista] === undefined) return;
        if (!Array.isArray(s[lista])) { err(`${rid}.sanidad.${lista}`, 'debe ser una lista'); return; }
        s[lista].forEach((x, j) => {
          const rr = `${rid}.sanidad.${lista}[${j}]`;
          if (lista === 'tratamientos') {
            texto(x.diagnostico, `${rr}.diagnostico`, true);
            fecha(x.fechaInicio, `${rr}.fechaInicio`, { requerida: true });
            fecha(x.fechaFin, `${rr}.fechaFin`, { noFutura: false });
            fecha(x.retiroHasta, `${rr}.retiroHasta`, { noFutura: false });
          } else {
            texto(lista === 'vacunas' ? x.nombre : x.producto, `${rr}.${lista === 'vacunas' ? 'nombre' : 'producto'}`, true);
            fecha(x.fecha, `${rr}.fecha`, { requerida: true });
            fecha(x.proximaDosis, `${rr}.proximaDosis`, { noFutura: false });
          }
        });
      });

      const rep = b.reproduccion;
      if (rep !== undefined) {
        if (!ENUMS.estadoReproductivo.includes(rep.estado)) err(`${rid}.reproduccion.estado`, `valores: ${ENUMS.estadoReproductivo.join(', ')}`);
        if (b.sexo === 'M' && rep.estado && rep.estado !== 'no_aplica') avi(`${rid}.reproduccion.estado`, 'en machos se recomienda "no_aplica"');
        if (rep.tipoServicio !== undefined && !ENUMS.tipoServicio.includes(rep.tipoServicio)) err(`${rid}.reproduccion.tipoServicio`, 'debe ser "monta" o "IA"');
        fecha(rep.fechaUltimoCelo, `${rid}.reproduccion.fechaUltimoCelo`);
        fecha(rep.fechaUltimoServicio, `${rid}.reproduccion.fechaUltimoServicio`);
        fecha(rep.fechaUltimoParto, `${rid}.reproduccion.fechaUltimoParto`);
        if (rep.numeroPartos !== undefined && (!Number.isInteger(rep.numeroPartos) || rep.numeroPartos < 0)) err(`${rid}.reproduccion.numeroPartos`, 'entero ≥ 0');
        if (rep.diagnosticoGestacion !== undefined) {
          fecha(rep.diagnosticoGestacion.fecha, `${rid}.reproduccion.diagnosticoGestacion.fecha`, { requerida: true });
          if (!ENUMS.resultadoDiagnostico.includes(rep.diagnosticoGestacion.resultado)) err(`${rid}.reproduccion.diagnosticoGestacion.resultado`, 'debe ser "positivo" o "negativo"');
        }
        if (rep.estado === 'gestante' && !rep.fechaUltimoServicio) avi(`${rid}.reproduccion`, 'gestante sin fechaUltimoServicio: no se podrá calcular el parto probable');
      }
    });

    return { ok: errores.length === 0, errores, avisos };
  }

  // ---------------------------------------------------------------- alertas
  function alertasDe(perfil, opciones) {
    const opts = Object.assign({ hoy: undefined, temperaturaActual: undefined }, opciones || {});
    const U = UMBRALES;
    const hoy = hoyUTC(opts.hoy);
    const out = [];
    const add = (tipo, nivel, codigo, mensaje) => out.push({ bovinoId: perfil.id, nombre: perfil.nombre, tipo, nivel, codigo, mensaje });

    // Temperatura: lectura del collar si existe, si no la línea base del perfil
    let t = opts.temperaturaActual;
    if (typeof t !== 'number' || isNaN(t) || t < 0) {
      t = perfil.signosVitalesBase && typeof perfil.signosVitalesBase.temperaturaC === 'number' ? perfil.signosVitalesBase.temperaturaC : undefined;
    }
    if (typeof t === 'number') {
      if (t > U.fiebreC) add('sanitaria', 'alta', 'FIEBRE', `Temperatura ${t.toFixed(1)} °C (> ${U.fiebreC} °C): posible fiebre`);
      else if (t < U.hipotermiaC) add('sanitaria', 'alta', 'HIPOTERMIA', `Temperatura ${t.toFixed(1)} °C (< ${U.hipotermiaC} °C): posible hipotermia`);
    }

    const s = perfil.sanidad || {};
    const dosis = (lista, etiqueta, prefijo, campoNombre) => (s[lista] || []).forEach(x => {
      const p = parseFecha(x.proximaDosis);
      if (!p) return;
      const d = diasEntre(hoy, p);
      const nom = x[campoNombre] || etiqueta;
      if (d < 0) add('sanitaria', 'alta', `${prefijo}_VENCIDA`, `${etiqueta} vencida: ${nom} (debía aplicarse ${fmt(p)}, hace ${-d} d)`);
      else if (d <= U.avisoDosisDias) add('sanitaria', 'media', `${prefijo}_PROXIMA`, `${etiqueta} próxima: ${nom} el ${fmt(p)} (en ${d} d)`);
    });
    dosis('vacunas', 'Vacuna', 'VACUNA', 'nombre');
    dosis('desparasitaciones', 'Desparasitación', 'DESPARASITACION', 'producto');

    (s.tratamientos || []).forEach(x => {
      const ret = parseFecha(x.retiroHasta);
      if (ret && diasEntre(hoy, ret) >= 0) {
        add('sanitaria', 'media', 'PERIODO_RETIRO', `En periodo de retiro hasta ${fmt(ret)} (${x.medicamento || x.diagnostico}): no comercializar leche ni carne`);
      }
      const fin = parseFecha(x.fechaFin);
      const ini = parseFecha(x.fechaInicio);
      if (ini && diasEntre(ini, hoy) >= 0 && (!fin || diasEntre(hoy, fin) >= 0)) {
        add('sanitaria', 'info', 'TRATAMIENTO_ACTIVO', `Tratamiento activo: ${x.diagnostico}${x.medicamento ? ' · ' + x.medicamento : ''}`);
      }
    });

    if (typeof s.condicionCorporal === 'number' && s.condicionCorporal <= U.condicionCorporalMin) {
      add('sanitaria', 'media', 'CONDICION_BAJA', `Condición corporal ${s.condicionCorporal}/5 (≤ ${U.condicionCorporalMin}): revisar nutrición`);
    }

    // Reproductivas: solo hembras con datos
    const rep = perfil.reproduccion;
    if (perfil.sexo === 'H' && rep && rep.estado && rep.estado !== 'no_aplica') {
      const servicio = parseFecha(rep.fechaUltimoServicio);
      const celo = parseFecha(rep.fechaUltimoCelo);
      const parto = parseFecha(rep.fechaUltimoParto);
      const diag = rep.diagnosticoGestacion;
      const preñada = rep.estado === 'gestante' || (diag && diag.resultado === 'positivo');

      if (preñada && servicio) {
        const fpp = sumarDias(servicio, U.gestacionDias);
        const d = diasEntre(hoy, fpp);
        if (d < 0) add('reproductiva', 'alta', 'PARTO_VENCIDO', `Fecha probable de parto superada (${fmt(fpp)}, hace ${-d} d): revisar al animal`);
        else if (d <= U.avisoPartoDias) add('reproductiva', 'media', 'PARTO_PROXIMO', `Parto probable el ${fmt(fpp)} (en ${d} d): preparar área de maternidad`);
        else add('reproductiva', 'info', 'GESTACION', `Gestante · parto probable ${fmt(fpp)} (en ${d} d)`);
      } else if (rep.estado === 'servida' && servicio && !diag) {
        const d = diasEntre(servicio, hoy);
        if (d >= U.diagnosticoGestacionDias) add('reproductiva', 'media', 'DIAGNOSTICO_PENDIENTE', `Servida hace ${d} d sin diagnóstico de gestación (≥ ${U.diagnosticoGestacionDias} d)`);
        else {
          const prox = sumarDias(servicio, U.cicloEstralDias);
          const dc = diasEntre(hoy, prox);
          if (dc >= -1 && dc <= U.avisoCeloDias) add('reproductiva', 'info', 'REPETICION_CELO', `Vigilar repetición de celo alrededor del ${fmt(prox)} (21 d post-servicio)`);
        }
      }

      if (!preñada && ['vacia', 'lactando'].includes(rep.estado) && celo) {
        let prox = sumarDias(celo, U.cicloEstralDias);
        while (diasEntre(prox, hoy) > 1) prox = sumarDias(prox, U.cicloEstralDias);
        const dc = diasEntre(hoy, prox);
        if (dc >= -1 && dc <= U.avisoCeloDias) add('reproductiva', 'media', 'CELO_ESPERADO', `Celo esperado alrededor del ${fmt(prox)}: observar signos de celo`);
      }

      if (!preñada && parto && (!servicio || servicio < parto)) {
        const abiertos = diasEntre(parto, hoy);
        if (abiertos > U.diasAbiertosMax) add('reproductiva', 'media', 'DIAS_ABIERTOS', `${abiertos} días desde el último parto sin nuevo servicio (> ${U.diasAbiertosMax} d)`);
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- conversión a ficha de la plataforma
  function aFichaPlataforma(perfil, idx, centro) {
    const c = Array.isArray(centro) && centro.length === 2 ? centro : [12.8550, -85.9800];
    // Posición determinista alrededor del centro de la finca si el perfil no trae coordenadas
    const ang = (idx * 137.5) * Math.PI / 180;
    const rad = 0.0006 + (idx % 5) * 0.0003;
    const lat = typeof perfil.lat === 'number' ? perfil.lat : +(c[0] + Math.sin(ang) * rad).toFixed(6);
    const lng = typeof perfil.lng === 'number' ? perfil.lng : +(c[1] + Math.cos(ang) * rad).toFixed(6);
    const sv = perfil.signosVitalesBase || {};
    const t = typeof sv.temperaturaC === 'number' ? sv.temperaturaC : null;
    let status = 'NORMAL';
    if (t !== null && t > UMBRALES.fiebreC) status = 'FIEBRE';
    else if (t !== null && t < UMBRALES.hipotermiaC) status = 'HIPOTERMIA';
    return {
      id: perfil.id,
      name: perfil.nombre,
      collarId: perfil.collarId || 'Sin collar',
      breed: [perfil.raza, perfil.arete ? `Arete ${perfil.arete}` : null].filter(Boolean).join(' · '),
      temp: t !== null ? t.toFixed(1) : '--',
      hr: typeof sv.frecuenciaCardiaca === 'number' ? sv.frecuenciaCardiaca : undefined,
      battery: '--',
      status,
      zone: perfil.zona || 'Sin potrero',
      lat, lng,
      photo: perfil.foto || undefined,
      perfil
    };
  }

  // ---------------------------------------------------------------- QR / RFID
  function urlQR(id, baseUrl) {
    const base = String(baseUrl || '').replace(/\/+$/, '').replace(/#.*$/, '');
    return `${base}/${QR_PREFIJO_HASH}${encodeURIComponent(id)}`;
  }
  function extraerCodigo(entrada) {
    let s = String(entrada || '').trim();
    const i = s.indexOf(QR_PREFIJO_HASH);
    if (i >= 0) s = decodeURIComponent(s.slice(i + QR_PREFIJO_HASH.length));
    else if (s.startsWith('bovino/')) s = decodeURIComponent(s.slice(7));
    // Lectores RFID en modo teclado pueden añadir espacios o separadores
    if (/^[\d\s-]{15,20}$/.test(s)) s = s.replace(/[\s-]/g, '');
    return s.trim();
  }
  function buscar(perfiles, entrada) {
    const code = extraerCodigo(entrada).toLowerCase();
    if (!code) return null;
    return (perfiles || []).find(p => [p.id, p.rfid, p.arete, p.collarId]
      .some(v => v !== undefined && v !== null && String(v).toLowerCase() === code)) || null;
  }

  return { FORMATO, VERSION, UMBRALES, ENUMS, QR_PREFIJO_HASH, validar, alertasDe, aFichaPlataforma, urlQR, extraerCodigo, buscar, parseFecha };
});
