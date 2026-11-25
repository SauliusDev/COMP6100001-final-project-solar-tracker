# COMP6100001 Final Project: Solar Tracker

The Arduino Uno will read the light sensors and move the two servos. Later, the INA219 will measure panel output and the ESP32 will send readings to the app over Wi-Fi. Battery and phone charging are out of scope.

## First test: servos only

| Wire | Connect to |
| --- | --- |
| Pan signal (yellow/orange) | Uno D9 |
| Tilt signal (yellow/orange) | Uno D10 |
| Servo red | Separate regulated 5 V supply |
| Servo brown | Supply GND, joined to Uno GND |

Power the Uno over USB. Don't connect the servo supply's positive rail to the Uno's 5 V pin. Leave the sensors and solar panel disconnected. Start with one servo and the horn removed so it can center without hitting the mount.

- **Arduino IDE:** Open `firmware/uno/ServoTest/ServoTest.ino`, select Arduino Uno and its port, then upload. Install the Arduino Servo library if prompted.
- **PlatformIO:** From the repo root, run `pio run -t upload`, then `pio device monitor`.

At **9600 baud**, send `p` to center the pan servo or `t` to center tilt. Send `+` or `-` to move in 5° steps, `c` to center, or `x` to stop sending pulses. If it binds or buzzes, disconnect servo power. Once the first servo works, repeat for the second.
