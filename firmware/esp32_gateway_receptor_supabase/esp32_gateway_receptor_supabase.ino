/**
 * ========================================================================================
 * SAU YUL-TECH - GATEWAY RECEPTOR ESP32 (ESP-NOW -> WI-FI -> SUPABASE)
 * ========================================================================================
 *
 * ARQUITECTURA:
 *   Collar Emisor (ESP-NOW) -> ESP32 Gateway -> Wi-Fi (Modo STA) -> Supabase (HTTPS)
 *   POST {SUPABASE_URL}/rest/v1/rpc/registrar_lectura  (tabla telemetria_collares)
 *
 * CARACTERÍSTICAS TÉCNICAS:
 * - Recepción de paquetes ESP-NOW de múltiples collares emisores en tiempo real
 * - Compatibilidad dual con ESP-IDF v4 (Core 2.x) y ESP-IDF v5 (Core 3.x)
 * - Conexión Wi-Fi a la red del establecimiento con reconexión automática NO bloqueante
 * - Sincronización horaria con servidores NTP reales (pool.ntp.org)
 * - Envío HTTPS a Supabase mediante la función segura registrar_lectura (token por dispositivo)
 * - Cero datos sintéticos: Respeta exactamente las mediciones recibidas del sensor MAX30205
 * ========================================================================================
 */

#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include <esp_idf_version.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <time.h>

// ========================================================================================
// 1. CONFIGURACIÓN DE RED WI-FI & SUPABASE (Ajustar antes de compilar; NO subir a GitHub)
// ========================================================================================
const char* WIFI_SSID     = "TU_WIFI_SSID";         // Configurar SSID real
const char* WIFI_PASSWORD = "TU_WIFI_PASSWORD";     // Configurar Clave real

// Supabase: Project URL y clave anon/publishable (la misma de supabase-config.js)
const char* SUPABASE_URL      = "https://TU-PROYECTO.supabase.co";
const char* SUPABASE_ANON_KEY = "TU_CLAVE_ANON_O_PUBLISHABLE";
// Token del dispositivo: se genera en Supabase → SQL Editor con
//   select public.crear_dispositivo('Gateway finca UNAN');
// y se pega aquí. Es secreto: identifica a este gateway ante la base de datos.
const char* DEVICE_TOKEN      = "TOKEN_DEL_DISPOSITIVO";

// Configuración de Servidor NTP para estampas de tiempo reales
const char* NTP_SERVER          = "pool.ntp.org";
const long  GMT_OFFSET_SEC      = -21600; // GMT-6 (Centroamérica / Managua)
const int   DAYLIGHT_OFFSET_SEC = 0;

// ========================================================================================
// 2. ESTRUCTURA DE TELEMETRÍA (Debe ser IDÉNTICA a la del Collar Emisor)
// ========================================================================================
typedef struct struct_message {
    uint8_t id;             // ID numérico del collar
    uint8_t sensor_valido;  // 1 = lectura válida, 0 = fallo
    float temperatura;      // Temperatura en °C
    int32_t ir;             // Sensor óptico Infrarrojo
    int32_t red;            // Sensor óptico Rojo
    char nombre[16];        // Identificador del collar
    char estado[24];        // Estado operativo
} struct_message;

struct_message datosRecibidos;
volatile bool nuevoDatoPendiente = false;

unsigned long contadorRecibidos = 0;
unsigned long contadorEnviados = 0;

const unsigned long INTERVALO_RECONEXION_MS = 15000;
unsigned long ultimoIntentoReconexionMs = 0;

// ========================================================================================
// 3. CALLBACK DE RECEPCIÓN ESP-NOW
// ========================================================================================
#if defined(ESP_IDF_VERSION) && (ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(5, 0, 0))
void OnDataRecv(const esp_now_recv_info_t *info, const uint8_t *incomingData, int len) {
#else
void OnDataRecv(const uint8_t *mac, const uint8_t *incomingData, int len) {
#endif
    if (len == sizeof(struct_message)) {
        memcpy(&datosRecibidos, incomingData, sizeof(struct_message));
        nuevoDatoPendiente = true;
        contadorRecibidos++;

        if (datosRecibidos.sensor_valido == 1) {
            Serial.printf("[RX ESP-NOW] Paquete recibido de %s (#%d) -> Temp: %.2f °C | IR: %d | RED: %d\n",
                          datosRecibidos.nombre, datosRecibidos.id, datosRecibidos.temperatura,
                          datosRecibidos.ir, datosRecibidos.red);
        } else {
            Serial.printf("[RX ESP-NOW] Paquete recibido de %s (#%d) -> [ERROR SENSOR MAX30205]\n",
                          datosRecibidos.nombre, datosRecibidos.id);
        }
    } else {
        Serial.printf("[RX ESP-NOW] Longitud inválida recibida: %d bytes (esperado: %d)\n", len, (int)sizeof(struct_message));
    }
}

// ========================================================================================
// 4. FUNCIONES DE TIEMPO Y SINCRONIZACIÓN CON SUPABASE
// ========================================================================================

void obtenerHoraNTP(char* buffer, size_t maxLen, long &epochOut) {
    struct tm timeinfo;
    time_t now;
    time(&now);
    epochOut = (long)now;

    if (getLocalTime(&timeinfo, 100)) {
        strftime(buffer, maxLen, "%Y-%m-%d %H:%M:%S", &timeinfo);
    } else {
        snprintf(buffer, maxLen, "Sin sincronizar (NTP)");
    }
}

// Texto seguro dentro de JSON (comillas, barras y caracteres de control)
String escaparJson(const char* s, size_t maxLen) {
    String o;
    for (size_t i = 0; i < maxLen && s[i] != '\0'; i++) {
        char c = s[i];
        if (c == '"' || c == '\\') { o += '\\'; o += c; }
        else if ((uint8_t)c < 0x20) { o += ' '; }
        else { o += c; }
    }
    return o;
}

bool enviarASupabase(const struct_message &datos) {
    if (WiFi.status() != WL_CONNECTED) {
        Serial.println("[Supabase] Error: Wi-Fi no conectado. Omitiendo sincronización.");
        return false;
    }

    String collarIdStr = (datos.nombre[0] != '\0') ? escaparJson(datos.nombre, sizeof(datos.nombre)) : ("Collar_" + String(datos.id));
    String url = String(SUPABASE_URL) + "/rest/v1/rpc/registrar_lectura";

    WiFiClientSecure cliente;
    cliente.setInsecure(); // Demo: sin verificación de certificado. Para producción, cargar el CA raíz.
    HTTPClient http;
    if (!http.begin(cliente, url)) {
        Serial.println("[Supabase] No se pudo iniciar la conexión HTTPS.");
        return false;
    }
    http.setTimeout(8000);
    http.addHeader("Content-Type", "application/json");
    http.addHeader("apikey", SUPABASE_ANON_KEY);

    char fechaStr[32];
    long epochSec = 0;
    obtenerHoraNTP(fechaStr, sizeof(fechaStr), epochSec);

    String payload = "{";
    payload += "\"p_token\":\"" + String(DEVICE_TOKEN) + "\",";
    payload += "\"p_collar_id\":\"" + collarIdStr + "\",";
    if (datos.sensor_valido == 1) {
        payload += "\"p_temperatura\":" + String(datos.temperatura, 2) + ",";
    } else {
        payload += "\"p_temperatura\":null,";
    }
    payload += "\"p_sensor_valido\":" + String(datos.sensor_valido == 1 ? "true" : "false") + ",";
    payload += "\"p_ir\":" + String(datos.ir) + ",";
    payload += "\"p_rojo\":" + String(datos.red) + ",";
    payload += "\"p_estado\":\"" + escaparJson(datos.estado, sizeof(datos.estado)) + "\",";
    payload += "\"p_rssi_wifi\":" + String(WiFi.RSSI()) + ",";
    payload += "\"p_ts\":" + String(epochSec) + ",";
    payload += "\"p_hora\":\"" + String(fechaStr) + "\"";
    payload += "}";

    int codigoHttp = http.POST(payload);

    if (codigoHttp == 200 || codigoHttp == 204) {
        contadorEnviados++;
        Serial.printf("[Supabase] Lectura de %s registrada (HTTP %d)\n", collarIdStr.c_str(), codigoHttp);
        http.end();
        return true;
    }
    String respuesta = codigoHttp > 0 ? http.getString() : http.errorToString(codigoHttp);
    if (codigoHttp == 401 || codigoHttp == 403) {
        Serial.println("[Supabase] Rechazado: revise SUPABASE_ANON_KEY y DEVICE_TOKEN (dispositivo no autorizado).");
    }
    Serial.printf("[Supabase] Error al registrar %s. HTTP %d | %s\n", collarIdStr.c_str(), codigoHttp, respuesta.c_str());
    http.end();
    return false;
}

// ========================================================================================
// 5. SETUP & INICIALIZACIÓN
// ========================================================================================

void setup() {
    Serial.begin(115200);
    delay(1000);

    Serial.println("\n=================================================================");
    Serial.println("  SAU YUL-TECH - GATEWAY RECEPTOR ESP32 (ESP-NOW -> SUPABASE)");
    Serial.println("=================================================================");

    // 1. Configurar WiFi en modo Dual (AP_STA permite escuchar ESP-NOW y conectar a router WiFi)
    WiFi.mode(WIFI_AP_STA);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

    Serial.printf("[WiFi] Conectando a la red: \"%s\"...\n", WIFI_SSID);

    unsigned long inicioWiFi = millis();
    while (WiFi.status() != WL_CONNECTED && (millis() - inicioWiFi < 8000)) {
        delay(400);
        Serial.print(".");
    }

    if (WiFi.status() == WL_CONNECTED) {
        Serial.println("\n[WiFi] ¡Conectado exitosamente!");
        Serial.printf("[WiFi] IP Asignada: %s | RSSI: %d dBm\n", WiFi.localIP().toString().c_str(), WiFi.RSSI());

        // Iniciar sincronización de hora NTP
        configTime(GMT_OFFSET_SEC, DAYLIGHT_OFFSET_SEC, NTP_SERVER);
        Serial.println("[NTP] Sincronizando hora con servidor pool.ntp.org...");
    } else {
        Serial.println("\n[WiFi] Enlace Wi-Fi no disponible de momento. El Gateway recibirá tramas ESP-NOW localmente.");
    }

    // 2. Inicializar ESP-NOW
    if (esp_now_init() != ESP_OK) {
        Serial.println("[CRÍTICO] Error al inicializar ESP-NOW en Gateway. Reiniciando...");
        delay(2000);
        ESP.restart();
        return;
    }

    esp_now_register_recv_cb(OnDataRecv);
    Serial.println("[OK] Gateway listo para recibir paquetes de telemetría de los collares.");
}

// ========================================================================================
// 6. LOOP PRINCIPAL
// ========================================================================================

void loop() {
    // 1. Procesar paquetes recibidos
    if (nuevoDatoPendiente) {
        nuevoDatoPendiente = false;
        struct_message copia;
        memcpy(&copia, (const void*)&datosRecibidos, sizeof(struct_message)); // evitar que el callback la cambie durante el envío
        enviarASupabase(copia);
    }

    // 2. Reconexión Wi-Fi automática no bloqueante
    if (WiFi.status() != WL_CONNECTED && strlen(WIFI_SSID) > 0) {
        if (millis() - ultimoIntentoReconexionMs > INTERVALO_RECONEXION_MS) {
            ultimoIntentoReconexionMs = millis();
            Serial.println("[WiFi] Conexión perdida. Intentando reconectar...");
            WiFi.reconnect();
        }
    }

    delay(20);
}
