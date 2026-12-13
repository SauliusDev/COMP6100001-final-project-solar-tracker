# COMP6100001 Final Project: Solar Tracker

The Arduino Uno will read the light sensors and move the two servos. Later, the INA219 will measure panel output and the ESP32 will send readings to the app over Wi-Fi. Battery and phone charging are out of scope.

## Servo wiring

| Wire | Connect to |
| --- | --- |
| Pan signal (yellow/orange) | Uno D9 |
| Tilt signal (yellow/orange) | Uno D10 |
| Servo red | Separate regulated 5 V supply |
| Servo brown | Supply GND, joined to Uno GND |

Power the Uno over USB. Don't connect the servo supply's positive rail to the Uno's 5 V pin.

## Uno tracker firmware

The main sketch is `firmware/uno/src/SolarTracker.ino`. Wire the four corners as **A1 top left, A0 top right, A2 bottom left, A3 bottom right**. Tracking compares the averages of the left and right columns for pan and the top and bottom rows for tilt. Legacy telemetry keys `left`, `right`, `up`, and `down` still carry A0–A3 in that order. Each LDR needs its own 10 kΩ voltage divider:

```text
Uno 5V ── LDR ──┬── A0 (or A1/A2/A3)
                 └── 10 kΩ ── Uno GND
```

With this orientation, brighter light should produce a higher ADC reading (0–1023). Connect the servos to D9/D10 signal pins and power them from the separate regulated 5 V servo supply; join its ground to Uno GND.

For the INA219, connect **VCC → Uno 5V, GND → Uno GND, SDA → A4, SCL → A5**. Put the panel’s positive lead through **VIN+ then VIN−** toward the load/solar-charger positive input; panel negative goes to the common ground. Check the panel’s open-circuit voltage with a meter first, and never connect the panel to an Uno or ESP32 GPIO. With no load, INA219 current and power will be close to zero even if voltage is present.

Optional one-way telemetry to the ESP32:

```text
Uno D3 (TX) ── 1 kΩ ──┬── ESP32 GPIO16 (RX)
                       └── 2 kΩ ── GND
Uno GND ─────────────────── ESP32 GND
```

Use the 2 kΩ lower leg as two 1 kΩ resistors in series if needed. This divider reduces the Uno’s 5 V TX signal to about 3.3 V. Do not connect ESP32 TX back to the Uno for this test. The dashboard reads JSON over the Uno USB port; the optional ESP32 wire gets compact CSV telemetry.

Build and upload from the repo root (close any dashboard or serial monitor using the Uno port first):

```sh
pio run -e uno -t upload --upload-port /dev/cu.usbserial-A5069RR4
```

Set up the Python dependencies for the USB dashboards. The terminal dashboard is optional:

```sh
python3 -m venv .venv
./.venv/bin/python -m pip install -r tools/requirements.txt
./.venv/bin/python tools/sensor_dashboard.py --port /dev/cu.usbserial-A5069RR4
```

The dashboard displays four live ADC bars, left/right and up/down differences, servo targets, and INA219 voltage/current/power. On boot the Uno commands only tilt to **180°** if the mount is enabled and the tilt switch is closed. If it boots with the switch open, it leaves tilt unpowered and uses **62°** as the command reference for moving away. Pan uses **0°–180°** with a **90°** starting target when armed. The tilt switch limits travel toward **0°** in both modes. These are command angles, not measured positions.

**CENTER SERVOS** commands the calibrated starting angles and leaves tracking off. **START AUTO TRACKING** follows the brighter side in 1° steps. Pan and tilt retreat can move up to 20°/s under a strong light imbalance; tilt toward the low-angle stop stays at 5°/s. Each axis holds its target if the light difference is small, the light is too dim, or the target has reached the corresponding limit. Pan never wraps around. **STOP** pauses tracking and holds the last target. If an axis moves away from the light during testing, reverse its direction constant and reflash.

## ESP32 Wi-Fi bridge

Flash with the ESP32 USB cable connected and its external 5 V feed disconnected. Use `pio device list` to identify the **ESP32** port; don't use the Uno port:

```sh
pio run -c platformio.esp32.ini -e esp32_bridge -t upload --upload-port ESP32_PORT
```

The Uno must be running the **SolarTracker** sketch. Wire Uno **D3 → divider → ESP32 GPIO16** and share ground as shown above. The bridge only receives UART; it cannot move the servos.

Join the ESP32's **SolarTracker** Wi-Fi network with password `test1234`. If the phone warns there is no internet, stay connected. Open `http://192.168.4.1/api/telemetry` in the phone browser. Change the bench-test password in `firmware/esp32/src/main.cpp` for use outside testing.

For a visual bench test, open **`http://192.168.4.1/app`** (the root URL also
redirects there). The page runs entirely on the ESP32 and updates from the same
`/api/telemetry` endpoint used by the Android app.

### Standalone Android dashboard

The APK bundles the same web dashboard and interactive Three.js preview. It opens in
**Demo**, which works offline. For **Live**, join the ESP32’s **SolarTracker** Wi-Fi
network and stay connected if Android reports no internet. Live shows voltage, light
levels, and servo targets. Use the Mac USB dashboard for servo control.

To rebuild the APK, use JDK 17, Gradle 9.4.1, and Android SDK Platform 36:

```sh
npm --prefix web ci
gradle -p android assembleRelease
```

Install `android/build/outputs/apk/release/SolarTrackerAndroid-release.apk` on an
Android 11 or newer device. This build is signed for local installation.

### Mac USB dashboard

To view the USB dashboard on your Mac without changing Wi-Fi, build the web UI
once (or after editing `web/`), then close any other Uno serial monitor and
start the server from the project root:

```sh
npm --prefix web ci
npm --prefix web run build
./.venv/bin/python tools/usb_dashboard.py --port /dev/cu.usbserial-A5069RR4
```

Open `http://127.0.0.1:8765/app` on the Mac. This reads the Uno tracker telemetry
over USB and reconnects when the Uno returns on the same port. The built web
UI polls every 100 ms while connected and shows the state of the D4 tilt
switch. In **Manual**, drag either angle slider and release to set its target;
the Uno steps toward the target within the configured limits. **Solar** follows the light
sensors, and **Stop** disables the servo signals. Opening the normally closed
switch drops the tilt signal and cancels its pending Manual target. Pan stays
available, and a tilt command toward **180°** can release the switch. Switching
to Manual from Solar holds the last target.
With the servo signal disabled, the mount may no longer hold its load.
If `web/dist` is missing, the
server falls back to the embedded dashboard. The ESP32 is only needed for
testing the wireless link.

### SQLite telemetry history

The Mac USB server stores up to one live sample per second in
`~/.solar-tracker/telemetry.sqlite3`. Use `--database PATH` to choose a different
file. The standalone Android app uses a separate SQLite database in its private
storage and records while Live is open. Each row has a Unix timestamp, voltage,
and the telemetry payload received by that device. As new samples arrive, rows
older than one hour are removed.

Both dashboards use `/api/history` to show the last 30 recorded voltages, oldest
first. The chart can display those readings when the connection is down. Demo
uses simulated readings in memory and does not write to SQLite. The databases
do not sync.

In **Panel orientation**, drag the 3D view to orbit the camera without moving
the servos. The model uses commanded angles and an approximate tilt reference:
a 56° servo command represents a sky-facing panel about 20° from horizontal.

| Result | Meaning |
| --- | --- |
| `200` with `online: true` | Live sample: `age_ms`, `ldr` (`left`, `right`, `up`, `down`), `pan_target_deg`, `tilt_target_deg`, `tracking`, and `voltage_v`. Servo values are targets, not measured angles. |
| `503` with `waiting_for_uno` | The ESP32 hasn't received a valid UART frame yet. |
| `503` with `telemetry_stale` | No valid frame for at least 2.5 seconds. |

The phone app can poll once per second. The current Uno UART stream sends voltage only, not current, power, or INA219 detection status. `0.00 V` can mean either no panel voltage or no INA219 detected; check the Uno dashboard to tell the difference. Ignore LDR values until their dividers are wired.

## Mobile app

The Expo / React Native dashboard is in [`mobile/`](mobile/README.md). Start
with Demo mode in Expo Go, or use a bundled Android build to test Live mode on
the ESP32's Wi-Fi.
