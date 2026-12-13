// TEST of the wiring: HC-SR04 ultrasonic sensor on a SG90 servo
//   HC-SR04 : VCC -> 5V, GND -> GND, Trig -> A2, Echo -> A3
//   Servo   : brown -> GND, red -> 5V, orange (signal) -> D9
//
// Open the Serial Monitor at 115200 baud.
// The servo looks LEFT, FRONT, RIGHT (2 s each) and prints the distance.
// Put your hand in front of the sensor: the distance must change.
//
// If the sensor does not look exactly left / front / right, change the 3 angles below
// and write them down: they will be used in the robot code.

#include <Servo.h>

const uint8_t TRIG_PIN  = A2;
const uint8_t ECHO_PIN  = A3;
const uint8_t SERVO_PIN = 9;

// On this car (seen from BEHIND the car): 0 = right side, 155 = left side, 70 = straight ahead.
const int ANGLE_LEFT  = 155;   // servo angle where the sensor looks LEFT
const int ANGLE_FRONT = 70;    // servo angle where the sensor looks STRAIGHT AHEAD
const int ANGLE_RIGHT = 0;     // servo angle where the sensor looks RIGHT

Servo head;

// Distance in cm, or -1 if nothing is seen (farther than ~4 m or no echo)
int readDistanceCm() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(3);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);
  unsigned long us = pulseIn(ECHO_PIN, HIGH, 25000UL);   // 25 ms max = ~4 m
  if (us == 0) return -1;
  return (int)(us / 58UL);
}

void lookAndMeasure(const __FlashStringHelper* name, int angle) {
  head.write(angle);
  delay(400);                          // let the servo arrive
  unsigned long until = millis() + 1600;
  while (millis() < until) {
    int d = readDistanceCm();
    Serial.print(name);
    Serial.print(F(" (servo "));
    Serial.print(angle);
    Serial.print(F(" deg): "));
    if (d < 0) Serial.println(F("nothing (> 4 m or no echo)"));
    else { Serial.print(d); Serial.println(F(" cm")); }
    delay(200);
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  digitalWrite(TRIG_PIN, LOW);

  // Motors stopped (same pins as the robot code), so the car does not move during the test
  pinMode(5, OUTPUT); pinMode(6, OUTPUT);
  analogWrite(5, 0);  analogWrite(6, 0);

  head.attach(SERVO_PIN);
  head.write(ANGLE_FRONT);
  delay(500);
  Serial.println(F("=== TEST HC-SR04 + SERVO ==="));
  Serial.println(F("Put your hand in front of the sensor: the distance must change."));
}

void loop() {
  lookAndMeasure(F("LEFT "), ANGLE_LEFT);
  lookAndMeasure(F("FRONT"), ANGLE_FRONT);
  lookAndMeasure(F("RIGHT"), ANGLE_RIGHT);
  lookAndMeasure(F("FRONT"), ANGLE_FRONT);
}
