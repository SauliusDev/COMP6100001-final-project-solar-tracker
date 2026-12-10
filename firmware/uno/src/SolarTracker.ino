// Arduino Uno firmware for the mounted solar tracker.
#include <Adafruit_INA219.h>
#include <Servo.h>
#include <SoftwareSerial.h>
#include <Wire.h>
#include <util/atomic.h>

// LDR dividers: 5V -> LDR -> analog input -> 10k resistor -> GND.
constexpr uint8_t kTopLeftLdrPin = A1;
constexpr uint8_t kTopRightLdrPin = A0;
constexpr uint8_t kBottomLeftLdrPin = A2;
constexpr uint8_t kBottomRightLdrPin = A3;

constexpr uint8_t kPanPin = 9;
constexpr uint8_t kTiltPin = 10;
constexpr uint8_t kTiltLimitPin = 4;

constexpr bool kMountCalibrated = true;
// Pan has no external stop; use the positional servo's full command range.
constexpr int kPanMin = 0;
constexpr int kPanMax = 180;
constexpr int kPanStart = 90;
// Tilt is restricted by the mount.
constexpr int kTiltMin = 0;
constexpr int kPressedBootReference = 62;  // Conservative reference, not a measured angle.
constexpr int kTiltMax = 180;
constexpr int kTiltStart = 180;
static_assert(0 <= kPanMin && kPanMin < kPanStart && kPanStart < kPanMax && kPanMax <= 180,
              "Pan start must be inside the calibrated range.");
static_assert(0 <= kTiltMin && kTiltMin <= kPressedBootReference && kPressedBootReference < kTiltMax &&
              kTiltMin <= kTiltStart && kTiltStart <= kTiltMax && kTiltMax <= 180,
              "Tilt limits and start must be in range.");

constexpr int kSensorDeadband = 35;
constexpr int kSensorStopBand = 25;
constexpr int kFullSpeedDifference = 220;
constexpr int kMinimumLight = 80;  // Average ADC below which tracking pauses.
// Use +1 if increasing the command turns toward the left or up, respectively.
constexpr int kPanDirection = -1;
constexpr int kTiltDirection = -1;

constexpr unsigned long kLightSampleIntervalMs = 50;
constexpr unsigned long kSlowTrackingIntervalMs = 200;
constexpr unsigned long kFastTrackingIntervalMs = 50;
constexpr unsigned long kManualIntervalMs = 25;
constexpr unsigned long kTiltApproachIntervalMs = 100;
constexpr unsigned long kReportIntervalMs = 250;

Servo panServo;
Servo tiltServo;
// One-way telemetry TX on D3; D2 is the unused SoftwareSerial RX.
SoftwareSerial esp32Serial(2, 3);
Adafruit_INA219 ina219;

int panAngle = kPanStart;
int tiltAngle = kTiltStart;
int panGoal = kPanStart;
int tiltGoal = kTiltStart;
int topLeft = 0;
int topRight = 0;
int bottomLeft = 0;
int bottomRight = 0;
bool trackingEnabled = false;
bool motionArmed = false;
enum class StopReason : uint8_t { None, Boot, Command, TiltLimit };
StopReason motionStopReason = StopReason::Boot;
bool ina219Available = false;
unsigned long lastTrackMs = 0;
unsigned long lastSolarPanStepMs = 0;
int filteredHorizontal = 0;  // Four times the filtered ADC difference.
int filteredVertical = 0;
int solarPanDirection = 0;
int solarTiltDirection = 0;
bool solarFilterReady = false;
unsigned long lastManualMs = 0;
unsigned long lastTiltStepMs = 0;
bool tiltWasOpen = false;
unsigned long lastReportMs = 0;
unsigned long lastEsp32ReportMs = 0;
char esp32Frame[64];
uint8_t esp32FrameLength = 0;
uint8_t esp32FrameOffset = 0;

bool tiltLimitOpen() {
  return digitalRead(kTiltLimitPin) == HIGH;
}

int manualTiltMin() {
  return tiltLimitOpen() ? tiltAngle : kTiltMin;
}

void releaseTiltSignal() {
  if (tiltServo.attached()) {
    tiltServo.detach();
    digitalWrite(kTiltPin, LOW);
  }
}

void checkTiltSwitch() {
  const bool open = tiltLimitOpen();
  if (open && !tiltWasOpen) {
    tiltGoal = tiltAngle;
    releaseTiltSignal();
    motionStopReason = StopReason::TiltLimit;
  }
  tiltWasOpen = open;
}

void disarmMotion(StopReason reason) {
  motionStopReason = reason;
  trackingEnabled = false;
  motionArmed = false;
  if (panServo.attached()) {
    panServo.detach();
    digitalWrite(kPanPin, LOW);
  }
  releaseTiltSignal();
}

void printTelemetry() {
  const float voltage = ina219Available ? ina219.getBusVoltage_V() : 0.0f;
  const float currentMa = ina219Available ? ina219.getCurrent_mA() : 0.0f;
  const float powerMw = ina219Available ? ina219.getPower_mW() : 0.0f;

  // JSON stream for the Python dashboard over the Uno's USB serial port.
  // Keep the original keys in analog pin order for existing receivers.
  Serial.print(F("{\"ldr\":{\"left\":"));
  Serial.print(topRight);
  Serial.print(F(",\"right\":"));
  Serial.print(topLeft);
  Serial.print(F(",\"up\":"));
  Serial.print(bottomLeft);
  Serial.print(F(",\"down\":"));
  Serial.print(bottomRight);
  Serial.print(F("},\"ldr_corner_pins\":["));
  Serial.print(kTopLeftLdrPin - A0);
  Serial.print(',');
  Serial.print(kTopRightLdrPin - A0);
  Serial.print(',');
  Serial.print(kBottomLeftLdrPin - A0);
  Serial.print(',');
  Serial.print(kBottomRightLdrPin - A0);
  Serial.print(F("],\"pan\":"));
  Serial.print(panAngle);
  Serial.print(F(",\"tilt\":"));
  Serial.print(tiltAngle);
  Serial.print(F(",\"pan_goal_deg\":"));
  Serial.print(panGoal);
  Serial.print(F(",\"tilt_goal_deg\":"));
  Serial.print(tiltGoal);
  Serial.print(F(",\"tilt_manual_min_deg\":"));
  Serial.print(manualTiltMin());
  Serial.print(F(",\"directional_tilt_limit\":true"));
  Serial.print(F(",\"tracking\":"));
  Serial.print(trackingEnabled ? F("true") : F("false"));
  Serial.print(F(",\"tilt_limit_open\":"));
  Serial.print(tiltLimitOpen() ? F("true") : F("false"));
  Serial.print(F(",\"motion_armed\":"));
  Serial.print(motionArmed ? F("true") : F("false"));
  Serial.print(F(",\"tilt_signal_active\":"));
  Serial.print(tiltServo.attached() ? F("true") : F("false"));
  Serial.print(F(",\"motion_stop_reason\":"));
  switch (motionStopReason) {
    case StopReason::Boot: Serial.print(F("\"boot\"")); break;
    case StopReason::Command: Serial.print(F("\"stop command\"")); break;
    case StopReason::TiltLimit: Serial.print(F("\"tilt switch tripped\"")); break;
    default: Serial.print(F("null")); break;
  }
  Serial.print(F(",\"mount_calibrated\":"));
  Serial.print(kMountCalibrated ? F("true") : F("false"));
  Serial.print(F(",\"ina_ok\":"));
  Serial.print(ina219Available ? F("true") : F("false"));
  Serial.print(F(",\"voltage_v\":"));
  Serial.print(voltage, 3);
  Serial.print(F(",\"current_ma\":"));
  Serial.print(currentMa, 1);
  Serial.print(F(",\"power_mw\":"));
  Serial.print(powerMw, 1);
  Serial.println(F("}"));
}

void queueEsp32Telemetry() {
  char voltage[16];
  dtostrf(ina219Available ? ina219.getBusVoltage_V() : 0.0f, 1, 2, voltage);
  const int length = snprintf_P(esp32Frame, sizeof(esp32Frame),
      PSTR("T,%d,%d,%d,%d,%d,%d,%d,%s\r\n"),
      topRight, topLeft, bottomLeft, bottomRight, panAngle, tiltAngle,
      trackingEnabled ? 1 : 0, voltage);
  esp32FrameOffset = 0;
  esp32FrameLength = length > 0 && length < static_cast<int>(sizeof(esp32Frame)) ? length : 0;
}

void sendEsp32Byte() {
  if (esp32FrameOffset == esp32FrameLength) return;
  if (panServo.attached() || tiltServo.attached()) {
    // On the Uno, Servo uses Timer1 at F_CPU/8. Compare A is set to
    // REFRESH_INTERVAL only after both PWM pulses have ended.
    constexpr uint16_t ticksPerUs = F_CPU / 8 / 1000000;
    constexpr uint16_t refreshTicks = REFRESH_INTERVAL * ticksPerUs;
    uint16_t counter;
    uint16_t nextCompare;
    ATOMIC_BLOCK(ATOMIC_RESTORESTATE) {
      counter = TCNT1;
      nextCompare = OCR1A;
    }
    // SoftwareSerial masks interrupts for most of a byte (~0.5 ms at 19200).
    // Leave 2 ms before the next refresh; recheck the window for every byte.
    if (nextCompare != refreshTicks || counter >= refreshTicks - 2000 * ticksPerUs) return;
  }
  esp32Serial.write(esp32Frame[esp32FrameOffset++]);
}

void setStartingAngles() {
  panAngle = kPanStart;
  tiltAngle = kTiltStart;
  panServo.write(panAngle);
  tiltServo.write(tiltAngle);
}

void attachServos() {
  if (!panServo.attached()) panServo.attach(kPanPin);
  if (!tiltServo.attached() && !tiltLimitOpen()) tiltServo.attach(kTiltPin);
  motionArmed = true;
  motionStopReason = StopReason::None;
}

int readLight(uint8_t pin) {
  analogRead(pin);  // Let the shared ADC settle after switching channels.
  int sum = 0;
  for (int sample = 0; sample < 4; ++sample) sum += analogRead(pin);
  return sum / 4;
}

void readLdrs() {
  topLeft = readLight(kTopLeftLdrPin);
  topRight = readLight(kTopRightLdrPin);
  bottomLeft = readLight(kBottomLeftLdrPin);
  bottomRight = readLight(kBottomRightLdrPin);
}

void stepAxis(Servo &servo, int &angle, int step, int minimum, int maximum) {
  const int next = constrain(angle + step, minimum, maximum);
  if (next == angle) return;  // Hold at the endpoint; never wrap around.
  angle = next;
  servo.write(angle);
}

void stepTilt(int direction, unsigned long intervalMs) {
  checkTiltSwitch();
  if (direction < 0 && tiltWasOpen) return;
  const unsigned long now = millis();
  const unsigned long minimumInterval = direction < 0 ? kTiltApproachIntervalMs : kManualIntervalMs;
  if (now - lastTiltStepMs < max(intervalMs, minimumInterval)) return;
  const int next = constrain(tiltAngle + direction, kTiltMin, kTiltMax);
  if (next == tiltAngle) return;
  lastTiltStepMs = now;
  tiltAngle = next;
  tiltServo.write(tiltAngle);
  if (!tiltServo.attached()) tiltServo.attach(kTiltPin);
}

void moveManual() {
  if (panAngle != panGoal) stepAxis(panServo, panAngle, panGoal > panAngle ? 1 : -1, kPanMin, kPanMax);
  const bool backingOff = tiltGoal > tiltAngle;
  if (tiltAngle != tiltGoal) stepTilt(backingOff ? 1 : -1, kManualIntervalMs);
}

int trackingDirection(int difference, int previousDirection) {
  if (difference > kSensorDeadband) return 1;
  if (difference < -kSensorDeadband) return -1;
  if (difference > kSensorStopBand && previousDirection > 0) return 1;
  if (difference < -kSensorStopBand && previousDirection < 0) return -1;
  return 0;
}

unsigned long trackingInterval(int difference) {
  const int strength = constrain(abs(difference), kSensorDeadband, kFullSpeedDifference);
  return map(strength, kSensorDeadband, kFullSpeedDifference, kSlowTrackingIntervalMs, kFastTrackingIntervalMs);
}

void updateTrackingBalance() {
  const int average = (topLeft + topRight + bottomLeft + bottomRight) / 4;
  if (average < kMinimumLight) {
    solarFilterReady = false;
    solarPanDirection = solarTiltDirection = 0;
    return;
  }

  const int horizontalDifference = (topLeft + bottomLeft - topRight - bottomRight) / 2;
  const int verticalDifference = (topLeft + topRight - bottomLeft - bottomRight) / 2;
  if (solarFilterReady) {
    // Blend in a quarter of each new sample to reject short shadows and noise.
    filteredHorizontal += horizontalDifference - filteredHorizontal / 4;
    filteredVertical += verticalDifference - filteredVertical / 4;
  } else {
    filteredHorizontal = 4 * horizontalDifference;
    filteredVertical = 4 * verticalDifference;
    solarFilterReady = true;
  }
  solarPanDirection = trackingDirection(filteredHorizontal / 4, solarPanDirection);
  solarTiltDirection = trackingDirection(filteredVertical / 4, solarTiltDirection);
}

void trackFromLdrs(unsigned long now) {
  if (solarPanDirection && now - lastSolarPanStepMs >= trackingInterval(filteredHorizontal / 4)) {
    lastSolarPanStepMs = now;
    stepAxis(panServo, panAngle, solarPanDirection * kPanDirection, kPanMin, kPanMax);
  }
  if (solarTiltDirection) {
    const int direction = solarTiltDirection * kTiltDirection;
    // Keep the old 5°/s Solar approach toward the low-angle stop.
    const unsigned long interval = direction < 0 ? kSlowTrackingIntervalMs : trackingInterval(filteredVertical / 4);
    stepTilt(direction, interval);
  }
}

void handleSerialCommands() {
  static uint8_t axis = 0;
  static int highNibble = -1;
  for (uint8_t remaining = 16; remaining && Serial.available() > 0; --remaining) {
    const uint8_t byte = Serial.read();
    // Angle packets use only high-bit bytes, distinct from the ASCII commands.
    if (byte == 0x81 || byte == 0x82) {
      axis = byte;
      highNibble = -1;
      continue;
    }
    if (axis && byte >= 0x90 && byte <= 0x9f) {
      if (highNibble < 0) {
        highNibble = byte & 0x0f;
      } else {
        const int goal = (highNibble << 4) | (byte & 0x0f);
        if (motionArmed && !trackingEnabled) {
          if (axis == 0x81) panGoal = constrain(goal, kPanMin, kPanMax);
          else tiltGoal = constrain(goal, manualTiltMin(), kTiltMax);
        }
        axis = 0;
      }
      continue;
    }
    axis = 0;
    if (byte >= 0x80) continue;
    const char command = tolower(byte);
    if (command == 's') {
      disarmMotion(StopReason::Command);
    } else if (command == 'm') {
      trackingEnabled = false;  // Preserve the terminal dashboard's hold behavior.
      panGoal = panAngle;
      tiltGoal = tiltAngle;
    } else if (command == 'a' || command == 'h' || command == 'c') {
      if (!kMountCalibrated) {
        Serial.println(F("Motion locked: set the mounted servo limits and start angles first."));
        continue;
      }
      if (command == 'c' && tiltLimitOpen()) continue;
      trackingEnabled = command == 'a';
      if (command == 'c') setStartingAngles();
      panGoal = panAngle;
      tiltGoal = tiltAngle;
      attachServos();
      lastTrackMs = millis();
      lastSolarPanStepMs = lastTrackMs;
      solarFilterReady = false;
      solarPanDirection = solarTiltDirection = 0;
    } else if (motionArmed && !trackingEnabled) {
      if (command == '1' || command == '2') {
        stepAxis(panServo, panAngle, command == '1' ? -1 : 1, kPanMin, kPanMax);
        panGoal = panAngle;
      } else if (command == '3' || command == '4') {
        stepTilt(command == '3' ? -1 : 1, kManualIntervalMs);
        tiltGoal = tiltAngle;
      }
    }
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(kTiltLimitPin, INPUT_PULLUP);  // NC to D4, COM to GND.
  esp32Serial.begin(19200);
  esp32Serial.stopListening();  // This link only sends; ignore the unused RX pin.
  Wire.begin();
  ina219Available = ina219.begin();
  setStartingAngles();  // Preload the first targets while the outputs are detached.
  tiltWasOpen = tiltLimitOpen();
  if (tiltWasOpen) {
    tiltAngle = tiltGoal = kPressedBootReference;
    tiltServo.write(tiltAngle);
    motionStopReason = StopReason::TiltLimit;
  } else if (kMountCalibrated) {
    tiltServo.attach(kTiltPin);
  }
  readLdrs();
  Serial.println(F("{\"status\":\"ready\",\"tracking\":false}"));
}

void loop() {
  checkTiltSwitch();
  handleSerialCommands();
  const unsigned long now = millis();
  if (motionArmed && !trackingEnabled && now - lastManualMs >= kManualIntervalMs) {
    lastManualMs = now;
    moveManual();
  }
  if (now - lastTrackMs >= kLightSampleIntervalMs) {
    lastTrackMs = now;
    readLdrs();
    if (trackingEnabled) updateTrackingBalance();
  }
  if (motionArmed && trackingEnabled) trackFromLdrs(now);

  if (now - lastReportMs >= kReportIntervalMs) {
    lastReportMs = now;
    printTelemetry();
  }
  if (esp32FrameOffset == esp32FrameLength && now - lastEsp32ReportMs >= 500) {
    lastEsp32ReportMs = now;
    queueEsp32Telemetry();
  }
  sendEsp32Byte();
}
