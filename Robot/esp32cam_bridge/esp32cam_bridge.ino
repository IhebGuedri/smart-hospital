// ESP32-CAM (AI Thinker) = WiFi + MQTT bridge for the Arduino robot
//
// MQTT  -> Arduino : messages on  hospital/<ROBOT_ID>/cmd  (one command per line)
//                    are sent to the Arduino as  "!COMMAND\n"
// Arduino -> MQTT  : lines "@status:..."  -> hospital/<ROBOT_ID>/status (retained)
//                    lines "@step:..."    -> hospital/<ROBOT_ID>/step
//                    "@path_begin" + "@p:t,v" lines + "@path_end"
//                                          -> hospital/<ROBOT_ID>/path  as JSON [[t,v],[t,v],...]
//                    online/offline        -> hospital/<ROBOT_ID>/online (retained, last will)
//
// Link with the Arduino uses a SECOND serial port (Serial2), so the normal serial port
// (GPIO1/GPIO3) stays free for uploading and for the debug messages.
//
// Wiring (9600 baud):
//   ESP32-CAM GPIO14 (TX) -> Arduino D7
//   ESP32-CAM GPIO13 (RX) <- Arduino D8 through a divider (1 kOhm from D8, 2 kOhm to GND) : 5 V -> 3.3 V
//   ESP32-CAM GND -> Arduino GND,  ESP32-CAM 5V -> Arduino 5V
//
// Board: "AI Thinker ESP32-CAM" (esp32 boards by Espressif).
// Library: "PubSubClient" by Nick O'Leary (Library Manager).

#include <WiFi.h>
#include <PubSubClient.h>
#include "driver/gpio.h"
#include "esp_system.h"

// ===================== SETTINGS =====================
// Wi-Fi and broker address come from secrets.h (not in git), generated from Robot/.env:
//   python tools/env_to_secrets.py
#include "secrets.h"
const char* WIFI_SSID     = SECRET_WIFI_SSID;
const char* WIFI_PASSWORD = SECRET_WIFI_PASSWORD;
const char* MQTT_HOST     = SECRET_MQTT_HOST;    // IP address of the Raspberry Pi (broker)
const uint16_t MQTT_PORT  = 1883;
const char* ROBOT_ID      = "robot1";

const int LINK_RX_PIN = 13;                   // receives from Arduino D8 (through the divider)
const int LINK_TX_PIN = 14;                   // sends to Arduino D7
// ====================================================

HardwareSerial& arduino = Serial2;

WiFiClient net;
PubSubClient mqtt(net);

String topicCmd, topicStatus, topicStep, topicPath, topicOnline, topicEspBoot;
bool   bootReported = false;

// Why the ESP32-CAM started (BROWNOUT = voltage drop, usually when the motors start)
const char* resetReasonText() {
  switch (esp_reset_reason()) {
    case ESP_RST_POWERON:  return "POWERON";
    case ESP_RST_BROWNOUT: return "BROWNOUT";
    case ESP_RST_PANIC:    return "PANIC";
    case ESP_RST_INT_WDT:
    case ESP_RST_TASK_WDT:
    case ESP_RST_WDT:      return "WATCHDOG";
    case ESP_RST_SW:       return "SOFTWARE";
    case ESP_RST_EXT:      return "RESET";
    default:               return "OTHER";
  }
}
String serialLine;
String pathJson;
bool   pathFirst = true;
unsigned long lastMqttTry = 0;
bool   wifiReported = false;

void sendToArduino(const String& cmd) {
  arduino.print('!');
  arduino.print(cmd);
  arduino.print('\n');
  Serial.println("-> Arduino: " + cmd);
  delay(40);                                  // give the Arduino time to read each line
}

// Message from the server: several commands separated by '\n'
void onMqttMessage(char* topic, byte* payload, unsigned int length) {
  String msg;
  msg.reserve(length);
  for (unsigned int i = 0; i < length; i++) msg += (char)payload[i];

  int start = 0;
  while (start < (int)msg.length()) {
    int end = msg.indexOf('\n', start);
    if (end < 0) end = msg.length();
    String cmd = msg.substring(start, end);
    cmd.trim();
    if (cmd.length() > 0) sendToArduino(cmd);
    start = end + 1;
  }
}

// Line received from the Arduino
void handleArduinoLine(const String& line) {
  if (!line.startsWith("@")) return;
  Serial.println("<- Arduino: " + line);

  int colon = line.indexOf(':');
  String key = (colon < 0) ? line.substring(1) : line.substring(1, colon);
  String val = (colon < 0) ? String("") : line.substring(colon + 1);

  if (key == "status") {
    mqtt.publish(topicStatus.c_str(), val.c_str(), true);
  } else if (key == "step") {
    mqtt.publish(topicStep.c_str(), val.c_str());
  } else if (key == "path_begin") {
    pathJson = "[";
    pathFirst = true;
  } else if (key == "p") {
    if (!pathFirst) pathJson += ",";
    pathJson += "[" + val + "]";
    pathFirst = false;
  } else if (key == "path_end") {
    pathJson += "]";
    mqtt.publish(topicPath.c_str(), pathJson.c_str());
    Serial.println("Path published: " + pathJson);
    pathJson = "";
  }
}

void connectMqtt() {
  String clientId = String("esp32cam-") + ROBOT_ID + "-" + String((uint32_t)ESP.getEfuseMac(), HEX);
  Serial.print("MQTT connecting to ");
  Serial.print(MQTT_HOST);
  Serial.print(" ... ");
  if (mqtt.connect(clientId.c_str(), topicOnline.c_str(), 0, true, "offline")) {
    Serial.println("OK");
    mqtt.publish(topicOnline.c_str(), "online", true);
    mqtt.subscribe(topicCmd.c_str(), 1);
    if (!bootReported) {                      // once per start: tell the server why we started
      bootReported = true;
      mqtt.publish(topicEspBoot.c_str(), resetReasonText());
    }
    sendToArduino("PING");                    // ask the Arduino for its current status
  } else {
    Serial.print("failed, state = ");
    Serial.println(mqtt.state());
  }
}

void setup() {
  Serial.begin(115200);                       // debug (USB adapter / ESP32-CAM-MB)
  arduino.begin(9600, SERIAL_8N1, LINK_RX_PIN, LINK_TX_PIN);
  gpio_pullup_en((gpio_num_t)LINK_RX_PIN);    // pull-up to 3.3 V: needed for the diode wiring,
                                              // harmless with the resistor divider
  serialLine.reserve(64);

  String base = String("hospital/") + ROBOT_ID;
  topicCmd    = base + "/cmd";
  topicStatus = base + "/status";
  topicStep   = base + "/step";
  topicPath   = base + "/path";
  topicOnline = base + "/online";
  topicEspBoot = base + "/espboot";
  Serial.print("Start reason: ");
  Serial.println(resetReasonText());

  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);                       // more reliable MQTT
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.print("WiFi connecting to ");
  Serial.println(WIFI_SSID);

  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(onMqttMessage);
  mqtt.setBufferSize(2048);                   // a full path (60 steps) fits in one message
  mqtt.setKeepAlive(5);                       // if the ESP dies, the page shows it after ~8 s
}

void loop() {
  if (WiFi.status() == WL_CONNECTED) {
    if (!wifiReported) {
      wifiReported = true;
      Serial.print("WiFi OK, IP = ");
      Serial.println(WiFi.localIP());
    }
    if (!mqtt.connected() && millis() - lastMqttTry > 3000) {
      lastMqttTry = millis();
      connectMqtt();
    }
    mqtt.loop();
  } else {
    wifiReported = false;
  }

  while (arduino.available()) {
    char ch = arduino.read();
    if (ch == '\n') {
      serialLine.trim();
      if (serialLine.length() > 0 && mqtt.connected()) handleArduinoLine(serialLine);
      serialLine = "";
    } else if (ch != '\r' && serialLine.length() < 60) {
      serialLine += ch;
    }
  }
}
