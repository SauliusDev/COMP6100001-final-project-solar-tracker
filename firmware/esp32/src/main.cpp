#include <Arduino.h>
#include <WebServer.h>
#include <WiFi.h>

#include "Dashboard.h"
#include "Telemetry.h"

namespace {
constexpr int kUnoRx = 16;
constexpr unsigned long kStaleAfterMs = 2500;
constexpr char kWifiName[] = "SolarTracker";
constexpr char kWifiPassword[] = "test1234";  // Change for use beyond bench testing.

HardwareSerial uno(2);
WebServer server(80);
Telemetry latest{};
bool hasFrame = false;
unsigned long lastFrameMs = 0;
char line[96];
size_t length = 0;
bool discard = false;

void readUno() {
  // Limit work per loop so incoming UART traffic cannot starve HTTP.
  for (int remaining = 256; remaining > 0 && uno.available(); --remaining) {
    const char c = static_cast<char>(uno.read());
    if (c == '\n') {
      if (!discard && length != 0) {
        line[length] = '\0';
        if (parseTelemetry(line, latest)) {
          lastFrameMs = millis();
          if (!hasFrame) Serial.println("Received first Uno telemetry frame.");
          hasFrame = true;
        }
      }
      length = 0;
      discard = false;
    } else if (!discard && c != '\r') {
      if (length == sizeof(line) - 1 || c == '\0') {
        discard = true;
      } else {
        line[length++] = c;
      }
    }
  }
}

void sendTelemetry() {
  const unsigned long age = millis() - lastFrameMs;
  server.sendHeader("Cache-Control", "no-store");
  if (!hasFrame || age >= kStaleAfterMs) {
    server.send(503, "application/json", hasFrame
        ? "{\"online\":false,\"reason\":\"telemetry_stale\"}"
        : "{\"online\":false,\"reason\":\"waiting_for_uno\"}");
    return;
  }

  char json[256];
  snprintf(json, sizeof(json),
           "{\"online\":true,\"age_ms\":%lu,\"ldr\":{\"left\":%d,\"right\":%d,"
           "\"up\":%d,\"down\":%d},\"pan_target_deg\":%d,\"tilt_target_deg\":%d,"
           "\"tracking\":%s,\"voltage_v\":%.2f}",
           age, latest.left, latest.right, latest.up, latest.down,
           latest.pan, latest.tilt, latest.tracking ? "true" : "false", latest.voltage);
  server.send(200, "application/json", json);
}
}

void setup() {
  Serial.begin(115200);
  uno.begin(19200, SERIAL_8N1, kUnoRx, -1);
  WiFi.mode(WIFI_AP);
  if (!WiFi.softAP(kWifiName, kWifiPassword)) {
    Serial.println("Could not start the SolarTracker access point.");
    return;
  }
  server.on("/", HTTP_GET, [] {
    server.sendHeader("Location", "/app");
    server.send(302, "text/plain", "");
  });
  server.on("/app", HTTP_GET, [] {
    server.sendHeader("Cache-Control", "no-store");
    server.send_P(200, PSTR("text/html; charset=utf-8"), kDashboard);
  });
  server.on("/api/telemetry", HTTP_GET, sendTelemetry);
  server.begin();
  Serial.print("Dashboard: http://");
  Serial.print(WiFi.softAPIP());
  Serial.println("/app");
}

void loop() {
  readUno();
  server.handleClient();
}
