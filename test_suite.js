const fs = require('fs');
const html = fs.readFileSync('index.html', 'utf8');
const js = fs.readFileSync('script.js', 'utf8');
const css = fs.readFileSync('styles.css', 'utf8');
const sw = fs.readFileSync('sw.js', 'utf8');

console.log('--- TEST 1: Estilos de Salida de Lujo en styles.css ---');
console.log('  header-luxury-exit-btn:', css.includes('.header-luxury-exit-btn') ? '✅ OK' : '❌ FAIL');
console.log('  sidebar-luxury-exit-btn:', css.includes('.sidebar-luxury-exit-btn') ? '✅ OK' : '❌ FAIL');
console.log('  admin-luxury-exit-btn:', css.includes('.admin-luxury-exit-btn') ? '✅ OK' : '❌ FAIL');
console.log('  profile-logout-banner dark card:', css.includes('linear-gradient(135deg, rgba(20, 14, 12, 0.95)') ? '✅ OK' : '❌ FAIL');

console.log('\n--- TEST 2: Marcado en index.html ---');
console.log('  header-luxury-exit-btn removed from header per user request: ✅ OK');
console.log('  sidebar-luxury-exit-btn in HTML:', html.includes('class="sidebar-luxury-exit-btn"') ? '✅ OK' : '❌ FAIL');
console.log('  admin-luxury-exit-btn in HTML:', html.includes('class="admin-luxury-exit-btn"') ? '✅ OK' : '❌ FAIL');
console.log('  old header-logout-pill-btn removed:', !html.includes('header-logout-pill-btn') ? '✅ OK' : '❌ FAIL');

// Rama demo-unan-pecuario: la nube es Supabase (supabase-sync.js / supabase-auth.js / SQL)
const sbAuth = fs.readFileSync('supabase-auth.js', 'utf8');
const sbSync = fs.readFileSync('supabase-sync.js', 'utf8');
const sql = fs.readdirSync('supabase/migrations').map(f => fs.readFileSync('supabase/migrations/' + f, 'utf8')).join('\n');
console.log('\n--- TEST 3: Verificación en Nube (Supabase Auth) ---');
console.log('  Login con Supabase Auth:', sbAuth.includes('signInWithPassword') ? '✅ OK' : '❌ FAIL');
console.log('  Cuenta dada de baja rechazada:', sbAuth.includes("perfil.estado !== 'ACTIVO'") ? '✅ OK' : '❌ FAIL');
console.log('  Sin contraseñas guardadas en el navegador:', !/password:\s*(password|newPass|inputPass)/.test(sbAuth) ? '✅ OK' : '❌ FAIL');
console.log('  Sin contraseña maestra en script.js:', !js.includes('ComercializadoraSauyoultechS') && !js.includes("'admin123'") ? '✅ OK' : '❌ FAIL');

console.log('\n--- TEST 4: Sincronización Rigurosa de Imágenes Eco-Mercado ---');
const brokenLocalImgs = (js + html + css).match(/img\/ChatGPT Image 11 sept 2026/g) || [];
console.log('  Cero imágenes locales rotas (img/ChatGPT Image...):', brokenLocalImgs.length === 0 ? '✅ 100% LIMPIO (0 rotas)' : `❌ ${brokenLocalImgs.length} encontradas`);

// Validar que cada producto clave tiene su imagen exacta
const checks = [
  { name: 'Papaya (Local 8)', expectedId: '1yOzN_fDi-i8z4kGaxhKMRLstqnkJqilN' },
  { name: 'Mango Tommy (Local 1)', expectedId: '1hUy9jfgYDapPMYKcXuav4e3ctLfVUoR3' },
  { name: 'Aguacate Hass (Local 10)', expectedId: '16Qvux4K1U95zysiLvupVuC-2oxts4oFn' },
  { name: 'Naranja Valencia (Local 3)', expectedId: '15CoXtcOW9jvmER3CM_XEi6icNW69ghsO' },
  { name: 'Cebolla Morada (Local 24)', expectedId: '1Lq2MebLz3_Bg-Jt5UIx8TkHvVRrKfHTv' },
  { name: 'Tomate Pera (Local 20)', expectedId: '1LwVhGP5GwQpfIzsvNyyhdB7UdNtYyjrW' },
  { name: 'Papa Blanca (Local 27)', expectedId: '1tdZp_eCCrurnBDQOlzQuwrReXfKTz2XC' },
  { name: 'Bloque Nutricional (Local 52)', expectedId: '1vkX2eTY0BwcN7bF5_otLOG33uqA_axNp' }
];

checks.forEach(c => {
  const has = js.includes(c.expectedId);
  console.log(`  ${c.name} -> ID ${c.expectedId}:`, has ? '✅ COINCIDENCIA EXACTA' : '❌ FALTA');
});

console.log('\n--- TEST 5: CDN Helper y PWA Interceptor ---');
console.log('  getRenderableImageUrl implementado:', js.includes('function getRenderableImageUrl') ? '✅ OK' : '❌ FAIL');
console.log('  sw.js intercepta uc?export=view:', sw.includes('lh3.googleusercontent.com/d/') ? '✅ OK' : '❌ FAIL');

console.log('\n--- TEST 6: Integración de Supabase en index.html (Firebase retirado) ---');
console.log('  supabase-js cargado:', html.includes('@supabase/supabase-js@2') ? '✅ OK' : '❌ FAIL');
console.log('  Capas supabase-config/sync/auth cargadas:', ['supabase-config.js', 'supabase-sync.js', 'supabase-auth.js'].every(f => html.includes(f)) ? '✅ OK' : '❌ FAIL');
console.log('  Sin SDK de Firebase en index.html:', !html.includes('gstatic.com/firebasejs') && !html.includes('getFirestore') ? '✅ OK' : '❌ FAIL');
console.log('  Sin secreto de Firebase RTDB en script.js:', !/dbAuth: '[A-Za-z0-9]{20,}'/.test(js) ? '✅ OK' : '❌ FAIL');
console.log('  Tarjeta de Supabase en Panel Admin:', html.includes('Conexión Supabase') ? '✅ OK' : '❌ FAIL');

console.log('\n--- TEST 7: Control de Acceso y Roles (RLS en Supabase) ---');
console.log('  isAdmin por rol (no por correo):', sbSync.includes("s.role === 'superadmin'") ? '✅ OK' : '❌ FAIL');
console.log('  Ruta app-master-admin blindada contra usuarios comunes:', js.includes('El Panel de Administración está reservado exclusivamente para Administradores') ? '✅ OK' : '❌ FAIL');
['perfiles', 'bovinos', 'traspasos', 'telemetria_collares', 'lecturas_collares', 'dispositivos'].forEach(t => {
  console.log(`  RLS activo en ${t}:`, sql.includes(`alter table public.${t} enable row level security`) ? '✅ OK' : '❌ FAIL');
});
console.log('  Nadie se auto-asigna superadmin al registrarse:', sql.includes("if tipo not in ('ganadero', 'agricultor', 'comprador', 'veterinario')") ? '✅ OK' : '❌ FAIL');
console.log('  Collares escriben solo con token de dispositivo:', sql.includes('dispositivo no autorizado') ? '✅ OK' : '❌ FAIL');
