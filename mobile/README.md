# Solar Tracker mobile dashboard

## Try it on Android

From `mobile/`, run `npm ci` and then `npx expo start`. Open the QR code in
Expo Go on a compatible Android phone connected to the same network as the
computer. The dashboard starts in **Demo** with simulated measurements.

## Connect to hardware

Use a bundled Android APK so the phone doesn't need Metro after switching to
the ESP32's network. With Android build tools installed, run
`npx expo run:android --variant release`. Alternatively, sign in to Expo and run
`npx eas-cli@latest build --profile preview --platform android` to build an
installable APK in the cloud. No build is published to an app store.

After installing it, join **SolarTracker** Wi-Fi (password `test1234`)
and stay connected if Android warns that the network has no internet. Test
`http://192.168.4.1/api/telemetry` in the phone browser, then select **Live** in
the app. The Uno must run the SolarTracker sketch and send data to the ESP32.

The current ESP32 firmware supplies voltage, light readings, tracking state,
and commanded servo angles. Live power and current show unavailable until
firmware sends them; Demo includes both. No measurements are sent to a cloud
service. Android cleartext HTTP is enabled in the app build for the local device;
the dashboard only requests the fixed tracker endpoint.
