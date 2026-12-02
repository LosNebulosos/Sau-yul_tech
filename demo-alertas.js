/**
 * Sau Yul-Tech — Motor de alertas del entorno de demostración pecuario
 * Detecta episodios en la telemetría comparando cada lectura con el patrón del propio
 * animal (misma hora, 7 días previos). Las alertas orientan una REVISIÓN PRESENCIAL:
 * no emiten diagnósticos veterinarios.
 * Requiere SauDatosDemo (demo-datos.js). Sin DOM: navegador y Node.
 */
(function (root, factory) {
  const D = (typeof module === 'object' && module.exports) ? require('./demo-datos.js') : root.SauDatosDemo;
  const api = factory(D);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SauAlertasDemo = api;
})(typeof self !== 'undefined' ? self : this, function (D) {
  'use strict';
  const SD = D.SLOTS_DIA;
  const UMBRAL = {
    tempSobrePatron: 0.8,    // °C sobre el patrón a esa hora
    tempMinSlots: 8,         // 2 h
    actBajaRatio: 0.6, actBajaVentana: 24, actBajaMinSlots: 12,
    actAltaRatio: 1.7, actAltaVentana: 16, actAltaMinSlots: 8,
    nocturnoMetros: 250, nocturnoRatio: 3,
    sinSenalMinSlots: 4,     // 1 h
    bateriaBaja: 20, bateriaCritica: 10,
    perdidaPesoPct: 3
  };
  const REVISAR = 'Se recomienda revisión presencial. Esta alerta no es un diagnóstico veterinario.';
  const fmt = (n, d = 1) => Number(n).toFixed(d).replace('.', ',');
  const hora = ts => D.textoLocal(ts).slice(11);
  const fechaHora = ts => { const t = D.textoLocal(ts); return t.slice(8, 10) + '/' + t.slice(5, 7) + ' ' + t.slice(11); };

  /** Une los bloques diarios de un animal en una serie continua desde el slot 0. */
  function serieDeBloques(bloques, hastaSlot) {
    const n = hastaSlot + 1;
    const S = { n, temp: new Float32Array(n).fill(NaN), act: new Int16Array(n).fill(-1), desp: new Int32Array(n).fill(-1),
      lat: new Float64Array(n).fill(NaN), lng: new Float64Array(n).fill(NaN), bat: new Int16Array(n).fill(-1), rssi: new Int16Array(n), con: new Int8Array(n).fill(-1) };
    for (const b of bloques) {
      const o = b.dia * SD;
      for (let k = 0; k < b.n && o + k < n; k++) {
        S.con[o + k] = b.con[k];
        if (b.con[k] === 1) { S.temp[o + k] = b.temp[k]; S.act[o + k] = b.act[k]; S.desp[o + k] = b.desp[k]; S.lat[o + k] = b.lat[k]; S.lng[o + k] = b.lng[k]; S.bat[o + k] = b.bat[k]; S.rssi[o + k] = b.rssi[k]; }
      }
    }
    return S;
  }

  // Patrón: promedio de los 7 días previos a la misma hora (±15 min)
  function patron(arr, k, valido) {
    let s = 0, c = 0;
    for (let d = 1; d <= 7; d++) for (let j = -1; j <= 1; j++) {
      const q = k - d * SD + j;
      if (q >= 0 && valido(arr[q])) { s += arr[q]; c++; }
    }
    return c >= 6 ? s / c : NaN;
  }

  function episodios(cond, n, minSlots, toleranciaHueco) {
    const out = []; let ini = -1, ult = -1;
    for (let k = 0; k < n; k++) {
      const c = cond(k);
      if (c === true) { if (ini < 0) ini = k; ult = k; }
      else if (ini >= 0 && (c === false && k - ult > toleranciaHueco)) { if (ult - ini + 1 >= minSlots) out.push([ini, ult]); ini = -1; }
    }
    if (ini >= 0 && ult - ini + 1 >= minSlots) out.push([ini, ult]);
    return out;
  }

  function lactando(perfil) { return Array.isArray(perfil.produccionLeche) && perfil.produccionLeche.length > 0 && perfil.reproduccion && ['lactando', 'servida', 'vacia'].includes(perfil.reproduccion.estado); }
  const puedeCiclar = p => p.sexo === 'H' && p.reproduccion && !['gestante', 'seca', 'no_aplica'].includes(p.reproduccion.estado);

  /**
   * Analiza la serie de un animal. Devuelve { episodios: [...], activas: [...], estado }.
   * Cada episodio: { codigo, categoria, nivel, desde, hasta, activo, valor, mensaje, recomendacion, bovinoId, nombre }
   */
  function analizar(perfil, S, ultimoSlot) {
    const n = Math.min(S.n, ultimoSlot + 1);
    const ok = v => v === v && v > -1;   // no NaN y distinto de -1
    const okT = v => v === v;
    const eps = [];
    const add = (codigo, categoria, nivel, [i0, i1], valor, mensaje, recomendacion) => eps.push({
      bovinoId: perfil.id, nombre: perfil.nombre, codigo, categoria, nivel, desdeSlot: i0, hastaSlot: i1,
      desde: D.slotATs(i0), hasta: D.slotATs(i1), activo: i1 >= n - 2, valor, mensaje, recomendacion, fuente: 'motor-alertas-demo (datos sintéticos)'
    });

    // Patrones precalculados
    const pT = new Float32Array(n), pA = new Float32Array(n), pD = new Float32Array(n);
    for (let k = 0; k < n; k++) { pT[k] = patron(S.temp, k, okT); pA[k] = patron(S.act, k, ok); pD[k] = patron(S.desp, k, ok); }

    // 1. Temperatura superficial sobre su patrón
    episodios(k => S.con[k] !== 1 ? null : (pT[k] === pT[k] && S.temp[k] - pT[k] >= UMBRAL.tempSobrePatron), n, UMBRAL.tempMinSlots, 4).forEach(r => {
      let max = 0, kmax = r[0]; for (let k = r[0]; k <= r[1]; k++) if (S.temp[k] - pT[k] > max) { max = S.temp[k] - pT[k]; kmax = k; }
      add('TEMP_SUPERFICIAL_ELEVADA', 'sanitaria', 'alta', r, max,
        `Temperatura superficial de ${fmt(S.temp[kmax], 2)} °C, ${fmt(max)} °C por encima de su patrón habitual a esa hora.`,
        'Posible alteración del estado de salud. ' + REVISAR);
    });

    // 2/3. Actividad baja o alta frente a su patrón (ventanas móviles)
    const media = (arr, k, v) => { let s = 0, c = 0; for (let q = Math.max(0, k - v + 1); q <= k; q++) if (arr[q] === arr[q] && arr[q] > -1) { s += arr[q]; c++; } return c >= v * 0.6 ? s / c : NaN; };
    const ratio = new Float32Array(n).fill(NaN), ratioC = new Float32Array(n).fill(NaN), actC = new Float32Array(n).fill(NaN);
    for (let k = 0; k < n; k++) {
      const a = media(S.act, k, UMBRAL.actBajaVentana), b = media(pA, k, UMBRAL.actBajaVentana);
      if (a === a && b === b && b >= 15) ratio[k] = a / b;
      const c = media(S.act, k, UMBRAL.actAltaVentana), e = media(pA, k, UMBRAL.actAltaVentana);
      if (c === c && e === e && e >= 5) { ratioC[k] = c / e; actC[k] = c; }
    }
    episodios(k => ratio[k] !== ratio[k] ? null : ratio[k] < UMBRAL.actBajaRatio, n, UMBRAL.actBajaMinSlots, 4).forEach(r => {
      let min = 9; for (let k = r[0]; k <= r[1]; k++) if (ratio[k] < min) min = ratio[k];
      add('ACTIVIDAD_BAJA', 'sanitaria', 'media', r, min, `Actividad ${Math.round((1 - min) * 100)} % inferior a su patrón de los últimos 7 días.`,
        'Observar apetito, rumia y postura. ' + REVISAR);
    });
    // 4. Movimiento nocturno inusual (22:00–04:30)
    const desp2h = new Float32Array(n), patron2h = new Float32Array(n);
    for (let k = 0; k < n; k++) { let s = 0, p = 0; for (let q = Math.max(0, k - 7); q <= k; q++) { if (S.desp[q] > -1) s += S.desp[q]; if (pD[q] === pD[q]) p += pD[q]; } desp2h[k] = s; patron2h[k] = p; }
    const nocturnos = episodios(k => { const h = D.horaLocal(D.slotATs(k)); if (!(h >= 22 || h < 4.5)) return false; return desp2h[k] > UMBRAL.nocturnoMetros && desp2h[k] > UMBRAL.nocturnoRatio * Math.max(patron2h[k], 30); }, n, 2, 1);
    nocturnos.forEach(r => {
      let max = 0; for (let k = r[0]; k <= r[1]; k++) max = Math.max(max, desp2h[k]);
      add('MOVIMIENTO_NOCTURNO', 'seguridad', 'media', r, max, `Desplazamiento nocturno de ${Math.round(max)} m en 2 h, muy superior a lo habitual.`,
        'Revisar el potrero y el estado del animal: posible perturbación (perros, personas, cerca dañada).');
    });
    const solapa = (r, lista) => lista.some(q => q[0] <= r[1] + 8 && q[1] >= r[0] - 8);

    // Actividad elevada: posible celo solo si puede ciclar y no coincide con fuga ni perturbación nocturna
    episodios(k => ratioC[k] !== ratioC[k] ? null : (ratioC[k] > UMBRAL.actAltaRatio && actC[k] >= 25), n, UMBRAL.actAltaMinSlots, 8).forEach(r => {
      let max = 0; for (let k = r[0]; k <= r[1]; k++) if (ratioC[k] > max) max = ratioC[k];
      const fuera = (() => { for (let k = r[0]; k <= r[1]; k++) if (S.lat[k] === S.lat[k] && D.fueraDePerimetro(S.lat[k], S.lng[k])) return true; return false; })();
      if (puedeCiclar(perfil) && !fuera && !solapa(r, nocturnos)) add('POSIBLE_CELO', 'reproductiva', 'media', r, max, `Actividad ${Math.round((max - 1) * 100)} % superior a su patrón, compatible con un posible celo.`,
        'Confirmar los signos de celo por observación directa antes de cualquier servicio.');
      else add('ACTIVIDAD_ELEVADA', 'sanitaria', 'media', r, max, `Actividad ${Math.round((max - 1) * 100)} % superior a su patrón habitual.`,
        'Verificar la causa (manejo, molestias, perros u otros animales). ' + REVISAR);
    });

    // 5. Fuera del perímetro / fuera de la zona de pastoreo
    const pos = k => S.con[k] === 1 && S.lat[k] === S.lat[k];
    episodios(k => !pos(k) ? null : D.fueraDePerimetro(S.lat[k], S.lng[k]), n, 1, 2).forEach(r => {
      let kmax = r[0], dmax = 0;
      for (let k = r[0]; k <= r[1]; k++) if (pos(k)) { const dd = distanciaPerimetro(S.lat[k], S.lng[k]); if (dd > dmax) { dmax = dd; kmax = k; } }
      add('FUERA_PERIMETRO', 'seguridad', 'alta', r, dmax, `Ubicación fuera del perímetro autorizado, hasta ${Math.round(dmax)} m de la cerca (${fechaHora(D.slotATs(kmax))}).`,
        'Verificar presencialmente la ubicación del animal y el estado de la cerca.');
    });
    const ordeno = h => (h >= 4.6 && h < 6.2) || (h >= 14.6 && h < 16);
    const lact = lactando(perfil);
    episodios(k => {
      if (!pos(k)) return null;
      if (D.fueraDePerimetro(S.lat[k], S.lng[k])) return false; // ya cubierto por FUERA_PERIMETRO
      const h = D.horaLocal(D.slotATs(k)); if (lact && ordeno(h)) return false;
      const p = D.potreroDeSlot(k); const [x, y] = D._interno.latLngAM(S.lat[k], S.lng[k]);
      return x < p.x0 - 15 || x > p.x1 + 15 || y < p.y0 - 15 || y > p.y1 + 15;
    }, n, 2, 1).forEach(r => add('FUERA_ZONA_PASTOREO', 'seguridad', 'media', r, 0, `Fuera del potrero asignado (${D.potreroDeSlot(r[0]).nombre}).`,
      'Comprobar puertas y cercas internas del potrero.'));

    // 6. Pérdida de señal y recuperación
    episodios(k => S.con[k] === 0, n, UMBRAL.sinSenalMinSlots, 0).forEach(r => {
      let u = r[0] - 1; while (u >= 0 && !pos(u)) u--;
      const ultima = u >= 0 ? `${fmt(S.lat[u], 5)}, ${fmt(S.lng[u], 5)} (${fechaHora(D.slotATs(u))})` : 'sin datos';
      const horas = (r[1] - r[0] + 1) / 4;
      const e = add('SIN_SENAL', 'dispositivo', r[1] >= n - 2 ? 'alta' : 'info', r, horas,
        r[1] >= n - 2 ? `Sin señal del collar desde las ${hora(D.slotATs(r[0]))}. Última ubicación conocida: ${ultima}.`
                       : `Pérdida de señal de ${fmt(horas, 2)} h. Señal recuperada a las ${hora(D.slotATs(r[1] + 1))}. Última ubicación conocida antes del corte: ${ultima}.`,
        r[1] >= n - 2 ? 'Buscar al animal en la última ubicación conocida y revisar el collar.' : 'Sin acción urgente; confirmar el estado del collar en la próxima revisión.');
      return e;
    });

    // 7. Batería
    episodios(k => S.con[k] !== 1 ? null : S.bat[k] < UMBRAL.bateriaBaja, n, 2, 8).forEach(r => {
      let min = 100; for (let k = r[0]; k <= r[1]; k++) if (S.bat[k] > -1) min = Math.min(min, S.bat[k]);
      add('BATERIA_BAJA', 'dispositivo', min < UMBRAL.bateriaCritica ? 'alta' : 'media', r, min, `Batería del collar en ${min} %.`,
        'Limpiar o revisar el panel solar y recargar el collar.');
    });

    // 8. Recuperación tras una incidencia térmica (no hay episodio activo y terminó hace < 14 días)
    const tempEps = eps.filter(e => e.codigo === 'TEMP_SUPERFICIAL_ELEVADA');
    const ultT = tempEps[tempEps.length - 1];
    if (ultT && !ultT.activo && (n - 1 - ultT.hastaSlot) < 14 * SD && !eps.some(e => e.codigo === 'ACTIVIDAD_BAJA' && e.activo)) {
      add('RECUPERACION', 'sanitaria', 'info', [ultT.hastaSlot + 1, n - 1], 0,
        `Temperatura y actividad dentro de su patrón desde el ${fechaHora(ultT.hasta)}.`, 'Mantener seguimiento hasta el alta del veterinario.');
    }

    // 9. Pérdida de peso entre pesajes (registro manual)
    const ps = (perfil.pesajes || []).slice().sort((a, b) => a.fecha < b.fecha ? -1 : 1);
    if (ps.length >= 2) {
      const a = ps[ps.length - 2], b = ps[ps.length - 1];
      const pct = (a.pesoKg - b.pesoKg) / a.pesoKg * 100;
      if (pct >= UMBRAL.perdidaPesoPct) {
        const s = Math.min(n - 1, D.tsASlot(Date.parse(b.fecha + 'T12:00:00Z')));
        add('PERDIDA_PESO', 'sanitaria', 'media', [s, n - 1], pct, `Pérdida de ${a.pesoKg - b.pesoKg} kg (${fmt(pct)} %) entre el pesaje del ${a.fecha} y el del ${b.fecha}.`,
          'Revisar alimentación, parásitos y estado general. ' + REVISAR);
      }
    }

    const activas = eps.filter(e => e.activo || (e.codigo === 'SIN_SENAL' && (n - 1 - e.hastaSlot) <= SD) || (e.codigo === 'FUERA_PERIMETRO' && (n - 1 - e.hastaSlot) <= SD));
    activas.forEach(e => { if (!e.activo && e.codigo === 'FUERA_PERIMETRO') { e.nivel = 'info'; e.mensaje = 'Salió del perímetro y regresó. ' + e.mensaje; e.recomendacion = 'Revisar la cerca por donde salió.'; } });
    const nivel = activas.some(e => e.nivel === 'alta') ? 'atencion' : activas.some(e => e.nivel === 'media') ? 'observacion' : 'normal';
    return { episodios: eps.sort((a, b) => b.desde - a.desde), activas, estado: nivel };
  }

  function distanciaPerimetro(lat, lng) {
    const [x, y] = D._interno.latLngAM(lat, lng), P = D._interno.PERIMETRO_M;
    let min = Infinity;
    for (let i = 0; i < P.length; i++) {
      const [x1, y1] = P[i], [x2, y2] = P[(i + 1) % P.length];
      const dx = x2 - x1, dy = y2 - y1, t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
      min = Math.min(min, Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy)));
    }
    return min;
  }

  return { UMBRAL, serieDeBloques, analizar, distanciaPerimetro };
});
