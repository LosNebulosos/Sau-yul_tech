# Sau Yul-Tech | Guion para el stand y lista de prueba

**Frase de apertura:** En una finca, encontrar la ficha correcta del animal no debería hacerte perder tiempo. Escaneá este QR y conocé a Luna.

## Demostración en un minuto

1. Abrí la portada pública y elegí **Ver la ficha de Luna**, o escaneá la tarjeta.
2. Mostrá la identificación y explicá que es una ficha de ejemplo. La ficha pública no muestra registros del hato privado.
3. En una sesión de demostración autorizada, abrí el panel pecuario. Mostrá el historial y una alerta con su motivo. La alerta orienta una revisión; no es un diagnóstico.
4. Cerrá con el valor para fincas pequeñas y medianas: historial a mano, trazabilidad y una pista de qué animal revisar primero.

## Qué podemos demostrar y qué falta validar

| Disponible para la demo | Pendiente de validación |
| --- | --- |
| 15 bovinos ficticios y 60 días de historial sintético | Medir tiempos de apertura por QR en teléfonos y en condiciones de campo |
| Inventario, fichas, historial y avisos de ejemplo | Validar alcance, autonomía, resistencia de la carcasa y geolocalización reales |
| Prototipo compatible con temperatura superficial de contacto | Establecer desempeño del sensor sobre animales y alcance operativo del enlace |

No presentar las lecturas simuladas como mediciones de campo ni los resultados del prototipo como diagnósticos. La vista satelital y la sincronización con la nube requieren conexión.

## Prueba de salida de la web

- `npm run build`, `node --test tests/*.test.js` y `git diff --check` antes de publicar.
- Esta rama prepara Firebase Hosting para el sitio `sauyultech`. No publicar en `ecomercado-clientes`.
- Abrir los cinco QR desde una sesión limpia: Luna (001), Canela (002), Mora (005), Chispa (008) y Bonita (009). Confirmar el nombre, la leyenda de demo y que se conserva el enlace de la ficha.
- Cargar online en Android, esperar que termine de cargar, pasar a modo avión con Wi-Fi apagado, cerrar y abrir el navegador. Comprobar ficha e historial preparado sin contar el mapa satelital como requisito offline.
- Mientras no se haga esa última prueba, no anunciar que se verificó el modo avión en Android.
