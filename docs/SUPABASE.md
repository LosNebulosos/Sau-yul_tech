# Supabase — creación y conexión (rama `demo-unan-pecuario`)

En esta rama Supabase sustituye a Firebase Firestore y Realtime Database. Firebase Hosting sigue siendo solo el servidor de archivos de la web.

## 1. Crear el proyecto (lo hace el director)

1. Entrar a <https://supabase.com/dashboard> → **New project**.
2. Nombre: `sau-yul-tech-demo-unan`. Región: la más cercana disponible (p. ej. *East US*). Plan gratuito es suficiente para la demo.
3. Guardar la contraseña de la base de datos en un gestor de contraseñas. No se usa en la web.

## 2. Crear las tablas

1. **SQL Editor → New query**.
2. Pegar todo `supabase/migrations/20261201000000_esquema_inicial.sql` → **Run**.
3. Debe terminar sin errores. Crea: `perfiles`, `bovinos`, `traspasos`, `dispositivos`, `telemetria_collares`, `lecturas_collares`, con RLS activo en todas.

## 3. Autenticación

- **Authentication → Sign In / Providers → Email**: activo.
- **Confirm email**: para la demo puede desactivarse (el registro entra directo). Si queda activo, cada persona confirma desde su correo.
- **Authentication → URL Configuration**: *Site URL* = `https://sauyultech.web.app`; *Redirect URLs* = `https://sauyultech.web.app/**` y `http://localhost:5178/**` (ya configurado en el proyecto `sau-yul-tech`).

## 4. Conectar la web

**Project Settings → API** (o el botón **Connect**). Copiar:

- *Project URL* → `url` en `supabase-config.js`
- clave *anon* / *publishable* → `anonKey` en `supabase-config.js`

**Nunca** usar la clave *service_role* / *secret* en la web ni en el firmware.

## 5. Primer administrador

Registrarse en la web con el correo del administrador y luego, en el SQL Editor:

```sql
update public.perfiles set rol = 'superadmin', tipo_perfil = 'superadmin'
where email = 'correo-del-admin@dominio.com';
```

Nadie puede darse rol de administrador desde la web.

## 6. Collares y gateway (ESP32)

1. Por cada gateway o collar Wi-Fi, en el SQL Editor:
   ```sql
   select public.crear_dispositivo('Gateway finca UNAN');
   ```
   Devuelve un token una sola vez. Copiarlo.
2. En el `.ino` (`firmware/esp32_gateway_receptor_supabase/` o `firmware/esp32_collar_wifi_supabase/`) completar `WIFI_SSID`, `WIFI_PASSWORD`, `SUPABASE_URL`, `SUPABASE_ANON_KEY` y `DEVICE_TOKEN`. **No subir esos valores a GitHub.**
3. El `COLLAR_ID` (p. ej. `Collar_01`) debe coincidir con el `collarId` del perfil bovino.
4. Prueba sin hardware (simula una lectura):
   ```sql
   select public.registrar_lectura('<token>', 'Collar_01', 38.7, 124500, 118200, true, 'NORMAL');
   select * from public.telemetria_collares;
   ```
5. Revocar un dispositivo: `update public.dispositivos set activo = false where nombre = '…';`

## Qué guarda cada tabla

| Tabla | Contenido | Quién lee / escribe |
|---|---|---|
| `perfiles` | Datos de cada cuenta (nombre, finca, tipo, rol, estado) | Cada usuario el suyo; admin todos |
| `bovinos` | Perfil completo (`datos`) y ficha de la plataforma (`ficha`) | Dueño y admin; veterinarios leen |
| `traspasos` | Cartas oficiales de traspaso y movimientos | Dueño y admin |
| `telemetria_collares` | Última lectura de cada collar | Usuarios con sesión leen; escriben solo los ESP32 con token |
| `lecturas_collares` | Historial de lecturas | Igual que la anterior |
| `dispositivos` | Hash del token de cada ESP32 | Solo admin |

## Limitaciones conocidas

- El Eco-Mercado (oculto en esta rama) sigue guardándose solo en el navegador.
- `backend/server.js` y `netlify/functions/api.js` (servidores alternos, no usados por la web publicada) aún hablan con Firebase RTDB.
- El firmware usa HTTPS sin verificar certificado (`setInsecure`). Para producción, cargar el certificado raíz.
- Las cuentas de Firebase no se migran: cada persona se registra de nuevo.
