// Servo calibration: 0 deg -> 90 deg -> 180 deg, 4 s each, in a loop.
// Look where the sensor points at each position.
#include <Servo.h>
Servo head;

void setup() {
  pinMode(5, OUTPUT); pinMode(6, OUTPUT); analogWrite(5, 0); analogWrite(6, 0);   // motors off
  Serial.begin(115200);
  head.attach(9);
}

void loop() {
  const int angles[3] = {0, 90, 180};
  for (int i = 0; i < 3; i++) {
    head.write(angles[i]);
    Serial.print(F("Servo at ")); Serial.print(angles[i]); Serial.println(F(" deg"));
    delay(4000);
  }
}
