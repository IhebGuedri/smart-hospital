// ESP8266 (NodeMCU / Wemos D1 mini) = WiFi + MQTT bridge for the Arduino robot
//
// MQTT  -> Arduino : messages on  hospital/<ROBOT_ID>/cmd  (one command per line)
//                    are sent to the Arduino as  "!COMMAND\n"
// Arduino -> MQTT  : lines "@status:..."  -> hospital/<ROBOT_ID>/status (retained)
//                    lines "@step:..."    -> hospital/<ROBOT_ID>/step
//                    "@path_begin" + "@p:t,v" lines + "@path_end"
//                                          -> hospital/<ROBOT_ID>/path  as JSON [[t,v],[t,v],...]
//                    online/offline        -> hospital/<ROBOT_ID>/online (retained, last will)
//
// Wiring (the ESP Serial = pins TX/RX, 9600 baud):
//   ESP TX  -> Arduino D7
//   ESP RX  <- Arduino D8 through a divider (1 kOhm from D8, 2 kOhm to GND) : 5 V -> 3.3 V
//   ESP GND -> Arduino GND,  ESP VIN (5V) -> Arduino 5V
// Unplug the ESP RX wire while uploading this sketch through USB.
//
// Libraries: "PubSubClient" by Nick O'Leary (Library Manager). Board: "ESP8266 boards".

#include <ESP8266WiFi.h>
#include <PubSubClient.h>

// ===================== SETTINGS =====================
// Wi-Fi and broker address come from secrets.h (not in git), generated from Robot/.env:
//   python tools/env_to_secrets.py
#include "secrets.h"
const char* WIFI_SSID     = SECRET_WIFI_SSID;
const char* WIFI_PASSWORD = SECRET_WIFI_PASSWORD;
const char* MQTT_HOST     = SECRET_MQTT_HOST;    // IP address of the Raspberry Pi (broker)
const uint16_t MQTT_PORT  = 1883;
const char* ROBOT_ID      = "robot1";
// ====================================================

WiFiClient net;
PubSubClient mqtt(net);

String topicCmd, topicStatus, topicStep, topicPath, topicOnline;
String serialLine;
String pathJson;
bool   pathFirst = true;
unsigned long lastMqttTry = 0;

void sendToArduino(const String& cmd) {
  Serial.print('!');
  Serial.print(cmd);
  Serial.print('\n');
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
    pathJson = "";
  }
}

void connectMqtt() {
  String clientId = String("esp-") + ROBOT_ID + "-" + String(ESP.getChipId(), HEX);
  if (mqtt.connect(clientId.c_str(), topicOnline.c_str(), 0, true, "offline")) {
    mqtt.publish(topicOnline.c_str(), "online", true);
    mqtt.subscribe(topicCmd.c_str(), 1);
    sendToArduino("PING");                    // ask the Arduino for its current status
  }
}

void setup() {
  Serial.begin(9600);
  serialLine.reserve(64);

  String base = String("hospital/") + ROBOT_ID;
  topicCmd    = base + "/cmd";
  topicStatus = base + "/status";
  topicStep   = base + "/step";
  topicPath   = base + "/path";
  topicOnline = base + "/online";

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(onMqttMessage);
  mqtt.setBufferSize(2048);                   // a full path (60 steps) fits in one message
}

void loop() {
  if (WiFi.status() == WL_CONNECTED) {
    if (!mqtt.connected() && millis() - lastMqttTry > 3000) {
      lastMqttTry = millis();
      connectMqtt();
    }
    mqtt.loop();
  }

  while (Serial.available()) {
    char ch = Serial.read();
    if (ch == '\n') {
      serialLine.trim();
      if (serialLine.length() > 0 && mqtt.connected()) handleArduinoLine(serialLine);
      serialLine = "";
    } else if (ch != '\r' && serialLine.length() < 60) {
      serialLine += ch;
    }
  }
}
