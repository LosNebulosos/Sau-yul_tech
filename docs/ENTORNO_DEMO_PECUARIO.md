# Entorno de demostración pecuario — Finca El Porvenir (ficticia)

> **Todos los datos de este entorno son sintéticos.** No provienen de sensores físicos, de animales reales ni de una investigación en finca. Los resultados de pruebas de este documento son pruebas de **software**.

Rama `demo-unan-pecuario`. No modifica `main`, las credenciales, los collares reales (`Collar_XX`) ni datos de producción. Los collares del entorno usan otros identificadores (`DEMO-COL-XX`).

## 1. Esquema de datos

### 1.1 Lectura de telemetría (cada 15 min, por bovino)

| Campo | Tipo | Unidad | Origen | ¿Lo mide el hardware actual? |
|---|---|---|---|---|
| `ts` | fecha-hora | America/Managua (UTC−6) | derivado | Sí (NTP del ESP32) |
| `temp` | número (2 decimales) | °C, temperatura **superficial** | sensor simulado | **Sí** (MAX30205) |
| `act` | entero 0–100 | índice | **estimado** | No (no hay acelerómetro) |
| `desp` | entero | m / 15 min | estimado (de la posición) | No |
| `lat`, `lng` | número (6 decimales) | grados | sensor simulado | No (no hay GPS) |
| `bat` | entero | % | sensor simulado | No (no se mide la batería) |
| `rssi` | entero | dBm | sensor simulado | **Sí** (`WiFi.RSSI()`) |
| `solar` | entero | mW | sensor simulado | No (no hay panel ni medición) |
| `con` | 0/1 | — | derivado | **Sí** (llegada de la lectura) |
| `origen` | texto | `sintetico` | metadato | — |

Si `con = 0` (sin señal), los demás valores quedan vacíos y se conserva la **última ubicación conocida**.

### 1.2 Registro diario (900 = 15 bovinos × 60 días)

Un bloque por bovino y día (clave `[animal, dia]`), con las 96 lecturas en columnas y un resumen: `lecturas`, `conSenal`, `tempProm/Max/Min`, `actProm`, `despKm`, `horasDescanso`, `horasSinSenal`, `batMin`, `lecturasFuera`.

### 1.3 Perfil del bovino

Formato `sauyultech-bovinos` v1 (ver `data/bovinos_unan.schema.json`) más estas extensiones: `pesajes[]`, `produccionLeche[]` (con `descartada`), `movimientosPotrero[]`, `observacionesProductor[]`, `dispositivo`, `qr`, `origen`. Cada registro manual lleva `fuente: "registro-manual-sintetico"`.

### 1.4 Alerta / episodio

`{ bovinoId, nombre, codigo, categoria (sanitaria | reproductiva | seguridad | dispositivo), nivel (alta | media | info), desde, hasta, activo, valor, mensaje, recomendacion, fuente }`.

Códigos: `TEMP_SUPERFICIAL_ELEVADA`, `ACTIVIDAD_BAJA`, `POSIBLE_CELO`, `ACTIVIDAD_ELEVADA`, `MOVIMIENTO_NOCTURNO`, `FUERA_PERIMETRO`, `FUERA_ZONA_PASTOREO`, `SIN_SENAL`, `BATERIA_BAJA`, `RECUPERACION`, `PERDIDA_PESO`. Además se mantienen las alertas del perfil (vacuna o desparasitación vencida o próxima, parto próximo, diagnóstico de gestación pendiente, días abiertos, condición corporal, periodo de retiro). Ninguna emite un diagnóstico: todas recomiendan una revisión presencial.

## 2. Mecanismo de generación

- `demo-datos.js`: generador **determinista**. La semilla `SAU-EL-PORVENIR-2026-v1` produce siempre los mismos datos; no usa `Math.random`.
- Modelo:
  - Patrón diario de pastoreo (amanecer y tarde) y descanso (mediodía y noche).
  - Ordeño a las 05:00 y 15:00 para las vacas en producción.
  - Rotación de potreros cada 7 días a las 07:00.
  - Paseo con memoria alrededor del área de pastoreo, contenido por la cerca.
  - Temperatura con ciclo diario, nubosidad y actividad.
  - Batería con consumo continuo y recarga solar diurna.
  - Señal según la distancia al gateway del corral.
- Cada lectura depende de la anterior (posición y batería). Generar por partes produce exactamente lo mismo que generar de una vez (comprobado en las pruebas).
- `demo-motor.js`:
  - IndexedDB `sauyultech-demo-pecuario` con dos almacenes: `dias` (registros diarios) y `meta` (estado del motor).
  - Primer uso: genera el histórico.
  - Después: lo lee y, si el motor está **activo**, cada 20 s comprueba si hay un nuevo intervalo de 15 min y lo genera.
  - Al reanudarlo (o al reabrir con el motor activo), completa los intervalos pendientes hasta la hora actual.
  - Nunca genera lecturas futuras. No hay duplicados: cada slot tiene una posición fija dentro de su registro diario.
- `demo-alertas.js`: compara cada lectura con el patrón del propio animal a la misma hora en los 7 días previos.
- `tools/generar-dataset.js`: genera `data/bovinos_unan.json` y, con `--telemetria DIR`, exporta `telemetria_el_porvenir.csv` (86.400 filas), `resumen_diario.csv` (900 filas) y `metadatos.json`.

### Escenarios programados (horas de Managua)

| Bovino | Escenario |
|---|---|
| SYT-BOV-001 Luna | Gestante; parto estimado el 13/12/2026; reducción progresiva de actividad (preparto). |
| SYT-BOV-002 Canela | Celos el 17/10, 7/11 y 28/11 (actividad alta); inseminada el 29/11. |
| SYT-BOV-003 Estrella | Seguimiento de gestación (parto estimado el 30/03/2027). |
| SYT-BOV-004 Sultán | Toro: aumenta su actividad y sigue a la vaca en celo. |
| SYT-BOV-005 Mora | Temperatura superficial elevada y baja actividad del 18 al 21/11; revisión veterinaria el 19/11; leche descartada hasta el 26/11; recuperación. |
| SYT-BOV-006 Paloma | Vacuna contra la rabia vencida (24/11); posible celo en curso desde el 01/12 a las 15:00. |
| SYT-BOV-007 Negra | Pérdida de peso (431 → 418 → 404 kg); actividad en descenso; revisión pendiente. |
| SYT-BOV-008 Chispa | Fuga el 30/11: sale del perímetro a las 02:45 por la cerca este y regresa a las 04:00. |
| SYT-BOV-009 Bonita | Collar sin señal del 26/11 de 10:00 a 16:00; recuperación de la señal. |
| SYT-BOV-010 Pinta | Parto el 08/10; curva de lactancia ascendente. |
| SYT-BOV-011 Rubia | Servida el 26/10; diagnóstico de gestación pendiente. |
| SYT-BOV-012 Perla | Primer celo el 15/11 (novilla). |
| SYT-BOV-013 Trueno | Destete el 20/10 (inquietud de 3 días); aumento de peso. |
| SYT-BOV-014 Dulce | Seca y gestante (parto en enero). |
| SYT-BOV-015 Gitana | Panel solar sucio desde el 10/11: la batería baja al 15 % el 01/12; perturbación nocturna el 22/11 de 01:00 a 02:30. |

## 3. Formato de importación JSON

Es el mismo `sauyultech-bovinos` v1 (ver `docs/DEMO_UNAN_PECUARIO.md` y `data/bovinos_unan.schema.json`). El archivo de los 15 bovinos es `data/bovinos_unan.json`, generado con `node tools/generar-dataset.js`. Incluye el bloque `meta` con el origen sintético, la semilla y las fuentes de cada variable.

## 4. Identificadores de los 15 bovinos

| ID | Nombre | Raza | Sexo | Nacimiento | Peso (30/11) | Estado reproductivo | Arete | RFID (ficticio) | Collar |
|---|---|---|---|---|---|---|---|---|---|
| SYT-BOV-001 | Luna | Pardo Suizo × Brahman | H | 2020-04-12 | 484 kg | gestante | EP-001 | 558000000100001 | DEMO-COL-01 |
| SYT-BOV-002 | Canela | Reyna (criollo nicaragüense) | H | 2021-02-20 | 397 kg | servida | EP-002 | 558000000100038 | DEMO-COL-02 |
| SYT-BOV-003 | Estrella | Brahman | H | 2019-09-03 | 522 kg | gestante | EP-003 | 558000000100075 | DEMO-COL-03 |
| SYT-BOV-004 | Sultán | Brahman | M | 2018-11-15 | 826 kg | no aplica | EP-004 | 558000000100112 | DEMO-COL-04 |
| SYT-BOV-005 | Mora | Pardo Suizo | H | 2020-10-01 | 441 kg | lactando | EP-005 | 558000000100149 | DEMO-COL-05 |
| SYT-BOV-006 | Paloma | Holstein × Brahman | H | 2022-01-18 | 405 kg | lactando | EP-006 | 558000000100186 | DEMO-COL-06 |
| SYT-BOV-007 | Negra | Reyna (criollo nicaragüense) | H | 2016-05-30 | 404 kg | vacía | EP-007 | 558000000100223 | DEMO-COL-07 |
| SYT-BOV-008 | Chispa | Brahman × Pardo Suizo | H | 2024-03-10 | 313 kg | vacía | EP-008 | 558000000100260 | DEMO-COL-08 |
| SYT-BOV-009 | Bonita | Pardo Suizo | H | 2021-07-07 | 449 kg | servida | EP-009 | 558000000100297 | DEMO-COL-09 |
| SYT-BOV-010 | Pinta | Holstein × Brahman | H | 2019-12-01 | 457 kg | lactando | EP-010 | 558000000100334 | DEMO-COL-10 |
| SYT-BOV-011 | Rubia | Simbrah | H | 2020-06-22 | 507 kg | servida | EP-011 | 558000000100371 | DEMO-COL-11 |
| SYT-BOV-012 | Perla | Reyna (criollo nicaragüense) | H | 2024-08-02 | 284 kg | vacía | EP-012 | 558000000100408 | DEMO-COL-12 |
| SYT-BOV-013 | Trueno | Brahman × Pardo Suizo | M | 2025-09-28 | 250 kg | no aplica | EP-013 | 558000000100445 | DEMO-COL-13 |
| SYT-BOV-014 | Dulce | Pardo Suizo | H | 2017-03-14 | 531 kg | seca (gestante) | EP-014 | 558000000100482 | DEMO-COL-14 |
| SYT-BOV-015 | Gitana | Reyna × Brahman | H | 2021-11-11 | 416 kg | vacía | EP-015 | 558000000100519 | DEMO-COL-15 |

El prefijo 558 de los RFID es el código ISO 3166 de Nicaragua; los números son inventados.

## 5. Contenido de los cinco QR

Cada QR contiene solo una URL: corrección de errores M o superior, UTF-8 y, debajo, el ID y el nombre impresos.

| QR | Contenido |
|---|---|
| Luna | `https://sauyultech.web.app/#bovino/SYT-BOV-001` |
| Canela | `https://sauyultech.web.app/#bovino/SYT-BOV-002` |
| Mora | `https://sauyultech.web.app/#bovino/SYT-BOV-005` |
| Chispa | `https://sauyultech.web.app/#bovino/SYT-BOV-008` |
| Bonita | `https://sauyultech.web.app/#bovino/SYT-BOV-009` |

Válidos cuando esta versión esté publicada en `sauyultech.web.app`. Aún no lo está: la publicación requiere la autorización del equipo.

## 6. Variables compatibles con el hardware actual

- **Medibles hoy:**
  - Temperatura superficial (MAX30205).
  - Señales ópticas IR y roja (MAX30105, sin calibrar para el pulso bovino).
  - Intensidad de señal Wi-Fi (RSSI).
  - Estado de conexión y hora de la última lectura (NTP).
- **No medibles hoy:**
  - Actividad (requiere un acelerómetro, p. ej. MPU-6050).
  - Ubicación GPS (requiere un módulo GPS).
  - Nivel de batería (requiere un divisor de voltaje en el ADC).
  - Recarga solar (requiere panel y medición).

En el panel, estas variables se marcan como "Estimado" o "Sensor (simulado)".

## 7. Arquitectura

```
demo-datos.js (generador)  ─┐
demo-alertas.js (episodios) ├─► demo-motor.js ─► IndexedDB (dias, meta)
bovinos-core.js (perfiles)  ─┘          │
                                        ▼
                     demo-panel.js (#app-panel-pecuario) ─► Leaflet (mapa), SVG (gráficas)
sw.js (caché de la aplicación) ─► funciona sin conexión
Supabase: cuentas e inicio de sesión (la telemetría sintética se queda en el dispositivo)
```

## 8. URL

- Local: `http://localhost:5178/#app-panel-pecuario` (`node tests/servidor-local.js 5178`).
- Publicación prevista (pendiente de autorización): `https://sauyultech.web.app/#app-panel-pecuario`.

## 9. Pruebas de rendimiento (software; medidas reales, 02/12/2026)

| Prueba | Resultado |
|---|---|
| Generar el histórico (86.400 lecturas) en Node | 160–320 ms (pruebas); 1.005 ms en la exportación (primera ejecución) |
| Primer arranque en el navegador: generación | 837 ms |
| Escritura en IndexedDB (900 registros diarios) | 168 ms |
| Análisis de alertas (15 bovinos, 60 días) | 305–516 ms |
| Primer arranque total | 1,56 s |
| Reapertura (lectura de IndexedDB + análisis) | 541–650 ms (lectura: 52–163 ms) |
| Motor continuo: 2 intervalos pendientes (30 lecturas) | 6 ms |
| Motor continuo en vivo: lectura de las 00:30 del 02/12 (15 lecturas) | 13 ms; generada a las 00:30, ni antes ni duplicada |
| Render por pestaña (4 filtros × 8 pestañas) | 1–21 ms |
| Render de la ficha individual (15 bovinos × 4 filtros) | ≤ 10 ms |
| Espacio en IndexedDB | 4,0 MB |
| Caché del service worker | 44,7 MB (antes de la optimización: 140 MB) |
| Exportación CSV de 60 días | 10,4 MB, 86.400 filas |
| Pruebas automáticas | generador 13/13, núcleo de perfiles 12/12, capa Supabase 11/11 |

## 10. Funcionamiento sin conexión

- Con el servidor apagado:
  - La aplicación se cargó desde la caché del service worker.
  - El panel mostró el historial completo desde IndexedDB y abrió las fichas.
  - La sesión siguió activa.
- Al **cerrar la pestaña y abrir otra** sin servidor, se cargó el mismo historial (misma fecha de creación y 86.430 lecturas) en 650 ms.
- Al recargar con conexión, el historial no se reinicia.
- Limitaciones:
  - El mapa satelital necesita conexión para los mosaicos.
  - La primera visita necesita conexión para descargar la aplicación.
  - No se probó en modo avión en un teléfono: queda para Doddy.

## 11. Archivos

- **Nuevos:**
  - `demo-datos.js`, `demo-alertas.js`, `demo-motor.js`, `demo-panel.js`, `demo-panel.css`
  - `tools/generar-dataset.js`, `data/bovinos_unan.json`, `tests/demo-datos.test.js`, este documento.
- **Modificados:**
  - `index.html`: carga de los archivos y fuente Montserrat.
  - `demo-unan.js`: instalación local de los perfiles, redirecciones y ficha QR con el origen sintético.
  - `sw.js`: precarga y caché acotada.
  - `build.js`: archivos que se publican.

## 12. Recuperar la versión anterior

1. **Código:** `git switch main` vuelve a la versión original. Respaldo previo a todo el trabajo: `git checkout respaldo-main-2026-12-01`. Para volver a la versión de la rama anterior a este entorno: `git checkout 31e46cf`.
2. **Datos del navegador:** en la consola, `demoMotor.reiniciar()` borra y regenera el entorno. También se puede borrar la base `sauyultech-demo-pecuario` (Herramientas de desarrollo → Aplicación → IndexedDB). Para desactivar la capa de demostración: `localStorage.setItem('sau_demo_unan','off')`.
3. **Sitio publicado:** Firebase Console → Hosting → sitio `sauyultech` → historial de versiones → **Revertir** a la versión anterior. El sitio `ecomercado-clientes.web.app` es independiente y no se toca.
