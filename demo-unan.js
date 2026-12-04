/**
 * Sau Yul-Tech — Capa Demo UNAN Pecuario (rama demo-unan-pecuario)
 * Se carga DESPUÉS de script.js y no reescribe el código original: lo envuelve.
 *  - Oculta temporalmente el Eco-Mercado (enlaces, rutas y vistas).
 *  - Importa/exporta perfiles bovinos (formato sauyultech-bovinos v1) a almacenamiento local.
 *  - Panel de alertas sanitarias y reproductivas.
 *  - Búsqueda por QR (URL #bovino/ID) y RFID/arete (lectores en modo teclado).
 *  - Activa la lectura de collares (telemetría en Supabase) en el módulo pecuario.
 *  - Con sesión iniciada, guarda los perfiles importados en Supabase (tabla bovinos).
 * Desactivar en un navegador:  localStorage.setItem('sau_demo_unan','off')
 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || !window.SauBovinos) return;
  if (localStorage.getItem('sau_demo_unan') === 'off') return;

  const B = window.SauBovinos;
  const KEY = 'sauyultech_bovinos_unan';
  const DATA_OFICIAL = 'data/bovinos_unan.json';
  const DATA_EJEMPLO = 'data/bovinos_unan.ejemplo.json';
  const RUTAS_MERCADO = ['public-market', 'app-market', 'app-market-ganadero', 'app-catalog', 'app-categories',
    'app-offers', 'app-favorites', 'app-tracking', 'app-payment-methods', 'app-pedidos', 'app-agricultor', 'app-ventas',
    // IA veterinaria retirada de la demostración
    'public-veterinary', 'app-veterinary'];

  document.documentElement.classList.add('demo-pecuario');

  const esc = s => String(s === undefined || s === null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const toast = (m, t) => (typeof showToast === 'function' ? showToast(m, t) : console.log(m));

  // ------------------------------------------------------------------ almacenamiento
  const demo = {
    datos: null,          // documento JSON importado completo
    filtro: 'todas',

    leer() {
      try { this.datos = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { this.datos = null; }
      return this.datos;
    },
    perfiles() { return (this.datos && Array.isArray(this.datos.bovinos)) ? this.datos.bovinos : []; },

    aplicarAlHato() {
      const perfiles = this.perfiles();
      if (!perfiles.length || typeof state === 'undefined') return;
      const centro = this.datos.finca && typeof this.datos.finca.lat === 'number'
        ? [this.datos.finca.lat, this.datos.finca.lng]
        : (typeof cowsController !== 'undefined' ? cowsController.farmCenter : undefined);
      state.cowsList = perfiles.map((p, i) => B.aFichaPlataforma(p, i, centro));
      if (typeof cowsController !== 'undefined') {
        if (centro) cowsController.farmCenter = centro;
        cowsController.saveCowsToStorage();
        cowsController.renderTable();
        cowsController.updateStats();
        if (cowsController.mapInstance) {
          cowsController.mapInstance.setView(cowsController.farmCenter, 16);
          cowsController.drawGeofence();
          cowsController.renderCowsOnMap();
        }
      }
      if (typeof iotHardwareController !== 'undefined') iotHardwareController.renderCollars();
      const t = document.getElementById('ganaderoWelcomeTitle');
      if (t && this.datos.finca && this.datos.finca.nombre) t.textContent = this.datos.finca.nombre;
    },

    importar(doc, origen) {
      const r = B.validar(doc);
      if (!r.ok) {
        this.mostrarResultado(r, origen);
        toast(`❌ Importación rechazada: ${r.errores.length} error(es). Revise el detalle en el panel.`, 'danger');
        return false;
      }
      doc._importado = { origen, fecha: new Date().toISOString() };
      localStorage.setItem(KEY, JSON.stringify(doc));
      this.datos = doc;
      this.aplicarAlHato();
      this.mostrarResultado(r, origen);
      this.render();
      toast(`✅ ${doc.bovinos.length} perfiles bovinos importados (${origen}).`, 'success');
      this.guardarEnNube();
      return true;
    },

    // Instala un documento ya validado solo en este dispositivo (sin escribir en la nube)
    instalarLocal(doc, origen) {
      const r = B.validar(doc);
      if (!r.ok) { console.warn('[Demo] Documento sintético inválido', r.errores); return false; }
      doc._importado = { origen, fecha: new Date().toISOString() };
      localStorage.setItem(KEY, JSON.stringify(doc));
      this.datos = doc;
      this.render();
      return true;
    },

    // Guarda en Supabase los bovinos con perfil (requiere sesión iniciada)
    async guardarEnNube() {
      if (typeof firebaseSync === 'undefined' || !firebaseSync.saveBovinos || !window.nube || !nube.client) return;
      const cows = (state.cowsList || []).filter(c => c.perfil);
      const { error } = await firebaseSync.saveBovinos(cows);
      if (error) toast(`⚠️ Perfiles guardados solo en este dispositivo: ${error.message}`, 'warn');
      else toast(`☁️ ${cows.length} perfiles guardados en Supabase.`, 'success');
    },

    // Llamado por supabase-sync.js tras leer la tabla bovinos
    desdeNube(filas) {
      const perfiles = filas.map(f => f.datos).filter(d => d && d.id);
      if (!perfiles.length) return;
      const doc = Object.assign({}, this.datos || { formato: B.FORMATO, version: B.VERSION }, {
        bovinos: perfiles,
        _importado: { origen: 'Supabase', fecha: new Date().toISOString() }
      });
      localStorage.setItem(KEY, JSON.stringify(doc));
      this.datos = doc;
      this.render();
    },

    async cargarArchivo(url, origen) {
      try {
        const res = await fetch(url, { cache: 'no-cache' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return this.importar(await res.json(), origen);
      } catch (e) {
        toast(`⚠️ No se pudo cargar ${url} (${e.message}).`, 'warn');
        return false;
      }
    },

    importarDesdeInput(input) {
      const f = input.files && input.files[0];
      if (!f) return;
      const lector = new FileReader();
      lector.onload = () => {
        try { this.importar(JSON.parse(lector.result), f.name); }
        catch (e) { toast(`❌ ${f.name} no es un JSON válido: ${e.message}`, 'danger'); }
        input.value = '';
      };
      lector.readAsText(f, 'utf-8');
    },

    exportar() {
      if (!this.datos) return toast('No hay perfiles cargados para exportar.', 'warn');
      const copia = JSON.parse(JSON.stringify(this.datos));
      delete copia._importado;
      const blob = new Blob([JSON.stringify(copia, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'bovinos_unan_export.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    },

    quitar() {
      if (!confirm('¿Quitar los perfiles demo de ESTE navegador? (El archivo JSON original no se modifica y puede volver a importarse.)')) return;
      localStorage.removeItem(KEY);
      localStorage.removeItem('sauyultech_cows');
      this.datos = null;
      location.reload();
    },

    // ---------------------------------------------------------------- alertas
    temperaturaActual(id) {
      const c = (state.cowsList || []).find(x => x.id === id);
      if (!c || !c.telemetriaEnVivo) return undefined;
      const t = parseFloat(c.temp);
      return isNaN(t) ? undefined : t;
    },
    todasLasAlertas() {
      const orden = { alta: 0, media: 1, info: 2 };
      return this.perfiles()
        .flatMap(p => B.alertasDe(p, { temperaturaActual: this.temperaturaActual(p.id) }))
        .sort((a, b) => orden[a.nivel] - orden[b.nivel]);
    },

    // ---------------------------------------------------------------- QR / RFID
    buscar(entrada) {
      const p = B.buscar(this.perfiles(), entrada);
      if (!p) { toast(`🔎 Sin coincidencias para "${B.extraerCodigo(entrada)}" (ID, RFID, arete o collar).`, 'warn'); return; }
      this.abrirFicha(p.id);
    },

    // ---------------------------------------------------------------- UI: panel
    montarPanel() {
      const vista = document.getElementById('view-app-ganadero');
      if (!vista || document.getElementById('demoUnanPanel')) return;
      const stats = vista.querySelector('.admin-stats-grid');
      const panel = document.createElement('div');
      panel.id = 'demoUnanPanel';
      panel.className = 'demo-unan-panel';
      panel.innerHTML = `
        <div class="demo-unan-head">
          <div>
            <span class="market-green-badge"><i class="fa-solid fa-id-card"></i> Perfiles bovinos</span>
            <h2>Importación, alertas e identificación QR / RFID</h2>
            <small id="demoUnanEstado"></small>
          </div>
          <div class="demo-unan-actions">
            <label class="primary-action" title="Importar archivo JSON de perfiles">
              <i class="fa-solid fa-file-import"></i> Importar JSON
              <input type="file" accept="application/json,.json" hidden onchange="demoUnan.importarDesdeInput(this)">
            </label>
            <button type="button" class="secondary-btn" onclick="demoUnan.cargarArchivo('${DATA_OFICIAL}','archivo oficial')"><i class="fa-solid fa-cloud-arrow-down"></i> Cargar 15 perfiles oficiales</button>
            <button type="button" class="secondary-btn" onclick="demoUnan.cargarArchivo('${DATA_EJEMPLO}','ejemplo de formato')"><i class="fa-solid fa-flask"></i> Ejemplo de formato</button>
            <button type="button" class="secondary-btn" onclick="demoUnan.exportar()"><i class="fa-solid fa-download"></i> Exportar</button>
            <button type="button" class="danger-btn" onclick="demoUnan.quitar()"><i class="fa-solid fa-eraser"></i> Quitar</button>
          </div>
        </div>
        <form class="demo-unan-scan" onsubmit="event.preventDefault(); demoUnan.buscar(this.codigo.value); this.codigo.select();">
          <i class="fa-solid fa-qrcode"></i>
          <input name="codigo" id="demoUnanScanInput" autocomplete="off" placeholder="Escanee QR / RFID o escriba ID, arete o collar y presione Enter">
          <button type="submit" class="btn-gold-action"><i class="fa-solid fa-magnifying-glass"></i> Buscar</button>
        </form>
        <div id="demoUnanResultado"></div>
        <div class="demo-unan-filtros">
          <button type="button" data-f="todas" class="active" onclick="demoUnan.filtrar('todas')">Todas</button>
          <button type="button" data-f="sanitaria" onclick="demoUnan.filtrar('sanitaria')">🩺 Sanitarias</button>
          <button type="button" data-f="reproductiva" onclick="demoUnan.filtrar('reproductiva')">🐄 Reproductivas</button>
          <span id="demoUnanConteo"></span>
        </div>
        <div id="demoUnanAlertas" class="demo-unan-alertas"></div>`;
      if (stats) stats.insertAdjacentElement('afterend', panel);
      else vista.firstElementChild.appendChild(panel);
      this.render();
    },

    filtrar(f) {
      this.filtro = f;
      document.querySelectorAll('.demo-unan-filtros button').forEach(b => b.classList.toggle('active', b.dataset.f === f));
      this.render();
    },

    mostrarResultado(r, origen) {
      const box = document.getElementById('demoUnanResultado');
      if (!box) return;
      if (r.ok && !r.avisos.length) { box.innerHTML = ''; return; }
      box.innerHTML = `<div class="demo-unan-resultado ${r.ok ? 'warn' : 'error'}">
        <strong>${r.ok ? '⚠️ Importado con avisos' : '❌ Archivo rechazado'} (${esc(origen)})</strong>
        <ul>${r.errores.concat(r.avisos).slice(0, 40).map(x => `<li>${esc(x)}</li>`).join('')}</ul>
        ${r.errores.length + r.avisos.length > 40 ? '<small>… y más</small>' : ''}
      </div>`;
    },

    render() {
      const estado = document.getElementById('demoUnanEstado');
      const lista = document.getElementById('demoUnanAlertas');
      const conteo = document.getElementById('demoUnanConteo');
      if (!lista) return;
      const n = this.perfiles().length;
      if (estado) {
        estado.textContent = n
          ? `${n} perfiles cargados · origen: ${this.datos._importado ? this.datos._importado.origen : 'local'} · ${this.datos._importado ? new Date(this.datos._importado.fecha).toLocaleString() : ''}`
          : 'Sin perfiles importados. Use "Importar JSON" o "Cargar 15 perfiles oficiales".';
      }
      if (!n) { lista.innerHTML = ''; if (conteo) conteo.textContent = ''; return; }
      const todas = this.todasLasAlertas();
      const vis = todas.filter(a => this.filtro === 'todas' || a.tipo === this.filtro);
      const c = niv => todas.filter(a => a.nivel === niv).length;
      if (conteo) conteo.innerHTML = `<b class="n-alta">${c('alta')} altas</b> · <b class="n-media">${c('media')} medias</b> · <b class="n-info">${c('info')} info</b>`;
      lista.innerHTML = vis.length ? vis.map(a => `
        <button type="button" class="demo-unan-alerta nivel-${a.nivel}" onclick="demoUnan.abrirFicha('${esc(a.bovinoId)}')">
          <span class="demo-unan-alerta-tipo">${a.tipo === 'sanitaria' ? '🩺' : '🐄'} ${a.nivel.toUpperCase()}</span>
          <span class="demo-unan-alerta-texto"><strong>${esc(a.nombre)}</strong> <code>${esc(a.bovinoId)}</code><br>${esc(a.mensaje)}</span>
        </button>`).join('') : '<p class="demo-unan-vacio">✅ Sin alertas para este filtro.</p>';
    },

    // ---------------------------------------------------------------- UI: ficha
    // La ficha pública se alimenta exclusivamente del generador de demostración.
    // Nunca mezcla registros de una sesión anterior ni telemetría de una finca.
    abrirFichaPublica(codigo) {
      const datosDemo = window.SauDatosDemo;
      const p = datosDemo && B.buscar(datosDemo.crearPerfiles(), codigo);
      let ov = document.getElementById('demoUnanFicha');
      if (!ov) {
        ov = document.createElement('div');
        ov.id = 'demoUnanFicha';
        ov.className = 'demo-unan-ficha-overlay';
        ov.addEventListener('click', e => { if (e.target === ov) this.cerrarFicha(); });
        document.body.appendChild(ov);
      }
      if (!ov.classList.contains('open')) this.focoAnterior = document.activeElement;
      ov.dataset.fichaPublica = 'true';
      const titulo = p ? 'Ficha de ' + p.nombre : 'Ficha no disponible';
      ov.innerHTML = `
        <div class="demo-unan-ficha" role="dialog" aria-modal="true" aria-label="${esc(titulo)}">
          <div class="demo-unan-ficha-head">
            <h3>${esc(titulo)}</h3>
            <button type="button" aria-label="Cerrar ficha" autofocus>×</button>
          </div>
          ${p ? `<p>Entorno de demostración · Datos de ejemplo, no de animales reales.</p>
            <div class="demo-unan-grid">
              <div><small>Identificación</small><strong>${esc(p.id)}</strong></div>
              <div><small>Raza</small><strong>${esc(p.raza)}</strong></div>
              <div><small>Peso de ejemplo</small><strong>${esc(p.pesoKg)} kg</strong></div>
              <div><small>Potrero</small><strong>${esc(p.zona || 'Sin asignar')}</strong></div>
            </div>` : '<p>Este enlace no corresponde a una ficha pública de la demo. Para ver tu hato, iniciá sesión y buscá el animal por su ID.</p>'}
          <div class="demo-unan-ficha-foot"><button type="button" class="secondary-btn">Cerrar</button></div>
        </div>`;
      const botones = [...ov.querySelectorAll('button')];
      botones.forEach(b => b.addEventListener('click', () => this.cerrarFicha()));
      ov.onkeydown = e => {
        if (e.key !== 'Tab') return;
        const primero = botones[0], ultimo = botones[botones.length - 1];
        if (e.shiftKey && document.activeElement === primero) { e.preventDefault(); ultimo.focus(); }
        if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primero.focus(); }
      };
      ov.classList.add('open');
      botones[0].focus();
    },

    abrirFicha(id) {
      const p = this.perfiles().find(x => x.id === id);
      let ov = document.getElementById('demoUnanFicha');
      if (!ov) {
        ov = document.createElement('div');
        ov.id = 'demoUnanFicha';
        ov.className = 'demo-unan-ficha-overlay';
        ov.addEventListener('click', e => { if (e.target === ov) this.cerrarFicha(); });
        document.body.appendChild(ov);
      }
      delete ov.dataset.fichaPublica;
      ov.onkeydown = null;
      if (!p) {
        ov.innerHTML = `<div class="demo-unan-ficha"><div class="demo-unan-ficha-head"><h3>Perfil no encontrado</h3>
          <button type="button" onclick="demoUnan.cerrarFicha()" aria-label="Cerrar">✕</button></div>
          <p>El código <code>${esc(id)}</code> no está entre los perfiles cargados en este dispositivo.</p></div>`;
        ov.classList.add('open');
        return;
      }
      const cow = (state.cowsList || []).find(x => x.id === p.id) || {};
      const alertas = B.alertasDe(p, { temperaturaActual: this.temperaturaActual(p.id) });
      const nac = B.parseFecha(p.fechaNacimiento);
      const edad = nac ? `${Math.floor((Date.now() - nac) / (365.25 * 86400000))} años` : '—';
      const s = p.sanidad || {}, r = p.reproduccion || {};
      const fila = (k, v) => `<div><small>${k}</small><strong>${v === undefined || v === null || v === '' ? '—' : esc(v)}</strong></div>`;
      const lista = (arr, f) => (arr && arr.length) ? `<ul>${arr.map(x => `<li>${f(x)}</li>`).join('')}</ul>` : '<p class="demo-unan-vacio">Sin registros</p>';
      const urlQr = B.urlQR(p.id, location.origin + location.pathname.replace(/index\.html$/, ''));
      ov.innerHTML = `
        <div class="demo-unan-ficha" role="dialog" aria-label="Ficha de ${esc(p.nombre)}">
          <div class="demo-unan-ficha-head">
            <div><h3>${esc(p.nombre)}</h3><code>${esc(p.id)}</code></div>
            <button type="button" onclick="demoUnan.cerrarFicha()" aria-label="Cerrar">✕</button>
          </div>
          ${p.foto ? `<img class="demo-unan-foto" src="${esc(p.foto)}" alt="${esc(p.nombre)}">` : ''}
          <h4>Identificación</h4>
          <div class="demo-unan-grid">
            ${fila('Arete', p.arete)}${fila('RFID', p.rfid)}${fila('Collar', p.collarId)}${fila('Raza', p.raza)}
            ${fila('Sexo', p.sexo === 'H' ? 'Hembra' : 'Macho')}${fila('Edad', edad)}${fila('Peso', p.pesoKg ? p.pesoKg + ' kg' : '')}${fila('Propósito', p.proposito)}
            ${fila('Potrero', p.zona)}${fila('Color', p.color)}${fila('Madre', p.madreId)}${fila('Padre', p.padreId)}
          </div>
          <h4>Signos vitales</h4>
          <div class="demo-unan-grid">
            ${fila(cow.sintetico ? 'Temp. superficial' : 'Temperatura', cow.temp !== undefined ? cow.temp + ' °C' : '')}
            ${fila('Fuente', cow.sintetico ? 'Collar ' + (cow.collarId || '') + ' (' + (cow.lastSync || '') + ')' : cow.telemetriaEnVivo ? 'Collar en vivo (' + (cow.lastSync || '') + ')' : 'Línea base del perfil')}
            ${fila('Estado', cow.status)}
            ${fila('Frec. cardiaca', p.signosVitalesBase && p.signosVitalesBase.frecuenciaCardiaca ? p.signosVitalesBase.frecuenciaCardiaca + ' lpm (base)' : '')}
          </div>
          <h4>Alertas (${alertas.length})</h4>
          ${alertas.length ? alertas.map(a => `<div class="demo-unan-alerta nivel-${a.nivel} estatica"><span class="demo-unan-alerta-tipo">${a.tipo === 'sanitaria' ? '🩺' : '🐄'} ${a.nivel.toUpperCase()}</span><span class="demo-unan-alerta-texto">${esc(a.mensaje)}</span></div>`).join('') : '<p class="demo-unan-vacio">✅ Sin alertas</p>'}
          <h4>Sanidad</h4>
          <div class="demo-unan-grid">${fila('Condición corporal', s.condicionCorporal ? s.condicionCorporal + ' / 5' : '')}</div>
          <small>Vacunas</small>${lista(s.vacunas, x => `${esc(x.nombre)} · ${esc(x.fecha)}${x.proximaDosis ? ' → próxima ' + esc(x.proximaDosis) : ''}`)}
          <small>Desparasitaciones</small>${lista(s.desparasitaciones, x => `${esc(x.producto)} · ${esc(x.fecha)}${x.proximaDosis ? ' → próxima ' + esc(x.proximaDosis) : ''}`)}
          <small>Tratamientos</small>${lista(s.tratamientos, x => `${esc(x.diagnostico)}${x.medicamento ? ' · ' + esc(x.medicamento) : ''} · ${esc(x.fechaInicio)}${x.fechaFin ? ' a ' + esc(x.fechaFin) : ''}${x.retiroHasta ? ' · retiro hasta ' + esc(x.retiroHasta) : ''}`)}
          ${s.observaciones ? `<p>${esc(s.observaciones)}</p>` : ''}
          ${p.sexo === 'H' ? `<h4>Reproducción</h4><div class="demo-unan-grid">
            ${fila('Estado', r.estado)}${fila('Último celo', r.fechaUltimoCelo)}${fila('Último servicio', r.fechaUltimoServicio)}${fila('Tipo servicio', r.tipoServicio)}
            ${fila('Toro / semen', r.toroOSemen)}${fila('Último parto', r.fechaUltimoParto)}${fila('N.º partos', r.numeroPartos)}
            ${fila('Diagnóstico', r.diagnosticoGestacion ? r.diagnosticoGestacion.resultado + ' (' + r.diagnosticoGestacion.fecha + ')' : '')}</div>` : ''}
          <h4>Contenido del código QR</h4>
          <div class="demo-unan-qr"><code id="demoUnanQrUrl">${esc(urlQr)}</code>
            <button type="button" class="secondary-btn" onclick="navigator.clipboard && navigator.clipboard.writeText(document.getElementById('demoUnanQrUrl').textContent).then(()=>showToast('URL del QR copiada','success'))"><i class="fa-solid fa-copy"></i> Copiar</button></div>
          <div class="demo-unan-ficha-foot">
            ${state.currentSession && window.demoPanel && cow.sintetico ? `<button type="button" class="primary-action" onclick="demoUnan.cerrarFicha(); demoPanel.fichaPorId('${esc(p.id)}')"><i class="fa-solid fa-chart-line"></i> Historial completo</button>`
              : state.currentSession ? `<button type="button" class="primary-action" onclick="demoUnan.cerrarFicha(); appRouter.navigate('app-ganadero'); setTimeout(()=>cowsController.inspectAnimal('${esc(p.id)}'),250)"><i class="fa-solid fa-map-location-dot"></i> Ver en mapa</button>` : ''}
            <button type="button" class="secondary-btn" onclick="demoUnan.cerrarFicha()">Cerrar</button>
          </div>
        </div>`;
      ov.classList.add('open');
    },
    cerrarFicha() {
      const ov = document.getElementById('demoUnanFicha');
      if (!ov || !ov.classList.contains('open')) return;
      ov.classList.remove('open');
      if (ov.dataset.fichaPublica === 'true') {
        if (location.hash.startsWith('#bovino/')) {
          history.replaceState(history.state, '', '#' + (state.activeView || 'public-iot'));
        }
        if (this.focoAnterior && this.focoAnterior.isConnected && this.focoAnterior !== document.body) {
          this.focoAnterior.focus();
        }
        this.focoAnterior = null;
      }
    },

    // ---------------------------------------------------------------- ocultar Eco-Mercado
    ocultarMercado() {
      const sel = RUTAS_MERCADO.map(r => `[onclick*="'${r}'"]`).join(',') + ',[onclick*="cartManager"],[onclick*="handlePublishClick"]';
      document.querySelectorAll(sel).forEach(el => {
        if (el.closest('#view-public-market, .app-modal-overlay')) return;
        const contenedor = el.closest('.pillar-card-box, li') || el;
        contenedor.classList.add('demo-oculto');
      });
      document.querySelectorAll('.footer-col-title').forEach(t => {
        if (/eco-?mercado/i.test(t.textContent) && t.parentElement) t.parentElement.classList.add('demo-oculto');
      });
      // Portada: tarjetas y puntos de lista propios del comercio agrícola
      const delMercado = /eco-?mercado|productores agrícolas|consumidores|mayoristas|post-cosecha|intermediarios|transparencia|sostenibilidad|ia veterinaria/i;
      document.querySelectorAll('.audience-card-item, .problem-list li, .solution-list li, .value-card-item').forEach(el => {
        if (delMercado.test(el.textContent)) el.classList.add('demo-oculto');
      });
      // Pie: enlaces legales de compras y reembolsos (mercado) junto con su separador
      document.querySelectorAll('.footer-legal-btn').forEach(b => {
        if (/'(purchases|refunds)'/.test(b.getAttribute('onclick') || '')) {
          const sep = b.previousElementSibling;
          if (sep && sep.classList.contains('footer-legal-sep')) sep.classList.add('demo-oculto');
          b.classList.add('demo-oculto');
        }
      });
      // Aviso de sesión del perfil (tiene display:flex !important en línea; un único "cerrar sesión" en el menú)
      document.querySelectorAll('.profile-logout-banner').forEach(el => el.style.setProperty('display', 'none', 'important'));
      // Insignia de verificación que no corresponde a ningún proceso real
      document.querySelectorAll('#view-app-profile .admin-badge-clean').forEach(el => {
        if (/verificado/i.test(el.textContent)) el.classList.add('demo-oculto');
      });
      const tituloGanadero = document.querySelector('#sidebarSectionGanadero .sidebar-menu-title');
      if (tituloGanadero) tituloGanadero.innerHTML = '<i class="fa-solid fa-cow"></i> Ganadería';
    }
  };
  window.demoUnan = demo;

  // ------------------------------------------------------------------ envolver el router
  if (typeof appRouter !== 'undefined') {
    const navegarOriginal = appRouter.navigate.bind(appRouter);
    let telemetriaIniciada = false;
    appRouter.navigate = function (viewId) {
      viewId = String(viewId || '');
      if (viewId.startsWith('bovino/')) {
        let codigo = '';
        try { codigo = decodeURIComponent(viewId.slice(7)); } catch (_) { /* URL mal formada */ }
        if (!state.currentSession) {
          if (!state.activeView) navegarOriginal('public-iot');
          history.replaceState(history.state, '', '#' + viewId);
          demo.abrirFichaPublica(codigo);
          return;
        }
        if (!state.activeView || state.activeView === 'public-home') {
          navegarOriginal(state.currentSession ? 'app-ganadero' : 'public-iot');
        }
        const abrir = () => { const p = B.buscar(demo.perfiles(), codigo); demo.abrirFicha(p ? p.id : codigo); };
        if (demo.perfiles().length) abrir();
        else fetch(DATA_OFICIAL, { cache: 'no-cache' }).then(r => r.ok ? r.json() : null)
          .then(doc => { if (doc && B.validar(doc).ok) { doc._importado = { origen: 'archivo oficial', fecha: new Date().toISOString() }; localStorage.setItem(KEY, JSON.stringify(doc)); demo.datos = doc; demo.aplicarAlHato(); } })
          .catch(() => {}).finally(abrir);
        return;
      }
      if (RUTAS_MERCADO.includes(viewId)) {
        const tipo = state.currentSession && state.currentSession.profileType;
        viewId = !state.currentSession ? 'public-iot' : (tipo === 'comprador' ? 'app-profile' : (window.demoPanel ? 'app-panel-pecuario' : 'app-ganadero'));
      }
      navegarOriginal(viewId);
      if ((viewId === 'app-ganadero' || viewId === 'app-iot') && !telemetriaIniciada && typeof firebaseTelemetryService !== 'undefined') {
        telemetriaIniciada = true;
        firebaseTelemetryService.init();
      }
      if (viewId === 'app-ganadero') { demo.montarPanel(); demo.render(); }
    };
    appRouter.navigateUserHome = function () {
      this.navigate(state.currentSession ? (state.currentSession.profileType === 'comprador' ? 'app-profile' : 'app-ganadero') : 'public-home');
    };
  }

  // Tras cada lectura de collares, recalcular alertas
  if (typeof firebaseTelemetryService !== 'undefined') {
    const proc = firebaseTelemetryService.processFirebaseCollars.bind(firebaseTelemetryService);
    firebaseTelemetryService.processFirebaseCollars = function (data) { proc(data); demo.render(); };
  }

  // Botón "Ficha completa" en el inspector del mapa
  if (typeof cowsController !== 'undefined') {
    const insp = cowsController.inspectAnimal.bind(cowsController);
    cowsController.inspectAnimal = function (id) {
      insp(id);
      const cow = (state.cowsList || []).find(x => x.id === id);
      if (!cow || !cow.perfil) return;
      ['desktopAnimalInspector', 'mobileBottomSheetContent'].forEach(cid => {
        const el = document.getElementById(cid);
        if (el && el.innerHTML && !el.querySelector('.demo-unan-ficha-btn')) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'btn-gold-action demo-unan-ficha-btn';
          b.innerHTML = '<i class="fa-solid fa-id-card"></i> Ficha completa y alertas';
          b.onclick = () => demo.abrirFicha(cow.id);
          (el.lastElementChild || el).appendChild(b);
        }
      });
    };
  }

  // ------------------------------------------------------------------ arranque
  demo.leer();
  if (demo.perfiles().length) demo.aplicarAlHato();
  const alListo = () => { demo.ocultarMercado(); demo.montarPanel(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', alListo);
  else alListo();
  document.addEventListener('keydown', e => { if (e.key === 'Escape') demo.cerrarFicha(); });
})();
