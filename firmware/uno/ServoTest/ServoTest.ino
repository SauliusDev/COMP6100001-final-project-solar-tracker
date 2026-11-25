#include <Servo.h>

constexpr int kPanPin = 9;
constexpr int kTiltPin = 10;
constexpr int kCenter = 90;
constexpr int kMin = 70;
constexpr int kMax = 110;
constexpr int kStep = 5;

Servo servo;
int angle = kCenter;

void selectServo(int pin) {
  servo.detach();
  angle = kCenter;
  servo.write(angle);
  servo.attach(pin);
  Serial.print(F("Testing D"));
  Serial.println(pin);
}

void setup() {
  Serial.begin(9600);
  Serial.println(F("p: pan, t: tilt, +/-: move 5 degrees, c: center, x: stop pulses"));
}

void loop() {
  if (!Serial.available()) return;
  const char command = Serial.read();

  switch (command) {
    case 'p': selectServo(kPanPin); return;
    case 't': selectServo(kTiltPin); return;
    case 'x':
      servo.detach();
      Serial.println(F("Pulses stopped"));
      return;
    case '+':
    case '-':
    case 'c':
      if (!servo.attached()) {
        Serial.println(F("Select p or t first"));
        return;
      }
      angle = command == 'c' ? kCenter
                            : constrain(angle + (command == '+' ? kStep : -kStep), kMin, kMax);
      servo.write(angle);
      Serial.println(angle);
      return;
  }
}
