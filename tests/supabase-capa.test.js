// Pruebas de supabase-sync.js + supabase-auth.js con un cliente Supabase SIMULADO.
// No se conecta a ninguna red. Ejecutar: node tests/supabase-capa.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const RAIZ = path.join(__dirname, '..');

function crearEntorno({ configurado = true, perfiles = [], bovinos = [], telemetria = [], sesion = null, redCaida = false } = {}) {
  const llamadas = { upsert: [], update: [], delete: [], signUp: [], signOut: 0, createClient: 0 };
  const toasts = [];
  const nav = [];
  const campos = {};
  const almacen = {};
  const tablas = { perfiles, bovinos, telemetria_collares: telemetria, traspasos: [] };
  let sesionActual = sesion;

  const constructor = (tabla) => {
    const q = { tabla, op: 'select', filtros: [], datos: null };
    const ejecutar = () => {
      if (redCaida) return Promise.reject(new Error('Failed to fetch'));
      if (q.op === 'upsert') { llamadas.upsert.push({ tabla, filas: q.datos, opciones: q.opciones }); return Promise.resolve({ error: null }); }
      if (q.op === 'update') { llamadas.update.push({ tabla, cambios: q.datos, filtros: q.filtros }); return Promise.resolve({ error: null }); }
      if (q.op === 'delete') { llamadas.delete.push({ tabla, filtros: q.filtros }); return Promise.resolve({ error: null }); }
      let filas = (tablas[tabla] || []).filter(f => q.filtros.every(([op, k, v]) => op === 'eq' ? f[k] === v : f[k] !== v));
      if (q.unico) return Promise.resolve({ data: filas[0] || null, error: null });
      return Promise.resolve({ data: filas, error: null });
    };
    const b = {
      select() { return b; }, order() { return b; },
      eq(k, v) { q.filtros.push(['eq', k, v]); return b; },
      neq(k, v) { q.filtros.push(['neq', k, v]); return b; },
      maybeSingle() { q.unico = true; return ejecutar(); },
      upsert(filas, opciones) { q.op = 'upsert'; q.datos = filas; q.opciones = opciones; return ejecutar(); },
      update(c) { q.op = 'update'; q.datos = c; return b; },
      delete() { q.op = 'delete'; return b; },
      then(res, rej) { return ejecutar().then(res, rej); }
    };
    return b;
  };

  const cliente = {
    from: constructor,
    channel() { const c = { on() { return c; }, subscribe() { return c; } }; return c; },
    removeChannel() {},
    auth: {
      async signInWithPassword({ email, password }) {
        const p = perfiles.find(x => x.email === email);
        if (!p || password !== 'clave-correcta-123') return { data: {}, error: { message: 'Invalid login credentials' } };
        sesionActual = { user: { id: p.id } };
        return { data: { user: { id: p.id }, session: sesionActual }, error: null };
      },
      async signUp(args) { llamadas.signUp.push(args); return { data: { user: { id: 'nuevo' }, session: null }, error: null }; },
      async getSession() { return { data: { session: sesionActual } }; },
      async signOut() { llamadas.signOut++; sesionActual = null; return { error: null }; },
      async updateUser() { return { error: null }; },
      onAuthStateChange() {}
    }
  };

  const el = (id) => campos[id] || (campos[id] = { id, value: '', checked: false, innerHTML: '', reset() {}, classList: { add() {}, remove() {} } });
  const ctx = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    setTimeout, clearTimeout, setInterval: () => 1, Promise, JSON, Object, Array, String, Number, Map, Date, RegExp, Error,
    localStorage: { getItem: k => (k in almacen ? almacen[k] : null), setItem: (k, v) => { almacen[k] = String(v); }, removeItem: k => { delete almacen[k]; } },
    document: { getElementById: el, querySelectorAll: () => [], body: { classList: { add() {}, remove() {} } } },
    SAU_SUPABASE: configurado ? { url: 'https://prueba.supabase.co', anonKey: 'clave-anon-prueba' } : { url: 'https://TU-PROYECTO.supabase.co', anonKey: 'TU_CLAVE' },
    supabase: { createClient: () => { llamadas.createClient++; return cliente; } },
    showToast: (m, t) => toasts.push({ m, t }),
    state: { cowsList: [], currentSession: null, transfersList: [] },
    firebaseSync: {},
    firebaseTelemetryService: { processFirebaseCollars(o) { this.procesado = o; } },
    cowsController: { saveCowsToStorage() {}, renderTable() {}, updateStats() {} },
    appRouter: { navigate: v => nav.push(v), navigateUserHome: () => nav.push('inicio') },
    authManager: { selectedRole: 'ganadero', applySessionUI(u) { this.aplicado = u; }, logout() { this.salio = true; }, switchSubView(v) { this.subvista = v; } },
    profileController: {},
    masterAdminController: { init() {} }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  ['supabase-sync.js', 'supabase-auth.js'].forEach(f => vm.runInContext(fs.readFileSync(path.join(RAIZ, f), 'utf8'), ctx, { filename: f }));
  return { ctx, llamadas, toasts, nav, campos: el, almacen };
}

const PERFIL = { id: 'u1', email: 'ana@finca.test', nombre: 'Ana', telefono: '', finca: 'Finca UNAN', ubicacion: 'León', tipo_perfil: 'ganadero', rol: 'usuario', estado: 'ACTIVO' };
const ev = { preventDefault() {} };
let pasadas = 0;
const prueba = async (nombre, fn) => { await fn(); pasadas++; console.log('  ✅', nombre); };

(async () => {
  console.log('Capa Supabase — pruebas con cliente simulado');

  await prueba('sin configurar: no crea cliente y el login avisa', async () => {
    const e = crearEntorno({ configurado: false });
    assert.strictEqual(e.llamadas.createClient, 0);
    assert.strictEqual(e.ctx.firebaseSync.isReady, false);
    await e.ctx.authManager.handleLogin(ev);
    assert.ok(e.toasts.some(t => /no está configurada/.test(t.m)));
  });

  await prueba('login con contraseña incorrecta se rechaza', async () => {
    const e = crearEntorno({ perfiles: [PERFIL] });
    e.campos('loginEmail').value = 'ana@finca.test'; e.campos('loginPassword').value = 'mala';
    await e.ctx.authManager.handleLogin(ev);
    assert.strictEqual(e.ctx.state.currentSession, null);
    assert.ok(e.toasts.some(t => t.m === 'Correo o contraseña incorrectos.'));
  });

  await prueba('login correcto: sesión de ganadero, sin contraseña guardada, va al inicio', async () => {
    const e = crearEntorno({ perfiles: [PERFIL] });
    e.campos('loginEmail').value = 'ANA@finca.test'; e.campos('loginPassword').value = 'clave-correcta-123';
    e.campos('loginRememberMe').checked = true;
    await e.ctx.authManager.handleLogin(ev);
    assert.strictEqual(e.ctx.state.currentSession.profileType, 'ganadero');
    assert.strictEqual(e.ctx.state.currentSession.role, 'user');
    assert.ok(!e.almacen.sauyultech_session.includes('clave-correcta-123'));
    assert.deepStrictEqual(JSON.parse(e.almacen.sauyultech_remembered_credentials), { email: 'ana@finca.test' });
    assert.ok(e.nav.includes('inicio'));
  });

  await prueba('cuenta suspendida: se cierra la sesión y se rechaza', async () => {
    const e = crearEntorno({ perfiles: [Object.assign({}, PERFIL, { estado: 'SUSPENDIDO' })] });
    e.campos('loginEmail').value = 'ana@finca.test'; e.campos('loginPassword').value = 'clave-correcta-123';
    await e.ctx.authManager.handleLogin(ev);
    assert.strictEqual(e.ctx.state.currentSession, null);
    assert.strictEqual(e.llamadas.signOut, 1);
  });

  await prueba('registro: rechaza superadmin y contraseñas cortas; envía metadatos', async () => {
    const e = crearEntorno();
    const llenar = (tipo, clave) => {
      Object.entries({ regName: 'Doddy', regEmail: 'doddy@finca.test', regProfileType: tipo, regPassword: clave, regPasswordConfirm: clave, regFarm: 'UNAN' })
        .forEach(([k, v]) => { e.campos(k).value = v; });
    };
    llenar('superadmin', 'clave-larga-1'); await e.ctx.authManager.handleRegister(ev);
    llenar('ganadero', 'corta'); await e.ctx.authManager.handleRegister(ev);
    assert.strictEqual(e.llamadas.signUp.length, 0);
    llenar('ganadero', 'clave-larga-1'); await e.ctx.authManager.handleRegister(ev);
    assert.strictEqual(e.llamadas.signUp.length, 1);
    assert.strictEqual(e.llamadas.signUp[0].options.data.tipo_perfil, 'ganadero');
    assert.strictEqual(e.ctx.authManager.subvista, 'login'); // requiere confirmar correo
  });

  await prueba('guardar bovinos: upsert por (propietario,id) con perfil en "datos"', async () => {
    const e = crearEntorno({ sesion: { user: { id: 'u1' } } });
    const perfil = { id: 'SYT-BOV-001', nombre: 'Luna', raza: 'Brahman', sexo: 'H', rfid: '982000000000001' };
    const r = await e.ctx.firebaseSync.saveBovinos([{ id: 'SYT-BOV-001', name: 'Luna', collarId: 'Sin collar', perfil }]);
    assert.strictEqual(r.error, null);
    const { filas, opciones } = e.llamadas.upsert[0];
    assert.strictEqual(opciones.onConflict, 'propietario,id');
    assert.strictEqual(filas[0].collar_id, null);
    assert.strictEqual(filas[0].rfid, '982000000000001');
    assert.strictEqual(filas[0].datos, perfil);
    assert.ok(!('perfil' in filas[0].ficha));
  });

  await prueba('sin sesión no se escribe en la nube', async () => {
    const e = crearEntorno();
    const r = await e.ctx.firebaseSync.saveBovinos([{ id: 'X', name: 'X' }]);
    assert.ok(r.error);
    assert.strictEqual(e.llamadas.upsert.length, 0);
  });

  await prueba('leer bovinos reconstruye el hato con su perfil', async () => {
    const e = crearEntorno({ sesion: { user: { id: 'u1' } }, bovinos: [{ id: 'SYT-BOV-002', nombre: 'Canela', collar_id: 'Collar_02', datos: { id: 'SYT-BOV-002', sexo: 'H' }, ficha: { temp: '38.6', status: 'NORMAL', lat: 12.8, lng: -85.9 } }] });
    await e.ctx.firebaseSync.syncBovines();
    const c = e.ctx.state.cowsList[0];
    assert.strictEqual(c.name, 'Canela');
    assert.strictEqual(c.collarId, 'Collar_02');
    assert.strictEqual(c.perfil.sexo, 'H');
  });

  await prueba('telemetría: filas de telemetria_collares llegan al procesador de collares', async () => {
    const e = crearEntorno({ sesion: { user: { id: 'u1' } }, telemetria: [{ collar_id: 'Collar_01', temperatura: '40.10', ir: 124500, rojo: 118200, estado: 'ALERTA_TERMICA', latitud: null, longitud: null }] });
    await e.ctx.firebaseTelemetryService.fetchLiveTelemetry();
    const d = e.ctx.firebaseTelemetryService.procesado.Collar_01;
    assert.strictEqual(d.temperatura, 40.1);
    assert.strictEqual(d.ir, 124500);
    assert.strictEqual(e.ctx.firebaseTelemetryService.dbAuth, undefined);
  });

  await prueba('sin conexión: la sesión guardada usa la copia local del perfil', async () => {
    const e = crearEntorno({ sesion: { user: { id: 'u1' } }, redCaida: true });
    e.almacen.sauyultech_session = JSON.stringify({ id: 'u1', name: 'Ana', profileType: 'ganadero', role: 'user' });
    await e.ctx.authManager.checkStoredSession();
    assert.strictEqual(e.ctx.state.currentSession.name, 'Ana');
  });

  await prueba('administrador: baja lógica de usuarios (estado ELIMINADO)', async () => {
    const e = crearEntorno({ sesion: { user: { id: 'admin' } } });
    e.ctx.state.currentSession = { role: 'superadmin' };
    await e.ctx.firebaseSync.deleteUser('Ana@Finca.test');
    // JSON: los objetos nacen en otro contexto vm y no comparten prototipo
    assert.strictEqual(JSON.stringify(e.llamadas.update[0].cambios), '{"estado":"ELIMINADO"}');
    assert.strictEqual(JSON.stringify(e.llamadas.update[0].filtros[0]), '["eq","email","ana@finca.test"]');
  });

  console.log(`\n${pasadas} pruebas pasadas.`);
})().catch(err => { console.error('❌', err); process.exit(1); });
