# Demo UNAN — Módulo Pecuario (rama `demo-unan-pecuario`)

Rama de demostración. No modifica `main` ni `ecomercado-clientes.web.app`.

**Publicada en <https://sauyultech.web.app>** (sitio propio de Firebase Hosting en el proyecto `ecomercado-clientes`; `firebase.json` de esta rama apunta solo a ese sitio).

- Módulo pecuario: `https://sauyultech.web.app/#app-ganadero` (requiere sesión).
- Contenido de cada QR: `https://sauyultech.web.app/#bovino/SYT-BOV-001` (no requiere sesión).
- Publicar de nuevo: `npm run deploy:hosting`.

## Qué cambia respecto a `main`

| Archivo | Cambio |
|---|---|
| `bovinos-core.js` (nuevo) | Validación del JSON de perfiles, alertas sanitarias/reproductivas, QR/RFID. Sin DOM; probado en Node. |
| `demo-unan.js` / `demo-unan.css` (nuevos) | Oculta el Eco-Mercado, panel de perfiles/alertas, ficha por QR, activa la lectura de collares, protege Firestore. |
| `data/bovinos_unan.ejemplo.json` (nuevo) | 3 perfiles **ficticios** solo para probar el formato. |
| `data/bovinos_unan.schema.json` (nuevo) | JSON Schema del formato `sauyultech-bovinos` v1. |
| `script.js` | Fusión collar→perfil (antes la telemetría borraba el hato), campo `ir` del gateway, simulación sin concatenar texto, mapa tolerante a falta de Leaflet sin red, `loading="lazy"` en imágenes. |
| `index.html` | Carga de los archivos demo, registro inmediato del service worker, `loading="lazy"`. |
| `sw.js` | Precarga de archivos demo, coincidencia en caché ignorando `?v=`, `index.html` como respaldo sin red. |
| `build.js` | Copia los archivos demo, `data/`, `icons/` y `logo.png` al directorio de publicación. |
| `tests/` (nuevo) | `bovinos-core.test.js` (12 pruebas) y `servidor-local.js`. |

## Probar en local

```
node tests/bovinos-core.test.js
node tests/servidor-local.js 5178
```
Abrir `http://localhost:5178`. Módulo pecuario: `#app-ganadero` (requiere sesión de ganadero). Ficha por QR: `#bovino/SYT-BOV-001` (no requiere sesión).

## Cargar los 15 perfiles

1. Guardar el archivo entregado como `data/bovinos_unan.json` (validar primero con el botón **Importar JSON**).
2. Botón **Cargar 15 perfiles oficiales**, o abrir cualquier URL `#bovino/…`: si el dispositivo no tiene perfiles, se cargan desde ese archivo.

Con sesión iniciada, los perfiles se guardan en Supabase (tabla `bovinos`) y se comparten entre dispositivos de la misma cuenta. También quedan en `localStorage` (`sauyultech_bovinos_unan`) para uso sin conexión.

## Base de datos

Esta rama ya no usa Firebase Firestore ni Realtime Database: todo va a **Supabase**. Instrucciones de creación y conexión en [SUPABASE.md](SUPABASE.md). Pruebas de la capa: `node tests/supabase-capa.test.js` (cliente simulado, sin red).

## Interruptores (por navegador)

- Desactivar la capa demo: `localStorage.setItem('sau_demo_unan','off')`

## Revertir

Todo vive en esta rama. Para volver a `main`: `git switch main`. Respaldo previo: tag `respaldo-main-2026-12-01`.
