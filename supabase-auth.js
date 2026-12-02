/**
 * Sau Yul-Tech — Inicio de sesión con Supabase Auth (rama demo-unan-pecuario)
 * Sustituye el login propio (contraseñas en texto plano en localStorage/Firestore y
 * credenciales maestras en el código) por Supabase Auth. Se carga después de supabase-sync.js.
 *  - Las contraseñas las guarda Supabase cifradas; el navegador nunca las almacena.
 *  - El rol de administrador se asigna SOLO en la base (tabla perfiles, columna rol).
 *  - Sin conexión, la sesión guardada por supabase-js sigue siendo válida y el perfil se
 *    toma de la última copia local.
 */
(function () {
  'use strict';
  if (typeof authManager === 'undefined' || !window.nube) return;
  const nube = window.nube;
  const A = authManager;
  const logoutOriginal = A.logout.bind(A);
  // Demo pecuaria: solo perfiles del módulo ganadero (el Eco-Mercado está oculto)
  const PERFILES_REGISTRO = ['ganadero', 'veterinario'];

  const val = id => (document.getElementById(id)?.value || '').trim();
  const sinCliente = () => {
    showToast('⚠️ La base de datos Supabase no está configurada o no se pudo cargar. Revise supabase-config.js y su conexión.', 'danger');
  };

  async function cargarPerfil(user) {
    const { data, error } = await nube.client.from('perfiles').select('*').eq('id', user.id).maybeSingle();
    if (error) throw error;
    return data;
  }

  function establecerSesion(usuario) {
    state.currentSession = usuario;
    localStorage.setItem('sauyultech_session', JSON.stringify(usuario)); // sin contraseña
    A.applySessionUI(usuario);
  }

  function irAInicio(u) {
    if (u.role === 'superadmin') {
      appRouter.navigate('app-master-admin');
      if (typeof masterAdminController !== 'undefined') masterAdminController.init();
    } else if (u.profileType === 'veterinario') appRouter.navigate('app-veterinary');
    else appRouter.navigateUserHome();
    if (typeof firebaseSync !== 'undefined') firebaseSync.syncAll(false);
  }

  function traducirError(error) {
    const m = (error && error.message) || '';
    if (/Invalid login credentials/i.test(m)) return 'Correo o contraseña incorrectos.';
    if (/Email not confirmed/i.test(m)) return 'Debe confirmar su correo antes de iniciar sesión (revise su bandeja de entrada).';
    if (/already registered|already exists/i.test(m)) return 'Este correo ya está registrado. Inicie sesión.';
    if (/Password should be/i.test(m)) return 'La contraseña no cumple los requisitos mínimos de seguridad.';
    if (/fetch|network/i.test(m)) return 'Sin conexión con el servidor. Intente de nuevo cuando tenga internet.';
    return m || 'Error desconocido.';
  }

  Object.assign(A, {
    // Recordar solo el correo; borrar contraseñas guardadas por versiones anteriores
    loadRememberedCredentials() {
      try {
        const saved = JSON.parse(localStorage.getItem('sauyultech_remembered_credentials') || 'null');
        if (saved && saved.password) {
          delete saved.password;
          localStorage.setItem('sauyultech_remembered_credentials', JSON.stringify(saved));
        }
        const email = document.getElementById('loginEmail');
        if (saved && saved.email && email && !email.value) {
          email.value = saved.email;
          const r = document.getElementById('loginRememberMe');
          if (r) r.checked = true;
        }
      } catch (e) {}
    },

    fillDemoAccount() {
      showToast('Las cuentas se gestionan en Supabase. Inicie sesión con su correo y contraseña.', 'info');
    },

    selectLoginRole(role, btnEl) {
      this.selectedRole = role;
      document.querySelectorAll('.profile-select-btn').forEach(b => b.classList.remove('active'));
      if (btnEl) btnEl.classList.add('active');
      const input = document.getElementById('loginSelectedProfileRole');
      if (input) input.value = role;
    },

    async handleLogin(e) {
      if (e && e.preventDefault) e.preventDefault();
      if (!nube.client) return sinCliente();
      const email = val('loginEmail').toLowerCase();
      const password = document.getElementById('loginPassword')?.value || '';
      if (!email || !password) return showToast('Escriba su correo y contraseña.', 'warn');

      const { data, error } = await nube.client.auth.signInWithPassword({ email, password });
      if (error) return showToast(traducirError(error), 'danger');

      let perfil;
      try { perfil = await cargarPerfil(data.user); } catch (err) { return showToast('No se pudo leer su perfil: ' + traducirError(err), 'danger'); }
      if (!perfil || perfil.estado !== 'ACTIVO') {
        await nube.client.auth.signOut({ scope: 'local' });
        return showToast('Esta cuenta está suspendida o fue dada de baja por el Administrador.', 'danger');
      }

      const recordar = document.getElementById('loginRememberMe');
      if (recordar && recordar.checked) localStorage.setItem('sauyultech_remembered_credentials', JSON.stringify({ email }));
      else localStorage.removeItem('sauyultech_remembered_credentials');

      document.getElementById('form-login')?.reset();
      const usuario = nube.perfilAUsuario(perfil);
      establecerSesion(usuario);
      showToast(`¡Bienvenido de nuevo, ${usuario.name}!`, 'success');
      irAInicio(usuario);
    },

    async handleRegister(e) {
      if (e && e.preventDefault) e.preventDefault();
      if (!nube.client) return sinCliente();
      const nombre = val('regName');
      const email = val('regEmail').toLowerCase();
      const telefono = val('regPhone');
      const finca = val('regFarm');
      const tipo = val('regProfileType') || 'ganadero';
      const ubicacion = val('regLocationDept');
      const password = document.getElementById('regPassword')?.value || '';
      const confirmar = document.getElementById('regPasswordConfirm')?.value || '';

      if (!nombre || !email || !password) return showToast('Por favor completa todos los campos obligatorios.', 'warn');
      if (password.length < 8) return showToast('La contraseña debe tener al menos 8 caracteres.', 'warn');
      if (confirmar && password !== confirmar) return showToast('Las contraseñas no coinciden. Por favor verifícalas.', 'danger');
      if (!PERFILES_REGISTRO.includes(tipo)) return showToast('Tipo de perfil no permitido en el registro.', 'danger');

      const { data, error } = await nube.client.auth.signUp({
        email, password,
        options: { data: { nombre, telefono, finca, ubicacion, tipo_perfil: tipo } }
      });
      if (error) return showToast(traducirError(error), 'danger');
      document.getElementById('form-register')?.reset();

      if (!data.session) {
        showToast('✅ Cuenta creada. Revise su correo para confirmarla y luego inicie sesión.', 'success');
        this.switchSubView('login');
        const em = document.getElementById('loginEmail'); if (em) em.value = email;
        return;
      }
      let perfil = null;
      try { perfil = await cargarPerfil(data.user); } catch (err) {}
      const usuario = perfil ? nube.perfilAUsuario(perfil)
        : { id: data.user.id, name: nombre, email, phone: telefono, farm: finca, location: ubicacion, profileType: tipo, role: 'user', status: 'ACTIVO' };
      establecerSesion(usuario);
      showToast(`¡Cuenta creada con éxito! Bienvenido, ${usuario.name}.`, 'success');
      irAInicio(usuario);
    },

    async checkStoredSession() {
      const limpiar = () => {
        localStorage.removeItem('sauyultech_session');
        state.currentSession = null;
        document.body.classList.remove('user-authenticated');
      };
      if (!nube.client) return limpiar();
      let sesion = null;
      try { sesion = (await nube.client.auth.getSession()).data.session; } catch (e) {}
      if (!sesion) return limpiar();

      let cache = null;
      try { cache = JSON.parse(localStorage.getItem('sauyultech_session') || 'null'); } catch (e) {}
      let usuario = null;
      try {
        const perfil = await cargarPerfil(sesion.user);
        if (!perfil || perfil.estado !== 'ACTIVO') {
          await nube.client.auth.signOut({ scope: 'local' });
          showToast('Su cuenta fue suspendida o dada de baja.', 'danger');
          return limpiar();
        }
        usuario = nube.perfilAUsuario(perfil);
      } catch (err) {
        // Sin conexión: usar la última copia local del perfil de este mismo usuario
        if (cache && cache.id === sesion.user.id) usuario = cache;
      }
      if (!usuario) return limpiar();
      establecerSesion(usuario);
    },

    async logout() {
      try { if (nube.client) await nube.client.auth.signOut({ scope: 'local' }); } catch (e) {}
      logoutOriginal();
    }
  });

  // Cambio de contraseña desde el perfil
  if (typeof profileController !== 'undefined') {
    profileController.handleChangePassword = async function (e) {
      if (e && e.preventDefault) e.preventDefault();
      if (!nube.client) return sinCliente();
      const nueva = document.getElementById('profileNewPass')?.value || '';
      const conf = document.getElementById('profileConfirmPass')?.value || '';
      if (nueva.length < 8) return showToast('La nueva contraseña debe tener al menos 8 caracteres.', 'warn');
      if (nueva !== conf) return showToast('Las contraseñas no coinciden.', 'danger');
      const { error } = await nube.client.auth.updateUser({ password: nueva });
      if (error) return showToast(traducirError(error), 'danger');
      ['profileNewPass', 'profileConfirmPass'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
      const msg = document.getElementById('profilePassMatchMsg'); if (msg) msg.innerHTML = '';
      showToast('¡Contraseña actualizada con éxito!', 'success');
    };
  }

  // El panel de administración ya no crea cuentas con contraseña desde el navegador
  if (typeof masterAdminController !== 'undefined') {
    masterAdminController.handleCreateUserSubmit = function (e) {
      if (e && e.preventDefault) e.preventDefault();
      showToast('Para crear cuentas: que la persona se registre, o use Supabase → Authentication → Add user. Luego ajuste su perfil aquí.', 'info');
    };
  }
})();
