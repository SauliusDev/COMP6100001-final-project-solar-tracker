#pragma once

#include <cmath>
#include <cstdio>

struct Telemetry {
  int left, right, up, down;
  int pan, tilt, tracking;
  float voltage;
};

inline bool parseTelemetry(const char *line, Telemetry &out) {
  Telemetry sample{};
  int end = 0;
  if (std::sscanf(line, "T,%4d,%4d,%4d,%4d,%3d,%3d,%1d,%12f%n",
                  &sample.left, &sample.right, &sample.up, &sample.down,
                  &sample.pan, &sample.tilt, &sample.tracking, &sample.voltage,
                  &end) != 8 ||
      end == 0 || line[end] != '\0') {
    return false;
  }
  const auto inRange = [](int value, int max) { return value >= 0 && value <= max; };
  if (!inRange(sample.left, 1023) || !inRange(sample.right, 1023) ||
      !inRange(sample.up, 1023) || !inRange(sample.down, 1023) ||
      !inRange(sample.pan, 180) || !inRange(sample.tilt, 180) ||
      !inRange(sample.tracking, 1) || !std::isfinite(sample.voltage) ||
      sample.voltage < 0 || sample.voltage > 32) {
    return false;
  }
  out = sample;
  return true;
}
