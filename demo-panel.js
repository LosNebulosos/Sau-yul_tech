/**
 * Sau Yul-Tech — Panel pecuario del entorno de demostración (Finca El Porvenir)
 * Vista #app-panel-pecuario: resumen, inventario, mapa, collares, sanidad, reproducción,
 * trazabilidad QR/RFID, reportes e historial individual. Filtros 24 h / 7 d / 30 d / 60 d.
 * Las lecturas son SINTÉTICAS (demo-datos.js); el panel no las atribuye a sensores conectados.
 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || !window.demoMotor || !window.SauDatosDemo) return;
  const D = window.SauDatosDemo, M = window.demoMotor, B = window.SauBovinos;
  const VISTA = 'app-panel-pecuario';
  const FILTROS = { '24h': { slots: 96, paso: 1, nombre: '24 h' }, '7d': { slots: 672, paso: 4, nombre: '7 días' }, '30d': { slots: 2880, paso: 16, nombre: '30 días' }, '60d': { slots: 5760, paso: 24, nombre: '60 días' } };
  const PESTANAS = [['resumen', 'Resumen'], ['inventario', 'Inventario'], ['mapa', 'Mapa'], ['collares', 'Collares'], ['sanidad', 'Sanidad'], ['reproduccion', 'Reproducción'], ['trazabilidad', 'Trazabilidad QR/RFID'], ['reportes', 'Reportes']];
  const COLOR = { verde: '#1FA971', dorado: '#C89844', cafe: '#907151', ceramica: '#CEBDA3', rojo: '#E25C4B', ambar: '#E0A23A', azul: '#6FA8DC' };
  const NIVEL = { alta: 0, media: 1, info: 2 };
  const ETQ_NIVEL = { alta: 'Atención', media: 'Observación', info: 'Información' };
  const ETQ_ESTADO = { atencion: 'Atención', observacion: 'En observación', normal: 'Normal' };
  const CAT = { sanitaria: 'Sanidad', reproductiva: 'Reproducción', seguridad: 'Ubicación y seguridad', dispositivo: 'Collar' };

  const esc = s => String(s === undefined || s === null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const num = (v, d = 1) => (v === null || v === undefined || v !== v) ? '—' : Number(v).toFixed(d).replace('.', ',');
  const fh = ts => { const t = D.textoLocal(ts); return t.slice(8, 10) + '/' + t.slice(5, 7) + ' ' + t.slice(11); };
  const fecha = f => f ? f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4) : '—';
  const hoyLocal = () => D.fechaLocal(Date.now());
  const edad = f => { const m = Math.floor((Date.parse(hoyLocal()) - Date.parse(f)) / (30.44 * 86400000)); return m < 24 ? m + ' meses' : Math.floor(m / 12) + ' años'; };
  const chipFuente = t => `<span class="dp-fuente dp-fuente-${t}">${{ sensor: 'Sensor (simulado)', estimado: 'Estimado', manual: 'Registro manual' }[t]}</span>`;

  const panel = {
    filtro: localStorage.getItem('demo_panel_filtro') || '7d',
    pestana: 'resumen',
    sel: null,
    mapa: null,

    // ------------------------------------------------------------------ montaje
    // Identificación discreta y única en el encabezado general (público y privado)
    etiquetaEntorno() {
      const html = '<span class="demo-entorno-badge" title="Datos sintéticos generados para demostración. No provienen de sensores ni de animales reales."><i class="fa-solid fa-flask"></i> Entorno de demostración</span>';
      [document.querySelector('#publicNavbar .app-brand-logo'), document.querySelector('.marketplace-header-left')].forEach(el => {
        if (el && !el.parentNode.querySelector('.demo-entorno-badge')) el.insertAdjacentHTML('afterend', html);
      });
    },

    montar() {
      this.etiquetaEntorno();
      if (document.getElementById('view-' + VISTA)) return;
      const ref = document.getElementById('view-app-ganadero');
      if (!ref) return;
      const sec = document.createElement('section');
      sec.id = 'view-' + VISTA; sec.className = 'app-view dp-vista';
      sec.innerHTML = '<div class="dp-cargando"><i class="fa-solid fa-spinner fa-spin"></i> Preparando el entorno de demostración…</div>';
      ref.parentNode.insertBefore(sec, ref);
      // Botón en el menú lateral (primero de la sección Ganadería) y en la barra móvil
      const sideGan = document.getElementById('sidebarSectionGanadero');
      if (sideGan && !document.getElementById('sideBtn-panel-pecuario')) {
        const b = document.createElement('button');
        b.type = 'button'; b.id = 'sideBtn-panel-pecuario'; b.className = 'sidebar-nav-btn';
        b.innerHTML = '<i class="fa-solid fa-chart-line" style="color:var(--dorado);"></i> <span class="sidebar-text">Panel Pecuario</span>';
        b.onclick = () => appRouter.navigate(VISTA);
        const titulo = sideGan.querySelector('.sidebar-menu-title');
        titulo ? titulo.insertAdjacentElement('afterend', b) : sideGan.prepend(b);
      }
      const dock = document.getElementById('mobileBottomDock');
      if (dock && !dock.querySelector(`[data-view="${VISTA}"]`)) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'mobile-dock-item'; b.dataset.view = VISTA;
        b.innerHTML = '<i class="fa-solid fa-chart-line"></i><span>Panel</span>';
        b.onclick = () => appRouter.navigate(VISTA);
        dock.prepend(b);
      }
      M.on(tipo => { if (tipo !== 'estado-motor') this.sincronizarHato(); if (this.visible()) this.render(); });
      setInterval(() => { if (this.visible()) this.actualizarReloj(); }, 1000);
    },
    visible() { return state.activeView === VISTA; },

    async mostrar() {
      this.montar();
      await M.iniciar();
      this.sincronizarHato();
      this.render();
    },

    // Pone el rebaño sintético en el hato de la plataforma (mapa y tabla de "Mi Finca") y en la ficha QR
    sincronizarHato() {
      if (!M.listo || typeof state === 'undefined') return;
      state.cowsList = M.perfiles.map((p, i) => {
        const a = M.analisis[i], u = a.ultima;
        const c = B ? B.aFichaPlataforma(p, i, [D.GEO.origen.lat, D.GEO.origen.lng]) : { id: p.id, name: p.nombre, collarId: p.collarId };
        return Object.assign(c, {
          temp: u ? num(u.temp, 1) : '--', battery: u ? u.bat : '--', lat: u ? u.lat : c.lat, lng: u ? u.lng : c.lng,
          zone: D.potreroDeSlot(M.meta.ultimoSlot).nombre, status: a.estado === 'normal' ? 'NORMAL' : 'ALERTA', sintetico: true, perfil: p,
          lastSync: u ? fh(u.ts) : '—'
        });
      });
      if (typeof cowsController !== 'undefined') { try { cowsController.saveCowsToStorage(); cowsController.renderTable(); cowsController.updateStats(); if (cowsController.mapInstance) cowsController.renderCowsOnMap(); } catch (e) {} }
      if (window.demoUnan && demoUnan.instalarLocal && (!demoUnan.datos || !demoUnan.datos.meta || demoUnan.datos.meta.origen !== 'sintetico')) {
        demoUnan.instalarLocal(D.crearDocumentoImportacion(location.origin), 'entorno de demostración');
      }
      // Si la ficha QR se abrió antes de terminar el arranque, mostrarla con la lectura sintética
      const abierta = document.querySelector('#demoUnanFicha.open code');
      if (abierta && window.demoUnan) demoUnan.abrirFicha(abierta.textContent.trim());
    },

    // ------------------------------------------------------------------ datos derivados
    rango() {
      const f = FILTROS[this.filtro];
      const hasta = M.meta.ultimoSlot, desde = Math.max(0, hasta - f.slots + 1);
      return { desde, hasta, paso: f.paso };
    },
    agregar(S, campo, r) {
      const out = [];
      for (let s = r.desde - (r.desde % r.paso); s <= r.hasta; s += r.paso) {
        let suma = 0, c = 0;
        for (let k = Math.max(s, r.desde); k < Math.min(s + r.paso, r.hasta + 1); k++) {
          const v = S[campo][k];
          if (S.con[k] === 1 && v === v && v > -1) { suma += v; c++; }
        }
        out.push([D.slotATs(s), c ? suma / c : null]);
      }
      return out;
    },
    alertasPerfil(i) {
      if (!B) return [];
      const p = M.perfiles[i];
      return B.alertasDe(p, { hoy: hoyLocal() }).map(a => ({
        bovinoId: p.id, nombre: p.nombre, codigo: a.codigo, categoria: a.tipo, nivel: a.nivel, desde: null,
        mensaje: a.mensaje, recomendacion: a.tipo === 'sanitaria' ? 'Se recomienda revisión presencial. Esta alerta no es un diagnóstico veterinario.' : 'Verificar en la revisión reproductiva presencial.',
        fuente: 'registro-manual + reglas del perfil'
      }));
    },
    todasActivas() {
      return M.perfiles.flatMap((p, i) => M.analisis[i].activas.concat(this.alertasPerfil(i).filter(a => a.codigo !== 'GESTACION')))
        .sort((a, b) => NIVEL[a.nivel] - NIVEL[b.nivel]);
    },
    estadoAnimal(i) {
      const al = M.analisis[i].activas.concat(this.alertasPerfil(i));
      return al.some(a => a.nivel === 'alta') ? 'atencion' : al.some(a => a.nivel === 'media') ? 'observacion' : 'normal';
    },
    episodiosEnRango(i, r) {
      return M.analisis[i].episodios.filter(e => e.hastaSlot >= r.desde && e.desdeSlot <= r.hasta && e.codigo !== 'RECUPERACION');
    },

    // ------------------------------------------------------------------ gráficas SVG (sin librerías, funcionan sin conexión)
    grafica(series, op = {}) {
      const W = 640, H = op.alto || 170, ml = 40, mr = 10, mt = 10, mb = 24;
      const todos = series.flatMap(s => s.puntos.filter(p => p[1] !== null));
      if (!todos.length) return '<p class="dp-vacio">Sin lecturas en este periodo.</p>';
      const t0 = Math.min(...series.map(s => s.puntos[0][0])), t1 = Math.max(...series.map(s => s.puntos[s.puntos.length - 1][0]));
      let ymin = op.min !== undefined ? op.min : Math.min(...todos.map(p => p[1])), ymax = op.max !== undefined ? op.max : Math.max(...todos.map(p => p[1]));
      if (ymax - ymin < 1e-6) { ymax += 1; ymin -= 1; }
      const pad = (ymax - ymin) * 0.08; if (op.min === undefined) ymin -= pad; if (op.max === undefined) ymax += pad;
      const X = t => ml + (W - ml - mr) * (t1 === t0 ? 0.5 : (t - t0) / (t1 - t0)), Y = v => mt + (H - mt - mb) * (1 - (v - ymin) / (ymax - ymin));
      let g = '';
      for (let i = 0; i <= 4; i++) {
        const v = ymin + (ymax - ymin) * i / 4, y = Y(v);
        g += `<line x1="${ml}" x2="${W - mr}" y1="${y}" y2="${y}" class="dp-rejilla"/><text x="${ml - 6}" y="${y + 3}" class="dp-eje" text-anchor="end">${num(v, op.decimales !== undefined ? op.decimales : 1)}</text>`;
      }
      const marcas = 5;
      for (let i = 0; i <= marcas; i++) {
        const t = t0 + (t1 - t0) * i / marcas, txt = D.textoLocal(t);
        const etq = this.filtro === '24h' ? txt.slice(11) : txt.slice(8, 10) + '/' + txt.slice(5, 7);
        g += `<text x="${X(t)}" y="${H - 6}" class="dp-eje" text-anchor="middle">${etq}</text>`;
      }
      series.forEach(s => {
        if (s.barras) {
          const ancho = Math.max(1, (W - ml - mr) / s.puntos.length - 1);
          s.puntos.forEach(([t, v]) => { if (v !== null) g += `<rect x="${X(t) - ancho / 2}" y="${Y(v)}" width="${ancho}" height="${Math.max(0, Y(ymin) - Y(v))}" fill="${s.color}" opacity="0.85"/>`; });
          return;
        }
        let d = '', abierto = false;
        s.puntos.forEach(([t, v]) => { if (v === null) { abierto = false; return; } d += (abierto ? 'L' : 'M') + X(t).toFixed(1) + ' ' + Y(v).toFixed(1); abierto = true; });
        g += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.grosor || 1.8}" ${s.punteado ? 'stroke-dasharray="4 4"' : ''} stroke-linejoin="round"/>`;
      });
      const leyenda = series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.nombre)}</span>`).join('');
      return `<div class="dp-grafica"><div class="dp-grafica-cab"><strong>${esc(op.titulo || '')}</strong>${op.fuente ? chipFuente(op.fuente) : ''}<span class="dp-unidad">${esc(op.unidad || '')}</span></div>
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(op.titulo || 'Gráfica')}">${g}</svg>
        ${series.length > 1 ? `<div class="dp-leyenda">${leyenda}</div>` : ''}</div>`;
    },

    // ------------------------------------------------------------------ render principal
    render() {
      const sec = document.getElementById('view-' + VISTA);
      if (!sec || !M.listo) return;
      if (!sec.querySelector('.dp-marco')) sec.innerHTML = this.marco();
      this.actualizarCabecera();
      const cont = sec.querySelector('#dpContenido');
      sec.querySelectorAll('.dp-pestana').forEach(b => b.classList.toggle('activa', b.dataset.p === this.pestana && this.sel === null));
      sec.querySelectorAll('.dp-filtro').forEach(b => b.classList.toggle('activa', b.dataset.f === this.filtro));
      const t0 = performance.now();
      if (this.pestana !== 'mapa' && this.mapa) { this.mapa.remove(); this.mapa = null; }
      cont.innerHTML = this.sel !== null ? this.vistaFicha(this.sel) : this['vista_' + this.pestana]();
      if (this.pestana === 'mapa' && this.sel === null) this.dibujarMapa();
      M.medidas.renderMs = Math.round(performance.now() - t0);
    },

    marco() {
      return `<div class="dp-marco">
        <div class="dp-cabecera">
          <div><h1>Finca El Porvenir</h1><small>Jinotega, Nicaragua · 15 bovinos · lecturas cada 15 min</small></div>
          <div class="dp-motor" id="dpMotor"></div>
        </div>
        <div class="dp-kpis" id="dpKpis"></div>
        <div class="dp-barra">
          <nav class="dp-pestanas">${PESTANAS.map(([id, t]) => `<button type="button" class="dp-pestana" data-p="${id}" onclick="demoPanel.ir('${id}')">${t}</button>`).join('')}</nav>
          <div class="dp-filtros" role="group" aria-label="Periodo">${Object.entries(FILTROS).map(([k, f]) => `<button type="button" class="dp-filtro" data-f="${k}" onclick="demoPanel.filtrar('${k}')">${f.nombre}</button>`).join('')}</div>
        </div>
        <div id="dpContenido"></div>
        <footer class="dp-pie">Origen de los datos: sintético · semilla ${esc(D.SEMILLA)} · generador v${D.VERSION} · zona horaria ${esc(D.ZONA_HORARIA)}. Ningún valor proviene de sensores físicos.</footer>
      </div>`;
    },

    actualizarCabecera() {
      const kp = document.getElementById('dpKpis'), mo = document.getElementById('dpMotor');
      if (!kp || !mo) return;
      const estados = M.perfiles.map((_, i) => this.estadoAnimal(i));
      const conSenal = M.analisis.filter(a => a.ultima && a.ultima.conectado).length;
      const bats = M.analisis.filter(a => a.ultima).map(a => a.ultima.bat);
      const alertas = this.todasActivas().filter(a => a.nivel !== 'info').length;
      kp.innerHTML = [
        ['Bovinos', 15, ''], ['Estado normal', estados.filter(e => e === 'normal').length, 'ok'],
        ['En observación', estados.filter(e => e === 'observacion').length, 'media'], ['Atención', estados.filter(e => e === 'atencion').length, 'alta'],
        ['Alertas activas', alertas, alertas ? 'media' : 'ok'], ['Collares con señal', `${conSenal}/15`, conSenal < 15 ? 'media' : 'ok'],
        ['Batería promedio', Math.round(bats.reduce((a, b) => a + b, 0) / Math.max(1, bats.length)) + ' %', '']
      ].map(([t, v, c]) => `<div class="dp-kpi ${c}"><span>${t}</span><strong>${v}</strong></div>`).join('');
      this.actualizarReloj();
    },

    actualizarReloj() {
      const mo = document.getElementById('dpMotor');
      if (!mo || !M.listo) return;
      const activo = M.meta.activo;
      const prox = M.proximaLecturaTs(), faltan = Math.max(0, Math.round((prox - Date.now()) / 1000));
      mo.innerHTML = `<div><span class="dp-punto ${activo ? 'on' : ''}"></span>${activo ? 'Generación sintética activa' : 'Generación en pausa'}</div>
        <small>Última lectura ${fh(D.slotATs(M.meta.ultimoSlot))}${activo ? ` · próxima ${fh(prox).slice(6)} (${Math.floor(faltan / 60)}:${String(faltan % 60).padStart(2, '0')})` : ''}</small>
        <button type="button" class="secondary-btn" onclick="demoPanel.alternarMotor()">${activo ? '<i class="fa-solid fa-pause"></i> Pausar' : '<i class="fa-solid fa-play"></i> Reanudar'}</button>`;
    },

    ir(p) { this.pestana = p; this.sel = null; this.render(); window.scrollTo({ top: 0 }); },
    filtrar(f) { this.filtro = f; localStorage.setItem('demo_panel_filtro', f); this.render(); },
    ficha(i) { this.sel = i; this.render(); window.scrollTo({ top: 0 }); },
    fichaPorId(id) { const i = M.perfiles.findIndex(p => p.id === id); if (i >= 0) { if (state.activeView !== VISTA) appRouter.navigate(VISTA); setTimeout(() => this.ficha(i), 50); } },
    async alternarMotor() { await M.alternar(!M.meta.activo); this.render(); },

    // ------------------------------------------------------------------ pestañas
    tarjetaAlerta(a, conAnimal = true) {
      const i = M.perfiles.findIndex(p => p.id === a.bovinoId);
      return `<button type="button" class="dp-alerta n-${a.nivel}" onclick="demoPanel.ficha(${i})">
        <span class="dp-alerta-nivel">${ETQ_NIVEL[a.nivel]} · ${CAT[a.categoria] || a.categoria}</span>
        <span class="dp-alerta-txt">${conAnimal ? `<strong>${esc(a.nombre)}</strong> <code>${esc(a.bovinoId)}</code><br>` : ''}${esc(a.mensaje)}<em>${esc(a.recomendacion || '')}</em>${a.desde ? `<small>Desde ${fh(a.desde)}</small>` : ''}</span></button>`;
    },

    vista_resumen() {
      const r = this.rango(), act = this.todasActivas();
      const prom = (campo) => {
        const series = M.analisis.map(a => this.agregar(a.serie, campo, r));
        return series[0].map((p, k) => { const vs = series.map(s => s[k][1]).filter(v => v !== null); return [p[0], vs.length ? vs.reduce((x, y) => x + y, 0) / vs.length : null]; });
      };
      const eventos = M.perfiles.flatMap((p, i) => this.episodiosEnRango(i, r)).sort((a, b) => b.desde - a.desde).slice(0, 12);
      return `<div class="dp-grid2">
        <div class="dp-caja"><h2>Alertas prioritarias</h2>${act.length ? act.slice(0, 10).map(a => this.tarjetaAlerta(a)).join('') : '<p class="dp-vacio">Sin alertas activas.</p>'}</div>
        <div class="dp-caja"><h2>Comportamiento del hato (${FILTROS[this.filtro].nombre})</h2>
          ${this.grafica([{ puntos: prom('temp'), color: COLOR.dorado, nombre: 'Temperatura superficial media' }], { titulo: 'Temperatura superficial media', unidad: '°C', fuente: 'sensor', decimales: 1 })}
          ${this.grafica([{ puntos: prom('act'), color: COLOR.verde, nombre: 'Actividad media', barras: this.filtro !== '60d' }], { titulo: 'Actividad media', unidad: 'índice 0–100', fuente: 'estimado', min: 0, decimales: 0 })}
        </div></div>
        <div class="dp-caja"><h2>Eventos detectados en el periodo</h2>${eventos.length ? `<table class="dp-tabla"><thead><tr><th>Inicio</th><th>Fin</th><th>Bovino</th><th>Evento</th><th>Detalle</th></tr></thead><tbody>${eventos.map(e => `<tr onclick="demoPanel.ficha(${M.perfiles.findIndex(p => p.id === e.bovinoId)})"><td>${fh(e.desde)}</td><td>${e.activo ? 'en curso' : fh(e.hasta)}</td><td>${esc(e.nombre)}</td><td><span class="dp-etq n-${e.nivel}">${esc(e.codigo.replace(/_/g, ' ').toLowerCase())}</span></td><td>${esc(e.mensaje)}</td></tr>`).join('')}</tbody></table>` : '<p class="dp-vacio">Sin eventos en este periodo.</p>'}</div>`;
    },

    vista_inventario() {
      return `<div class="dp-caja"><h2>Inventario bovino</h2><div class="dp-tabla-scroll"><table class="dp-tabla"><thead><tr>
        <th>ID</th><th>Nombre</th><th>Raza</th><th>Sexo</th><th>Edad</th><th>Peso</th><th>Reproducción</th><th>Collar</th><th>Temp. sup.</th><th>Batería</th><th>Última lectura</th><th>Estado</th></tr></thead><tbody>
        ${M.perfiles.map((p, i) => { const u = M.analisis[i].ultima, e = this.estadoAnimal(i); return `<tr onclick="demoPanel.ficha(${i})">
          <td><code>${p.id}</code></td><td><strong>${esc(p.nombre)}</strong></td><td>${esc(p.raza)}</td><td>${p.sexo === 'H' ? 'Hembra' : 'Macho'}</td><td>${edad(p.fechaNacimiento)}</td>
          <td>${p.pesoKg} kg</td><td>${esc((p.reproduccion || {}).estado || '—')}</td><td><code>${p.collarId}</code></td><td>${u ? num(u.temp, 1) + ' °C' : '—'}</td>
          <td>${u ? u.bat + ' %' : '—'}</td><td>${u ? fh(u.ts) : '—'}</td><td><span class="dp-etq e-${e}">${ETQ_ESTADO[e]}</span></td></tr>`; }).join('')}
        </tbody></table></div><p class="dp-nota">Peso: último pesaje (registro manual). Temperatura y batería: última lectura sintética.</p></div>`;
    },

    vista_mapa() {
      const opciones = M.perfiles.map((p, i) => `<option value="${i}" ${this.trayecto === i ? 'selected' : ''}>${esc(p.nombre)} (${p.id})</option>`).join('');
      return `<div class="dp-caja"><div class="dp-caja-cab"><h2>Mapa de ubicaciones</h2>
        <label>Recorrido: <select onchange="demoPanel.trayecto = this.value === '' ? null : +this.value; demoPanel.dibujarMapa();"><option value="">— ninguno —</option>${opciones}</select></label></div>
        <div id="dpMapa" class="dp-mapa"></div>
        <p class="dp-nota">Posiciones simuladas (el collar actual no tiene GPS). Línea dorada: perímetro autorizado. Zona verde: potrero asignado hoy. El recorrido usa el periodo seleccionado.</p></div>`;
    },
    dibujarMapa() {
      const el = document.getElementById('dpMapa');
      if (!el) return;
      if (typeof L === 'undefined') { el.innerHTML = '<p class="dp-vacio">El mapa necesita conexión la primera vez (Leaflet). El resto del panel funciona sin conexión.</p>'; return; }
      if (this.mapa) { this.mapa.remove(); this.mapa = null; }
      const mapa = this.mapa = L.map(el, { zoomControl: true }).setView([D.GEO.origen.lat, D.GEO.origen.lng], 16);
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Esri World Imagery' }).addTo(mapa);
      L.polygon(D.GEO.perimetro, { color: COLOR.dorado, weight: 3, fill: false, dashArray: '6 6' }).addTo(mapa).bindTooltip('Perímetro autorizado (ficticio)');
      const actual = D.potreroDeSlot(M.meta.ultimoSlot).id;
      D.GEO.potreros.forEach(p => L.polygon(p.poligono, { color: p.id === actual ? COLOR.verde : '#ffffff', weight: 1, fillOpacity: p.id === actual ? 0.18 : 0.04 }).addTo(mapa).bindTooltip(p.nombre));
      L.circleMarker(D.GEO.corral, { radius: 7, color: '#fff', fillColor: COLOR.cafe, fillOpacity: 1 }).addTo(mapa).bindTooltip('Corral, ordeño y gateway');
      const r = this.rango();
      if (this.trayecto !== null && this.trayecto !== undefined) {
        const S = M.analisis[this.trayecto].serie, pts = [];
        const paso = Math.max(1, Math.round((r.hasta - r.desde) / 600));
        for (let k = r.desde; k <= r.hasta; k += paso) if (S.con[k] === 1) pts.push([S.lat[k], S.lng[k]]);
        if (pts.length > 1) L.polyline(pts, { color: COLOR.ceramica, weight: 2, opacity: 0.8 }).addTo(mapa);
      }
      M.perfiles.forEach((p, i) => {
        const u = M.analisis[i].ultima; if (!u) return;
        const e = this.estadoAnimal(i);
        L.circleMarker([u.lat, u.lng], { radius: 8, color: '#fff', weight: 2, fillOpacity: 1, fillColor: e === 'atencion' ? COLOR.rojo : e === 'observacion' ? COLOR.ambar : COLOR.verde })
          .addTo(mapa).bindTooltip(`${p.nombre} · ${fh(u.ts)}${u.conectado ? '' : ' (última ubicación conocida)'}`).on('click', () => this.ficha(i));
      });
    },

    vista_collares() {
      const porAnimal = M.porAnimal();
      return `<div class="dp-caja"><h2>Estado de collares</h2><div class="dp-collares">${M.perfiles.map((p, i) => {
        const u = M.analisis[i].ultima, bl = porAnimal[i][porAnimal[i].length - 1];
        const k = bl ? bl.n - 1 : -1, solar = bl && bl.con[k] === 1 ? bl.solar[k] : null;
        const conectado = u && u.conectado;
        const r = this.rango(); let recibidas = 0; const S = M.analisis[i].serie; for (let q = r.desde; q <= r.hasta; q++) if (S.con[q] === 1) recibidas++;
        return `<button type="button" class="dp-collar ${conectado ? '' : 'sin'}" onclick="demoPanel.ficha(${i})">
          <div class="dp-collar-cab"><code>${p.collarId}</code><span class="dp-etq ${conectado ? 'e-normal' : 'e-atencion'}">${conectado ? 'Con señal' : 'Sin señal'}</span></div>
          <strong>${esc(p.nombre)}</strong>
          <div class="dp-bat"><div style="width:${u ? u.bat : 0}%;background:${u && u.bat < 20 ? COLOR.rojo : u && u.bat < 50 ? COLOR.ambar : COLOR.verde}"></div></div>
          <dl><dt>Batería</dt><dd>${u ? u.bat + ' %' : '—'}</dd><dt>Señal</dt><dd>${u ? u.rssi + ' dBm' : '—'}</dd><dt>Recarga solar</dt><dd>${solar !== null ? solar + ' mW' : '—'}</dd>
          <dt>Recepción (${FILTROS[this.filtro].nombre})</dt><dd>${Math.round(recibidas / (r.hasta - r.desde + 1) * 100)} %</dd><dt>Última actualización</dt><dd>${u ? fh(u.ts) : '—'}</dd></dl></button>`;
      }).join('')}</div><p class="dp-nota">Valores simulados. Del hardware actual solo la señal (RSSI) y la hora de la última lectura son medibles hoy; batería y recarga solar requieren cambios en el collar.</p></div>`;
    },

    vista_sanidad() {
      const hoy = hoyLocal();
      const filas = M.perfiles.flatMap(p => [
        ...(p.sanidad.vacunas || []).map(v => ({ p, tipo: 'Vacuna', det: v.nombre, fecha: v.fecha, prox: v.proximaDosis })),
        ...(p.sanidad.desparasitaciones || []).map(v => ({ p, tipo: 'Desparasitación', det: v.producto, fecha: v.fecha, prox: v.proximaDosis })),
        ...(p.sanidad.tratamientos || []).map(v => ({ p, tipo: 'Revisión / tratamiento', det: v.diagnostico + (v.medicamento ? ' · ' + v.medicamento : ''), fecha: v.fechaInicio, prox: v.retiroHasta ? 'retiro hasta ' + fecha(v.retiroHasta) : '' }))
      ]).sort((a, b) => a.fecha < b.fecha ? 1 : -1);
      const pendientes = filas.filter(f => f.prox && /^\d{4}/.test(f.prox) && f.prox <= D.fechaLocal(Date.now() + 30 * 86400000));
      const pesos = M.perfiles.map((p, i) => { const ps = p.pesajes; const a = ps[ps.length - 2], b = ps[ps.length - 1]; return `<tr onclick="demoPanel.ficha(${i})"><td>${esc(p.nombre)}</td>${ps.map(x => `<td>${x.pesoKg} kg</td>`).join('')}<td class="${b.pesoKg < a.pesoKg ? 'dp-neg' : 'dp-pos'}">${b.pesoKg - a.pesoKg > 0 ? '+' : ''}${b.pesoKg - a.pesoKg} kg</td></tr>`; }).join('');
      return `<div class="dp-grid2"><div class="dp-caja"><h2>Pendientes (próximos 30 días o vencidos)</h2>
        ${pendientes.length ? pendientes.map(f => `<div class="dp-fila-pend ${f.prox < hoy ? 'vencida' : ''}" onclick="demoPanel.ficha(${M.perfiles.indexOf(f.p)})"><strong>${esc(f.p.nombre)}</strong> · ${esc(f.tipo)}: ${esc(f.det)} <span>${f.prox < hoy ? 'vencida desde' : 'programada para el'} ${fecha(f.prox)}</span></div>`).join('') : '<p class="dp-vacio">Sin pendientes.</p>'}
        <h2 style="margin-top:18px;">Pesajes ${chipFuente('manual')}</h2><table class="dp-tabla"><thead><tr><th>Bovino</th><th>05/10</th><th>02/11</th><th>30/11</th><th>Último cambio</th></tr></thead><tbody>${pesos}</tbody></table></div>
        <div class="dp-caja"><h2>Registros sanitarios ${chipFuente('manual')}</h2><div class="dp-tabla-scroll" style="max-height:520px;"><table class="dp-tabla"><thead><tr><th>Fecha</th><th>Bovino</th><th>Tipo</th><th>Detalle</th><th>Próxima / retiro</th></tr></thead><tbody>
        ${filas.map(f => `<tr onclick="demoPanel.ficha(${M.perfiles.indexOf(f.p)})"><td>${fecha(f.fecha)}</td><td>${esc(f.p.nombre)}</td><td>${esc(f.tipo)}</td><td>${esc(f.det)}</td><td>${/^\d{4}/.test(f.prox || '') ? fecha(f.prox) : esc(f.prox || '—')}</td></tr>`).join('')}</tbody></table></div></div></div>`;
    },

    vista_reproduccion() {
      const r = this.rango();
      const filas = M.perfiles.map((p, i) => {
        if (p.sexo !== 'H') return '';
        const rep = p.reproduccion || {};
        const al = B ? B.alertasDe(p, { hoy: hoyLocal() }).filter(a => a.tipo === 'reproductiva') : [];
        const celos = this.episodiosEnRango(i, r).filter(e => e.codigo === 'POSIBLE_CELO');
        return `<tr onclick="demoPanel.ficha(${i})"><td><strong>${esc(p.nombre)}</strong></td><td>${esc(rep.estado || '—')}</td><td>${fecha(rep.fechaUltimoCelo)}</td><td>${fecha(rep.fechaUltimoServicio)} ${rep.tipoServicio ? '(' + esc(rep.tipoServicio) + ')' : ''}</td>
          <td>${fecha(rep.fechaUltimoParto)}</td><td>${celos.length ? celos.map(e => fh(e.desde)).join('<br>') : '—'}</td><td>${al.map(a => `<span class="dp-etq n-${a.nivel}">${esc(a.mensaje)}</span>`).join(' ') || '—'}</td></tr>`;
      }).join('');
      return `<div class="dp-caja"><h2>Registros reproductivos</h2><div class="dp-tabla-scroll"><table class="dp-tabla"><thead><tr><th>Hembra</th><th>Estado</th><th>Último celo ${chipFuente('manual')}</th><th>Último servicio</th><th>Último parto</th><th>Actividad compatible con celo (${FILTROS[this.filtro].nombre}) ${chipFuente('estimado')}</th><th>Seguimiento ${chipFuente('estimado')}</th></tr></thead><tbody>${filas}</tbody></table></div>
        <p class="dp-nota">Fechas de parto: servicio + 283 días (estimación). Las detecciones por actividad deben confirmarse por observación directa.</p></div>`;
    },

    vista_trazabilidad() {
      const base = (location.origin && location.origin !== 'null' ? location.origin : 'https://sauyultech.web.app') + location.pathname.replace(/index\.html$/, '');
      return `<div class="dp-caja"><h2>Trazabilidad QR / RFID</h2>
        <form class="dp-escaner" onsubmit="event.preventDefault(); demoPanel.buscar(this.c.value); this.c.select();"><i class="fa-solid fa-qrcode"></i><input name="c" placeholder="Escanee el QR o RFID, o escriba el ID, el arete o el collar" autocomplete="off"><button class="btn-gold-action" type="submit">Buscar</button></form>
        <div class="dp-tabla-scroll"><table class="dp-tabla"><thead><tr><th>ID</th><th>Nombre</th><th>Arete</th><th>RFID (ISO 11784)</th><th>Collar</th><th>Contenido del QR</th></tr></thead><tbody>
        ${M.perfiles.map((p, i) => `<tr><td><code>${p.id}</code></td><td>${esc(p.nombre)}</td><td>${esc(p.arete)}</td><td><code>${p.rfid}</code></td><td><code>${p.collarId}</code></td>
          <td>${p.qr ? '<span class="dp-etq e-normal">QR impreso</span> ' : ''}<code class="dp-qr">${esc(B ? B.urlQR(p.id, base) : base + '#bovino/' + p.id)}</code></td></tr>`).join('')}</tbody></table></div>
        <p class="dp-nota">Los RFID y aretes son ficticios. Los 5 marcados como "QR impreso" son los propuestos para la demostración física.</p></div>`;
    },
    buscar(t) {
      const p = B ? B.buscar(M.perfiles, t) : null;
      if (p) this.ficha(M.perfiles.indexOf(p)); else showToast('Sin coincidencias para ese código.', 'warn');
    },

    vista_reportes() {
      const r = this.rango(), d0 = D.diaDeSlot(r.desde), d1 = D.diaDeSlot(r.hasta);
      const porAnimal = M.porAnimal(), dias = [];
      for (let d = d1; d >= d0; d--) {
        const bl = porAnimal.map(a => a.find(b => b.dia === d)).filter(Boolean);
        const pr = (c) => { const v = bl.map(b => b.resumen && b.resumen[c]).filter(x => x !== null && x !== undefined); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
        const su = (c) => bl.reduce((a, b) => a + ((b.resumen && b.resumen[c]) || 0), 0);
        const eventos = M.perfiles.reduce((n, p, i) => n + M.analisis[i].episodios.filter(e => D.diaDeSlot(e.desdeSlot) === d && e.codigo !== 'RECUPERACION').length, 0);
        dias.push(`<tr><td>${fecha(D.fechaDeDia(d))}</td><td>${su('lecturas')}</td><td>${num(pr('tempProm'), 2)}</td><td>${num(pr('actProm'), 1)}</td><td>${num(su('despKm'), 1)}</td><td>${num(su('horasSinSenal'), 2)}</td><td>${eventos}</td></tr>`);
      }
      return `<div class="dp-caja"><div class="dp-caja-cab"><h2>Reporte histórico diario (${FILTROS[this.filtro].nombre})</h2>
        <div><button class="secondary-btn" onclick="demoPanel.exportar('csv')"><i class="fa-solid fa-file-csv"></i> Lecturas CSV</button> <button class="secondary-btn" onclick="demoPanel.exportar('json')"><i class="fa-solid fa-file-code"></i> Perfiles JSON</button></div></div>
        <div class="dp-tabla-scroll"><table class="dp-tabla"><thead><tr><th>Fecha</th><th>Lecturas</th><th>Temp. superficial media (°C)</th><th>Actividad media</th><th>Desplazamiento del hato (km)</th><th>Horas sin señal (suma)</th><th>Eventos</th></tr></thead><tbody>${dias.join('')}</tbody></table></div>
        <p class="dp-nota">Un registro diario por animal (15 por día). Total almacenado: ${M.bloques.length} registros diarios y ${M.totalLecturas().toLocaleString('es-NI')} lecturas.</p></div>`;
    },

    exportar(tipo) {
      let contenido, nombre, mime;
      if (tipo === 'json') { contenido = JSON.stringify(D.crearDocumentoImportacion(location.origin), null, 2); nombre = 'el-porvenir-perfiles.json'; mime = 'application/json'; }
      else {
        const r = this.rango(), filas = ['# ' + D.META.aviso, 'bovino_id,collar_id,fecha_hora_managua,temp_superficial_c,actividad_estimada,desplazamiento_m,lat,lng,bateria_pct,rssi_dbm,conexion,origen'];
        M.perfiles.forEach((p, i) => { const S = M.analisis[i].serie; for (let k = r.desde; k <= r.hasta; k++) { const c = S.con[k] === 1; filas.push([p.id, p.collarId, D.textoLocal(D.slotATs(k)), c ? S.temp[k].toFixed(2) : '', c ? S.act[k] : '', c ? S.desp[k] : '', c ? S.lat[k] : '', c ? S.lng[k] : '', c ? S.bat[k] : '', c ? S.rssi[k] : '', S.con[k], 'sintetico'].join(',')); } });
        contenido = filas.join('\n'); nombre = `el-porvenir-lecturas-${this.filtro}.csv`; mime = 'text/csv';
      }
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([contenido], { type: mime })); a.download = nombre; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    },

    // ------------------------------------------------------------------ ficha individual
    vistaFicha(i) {
      const p = M.perfiles[i], an = M.analisis[i], S = an.serie, r = this.rango(), u = an.ultima, rep = p.reproduccion || {};
      const activas = an.activas.concat(this.alertasPerfil(i)).sort((a, b) => NIVEL[a.nivel] - NIVEL[b.nivel]);
      const eps = this.episodiosEnRango(i, r);
      const leche = (p.produccionLeche || []).filter(x => x.fecha >= D.fechaDeDia(D.diaDeSlot(r.desde)));
      const ubic = []; for (let k = r.hasta; k >= r.desde && ubic.length < 10; k -= Math.max(1, Math.round((r.hasta - r.desde) / 10))) { let q = k; while (q >= r.desde && S.con[q] !== 1) q--; if (q >= r.desde) ubic.push(q); }
      const e = this.estadoAnimal(i);
      return `<div class="dp-ficha">
        <div class="dp-caja dp-ficha-cab"><button class="secondary-btn" onclick="demoPanel.ir(demoPanel.pestana)"><i class="fa-solid fa-arrow-left"></i> Volver</button>
          <div><h2>${esc(p.nombre)} <code>${p.id}</code> <span class="dp-etq e-${e}">${ETQ_ESTADO[e]}</span></h2>
          <small>${esc(p.raza)} · ${p.sexo === 'H' ? 'Hembra' : 'Macho'} · ${edad(p.fechaNacimiento)} (nac. ${fecha(p.fechaNacimiento)}) · ${p.pesoKg} kg · ${esc(p.proposito)} · arete ${esc(p.arete)} · RFID ${p.rfid} · collar ${p.collarId}</small></div>
          <div class="dp-ficha-ultima">${u ? `<span>Temp. superficial <strong>${num(u.temp, 2)} °C</strong></span><span>Actividad <strong>${u.act}</strong></span><span>Batería <strong>${u.bat} %</strong></span><span>Señal <strong>${u.rssi} dBm</strong></span><small>${u.conectado ? 'Última lectura ' + fh(u.ts) : 'Sin señal · última ubicación conocida ' + fh(u.ts)}</small>` : ''}</div></div>
        ${activas.length ? `<div class="dp-caja"><h2>Alertas activas</h2>${activas.map(a => this.tarjetaAlerta(a, false)).join('')}</div>` : ''}
        <div class="dp-grid2">
          <div class="dp-caja">${this.grafica([{ puntos: this.agregar(S, 'temp', r), color: COLOR.dorado, nombre: 'Temperatura superficial' }], { titulo: 'Temperatura superficial', unidad: '°C', fuente: 'sensor', decimales: 1 })}</div>
          <div class="dp-caja">${this.grafica([{ puntos: this.agregar(S, 'act', r), color: COLOR.verde, nombre: 'Actividad', barras: this.filtro !== '60d' }], { titulo: 'Actividad física', unidad: 'índice 0–100', fuente: 'estimado', min: 0, decimales: 0 })}</div>
          <div class="dp-caja">${this.grafica([{ puntos: this.agregar(S, 'desp', r), color: COLOR.ceramica, nombre: 'Desplazamiento' }], { titulo: 'Desplazamiento', unidad: 'm cada 15 min', fuente: 'estimado', min: 0, decimales: 0 })}</div>
          <div class="dp-caja">${this.grafica([{ puntos: this.agregar(S, 'bat', r), color: COLOR.verde, nombre: 'Batería (%)' }, { puntos: this.agregar(S, 'rssi', r).map(([t, v]) => [t, v === null ? null : v + 120]), color: COLOR.azul, nombre: 'Señal (dBm + 120)', punteado: true }], { titulo: 'Collar: batería y señal', unidad: '%', fuente: 'sensor', min: 0, max: 100, decimales: 0 })}</div>
          ${leche.length ? `<div class="dp-caja">${this.grafica([{ puntos: leche.map(x => [Date.parse(x.fecha + 'T18:00:00Z'), x.litros]), color: COLOR.ceramica, nombre: 'Litros/día', barras: true }], { titulo: 'Producción de leche' + (leche.some(x => x.descartada) ? ' (incluye leche descartada por retiro)' : ''), unidad: 'L/día', fuente: 'manual', min: 0, decimales: 1 })}</div>` : ''}
          <div class="dp-caja"><h2>Últimas ubicaciones ${chipFuente('sensor')}</h2><table class="dp-tabla"><thead><tr><th>Fecha y hora</th><th>Lat, Lng</th><th>Potrero asignado</th><th>Perímetro</th></tr></thead><tbody>
            ${ubic.map(k => `<tr><td>${fh(D.slotATs(k))}</td><td>${num(S.lat[k], 5)}, ${num(S.lng[k], 5)}</td><td>${esc(D.potreroDeSlot(k).nombre)}</td><td>${D.fueraDePerimetro(S.lat[k], S.lng[k]) ? '<span class="dp-etq n-alta">Fuera</span>' : 'Dentro'}</td></tr>`).join('')}</tbody></table></div>
        </div>
        <div class="dp-grid2">
          <div class="dp-caja"><h2>Historial sanitario ${chipFuente('manual')}</h2><ul class="dp-lista">
            ${(p.sanidad.vacunas || []).map(v => `<li><strong>Vacuna</strong> ${esc(v.nombre)} · ${fecha(v.fecha)}${v.proximaDosis ? ' → próxima ' + fecha(v.proximaDosis) : ''}</li>`).join('')}
            ${(p.sanidad.desparasitaciones || []).map(v => `<li><strong>Desparasitación</strong> ${esc(v.producto)} · ${fecha(v.fecha)}${v.proximaDosis ? ' → próxima ' + fecha(v.proximaDosis) : ''}</li>`).join('')}
            ${(p.sanidad.tratamientos || []).map(v => `<li><strong>Revisión</strong> ${esc(v.diagnostico)} · ${fecha(v.fechaInicio)}${v.retiroHasta ? ' · retiro hasta ' + fecha(v.retiroHasta) : ''}</li>`).join('')}
            ${p.pesajes.map(x => `<li><strong>Pesaje</strong> ${x.pesoKg} kg · ${fecha(x.fecha)}</li>`).join('')}
            <li><strong>Condición corporal</strong> ${p.sanidad.condicionCorporal}/5</li></ul></div>
          <div class="dp-caja"><h2>Historial reproductivo</h2>${p.sexo === 'H' ? `<ul class="dp-lista">
            <li><strong>Estado</strong> ${esc(rep.estado)}</li><li><strong>Último celo</strong> ${fecha(rep.fechaUltimoCelo)}</li>
            <li><strong>Último servicio</strong> ${fecha(rep.fechaUltimoServicio)} ${rep.tipoServicio ? '(' + esc(rep.tipoServicio) + ', ' + esc(rep.toroOSemen || '') + ')' : ''}</li>
            <li><strong>Último parto</strong> ${fecha(rep.fechaUltimoParto)} · partos: ${rep.numeroPartos !== undefined ? rep.numeroPartos : '—'}</li>
            ${rep.diagnosticoGestacion ? `<li><strong>Diagnóstico de gestación</strong> ${esc(rep.diagnosticoGestacion.resultado)} (${fecha(rep.diagnosticoGestacion.fecha)})</li>` : ''}</ul>` : '<p class="dp-vacio">No aplica (macho).</p>'}
            <h2 style="margin-top:14px;">Observaciones del productor ${chipFuente('manual')}</h2><ul class="dp-lista">${p.observacionesProductor.map(o => `<li><strong>${fecha(o.fecha)}</strong> ${esc(o.texto)}</li>`).join('') || '<li>—</li>'}</ul></div>
        </div>
        <div class="dp-caja"><h2>Eventos detectados (${FILTROS[this.filtro].nombre}) ${chipFuente('estimado')}</h2>${eps.length ? `<table class="dp-tabla"><thead><tr><th>Inicio</th><th>Fin</th><th>Evento</th><th>Detalle</th><th>Recomendación</th></tr></thead><tbody>${eps.map(x => `<tr><td>${fh(x.desde)}</td><td>${x.activo ? 'en curso' : fh(x.hasta)}</td><td><span class="dp-etq n-${x.nivel}">${esc(x.codigo.replace(/_/g, ' ').toLowerCase())}</span></td><td>${esc(x.mensaje)}</td><td>${esc(x.recomendacion)}</td></tr>`).join('')}</tbody></table>` : '<p class="dp-vacio">Sin eventos en este periodo.</p>'}</div>
      </div>`;
    }
  };

  window.demoPanel = panel;

  // ------------------------------------------------------------------ integración con el router y la plataforma
  if (typeof appRouter !== 'undefined') {
    const nav = appRouter.navigate;
    appRouter.navigate = function (viewId) {
      if (viewId === 'app-iot') { viewId = VISTA; panel.pestana = 'collares'; panel.sel = null; }
      panel.montar();
      nav.call(appRouter, viewId);
      if (viewId === VISTA) panel.mostrar();
    };
    appRouter.navigateUserHome = function () {
      const s = state.currentSession;
      this.navigate(!s ? 'public-home' : (s.profileType === 'comprador' ? 'app-profile' : VISTA));
    };
  }
  // El inspector del mapa de "Mi Finca" abre la ficha del panel (sin textos de sensores reales)
  if (typeof cowsController !== 'undefined') {
    const insp = cowsController.inspectAnimal;
    cowsController.inspectAnimal = function (id) {
      const c = (state.cowsList || []).find(x => x.id === id);
      if (c && c.sintetico) return panel.fichaPorId(id);
      return insp.call(this, id);
    };
  }
  const arrancar = () => { panel.montar(); M.iniciar().then(() => panel.sincronizarHato()).catch(e => console.error('[Entorno demo]', e)); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arrancar); else arrancar();
})();
