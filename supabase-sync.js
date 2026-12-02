/**
 * Sau Yul-Tech — Capa de datos Supabase (sustituye a Firebase Firestore + Realtime Database)
 * Se carga después de script.js. Conserva la interfaz del objeto global `firebaseSync`
 * (mismos nombres de métodos) para no reescribir el resto de la aplicación.
 *  - Usuarios  → tabla perfiles (Supabase Auth; ver supabase-auth.js)
 *  - Bovinos   → tabla bovinos
 *  - Traspasos → tabla traspasos
 *  - Collares  → tabla telemetria_collares (la escriben los ESP32 vía registrar_lectura)
 *  - Eco-Mercado (oculto en esta rama) → solo almacenamiento local, sin nube.
 */
(function () {
  'use strict';
  const cfg = window.SAU_SUPABASE || {};
  const configurado = !!(cfg.url && cfg.anonKey && !/TU-PROYECTO|TU_CLAVE/.test(cfg.url + cfg.anonKey));
  const lib = window.supabase && typeof window.supabase.createClient === 'function' ? window.supabase : null;

  let client = null;
  if (configurado && lib) {
    try {
      client = lib.createClient(cfg.url, cfg.anonKey, {
        auth: { persistSession: true, autoRefreshToken: true, storageKey: 'sauyultech-supabase-auth' }
      });
    } catch (e) { console.error('[Supabase] No se pudo crear el cliente:', e); }
  } else if (!configurado) {
    console.warn('[Supabase] Falta configurar supabase-config.js (url y anonKey). La app funciona solo en local.');
  } else {
    console.warn('[Supabase] La librería supabase-js no cargó (¿sin conexión en la primera visita?). Modo local.');
  }

  const nube = {
    client,
    configurado,
    canales: [],
    async usuarioId() {
      if (!client) return null;
      const { data } = await client.auth.getSession();
      return data && data.session ? data.session.user.id : null;
    },
    log(msg, err) { err ? console.warn('[Supabase]', msg, err.message || err) : console.log('[Supabase]', msg); }
  };
  window.nube = nube;

  // ------------------------------------------------------------------ conversión de datos
  const perfilAUsuario = p => ({
    id: p.id,
    name: p.nombre || p.email,
    email: p.email,
    phone: p.telefono || '',
    farm: p.finca || '',
    location: p.ubicacion || 'Nicaragua',
    profileType: p.tipo_perfil,
    role: p.rol === 'superadmin' ? 'superadmin' : 'user',
    status: p.estado,
    avatar: p.avatar_url || undefined,
    createdAt: p.creado_en
  });
  nube.perfilAUsuario = perfilAUsuario;

  const bovinoAFila = cow => {
    const perfil = cow.perfil && typeof cow.perfil === 'object' ? cow.perfil : null;
    const ficha = Object.assign({}, cow);
    delete ficha.perfil;
    const collar = cow.collarId && cow.collarId !== 'Sin collar' ? String(cow.collarId) : null;
    return {
      id: String(cow.id),
      nombre: String(cow.name || cow.id),
      arete: perfil && perfil.arete ? perfil.arete : null,
      rfid: perfil && perfil.rfid ? perfil.rfid : null,
      collar_id: collar,
      raza: perfil ? perfil.raza : (cow.breed || null),
      sexo: perfil ? perfil.sexo : null,
      estado: cow.status === 'DECESO' ? 'DECESO' : 'ACTIVO',
      datos: perfil || {},
      ficha
    };
  };
  const filaABovino = r => {
    const cow = Object.assign({}, r.ficha || {}, { id: r.id, name: r.nombre });
    if (r.datos && Object.keys(r.datos).length) cow.perfil = r.datos;
    if (r.collar_id) cow.collarId = r.collar_id;
    return cow;
  };
  nube.bovinoAFila = bovinoAFila;
  nube.filaABovino = filaABovino;

  const refrescarHato = () => {
    if (typeof cowsController === 'undefined') return;
    cowsController.saveCowsToStorage();
    cowsController.renderTable();
    cowsController.updateStats();
    if (cowsController.mapInstance) cowsController.renderCowsOnMap();
    if (typeof cartasController !== 'undefined' && cartasController.populateInlineCows) cartasController.populateInlineCows();
  };

  // ------------------------------------------------------------------ firebaseSync → Supabase
  if (typeof firebaseSync === 'undefined') return;
  const F = firebaseSync;
  const sinNube = async () => {};

  Object.assign(F, {
    db: client,
    methods: null,
    isReady: !!client,

    isAdmin() {
      const s = state.currentSession;
      return !!(s && (s.role === 'superadmin' || s.profileType === 'superadmin'));
    },

    resetAdminListeners() {
      nube.canales.forEach(c => { try { client.removeChannel(c); } catch (e) {} });
      nube.canales = [];
    },

    init() {
      this.updateCloudStatusBadge(client ? true : 'local');
      if (!client) return;
      client.auth.onAuthStateChange((evento) => {
        if (evento === 'SIGNED_IN' || evento === 'TOKEN_REFRESHED') this.syncAll(false);
      });
    },

    onReady() {},

    async syncAll(verbose = true) {
      if (!client || !(await nube.usuarioId())) return;
      if (verbose && this.isAdmin()) showToast('🔄 Sincronizando con Supabase...', 'info');
      const tareas = [this.syncBovines(), this.syncTransfers()];
      if (this.isAdmin()) tareas.push(this.syncUsers());
      await Promise.allSettled(tareas);
      this.updateCloudStatusBadge(true);
      if (verbose && this.isAdmin()) showToast('✅ Datos sincronizados con Supabase', 'success');
    },

    updateCloudStatusBadge(status) {
      document.querySelectorAll('.firebase-cloud-badge, #firebaseStatusBadge').forEach(b => {
        if (status === true) {
          b.classList.add('connected');
          b.innerHTML = '<span class="pulse-dot"></span> <i class="fa-solid fa-database"></i> Supabase Conectado';
        } else {
          b.classList.remove('connected');
          b.innerHTML = '<i class="fa-solid fa-cloud-arrow-down"></i> Base de Datos Local Activa';
        }
      });
    },

    // ---------- Eco-Mercado: oculto en esta rama, sin nube (datos locales) ----------
    syncEcoProducts: sinNube, saveProduct: sinNube, deleteProduct: sinNube,
    saveOrder: sinNube, syncOrders: sinNube, syncLotes: sinNube, saveLote: sinNube, deleteLote: sinNube,
    saveSettlementRequest: sinNube, deleteSettlement: sinNube, syncSettlements: sinNube,
    listenSettlements() {}, saveConfig: sinNube, syncConfig: sinNube,

    // ---------- Usuarios (tabla perfiles) ----------
    async syncUsers() {
      if (!client || !this.isAdmin()) return;
      const { data, error } = await client.from('perfiles').select('*').neq('estado', 'ELIMINADO').order('creado_en');
      if (error) return nube.log('Error al leer perfiles', error);
      const usuarios = data.map(perfilAUsuario);
      localStorage.setItem('sauyultech_registered_users', JSON.stringify(usuarios));
      if (typeof masterAdminController !== 'undefined' && masterAdminController.renderUsersManagement) {
        try { masterAdminController.renderUsersManagement(); } catch (e) {}
      }
    },

    async saveUser(u) {
      if (!client || !u || !u.email) return;
      const cambios = {
        nombre: u.name, telefono: u.phone, finca: u.farm || u.farmName, ubicacion: u.location,
        avatar_url: u.avatar || u.avatarUrl || null
      };
      if (u.profileType && u.profileType !== 'superadmin') cambios.tipo_perfil = u.profileType;
      if (this.isAdmin()) {
        if (u.role) cambios.rol = u.role === 'superadmin' ? 'superadmin' : 'usuario';
        if (['ACTIVO', 'SUSPENDIDO', 'ELIMINADO'].includes(u.status)) cambios.estado = u.status;
      }
      Object.keys(cambios).forEach(k => cambios[k] === undefined && delete cambios[k]);
      const { error } = await client.from('perfiles').update(cambios).eq('email', String(u.email).toLowerCase());
      if (error) nube.log('Error al guardar perfil', error);
    },

    async deleteUser(email) {
      if (!client || !this.isAdmin() || !email) return;
      // Baja lógica: la cuenta de Supabase Auth se borra desde el panel de Supabase si se desea.
      const { error } = await client.from('perfiles').update({ estado: 'ELIMINADO' }).eq('email', String(email).toLowerCase());
      if (error) nube.log('Error al dar de baja', error);
    },

    // ---------- Bovinos ----------
    async saveBovine(cow) {
      if (!client || !cow || !(await nube.usuarioId())) return;
      const { error } = await client.from('bovinos').upsert(bovinoAFila(cow), { onConflict: 'propietario,id' });
      if (error) nube.log('Error al guardar bovino ' + cow.id, error);
    },

    async saveBovinos(cows) {
      if (!client || !cows.length) return { error: null };
      if (!(await nube.usuarioId())) return { error: { message: 'Inicie sesión para guardar en Supabase' } };
      const { error } = await client.from('bovinos').upsert(cows.map(bovinoAFila), { onConflict: 'propietario,id' });
      if (error) nube.log('Error al guardar bovinos', error);
      return { error };
    },

    async deleteBovine(cowId) {
      const uid = await nube.usuarioId();
      if (!client || !uid) return;
      const { error } = await client.from('bovinos').delete().eq('id', cowId).eq('propietario', uid);
      if (error) nube.log('Error al eliminar bovino', error);
    },

    async syncBovines() {
      if (!client || !(await nube.usuarioId())) return;
      const { data, error } = await client.from('bovinos').select('*').order('id');
      if (error) return nube.log('Error al leer bovinos', error);
      if (data.length) {
        const nubeMap = new Map(data.map(r => [r.id, filaABovino(r)]));
        // Conservar la telemetría en vivo ya recibida
        state.cowsList = Array.from(nubeMap.values()).map(c => {
          const local = (state.cowsList || []).find(x => x.id === c.id && x.telemetriaEnVivo);
          return local ? Object.assign({}, c, { temp: local.temp, rawTemp: local.rawTemp, ir: local.ir, red: local.red, status: local.status, telemetriaEnVivo: true, lastSync: local.lastSync }) : c;
        });
        refrescarHato();
        if (window.demoUnan && demoUnan.desdeNube) demoUnan.desdeNube(data);
      }
      if (!this._canalBovinos) {
        this._canalBovinos = client.channel('bovinos-cambios')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'bovinos' }, () => {
            clearTimeout(this._tBov); this._tBov = setTimeout(() => this.syncBovines(), 600);
          }).subscribe();
        nube.canales.push(this._canalBovinos);
      }
    },

    // ---------- Traspasos ----------
    async saveTransferOrMovement(t) {
      if (!client || !t || !t.id || !(await nube.usuarioId())) return;
      const { error } = await client.from('traspasos').upsert({ id: String(t.id), bovino_id: t.cowId || t.bovinoId || null, datos: t });
      if (error) nube.log('Error al guardar traspaso', error);
    },

    async syncTransfers() {
      if (!client || !(await nube.usuarioId())) return;
      const { data, error } = await client.from('traspasos').select('datos, creado_en').order('creado_en', { ascending: false });
      if (error) return nube.log('Error al leer traspasos', error);
      if (!data.length) return;
      state.transfersList = data.map(r => r.datos);
      localStorage.setItem('sauyultech_transfers', JSON.stringify(state.transfersList));
      if (typeof cartasController !== 'undefined' && cartasController.renderTransfersTable) cartasController.renderTransfersTable();
    },
    listenTransfers() {}
  });

  // ------------------------------------------------------------------ telemetría de collares
  if (typeof firebaseTelemetryService !== 'undefined') {
    const T = firebaseTelemetryService;
    delete T.dbUrl; delete T.dbAuth;
    T.init = function () {
      this.fetchLiveTelemetry();
      if (!this.pollInterval) this.pollInterval = setInterval(() => this.fetchLiveTelemetry(), 15000);
      if (client && !this.canal) {
        this.canal = client.channel('telemetria-collares')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'telemetria_collares' }, () => this.fetchLiveTelemetry())
          .subscribe();
        nube.canales.push(this.canal);
      }
    };
    T.fetchLiveTelemetry = async function () {
      if (!client || !(await nube.usuarioId())) return;
      const { data, error } = await client.from('telemetria_collares').select('*');
      if (error) return nube.log('Error al leer telemetría', error);
      if (!data || !data.length) return;
      const obj = {};
      data.forEach(r => {
        obj[r.collar_id] = {
          id: r.collar_id,
          temperatura: r.temperatura === null ? null : Number(r.temperatura),
          ir: r.ir, rojo: r.rojo, estado: r.estado,
          latitud: r.latitud || 0, longitud: r.longitud || 0,
          hora: r.hora, actualizado_en: r.actualizado_en
        };
      });
      this.isLive = true;
      this.lastData = obj;
      this.processFirebaseCollars(obj);
    };
  }
})();
