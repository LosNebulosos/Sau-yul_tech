/**
 * Sau Yul-Tech — Almacén local (IndexedDB) y motor de generación continua del entorno demo
 * - Primer uso: genera el histórico sintético (3 oct – 1 dic 2026) y lo guarda.
 * - Siguientes aperturas: lee lo guardado (no se reinicia) y, si el motor está activo,
 *   completa los intervalos de 15 min pendientes hasta la hora actual. Nunca genera futuro.
 * - Clave única por (animal, día) y posición fija por slot: no hay registros duplicados.
 * Requiere SauDatosDemo y SauAlertasDemo.
 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || !window.SauDatosDemo || !window.SauAlertasDemo || !window.indexedDB) return;
  const D = window.SauDatosDemo, AL = window.SauAlertasDemo;
  const NOMBRE_BD = 'sauyultech-demo-pecuario', VERSION_BD = 1;
  const CLAVE_META = 'estado';
  const oyentes = new Set();

  const pedir = req => new Promise((ok, mal) => { req.onsuccess = () => ok(req.result); req.onerror = () => mal(req.error); });
  const fin = tx => new Promise((ok, mal) => { tx.oncomplete = ok; tx.onerror = () => mal(tx.error); tx.onabort = () => mal(tx.error); });

  function abrir() {
    return new Promise((ok, mal) => {
      const r = indexedDB.open(NOMBRE_BD, VERSION_BD);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains('dias')) {
          const s = db.createObjectStore('dias', { keyPath: ['animal', 'dia'] });
          s.createIndex('porDia', 'dia');
        }
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'clave' });
      };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => mal(r.error);
      r.onblocked = () => mal(new Error('Base local bloqueada por otra pestaña'));
    });
  }

  const motor = {
    db: null, meta: null, perfiles: D.crearPerfiles(), bloques: [], analisis: [], listo: false, temporizador: null,
    medidas: {},   // tiempos medidos (pruebas de rendimiento)

    on(fn) { oyentes.add(fn); return () => oyentes.delete(fn); },
    emitir(tipo) { oyentes.forEach(fn => { try { fn(tipo, this); } catch (e) { console.error(e); } }); },

    async iniciar() {
      if (this._iniciando) return this._iniciando;
      this._iniciando = (async () => {
        const t0 = performance.now();
        this.db = await abrir();
        let meta = await pedir(this.db.transaction('meta').objectStore('meta').get(CLAVE_META));
        if (!meta || meta.version !== D.VERSION || meta.semilla !== D.SEMILLA) {
          meta = await this.generarHistorico();
        } else {
          const t1 = performance.now();
          this.bloques = await pedir(this.db.transaction('dias').objectStore('dias').getAll());
          this.medidas.lecturaBdMs = Math.round(performance.now() - t1);
        }
        this.meta = meta;
        if (meta.activo) await this.avanzar();
        this.analizar();
        this.medidas.inicioTotalMs = Math.round(performance.now() - t0);
        this.listo = true;
        this.programar();
        this.emitir('listo');
        return this;
      })();
      return this._iniciando;
    },

    async generarHistorico() {
      const t0 = performance.now();
      const res = D.generarHistorico(Math.min(Date.now(), D.FIN_HISTORICO_MS - 1));
      this.medidas.generacionMs = Math.round(performance.now() - t0);
      const meta = { clave: CLAVE_META, version: D.VERSION, semilla: D.SEMILLA, ultimoSlot: res.ultimoSlot, estados: res.estados,
        activo: true, creadoEn: new Date().toISOString(), actualizadoEn: new Date().toISOString(), origen: 'sintetico' };
      const t1 = performance.now();
      const tx = this.db.transaction(['dias', 'meta'], 'readwrite');
      const st = tx.objectStore('dias');
      res.bloques.forEach(b => st.put(b));
      tx.objectStore('meta').put(meta);
      await fin(tx);
      this.medidas.escrituraBdMs = Math.round(performance.now() - t1);
      this.medidas.bloquesEscritos = res.bloques.length;
      this.bloques = res.bloques;
      return meta;
    },

    /** Completa las lecturas pendientes hasta el slot actual (sin futuro, sin duplicados). */
    async avanzar() {
      const ahora = Math.min(D.tsASlot(Date.now()), Number.MAX_SAFE_INTEGER);
      if (ahora <= this.meta.ultimoSlot) return 0;
      const t0 = performance.now();
      const diasAbiertos = new Set([D.diaDeSlot(this.meta.ultimoSlot)]);
      const abiertos = this.bloques.filter(b => diasAbiertos.has(b.dia));
      const res = D.extender(this.meta.estados, abiertos, ahora + 1);
      const nuevas = (ahora - this.meta.ultimoSlot) * D.REBANO_TAMANO;
      this.meta = Object.assign({}, this.meta, { ultimoSlot: res.ultimoSlot, estados: res.estados, actualizadoEn: new Date().toISOString() });
      const tx = this.db.transaction(['dias', 'meta'], 'readwrite');
      res.bloques.forEach(b => tx.objectStore('dias').put(b));
      tx.objectStore('meta').put(this.meta);
      await fin(tx);
      const porClave = new Map(this.bloques.map(b => [b.animal + ':' + b.dia, b]));
      res.bloques.forEach(b => porClave.set(b.animal + ':' + b.dia, b));
      this.bloques = Array.from(porClave.values());
      this.medidas.ultimoAvance = { lecturasNuevas: nuevas, ms: Math.round(performance.now() - t0) };
      return nuevas;
    },

    analizar() {
      const t0 = performance.now();
      const porAnimal = this.porAnimal();
      this.analisis = this.perfiles.map((p, i) => {
        const S = AL.serieDeBloques(porAnimal[i], this.meta.ultimoSlot);
        const r = AL.analizar(p, S, this.meta.ultimoSlot);
        r.serie = S;
        r.ultima = this.ultimaLectura(S);
        return r;
      });
      this.medidas.analisisMs = Math.round(performance.now() - t0);
    },

    porAnimal() {
      const out = this.perfiles.map(() => []);
      this.bloques.forEach(b => out[b.animal] && out[b.animal].push(b));
      out.forEach(a => a.sort((x, y) => x.dia - y.dia));
      return out;
    },

    ultimaLectura(S) {
      let k = S.n - 1; const ultimoSlot = k;
      while (k >= 0 && S.con[k] !== 1) k--;
      return k < 0 ? null : {
        slot: k, ts: D.slotATs(k), temp: S.temp[k], act: S.act[k], lat: S.lat[k], lng: S.lng[k], bat: S.bat[k], rssi: S.rssi[k],
        conectado: S.con[ultimoSlot] === 1, slotsSinSenal: ultimoSlot - k
      };
    },

    programar() {
      clearInterval(this.temporizador);
      this.temporizador = setInterval(() => this.tic(), 20000);
    },

    async tic() {
      if (!this.listo || !this.meta.activo || this._ocupado) return;
      if (D.tsASlot(Date.now()) <= this.meta.ultimoSlot) return;
      this._ocupado = true;
      try {
        const n = await this.avanzar();
        if (n) { this.analizar(); this.emitir('nuevas-lecturas'); }
      } finally { this._ocupado = false; }
    },

    async alternar(activo) {
      this.meta = Object.assign({}, this.meta, { activo });
      const tx = this.db.transaction('meta', 'readwrite'); tx.objectStore('meta').put(this.meta); await fin(tx);
      if (activo) await this.tic();
      this.emitir('estado-motor');
    },

    proximaLecturaTs() { return D.slotATs(this.meta.ultimoSlot + 1); },

    async reiniciar() {
      this.listo = false; this._iniciando = null; clearInterval(this.temporizador);
      if (this.db) this.db.close();
      await pedir(indexedDB.deleteDatabase(NOMBRE_BD));
      return this.iniciar();
    },

    async medirAlmacenamiento() {
      if (!navigator.storage || !navigator.storage.estimate) return null;
      const e = await navigator.storage.estimate();
      return { usoBytes: e.usage, cuotaBytes: e.quota };
    },

    totalLecturas() { return this.bloques.reduce((n, b) => n + b.n, 0); }
  };

  window.demoMotor = motor;
})();
