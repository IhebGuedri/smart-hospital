// Keyes 4WD Car - L298P shield - IR remote on A1 - MPU6050 gyro (I2C: SDA=A4, SCL=A5)
// + MQTT link through an ESP32-CAM WiFi bridge (SoftwareSerial on D7/D8)
//
// Pins found by testing:
//   LEFT  side : direction D2, speed D6   (direction pin HIGH = backward)
//   RIGHT side : direction D4, speed D5   (direction pin HIGH = backward)
// IRremote uses Timer2; D5/D6 use Timer0, so there is no PWM conflict.
// MPU6050 uses I2C on A4/A5 -> no conflict with motors or IR (A1).
// ESP32-CAM link: Arduino D7 (RX) <- ESP GPIO14 ,  Arduino D8 (TX) -> divider -> ESP GPIO13 , GND common
//
// - START / STOP recording and REPLAY are done ONLY from the web page (MQTT).
// - The IR remote only DRIVES the car (and stops it in an emergency).
// - EVERY NEW CLICK on a control button (arrows, 4/6/5) = a NEW STEP.
// - Each step has its OWN measure starting from 0 (no accumulation between steps).
// - The paths are stored on the server (web page), not in the Arduino.
//
// Remote:
//   arrows = drive, 1 = speed down, 3 = speed up
//   4 = turn 90 left, 6 = turn 90 right, 5 = U-turn 180
//   OK = stop
//   7 = show the current path in the serial monitor
//   2 = calibration run (2 s forward), 9 = recalibrate gyro
//   any key during replay = emergency stop
//
// Serial protocol with the ESP32-CAM (9600 baud, one line per message):
//   ESP -> Arduino :  !REC_START  !REC_STOP  !REPLAY  !STOP  !CLR  !ADD:type,value  !LOADED  !PING
//   Arduino -> ESP :  @status:TEXT   @step:num,type,value
//                     @path_begin:n  @p:type,value (n times)  @path_end
//   type: 1 = forward (value in mm), 2 = backward (mm), 3 = turn (value in 0.1 deg, + = left)

#include <Wire.h>
#include <SoftwareSerial.h>
#include <IRremote.hpp>
#include <avr/wdt.h>
#include <Servo.h>

// ===================== SETTINGS =====================
const int L_DIR = 2;
const int L_PWM = 6;
const int R_DIR = 4;
const int R_PWM = 5;

const bool LEFT_REVERSED  = true;
const bool RIGHT_REVERSED = true;

const unsigned long TIMEOUT_MS = 400;   // stop when the button is released (ms)
// Arrows left/right: the car pivots fast (~200 deg/s), so 400 ms = ~90 deg even for a short click.
// Shorter timeout (the remote repeats every ~110 ms while held) + slower pivot = small angles possible.
const unsigned long TURN_TIMEOUT_MS = 150;
// Pivot speed with the arrows ONLY (forward/back/auto turns keep their speed).
// Slow = small, precise angles. A short kick at the start gets the 4 wheels moving.
const int MANUAL_TURN_SPEED = 120;      // raise to 140 if the car does not keep turning
const int MANUAL_TURN_KICK  = 200;      // start speed...
const unsigned long MANUAL_TURN_KICK_MS = 80;   // ...for this long
unsigned long manualTurnStart = 0;
int speedVal = 200;                     // 100..255

// ---- Distance (CALIBRATE THIS with key 2) ----
float CM_PER_SEC_AT_255 = 50.0;         // car speed in cm/s at PWM 255
const unsigned long CALIB_RUN_MS = 2000;

// ---- MPU6050 ----
const float GYRO_SCALE = 65.5;          // LSB per deg/s at +-500 deg/s
const float YAW_SIGN   = 1.0;           // set to -1.0 if a LEFT turn gives a negative angle
const float DEADBAND   = 0.5;           // deg/s, ignore tiny noise
const unsigned long STILL_WAIT_MS   = 700;  // car stopped this long -> measure the offset again
const unsigned long STILL_WINDOW_MS = 1000; // over this window
const int           STILL_SPREAD    = 200;  // accepted only if the values move less than this
const unsigned long TURN_SETTLE_MS = 300; // keep measuring a bit after a move (car still sliding)

// ---- Straight-line correction ----
const float KP_STRAIGHT = 4.0;
const int   MAX_CORR    = 80;

// ---- Automatic turns ----
const int   TURN_SPEED  = 170;
const float TURN_MARGIN = 5.0;          // stop this early (the car slides), then measure and correct
const int   CORR_SPEED  = 150;          // slower speed for the small correction turns
const float CORR_MARGIN = 1.0;
const float TURN_TOL    = 2.5;          // final error accepted (deg)
const uint8_t TURN_MAX_CORR = 3;        // max correction turns
const unsigned long TURN_MAX_MS_BASE   = 3000;  // safety timeout = base + per degree
const unsigned long TURN_MAX_MS_PER_DEG = 60;   // (180 deg -> 13.8 s; before: 4 s = U-turn cut off)
const unsigned long GYRO_WAIT_MS = 3000;        // replay: wait this long for the gyro before giving up

// ---- Obstacle avoidance (only during a replay, going forward) ----
// HC-SR04: Trig A2, Echo A3. Servo (turns the sensor): D9.
const uint8_t US_TRIG = A2;
const uint8_t US_ECHO = A3;
const uint8_t SERVO_PIN = 9;
// Seen on this car during a detour: 0 deg = the car's RIGHT, 155 deg = the car's LEFT
// (left/right of the CAR, seen from behind it, looking where it goes)
const int SERVO_LEFT  = 155;
const int SERVO_FRONT = 70;
const int SERVO_RIGHT = 0;
const int OBST_DIST_CM   = 25;          // obstacle ahead closer than this -> avoid it
const int DETOUR_FRONT_CM = 30;         // during the detour: something ahead closer than this = blocked
const int SIDE_CLEAR_CM  = 40;          // the sensor looking at the obstacle sees farther than this = it is passed
const int ROBOT_LEN_CM   = 25;          // length of the car = safety margin after the obstacle
const int SIDE_MARGIN_CM = ROBOT_LEN_CM;  // keep going this much after the obstacle edge
const int PASS_MARGIN_CM = ROBOT_LEN_CM;  // ...and this much after its end
const unsigned long WAIT_RESCAN_MS = 1000;  // both sides blocked: wait, then look again
const int MIN_SCAN_FREE_CM = 30;        // a side is possible only if it is free at least this far
const int MAX_OFFSET_CM  = 150;         // never go farther than this from the path line
const uint8_t MAX_DETOUR_TURNS = 10;
// The detour is driven at the SAME speed as the recorded path (speedVal): the distance is
// estimated from the time, so another speed would give wrong distances -> wrong end point.
const float FRONT_CHECK_CM = 20;        // during the detour: stop every 20 cm to look ahead
const float STOP_SLIDE_CM  = 2.0;       // the car slides a bit at each stop (counted in the position)
const unsigned long RETURN_PAUSE_MS = 600;     // same short stops on the way back (same slides)
const int SERVO_STEP_DEG = 2;           // servo speed: 2 deg every 20 ms = 100 deg/s
const unsigned long SERVO_STEP_MS   = 20;
const unsigned long SERVO_SETTLE_MS = 200;     // wait after arriving before measuring
const unsigned long SERVO_HOLD_MS   = 300;     // then the servo is released (no pulses)

// ---- Steps / path ----
const int   MAX_STEPS = 60;
const float MIN_STEP_CM  = 1.0;         // smaller moves are IGNORED (set 0.0 to keep everything)
const float MIN_STEP_DEG = 2.0;         // smaller turns are IGNORED (set 0.0 to keep everything)
const unsigned long REPLAY_PAUSE_MS = 400;
const unsigned long NEW_CLICK_GAP_MS = 150; // no IR signal for this long before = new click

// ---- ESP32-CAM link ----
const uint8_t ESP_RX_PIN = 7;           // Arduino receives here  (wire to ESP GPIO14)
const uint8_t ESP_TX_PIN = 8;           // Arduino sends from here (wire to ESP GPIO13 through a divider)
// ====================================================

const int IR_PIN = A1;

// Remote button codes
const uint8_t BTN_FORWARD   = 0x46;
const uint8_t BTN_BACK      = 0x15;
const uint8_t BTN_LEFT      = 0x44;
const uint8_t BTN_RIGHT     = 0x43;
const uint8_t BTN_OK_STOP   = 0x40;     // OK
const uint8_t BTN_SPD_DN    = 0x16;     // key 1
const uint8_t BTN_CALIB_RUN = 0x19;     // key 2
const uint8_t BTN_SPD_UP    = 0x0D;     // key 3
const uint8_t BTN_TURN_L90  = 0x0C;     // key 4
const uint8_t BTN_TURN_180  = 0x18;     // key 5
const uint8_t BTN_TURN_R90  = 0x5E;     // key 6
const uint8_t BTN_SHOW_PATH = 0x08;     // key 7
const uint8_t BTN_RECALIB   = 0x5A;     // key 9

enum Action { ACT_STOP, ACT_FORWARD, ACT_BACK, ACT_LEFT, ACT_RIGHT, ACT_AUTO_TURN, ACT_CALIB_RUN };
Action currentAction = ACT_STOP;
unsigned long lastIR = 0;
unsigned long lastIrAnyMs = 0;
unsigned long lastMotionMs = 0;
bool clickFlag = false;                 // true = this command is a NEW click on a control button

// ---- Gyro state ----
uint8_t mpuAddr = 0x68;
bool    mpuOk = false;
bool    gyroCalibrated = false;         // offset measured at least once
uint8_t gyroFails = 0;                  // consecutive failed reads
float   gyroZoffset = 0;
float   driftYaw = 0;                   // drift while going straight (only for correction)
// Absolute heading (deg, + = left), integrated all the time. During a replay the car aims at
// targetHeading (start heading + all the turns of the path) instead of turning "relative":
// so a small error at one turn is corrected at the next one instead of adding up.
// The reference is KEPT between the go and the return, as long as nobody drives the car by hand.
float   absHeading = 0;
float   targetHeading = 0;
bool    headingRefValid = false;
float   holdHeading = 0;                // replay: heading kept when going straight (path, or detour side)
int     driveSpeed = 200;               // speed of the current straight move (used for the distance)

// ---- Obstacle avoidance state ----
// The car knows where it is compared with the path line: avA = cm done along the current step
// (from the START of the step),
// avL = cm to the left (+) / right (-) of the line. So it always finds the line again.
enum AvState : uint8_t { AV_NONE, AV_SCAN, AV_TURN, AV_SIDESTEP, AV_PASS, AV_RETURN, AV_GOTO };
float   avGoal = 0;                     // AV_GOTO: cm to drive to reach the end of the step
uint8_t avState = AV_NONE;
uint8_t avNext  = AV_NONE;              // state after the current turn
uint8_t avScan  = 0;                    // step of the left/right scan
int     avSide  = 1;                    // side of the line the car goes to: +1 left, -1 right
bool    avSwitched = false;             // already tried the other side
uint8_t avTurns = 0;
float   avA = 0, avL = 0;
float   avClearAt = -1;                 // where the obstacle edge was passed (-1 = not yet)
bool    avSeen = false;                 // PASS: the obstacle was seen on the side at least once
uint8_t avCheck = 0;                    // 0 driving, 1 stopped (looking ahead / pause), 2 sensor going back
float   avLeg = 0;                      // cm driven since the last stop
unsigned long avTimer = 0;
uint8_t frontHits = 0;                  // consecutive "obstacle ahead" readings
uint8_t sideHits = 0;                   // consecutive "obstacle on the side" readings
unsigned long lastSonarMs = 0;
Servo   head;
int16_t lastRaw = 0;
unsigned long lastGyroUs = 0;
unsigned long lastRetry = 0;
unsigned long lastTurnMs = 0;

float turnGoal = 0;
float turned = 0;                       // rotation counter for automatic turns
int   turnDir = 0;                      // +1 = left, -1 = right (direction of the goal)
int   turnMotorDir = 0;                 // direction the motors turn now (opposite = correcting an overshoot)
unsigned long turnStartMs = 0;
unsigned long turnPhaseMs = 0;
unsigned long turnMaxMs = 0;
uint8_t turnCorrections = 0;
enum TurnPhase : uint8_t { TURN_IDLE, TURN_MAIN, TURN_SETTLE, TURN_CORRECT };
uint8_t turnPhase = TURN_IDLE;
bool  replayWaitGyro = false;           // replay: turn step waiting for the gyro to come back
unsigned long replayWaitStart = 0;

unsigned long lastDistMs = 0;
unsigned long calibStartMs = 0;

// ---- Current step (measure starts from 0 at every step) ----
enum StepType : uint8_t { STEP_NONE = 0, STEP_FWD = 1, STEP_BACK = 2, STEP_TURN = 3 };
uint8_t segType  = STEP_NONE;           // type of the current step
float   segValue = 0;                   // measure of the current step (cm or deg), from 0
int     stepNum  = 0;                   // number of the current step (1, 2, 3...)

// ---- Path (recorded, or received from the web page) ----
struct Step {
  uint8_t type;
  int16_t value;                        // FWD/BACK: millimetres, TURN: tenths of degree (+ = left)
};
Step path[MAX_STEPS];
int  pathLen = 0;
bool recording = false;

bool  replaying = false;
int   replayIdx = 0;
bool  replayPause = false;
unsigned long replayPauseStart = 0;
float replayDist = 0;

// ---- Display ----
unsigned long lastPrint = 0;
float shownValue = -9999;

// ---- ESP32-CAM link ----
SoftwareSerial esp(ESP_RX_PIN, ESP_TX_PIN);
char    espBuf[24];
uint8_t espLen = 0;

// ---- Prototypes ----
void finalizeSegment();
void applyAction(Action a);
void startRecording();
void stopRecording();
void startReplay();
void abortReplay();

// ===================== RESET CAUSE / WATCHDOG =====================
// Reset cause, read as early as possible (the bootloader may clear MCUSR, it then leaves it in r2)
uint8_t resetFlags __attribute__((section(".noinit")));
void saveResetFlags() __attribute__((naked, used, section(".init0")));
void saveResetFlags() {
  __asm__ __volatile__("sts %0, r2\n" : "=m"(resetFlags));
}

// Watchdog: if the Arduino freezes (voltage drop when the motors start, I2C stuck...)
// it restarts by itself after 4 s instead of staying dead.
void feedDog() { wdt_reset(); }

// ===================== ESP32-CAM / MQTT LINK =====================
void sendStatus(const __FlashStringHelper* s) {
  esp.print(F("@status:"));
  esp.println(s);
}

void sendReplayStatus() {
  esp.print(F("@status:REPLAY "));
  esp.print(replayIdx + 1);
  esp.print('/');
  esp.println(pathLen);
}

void sendStep(int num, uint8_t type, int16_t value) {
  esp.print(F("@step:"));
  esp.print(num);
  esp.print(',');
  esp.print(type);
  esp.print(',');
  esp.println(value);
}

void sendPathToEsp() {
  esp.print(F("@path_begin:"));
  esp.println(pathLen);
  for (int i = 0; i < pathLen; i++) {
    esp.print(F("@p:"));
    esp.print(path[i].type);
    esp.print(',');
    esp.println(path[i].value);
  }
  esp.println(F("@path_end"));
}

// Send the current state (answer to PING, and heartbeat every 10 s)
void sendCurrentStatus() {
  if (replaying)      sendReplayStatus();
  else if (recording) sendStatus(F("RECORDING"));
  else                sendStatus(F("IDLE"));
}

// One command received from the web page (through MQTT + ESP32-CAM)
void handleEspLine(char* line) {
  if (line[0] != '!') {                 // not a command: ESP boot messages or bad wiring
    Serial.print(F("ESP? "));
    Serial.println(line);
    return;
  }
  char* c = line + 1;
  Serial.print(F("WEB cmd: "));
  Serial.println(c);

  if (strcmp_P(c, PSTR("REC_START")) == 0) {
    if (replaying) abortReplay();
    applyAction(ACT_STOP);
    startRecording();
  }
  else if (strcmp_P(c, PSTR("REC_STOP")) == 0) {
    if (recording) stopRecording();
    else sendStatus(F("NOT_RECORDING"));
  }
  else if (strcmp_P(c, PSTR("REPLAY")) == 0) {
    if (!replaying) {
      applyAction(ACT_STOP);
      startReplay();
    }
  }
  else if (strcmp_P(c, PSTR("STOP")) == 0) {
    if (replaying) abortReplay();
    else { applyAction(ACT_STOP); sendStatus(F("STOPPED")); }
  }
  else if (strcmp_P(c, PSTR("CLR")) == 0) {
    if (!replaying && !recording) pathLen = 0;   // start receiving a new path
  }
  else if (strncmp_P(c, PSTR("ADD:"), 4) == 0) {
    if (!replaying && !recording && pathLen < MAX_STEPS) {
      int t = atoi(c + 4);
      char* comma = strchr(c + 4, ',');
      if (comma && t >= STEP_FWD && t <= STEP_TURN) {
        path[pathLen].type  = (uint8_t)t;
        path[pathLen].value = (int16_t)atoi(comma + 1);
        pathLen++;
      }
    }
  }
  else if (strcmp_P(c, PSTR("LOADED")) == 0) {
    Serial.print(F("Path loaded: "));
    Serial.print(pathLen);
    Serial.println(F(" steps"));
    sendStatus(F("LOADED"));
  }
  else if (strcmp_P(c, PSTR("PING")) == 0) {
    sendCurrentStatus();
  }
}

void readEsp() {
  while (esp.available()) {
    char ch = esp.read();
    if (ch == '\n') {
      espBuf[espLen] = 0;
      if (espLen > 0) handleEspLine(espBuf);
      espLen = 0;
    } else if (ch != '\r' && espLen < sizeof(espBuf) - 1) {
      espBuf[espLen++] = ch;
    }
  }
}

// ===================== HELPERS =====================
bool isTurning() {
  return currentAction == ACT_LEFT || currentAction == ACT_RIGHT || currentAction == ACT_AUTO_TURN;
}

bool isStraight() {
  return currentAction == ACT_FORWARD || currentAction == ACT_BACK || currentAction == ACT_CALIB_RUN;
}

bool isControlButton(uint8_t cmd) {
  return cmd == BTN_FORWARD || cmd == BTN_BACK || cmd == BTN_LEFT || cmd == BTN_RIGHT ||
         cmd == BTN_TURN_L90 || cmd == BTN_TURN_R90 || cmd == BTN_TURN_180;
}

uint8_t stepKindOf(Action a) {
  switch (a) {
    case ACT_FORWARD:   return STEP_FWD;
    case ACT_BACK:      return STEP_BACK;
    case ACT_LEFT:
    case ACT_RIGHT:
    case ACT_AUTO_TURN: return STEP_TURN;
    default:            return STEP_NONE;
  }
}

// Print "FORWARD 12.3 cm" / "TURN LEFT 45.0 deg" (angle also shown modulo 360 if >= 1 turn)
void printMeasure(uint8_t type, float v) {
  if (type == STEP_FWD) {
    Serial.print(F("FORWARD  ")); Serial.print(v, 1); Serial.print(F(" cm"));
  } else if (type == STEP_BACK) {
    Serial.print(F("BACKWARD ")); Serial.print(v, 1); Serial.print(F(" cm"));
  } else {
    Serial.print(v >= 0 ? F("TURN LEFT  ") : F("TURN RIGHT "));
    Serial.print(fabs(v), 1);
    Serial.print(F(" deg"));
  }
}

// ===================== STEPS =====================
// Start a new step: measure restarts from 0
void startStepIfNeeded(Action a) {
  bool newClick = clickFlag;
  clickFlag = false;
  if (replaying) return;
  uint8_t k = stepKindOf(a);
  if (k == STEP_NONE) return;
  if (k != segType || newClick) {
    finalizeSegment();                  // close the previous step first (keeps the order)
    segType  = k;
    segValue = 0;                       // counter restarts at 0
    stepNum++;
    shownValue = -9999;
  }
}

// Close the current step
void finalizeSegment() {
  if (segType == STEP_NONE) return;

  bool bigEnough = (segType == STEP_TURN) ? fabs(segValue) >= MIN_STEP_DEG
                                          : segValue >= MIN_STEP_CM;

  if (recording) Serial.print(F("[REC] "));
  Serial.print(F("Step "));
  Serial.print(stepNum);

  if (bigEnough) {
    Serial.print(F(" DONE: "));
    printMeasure(segType, segValue);
    Serial.println();

    if (recording) {
      if (pathLen < MAX_STEPS) {
        path[pathLen].type  = segType;
        path[pathLen].value = (int16_t)round(segValue * 10.0);
        sendStep(stepNum, path[pathLen].type, path[pathLen].value);   // live step to the web page
        pathLen++;
      } else {
        Serial.println(F("PATH FULL"));
      }
    }
  } else {
    // Too small: tell the user, then reuse the number for the next step
    Serial.print(F(" ignored ("));
    printMeasure(segType, segValue);
    Serial.println(F(")"));
    stepNum--;
  }

  segType  = STEP_NONE;
  segValue = 0;
}

// ===================== PATH =====================
void printStep(int i) {
  Serial.print(F("  Step "));
  Serial.print(i + 1);
  Serial.print(F(": "));
  printMeasure(path[i].type, path[i].value / 10.0);
  Serial.println();
}

void printPath() {
  Serial.println(F("----"));
  Serial.print(F("PATH: "));
  Serial.print(pathLen);
  Serial.println(F(" steps"));
  for (int i = 0; i < pathLen; i++) printStep(i);
  Serial.println(F("----"));
}

// Called by the web page ("Commencer l'enregistrement")
void startRecording() {
  finalizeSegment();                    // close any step in progress (not recorded)
  recording = true;
  pathLen = 0;
  stepNum = 0;
  Serial.println(F("REC START"));
  sendStatus(F("RECORDING"));
}

// Called by the web page ("Enregistrer le trajet")
void stopRecording() {
  finalizeSegment();                    // keep the last step
  recording = false;
  Serial.println(F("REC STOP"));
  printPath();
  sendPathToEsp();                      // send the whole path to the web page, which saves it
  sendStatus(F("IDLE"));
}

// ===================== MPU6050 =====================
bool i2cPresent(uint8_t addr) {
  Wire.beginTransmission(addr);
  return Wire.endTransmission() == 0;
}

bool mpuWrite(uint8_t reg, uint8_t val) {
  Wire.beginTransmission(mpuAddr);
  Wire.write(reg);
  Wire.write(val);
  return Wire.endTransmission() == 0;
}

int mpuRead8(uint8_t reg) {
  Wire.beginTransmission(mpuAddr);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return -1;
  if (Wire.requestFrom(mpuAddr, (uint8_t)1) != 1) return -1;
  return Wire.read();
}

bool readGyroZRaw(int16_t &out) {
  Wire.beginTransmission(mpuAddr);
  Wire.write(0x47);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(mpuAddr, (uint8_t)2) != 2) return false;
  int16_t high = Wire.read();
  int16_t low  = Wire.read();
  out = (high << 8) | low;
  return true;
}

void calibrateGyro() {
  float lastAvg = gyroZoffset;
  for (int attempt = 1; attempt <= 3; attempt++) {
    for (int i = 0; i < 100; i++) { int16_t v; readGyroZRaw(v); delay(2); feedDog(); }

    long sum = 0;
    int good = 0;
    int16_t mn = 32767, mx = -32768;
    for (int i = 0; i < 500; i++) {
      int16_t v;
      if (readGyroZRaw(v)) {
        sum += v; good++;
        if (v < mn) mn = v;
        if (v > mx) mx = v;
      }
      delay(3);
      feedDog();
    }
    if (good > 0) lastAvg = (float)sum / good;

    if (good > 400 && (mx - mn) < 200) {
      gyroZoffset = lastAvg;
      Serial.print(F("Offset "));
      Serial.println(gyroZoffset, 1);
      return;
    }
    Serial.print(F("Calib moved ("));
    Serial.print(mx - mn);
    Serial.println(F(") retry"));
  }
  gyroZoffset = lastAvg;
  Serial.print(F("Calib approx, offset "));
  Serial.println(gyroZoffset, 1);
}

// Start I2C (with a timeout so a stuck bus never freezes the Arduino)
void beginI2C() {
  Wire.begin();
  Wire.setClock(100000);
  // ALWAYS set the timeout (WIRE_HAS_TIMEOUT is not defined in every core version, even when
  // the function exists): without it, motor noise on SDA/SCL makes Wire wait forever = car frozen.
  Wire.setWireTimeout(3000, true);
}

// Motor noise can leave the MPU holding SDA low: send clock pulses to free the bus, then restart I2C
void resetI2C() {
  Wire.clearWireTimeoutFlag();
  Wire.end();
  pinMode(SDA, INPUT_PULLUP);
  pinMode(SCL, INPUT_PULLUP);
  for (int i = 0; i < 9 && digitalRead(SDA) == LOW; i++) {
    pinMode(SCL, OUTPUT); digitalWrite(SCL, LOW); delayMicroseconds(5);
    pinMode(SCL, INPUT_PULLUP); delayMicroseconds(5);
  }
  beginI2C();
}

// Find and wake up the MPU6050 (fast, no calibration). quiet = no messages (reconnection)
bool wakeMPU(bool quiet) {
  if      (i2cPresent(0x68)) mpuAddr = 0x68;
  else if (i2cPresent(0x69)) mpuAddr = 0x69;
  else {
    if (!quiet) {
      Serial.println(F("MPU NOT FOUND"));
      Serial.println(F(" check VCC GND A4 A5"));
    }
    return false;
  }
  if (!mpuWrite(0x6B, 0x00)) {
    if (!quiet) Serial.println(F("MPU wake fail"));
    return false;
  }
  delay(20);
  mpuWrite(0x1A, 0x03);
  mpuWrite(0x1B, 0x08);
  if (!quiet) {
    Serial.print(F("MPU 0x"));
    Serial.print(mpuAddr, HEX);
    Serial.print(F(" id 0x"));
    Serial.println(mpuRead8(0x75), HEX);
  }
  return true;
}

// At start: wake up + calibrate (only time the car must stay still)
bool initMPU() {
  if (!wakeMPU(false)) return false;
  Serial.println(F("Calib, keep still"));
  for (int i = 0; i < 5; i++) { delay(100); feedDog(); }
  calibrateGyro();
  gyroCalibrated = true;
  driftYaw = 0;
  Serial.println(F("MPU OK"));
  lastGyroUs = micros();
  return true;
}

void updateYaw() {
  if (!mpuOk) {
    // Reconnect quickly (a few ms), WITHOUT recalibrating: the offset is still good.
    // Before: full calibration here = the car ignored the remote for ~10 s.
    if (millis() - lastRetry > 300) {
      lastRetry = millis();
      resetI2C();
      if (!gyroCalibrated) {
        if (currentAction == ACT_STOP) mpuOk = initMPU();   // never calibrated: needs the car still
      } else if (wakeMPU(true)) {
        mpuOk = true;
        gyroFails = 0;
        lastGyroUs = micros();
        Serial.println(F("Gyro back"));
      }
    }
    return;
  }

  int16_t raw;
  if (!readGyroZRaw(raw)) {
    // One bad read (motor noise) is not a disconnection: skip it, reset the bus, keep going
    gyroFails++;
    resetI2C();
    if (gyroFails >= 10) {
      Serial.println(F("Gyro ERR (SDA/SCL?)"));
      mpuOk = false;
      headingRefValid = false;          // heading unknown while the gyro is lost
      lastRetry = millis();
    }
    return;
  }
  gyroFails = 0;
  lastRaw = raw;

  // Auto-calibration while the car is really still: 1 s window, accepted only if the values
  // barely move. Fixes a bad offset from the start (car touched during calibration),
  // which made every angle drift (e.g. offset 197 instead of 29 = 2.6 deg/s of fake rotation).
  static long    stillSum = 0;
  static int     stillN = 0;
  static int16_t stillMin = 32767, stillMax = -32768;
  static unsigned long stillStart = 0;
  bool still = currentAction == ACT_STOP && turnPhase == TURN_IDLE &&
               millis() - lastMotionMs > STILL_WAIT_MS;
  if (!still || stillN == 0) {
    stillSum = 0; stillN = 0; stillMin = 32767; stillMax = -32768; stillStart = millis();
  }
  if (still) {
    stillSum += raw; stillN++;
    if (raw < stillMin) stillMin = raw;
    if (raw > stillMax) stillMax = raw;
    if (millis() - stillStart >= STILL_WINDOW_MS) {
      if (stillN > 50 && stillMax - stillMin < STILL_SPREAD) {
        float newOffset = (float)stillSum / stillN;
        if (fabs(newOffset - gyroZoffset) > 5) {
          Serial.print(F("Offset "));
          Serial.print(gyroZoffset, 1);
          Serial.print(F(" -> "));
          Serial.println(newOffset, 1);
        }
        gyroZoffset = newOffset;
        gyroCalibrated = true;
      }
      stillN = 0;                       // next window
    }
  }

  unsigned long now = micros();
  float dt = (now - lastGyroUs) / 1000000.0;
  lastGyroUs = now;

  float rate = (raw - gyroZoffset) / GYRO_SCALE * YAW_SIGN;
  if (fabs(rate) < DEADBAND) rate = 0;
  float delta = rate * dt;

  // Internal counters (needed to control the motors)
  if (turnPhase != TURN_IDLE) turned += delta;   // also while settling: the car still slides
  absHeading += delta;
  if (isStraight()) driftYaw += delta;

  // STEP ANGLE: only for turn steps made with the control buttons (not replay)
  if (replaying) return;
  if (isTurning()) lastTurnMs = millis();
  if (segType == STEP_TURN && (isTurning() || millis() - lastTurnMs < TURN_SETTLE_MS)) {
    segValue += delta;
  }
}

// ===================== DISTANCE =====================
float speedCmPerSec(int pwm) {
  return CM_PER_SEC_AT_255 * pwm / 255.0;
}

void updateDistance() {
  unsigned long nowMs = millis();
  float dt = (nowMs - lastDistMs) / 1000.0;
  lastDistMs = nowMs;

  if (!isStraight()) return;
  float d = speedCmPerSec(driveSpeed) * dt;

  if (avState != AV_NONE) {             // detour: position compared with the path line
    if (currentAction == ACT_FORWARD) {
      float rel = (absHeading - targetHeading) * (PI / 180.0);
      avA += d * cos(rel);
      avL += d * sin(rel);
      avLeg += d;
    }
    return;
  }

  if (replaying) { replayDist += d; return; }   // replay progress (own counter)
  if (currentAction == ACT_CALIB_RUN) return;   // calibration: not measured

  // STEP DISTANCE: only for the current step
  if (currentAction == ACT_FORWARD && segType == STEP_FWD)  segValue += d;
  if (currentAction == ACT_BACK    && segType == STEP_BACK) segValue += d;
}

// ===================== MOTORS =====================
void setMotor(int dirPin, int pwmPin, int speed, bool reversed) {
  bool fwd = (speed >= 0);
  if (reversed) fwd = !fwd;
  digitalWrite(dirPin, fwd ? HIGH : LOW);
  analogWrite(pwmPin, abs(speed));
}

void driveSides(int left, int right) {
  setMotor(L_DIR, L_PWM, constrain(left,  -255, 255), LEFT_REVERSED);
  setMotor(R_DIR, R_PWM, constrain(right, -255, 255), RIGHT_REVERSED);
}

void applyAction(Action a) {
  startStepIfNeeded(a);
  turnPhase = TURN_IDLE;                // any other command cancels an automatic turn
  if (!replaying && a != ACT_STOP) headingRefValid = false;   // driven by hand
  currentAction = a;
  int s = speedVal;
  switch (a) {
    case ACT_FORWARD:  driftYaw = 0; driveSpeed = s; driveSides( s,  s); break;
    case ACT_BACK:     driftYaw = 0; driveSpeed = s; driveSides(-s, -s); break;
    case ACT_LEFT:     manualTurnStart = millis(); driveSides(-MANUAL_TURN_KICK,  MANUAL_TURN_KICK); break;
    case ACT_RIGHT:    manualTurnStart = millis(); driveSides( MANUAL_TURN_KICK, -MANUAL_TURN_KICK); break;
    default:           currentAction = ACT_STOP; driveSides(0, 0); break;
  }
}

void startAutoTurn(float degrees) {
  if (!mpuOk) {
    Serial.println(F("Turn: no gyro"));
    clickFlag = false;
    return;
  }
  startStepIfNeeded(ACT_AUTO_TURN);
  if (!replaying) headingRefValid = false;      // keys 4/6/5 = driven by hand
  turnGoal    = fabs(degrees);
  turnDir     = (degrees > 0) ? 1 : -1;
  turned      = 0;
  turnCorrections = 0;
  turnMaxMs   = TURN_MAX_MS_BASE + (unsigned long)(turnGoal * TURN_MAX_MS_PER_DEG);
  currentAction = ACT_AUTO_TURN;
  driveTurn(turnDir, TURN_SPEED, TURN_MAIN);
}

// Spin in place: dir +1 = left, -1 = right
void driveTurn(int dir, int spd, uint8_t phase) {
  turnMotorDir = dir;
  turnPhase    = phase;
  turnStartMs  = millis();
  if (dir > 0) driveSides(-spd,  spd);
  else         driveSides( spd, -spd);
}

void endAutoTurn() {
  turnPhase = TURN_IDLE;
  applyAction(ACT_STOP);
}

// Automatic turn: turn -> stop a bit early -> let it slide and measure -> small corrections
void updateAutoTurn() {
  if (turnPhase == TURN_IDLE) return;
  float remaining = turnGoal - turned * turnDir;    // > 0 : not far enough, < 0 : too far

  if (!mpuOk) {                                     // no gyro: stop rather than turn blind
    Serial.println(F("Turn: gyro lost"));
    endAutoTurn();
    return;
  }

  if (turnPhase == TURN_MAIN || turnPhase == TURN_CORRECT) {
    float margin = (turnPhase == TURN_MAIN) ? TURN_MARGIN : CORR_MARGIN;
    bool reached = (turnMotorDir == turnDir) ? remaining <= margin : remaining >= -margin;
    unsigned long limit = (turnPhase == TURN_MAIN) ? turnMaxMs : 2000;
    if (reached || millis() - turnStartMs > limit) {
      if (!reached) { Serial.println(F("Turn timeout")); }
      driveSides(0, 0);
      turnPhase   = TURN_SETTLE;
      turnPhaseMs = millis();
    }
  }
  else if (turnPhase == TURN_SETTLE && millis() - turnPhaseMs >= TURN_SETTLE_MS) {
    if (fabs(remaining) > TURN_TOL && turnCorrections < TURN_MAX_CORR) {
      turnCorrections++;
      driveTurn(remaining > 0 ? turnDir : -turnDir, CORR_SPEED, TURN_CORRECT);
    } else {
      Serial.print(F("Turn "));
      Serial.print(turned * turnDir, 1);
      Serial.print(F(" / "));
      Serial.print(turnGoal, 1);
      Serial.print(F(" corr "));
      Serial.println(turnCorrections);
      if (replaying)      endAutoTurn();
    }
  }
}

void startCalibRun() {
  Serial.println(F("CALIB RUN 2s"));
  driftYaw = 0;
  headingRefValid = false;
  calibStartMs = millis();
  currentAction = ACT_CALIB_RUN;
  driveSpeed = speedVal;
  driveSides(speedVal, speedVal);
}

void updateMotion() {
  if (isStraight() && mpuOk) {
    int base = (currentAction == ACT_BACK) ? -driveSpeed : driveSpeed;
    // Replay: keep the ABSOLUTE heading of the path. By hand: keep the heading of the start of the move.
    float err = replaying ? absHeading - holdHeading : driftYaw;
    int corr = constrain((int)(KP_STRAIGHT * err), -MAX_CORR, MAX_CORR);
    driveSides(base + corr, base - corr);
  }

  updateAutoTurn();

  // Arrows left/right: after the start kick, turn slowly
  if ((currentAction == ACT_LEFT || currentAction == ACT_RIGHT) &&
      millis() - manualTurnStart >= MANUAL_TURN_KICK_MS) {
    int t = (currentAction == ACT_LEFT) ? 1 : -1;
    driveSides(-t * MANUAL_TURN_SPEED, t * MANUAL_TURN_SPEED);
  }

  if (currentAction == ACT_CALIB_RUN && millis() - calibStartMs >= CALIB_RUN_MS) {
    applyAction(ACT_STOP);
    float secs = CALIB_RUN_MS / 1000.0;
    Serial.println(F("CALIB DONE"));
    Serial.println(F("Measure cm, set:"));
    Serial.print(F("CM_PER_SEC_AT_255=cm*"));
    Serial.println(255.0 / (secs * speedVal), 4);
  }
}

// ===================== REPLAY (started from the web page) =====================
// How much to turn now to face targetHeading (keeps the intended direction for a U-turn)
float headingTurn() {
  float diff = targetHeading - absHeading;
  while (diff >  270) diff -= 360;
  while (diff < -270) diff += 360;
  return diff;
}

// ===================== OBSTACLE AVOIDANCE =====================
// Distance seen by the ultrasonic sensor (cm). 999 = nothing (free).
int sonarCm() {
  digitalWrite(US_TRIG, LOW);  delayMicroseconds(3);
  digitalWrite(US_TRIG, HIGH); delayMicroseconds(10);
  digitalWrite(US_TRIG, LOW);
  unsigned long us = pulseIn(US_ECHO, HIGH, 15000UL);   // 15 ms max = ~2.5 m
  if (us < 120) return 999;             // no echo (or a glitch shorter than 2 cm)
  return (int)(us / 58UL);
}

// Turn the sensor. The servo is powered (pulses) ONLY while it moves, then released:
// a servo always driven shakes and draws current -> electrical noise (IR receiver blinking,
// false IR codes) and voltage drops (ESP32-CAM disconnecting). The SG90 stays in place unpowered.
// The servo also turns SLOWLY (a few degrees at a time), not in one jump.
unsigned long lastLookMs = 0, servoStepMs = 0, servoArriveMs = 0;
int servoPos = SERVO_FRONT, servoTarget = SERVO_FRONT;

void look(int angle) {
  if (angle == servoTarget) return;
  servoTarget = angle;
  lastLookMs = millis();
}

// true when the sensor has arrived and is steady: a measure can be taken
bool servoReady() {
  return servoPos == servoTarget && millis() - servoArriveMs >= SERVO_SETTLE_MS;
}

void updateServo() {
  if (servoPos != servoTarget) {
    if (millis() - servoStepMs < SERVO_STEP_MS) return;
    servoStepMs = millis();
    if (!head.attached()) head.attach(SERVO_PIN);
    servoPos += constrain(servoTarget - servoPos, -SERVO_STEP_DEG, SERVO_STEP_DEG);
    head.write(servoPos);
    lastLookMs = millis();
    if (servoPos == servoTarget) servoArriveMs = millis();
  } else if (head.attached() && millis() - lastLookMs > SERVO_HOLD_MS) {
    head.detach();                      // arrived: stop the pulses
  }
}

// Servo angle to look to one side of the car: +1 = left, -1 = right
int lookAngle(int dir) { return dir > 0 ? SERVO_LEFT : SERVO_RIGHT; }

void avBlocked() {
  applyAction(ACT_STOP);
  avState = AV_NONE;
  replaying = false;
  headingRefValid = false;
  look(SERVO_FRONT);
  Serial.println(F("STOP: blocked"));
  sendStatus(F("BLOCKED"));
}

// Turn to face (path direction + rel) degrees, then go to state 'next'
void avTurnTo(float rel, uint8_t next) {
  if (++avTurns > MAX_DETOUR_TURNS || !mpuOk) { avBlocked(); return; }
  avHalt();
  holdHeading = targetHeading + rel;
  float diff = holdHeading - absHeading;
  while (diff >  270) diff -= 360;
  while (diff < -270) diff += 360;
  startAutoTurn(diff);
  avNext  = next;
  avState = AV_TURN;
}

// Straight at the path speed (the heading kept is holdHeading)
void avDrive() {
  driftYaw = 0;
  driveSpeed = speedVal;
  currentAction = ACT_FORWARD;
  driveSides(speedVal, speedVal);
  avLeg = 0;
}

// Stop during the detour; the slide after stopping is added to the position
void avHalt() {
  if (currentAction == ACT_FORWARD) {
    float rel = (absHeading - targetHeading) * (PI / 180.0);
    avA += STOP_SLIDE_CM * cos(rel);
    avL += STOP_SLIDE_CM * sin(rel);
  }
  applyAction(ACT_STOP);
  avTimer = millis();
}

float avPassStart = 0;

// The turn is finished: start the next part of the detour
void avEnterNext() {
  avState = avNext;
  avClearAt = -1;
  avSeen = false;
  avCheck = 0;
  avTimer = millis();
  avPassStart = avA;
  sideHits = 0;
  Serial.print(F("Det a=")); Serial.print(avA, 0);
  Serial.print(F(" l=")); Serial.print(avL, 0); Serial.println(F(" cm"));

  if (avState == AV_NONE) {             // back on the path line: continue the step
    replayDist = avA;                   // position along the step, obstacle passed
    holdHeading = targetHeading;
    frontHits = 0;
    look(SERVO_FRONT);
    Serial.println(F("Detour done"));
    applyAction(ACT_FORWARD);
    return;
  }
  look(avState >= AV_RETURN ? SERVO_FRONT : lookAngle(-avSide));
  if (avState >= AV_RETURN) avDrive();
  else avCheck = 2;                     // wait for the sensor to face the obstacle, then go
}

// Obstacle ahead: stop, look left and right
void startAvoid() {
  applyAction(ACT_STOP);
  Serial.println(F("OBSTACLE ahead"));
  sendStatus(F("OBSTACLE"));
  avState = AV_SCAN;
  avScan  = 0;
  avTimer = 0;                          // no wait before the first scan
  avA = replayDist;                     // position along the step
  avL = 0;
  avTurns = 0;
  avSwitched = false;
  look(SERVO_RIGHT);                    // RIGHT is checked first
}

// Sum of the turns right after the current step; j = index of the step after them
float turnsAfter(int &j) {
  float th = 0;
  j = replayIdx + 1;
  while (j < pathLen && path[j].type == STEP_TURN) th += path[j++].value / 10.0;
  return th;
}

// Obstacle passed: go back to the path. If the car went past the end of the step (obstacle
// near a corner of the path), its position is taken on the NEXT line of the path instead,
// so it does not come back to a corner that is already behind it.
void avRejoin() {
  float L = path[replayIdx].value / 10.0;
  while (avA > L) {
    int j;
    float th = turnsAfter(j);
    if (j >= pathLen || path[j].type != STEP_FWD) break;
    float r = th * (PI / 180.0), px = avA - L;
    float na = px * cos(r) + avL * sin(r);         // position seen from the next line
    if (na < 0) break;
    avL = avL * cos(r) - px * sin(r);
    avA = na;
    targetHeading += th;                           // those turns are done by the detour
    replayIdx = j;
    L = path[j].value / 10.0;
    sendReplayStatus();
  }
  if (avA > L) {                        // past the end: drive straight to the end point
    avGoal = sqrt((L - avA) * (L - avA) + avL * avL);
    avTurnTo(atan2(-avL, L - avA) * (180.0 / PI), AV_GOTO);
    return;
  }
  avSide = (avL >= 0) ? 1 : -1;
  if (fabs(avL) < 3) avTurnTo(0, AV_NONE);         // already on the line
  else avTurnTo(-avSide * 90, AV_RETURN);          // same sidestep, the other way
}

// Moving during the detour (sideways, along the obstacle, or back to the line)
void avMove() {
  if (avState == AV_GOTO) {             // straight to the end point of the step
    if (avLeg + STOP_SLIDE_CM >= avGoal) {
      avHalt();
      avState = AV_NONE;
      replayDist = path[replayIdx].value / 10.0;   // step finished -> next step (absolute heading)
      holdHeading = targetHeading;
      look(SERVO_FRONT);
      Serial.println(F("Detour done"));
      return;
    }
    if (servoReady() && millis() - lastSonarMs >= 80) {
      lastSonarMs = millis();
      if (sonarCm() < FRONT_CHECK_CM) avBlocked();
    }
    return;
  }
  float s = avL * avSide;               // cm on the chosen side of the line
  if (fabs(avL) > MAX_OFFSET_CM) { avBlocked(); return; }

  // Along the obstacle and already level with the END of the step, where the path turns or
  // ends: do not go farther, go back now (straight sideways to the end point / next line),
  // so the car reaches the target of the path instead of going past it.
  if (avState == AV_PASS && avA >= path[replayIdx].value / 10.0) {
    int j;
    float th = turnsAfter(j);
    if (j >= pathLen || fabs(th) > 20) { avRejoin(); return; }
  }

  if (avState == AV_RETURN) {           // going back to the line, sensor looking ahead
    if (avCheck) {                      // short stop, like on the way out (same slides)
      if (millis() - avTimer >= RETURN_PAUSE_MS) { avCheck = 0; avDrive(); }
      return;
    }
    if (s <= 0) { avTurnTo(0, AV_NONE); return; }
    if (avLeg >= FRONT_CHECK_CM) { avHalt(); avCheck = 1; return; }
    if (servoReady() && millis() - lastSonarMs >= 80) {
      lastSonarMs = millis();
      if (sonarCm() < DETOUR_FRONT_CM) {
        Serial.println(F("Detour: line blocked"));
        avTurnTo(0, AV_PASS);
      }
    }
    return;
  }

  // SIDESTEP / PASS: drive with the sensor looking at the obstacle.
  // Every FRONT_CHECK_CM: stop, turn the sensor ahead (slowly), measure, turn it back, go on.
  if (avCheck == 0 && avLeg >= FRONT_CHECK_CM) {
    avHalt();
    avCheck = 1;
    look(SERVO_FRONT);
    return;
  }
  if (!servoReady()) return;
  if (avCheck == 2) { avCheck = 0; avDrive(); return; }   // sensor back on the obstacle: go
  if (avCheck == 0 && millis() - lastSonarMs < 70) return;
  lastSonarMs = millis();
  int d = sonarCm();

  if (avCheck == 0) {                   // looking at the obstacle while driving
    // One stray echo (motors, vibrations) must NOT cancel "free": before, a single bad reading
    // restarted the count and the car never turned. The obstacle counts after 2 readings in a row.
    if (d > SIDE_CLEAR_CM) sideHits = 0;
    else if (sideHits < 2) sideHits++;
    bool clear = sideHits < 2;
    if (avState == AV_SIDESTEP) {
      // going sideways: the obstacle is in the path direction; free = its edge is passed
      if (clear && s > 5) { if (avClearAt < 0) avClearAt = s; }
      else if (!clear) avClearAt = -1;
      if (avClearAt >= 0 && s >= avClearAt + SIDE_MARGIN_CM) { avTurnTo(0, AV_PASS); return; }
    } else {
      // along the obstacle: free = its end is passed
      if (!clear) { avSeen = true; avClearAt = -1; }
      else if ((avSeen || avA - avPassStart > 40) && avClearAt < 0) avClearAt = avA;
      if (avClearAt >= 0 && avA >= avClearAt + PASS_MARGIN_CM) { avRejoin(); return; }
    }
    return;
  }

  // avCheck == 1: stopped, sensor looking ahead
  if (d < DETOUR_FRONT_CM) {            // another obstacle ahead
    if (avState == AV_SIDESTEP) {
      if (avSwitched) { avBlocked(); return; }
      avSwitched = true;
      avSide = -avSide;
      Serial.println(F("Detour: other side"));
      avTurnTo(avSide * 90, AV_SIDESTEP);
    } else {
      Serial.println(F("Detour: farther out"));
      avTurnTo(avSide * 90, AV_SIDESTEP);
    }
    return;
  }
  avCheck = 2;                          // free: sensor back to the obstacle, then go on
  look(lookAngle(-avSide));
}

void updateAvoid() {
  if (avState == AV_SCAN) {
    // 1. RIGHT free -> right bypass.  2. else LEFT free -> left bypass.
    // 3. both blocked -> stay stopped, look ahead again after a while (the obstacle may go away),
    //    then scan again.
    if (!servoReady() || millis() - avTimer < WAIT_RESCAN_MS) return;
    int d = sonarCm();
    if (avScan == 2) {                             // waited: is the way ahead free again?
      if (d >= OBST_DIST_CM) { avNext = AV_NONE; avEnterNext(); }   // yes: go on along the track
      else { avScan = 0; look(SERVO_RIGHT); }
      return;
    }
    if (d < MIN_SCAN_FREE_CM) {                    // this side is blocked
      if (avScan == 0) { avScan = 1; look(SERVO_LEFT); }   // RIGHT blocked -> look LEFT
      else {                                       // both blocked: stop and wait
        Serial.println(F("Both blocked: wait"));
        avScan = 2;
        look(SERVO_FRONT);
        avTimer = millis();
      }
      return;
    }
    avSide = (avScan == 0) ? -1 : 1;               // RIGHT free -> right bypass, else left
    // Sensor straight to the OBSTACLE side (right bypass -> obstacle on the left), while turning
    look(lookAngle(-avSide));
    avTurnTo(avSide * 90, AV_SIDESTEP);
  }
  else if (avState == AV_TURN) {
    if (turnPhase == TURN_IDLE && currentAction != ACT_AUTO_TURN) avEnterNext();
  }
  else avMove();
}

void beginReplayStep() {
  if (replayIdx >= pathLen) {
    replaying = false;
    applyAction(ACT_STOP);
    headingRefValid = mpuOk;            // the return can continue from this exact reference
    Serial.print(F("ARRIVED, heading err "));
    Serial.print(absHeading - targetHeading, 1);
    Serial.println(F(" deg"));
    sendStatus(F("ARRIVED"));
    return;
  }
  Serial.print(F("Replay"));
  printStep(replayIdx);
  sendReplayStatus();
  replayPause = false;
  replayDist = 0;                       // replay progress restarts at 0 for every step
  turned = 0;
  shownValue = -9999;

  Step &s = path[replayIdx];
  if (s.type == STEP_TURN) {
    targetHeading += s.value / 10.0;    // new direction to face (absolute)
    if (mpuOk) startAutoTurn(headingTurn());
    else {                              // before: the turn was silently SKIPPED -> wrong direction
      Serial.println(F("Wait gyro"));
      replayWaitGyro  = true;
      replayWaitStart = millis();
    }
  }
  else {
    holdHeading = targetHeading;        // go straight along the path
    frontHits = 0;
    look(SERVO_FRONT);
    applyAction(s.type == STEP_FWD ? ACT_FORWARD : ACT_BACK);
  }
}

void startReplay() {
  Serial.println(F("Replay req"));
  if (recording) stopRecording();
  else finalizeSegment();
  if (pathLen == 0) {
    Serial.println(F("No path"));
    sendStatus(F("NO_PATH"));
    return;
  }
  Serial.print(F("REPLAY "));
  Serial.print(pathLen);
  Serial.println(F(" steps"));
  if (!headingRefValid) {
    // Car placed/driven by hand: its current direction becomes the reference
    targetHeading = absHeading;
    Serial.println(F("Heading: new ref"));
  } else {
    Serial.print(F("Heading kept, corr "));
    Serial.print(absHeading - targetHeading, 1);
    Serial.println(F(" deg"));
  }
  replaying = true;
  replayIdx = 0;
  beginReplayStep();
}

void abortReplay() {
  replaying = false;
  replayWaitGyro = false;
  avState = AV_NONE;
  look(SERVO_FRONT);
  headingRefValid = false;
  applyAction(ACT_STOP);
  Serial.println(F("REPLAY STOP"));
  sendStatus(F("STOPPED"));
}

void updateReplay() {
  if (!replaying) return;

  if (replayPause) {
    if (millis() - replayPauseStart >= REPLAY_PAUSE_MS) {
      replayIdx++;
      beginReplayStep();
    }
    return;
  }

  Step &s = path[replayIdx];

  if (replayWaitGyro) {                 // the gyro reconnects in < 1 s after motor noise
    if (mpuOk) {
      replayWaitGyro = false;
      startAutoTurn(headingTurn());
    } else if (millis() - replayWaitStart > GYRO_WAIT_MS) {
      replayWaitGyro = false;
      replaying = false;
      headingRefValid = false;
      applyAction(ACT_STOP);
      Serial.println(F("STOP: gyro lost"));
      sendStatus(F("GYRO_ERROR"));
    }
    return;
  }

  if (avState != AV_NONE) {             // going around an obstacle
    updateAvoid();
    return;
  }

  // Going forward: watch ahead. 2 readings in a row (not 1: noise) -> avoid the obstacle,
  // unless it is beyond the end of this step anyway.
  if (s.type == STEP_FWD && currentAction == ACT_FORWARD && servoReady() &&
      millis() - lastSonarMs >= 70) {
    lastSonarMs = millis();
    int d = sonarCm();
    float left = s.value / 10.0 - replayDist;
    if (d < OBST_DIST_CM && d < left + 3) {   // beyond the end of the step: not in the way
      if (++frontHits >= 2) { startAvoid(); return; }
    } else frontHits = 0;
  }

  bool done;
  if (s.type == STEP_TURN) done = (currentAction == ACT_STOP);
  else                     done = (replayDist >= s.value / 10.0);

  if (done) {
    applyAction(ACT_STOP);
    replayPause = true;
    replayPauseStart = millis();
  }
}

// ===================== DISPLAY (current step only, from 0) =====================
void showStatus() {
  if (millis() - lastPrint < 300) return;

  float cur;
  if (replaying && !replayPause) {
    Step &s = path[replayIdx];
    cur = (s.type == STEP_TURN) ? fabs(turned) : replayDist;
  } else if (!replaying && segType != STEP_NONE) {
    cur = segValue;
  } else {
    return;                             // no step in progress -> print nothing
  }
  if (fabs(cur - shownValue) < 0.05) return;
  shownValue = cur;
  lastPrint = millis();

  if (replaying) {
    Step &s = path[replayIdx];
    Serial.print(F("[REPLAY "));
    Serial.print(replayIdx + 1);
    Serial.print('/');
    Serial.print(pathLen);
    Serial.print(F("] "));
    Serial.print(cur, 1);
    Serial.print(F(" / "));
    printMeasure(s.type, s.value / 10.0);
    Serial.println();
  } else {
    if (recording) Serial.print(F("[REC] "));
    Serial.print(F("Step "));
    Serial.print(stepNum);
    Serial.print(F(": "));
    printMeasure(segType, segValue);
    Serial.println();
  }
}

// ===================== SETUP / LOOP =====================
void setup() {
  uint8_t cause = resetFlags | MCUSR;
  MCUSR = 0;
  wdt_disable();                        // still on after a watchdog reset: off during the start
  pinMode(L_DIR, OUTPUT);
  pinMode(L_PWM, OUTPUT);
  pinMode(R_DIR, OUTPUT);
  pinMode(R_PWM, OUTPUT);
  applyAction(ACT_STOP);

  Serial.begin(115200);
  esp.begin(9600);
  delay(200);
  Serial.println(F("=== ROBOT ==="));

  // Tell the web page WHY the Arduino (re)started
  const __FlashStringHelper* why;
  // EXTRF first: after a reset button / USB reset, the bootloader starts the program through
  // the watchdog, so WDRF is also set then (it is NOT a freeze in that case)
  if      (cause & _BV(EXTRF)) why = F("BOOT_RESET");      // reset button / upload / USB
  else if (cause & _BV(PORF))  why = F("BOOT_POWER");      // power switched on
  else if (cause & _BV(BORF))  why = F("BOOT_BROWNOUT");   // voltage too low (motors)
  else if (cause & _BV(WDRF))  why = F("BOOT_WATCHDOG");   // it was frozen
  else                         why = F("BOOT_RESET");
  Serial.print(F("Boot: "));
  Serial.println(why);
  sendStatus(why);

  wdt_enable(WDTO_4S);

  beginI2C();

  mpuOk = initMPU();
  lastRetry = millis();
  lastDistMs = millis();

  pinMode(US_TRIG, OUTPUT);
  digitalWrite(US_TRIG, LOW);
  pinMode(US_ECHO, INPUT);

  head.attach(SERVO_PIN);               // start position: looking ahead (released after a moment)
  head.write(SERVO_FRONT);
  lastLookMs = millis();

  IrReceiver.begin(IR_PIN, DISABLE_LED_FEEDBACK);
  Serial.println(F("Ready"));
  sendStatus(F("IDLE"));
}

void loop() {
  feedDog();
  updateYaw();
  updateDistance();
  readEsp();                            // commands from the web page

  if (IrReceiver.decode()) {
    unsigned long gap = millis() - lastIrAnyMs;   // time since the previous IR frame
    lastIrAnyMs = millis();

    if (IrReceiver.decodedIRData.protocol == UNKNOWN) {
      if (currentAction != ACT_STOP) lastIR = millis();   // repeat frames (button held)
    } else {
      uint8_t cmd = IrReceiver.decodedIRData.command;
      bool isRepeat = IrReceiver.decodedIRData.flags & IRDATA_FLAGS_IS_REPEAT;
      lastIR = millis();

      bool newClick = !isRepeat && gap > NEW_CLICK_GAP_MS;

      if (newClick) {
        Serial.print(F("IR code: 0x"));
        Serial.println(cmd, HEX);
      }

      if (replaying) {
        // a REAL remote key = emergency stop (IR noise decoded as code 0x0 stopped the replay)
        if (newClick && (isControlButton(cmd) || cmd == BTN_OK_STOP)) abortReplay();
      } else {
        clickFlag = newClick && isControlButton(cmd);
        bool busy = (currentAction == ACT_AUTO_TURN || currentAction == ACT_CALIB_RUN);

        Action wanted = currentAction;
        if      (cmd == BTN_FORWARD) wanted = ACT_FORWARD;
        else if (cmd == BTN_BACK)    wanted = ACT_BACK;
        else if (cmd == BTN_LEFT)    wanted = ACT_LEFT;
        else if (cmd == BTN_RIGHT)   wanted = ACT_RIGHT;
        else if (cmd == BTN_OK_STOP) wanted = ACT_STOP;
        else if (cmd == BTN_SPD_UP && newClick) {
          speedVal = min(255, speedVal + 25);
          if (!busy) applyAction(currentAction);
        }
        else if (cmd == BTN_SPD_DN && newClick) {
          speedVal = max(100, speedVal - 25);
          if (!busy) applyAction(currentAction);
        }
        else if (cmd == BTN_TURN_L90  && newClick) startAutoTurn(90);
        else if (cmd == BTN_TURN_R90  && newClick) startAutoTurn(-90);
        else if (cmd == BTN_TURN_180  && newClick) startAutoTurn(180);
        else if (cmd == BTN_SHOW_PATH && newClick) printPath();
        else if (cmd == BTN_CALIB_RUN && newClick && currentAction == ACT_STOP && !recording) startCalibRun();
        else if (cmd == BTN_RECALIB && newClick && currentAction == ACT_STOP && mpuOk) {
          Serial.println(F("Recalib, keep still"));
          calibrateGyro();
          lastGyroUs = micros();
        }

        if (!replaying && wanted != currentAction) {
          applyAction(wanted);
        } else if (clickFlag && wanted == currentAction) {
          startStepIfNeeded(currentAction);   // same button clicked again while moving -> new step
        }
        clickFlag = false;
      }
    }
    IrReceiver.resume();
  }

  updateMotion();
  updateReplay();

  // Safety: stop when the button is released (not during auto turn / calibration / replay)
  if (!replaying && currentAction != ACT_STOP && currentAction != ACT_AUTO_TURN &&
      currentAction != ACT_CALIB_RUN &&
      millis() - lastIR > (isTurning() ? TURN_TIMEOUT_MS : TIMEOUT_MS)) {
    applyAction(ACT_STOP);
  }

  // Close the step as soon as the car has stopped
  if (currentAction != ACT_STOP) lastMotionMs = millis();
  if (segType != STEP_NONE && currentAction == ACT_STOP &&
      millis() - lastMotionMs > TURN_SETTLE_MS) {
    finalizeSegment();
  }

  updateServo();
  showStatus();

  // Heartbeat: tell the web page every 10 s that the Arduino is alive (and in which state)
  static unsigned long lastHeartbeat = 0;
  if (millis() - lastHeartbeat > 10000) {
    lastHeartbeat = millis();
    sendCurrentStatus();
  }
}
