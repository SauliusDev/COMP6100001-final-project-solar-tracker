#!/usr/bin/env python3
"""Serve the Solar Tracker dashboard on localhost using Uno USB telemetry."""

import argparse
import json
import logging
import sqlite3
from collections import deque
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from mimetypes import guess_type
from pathlib import Path
from threading import Event, Lock, Thread
from time import monotonic, time

import serial
from telemetry_history import TelemetryHistory

COMMANDS = {
    "manual": b"h", "solar": b"a", "stop": b"s",
    "pan-minus": b"1", "pan-plus": b"2", "tilt-minus": b"3", "tilt-plus": b"4",
}
ANGLE_AXES = {"pan": (0x81, 0, 180), "tilt": (0x82, 0, 180)}
MOUNTED_TILT_MIN = 62


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", required=True, help="Uno serial port")
    parser.add_argument("--database", type=Path, default=Path.home() / ".solar-tracker/telemetry.sqlite3",
                        help="SQLite file for live USB readings")
    args = parser.parse_args()

    root = Path(__file__).resolve().parents[1]
    build = root / "web/dist"
    assets = {}
    if (build / "index.html").is_file():
        page = (build / "index.html").read_bytes()
        for asset in (build / "assets").glob("*"):
            if asset.is_file():
                assets[f"/assets/{asset.name}"] = (
                    guess_type(asset.name)[0] or "application/octet-stream", asset.read_bytes()
                )
    else:
        header = root / "firmware/esp32/src/Dashboard.h"
        page = header.read_text(encoding="utf-8").split('R"dashboard(', 1)[1].rsplit(')dashboard"', 1)[0].encode()
    stopped = Event()
    latest = None
    connection = None
    serial_lock = Lock()
    events_lock = Lock()
    events = deque(maxlen=60)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    history = TelemetryHistory(args.database)

    def record(message):
        with events_lock:
            events.appendleft({"time": datetime.now().strftime("%H:%M:%S"), "message": message})
        logging.info(message)

    def read_uno():
        nonlocal latest, connection
        waiting = True
        last_error = None
        last_saved_at = None
        while not stopped.is_set():
            try:
                with serial.Serial(args.port, 115200, timeout=0.5, write_timeout=0.25, exclusive=True) as board:
                    with serial_lock:
                        connection = board
                    record("Uno USB serial port opened.")
                    last_error = None
                    previous_state = None
                    try:
                        while not stopped.is_set():
                            raw = board.readline()
                            snapshot = latest
                            if snapshot and not waiting and monotonic() - snapshot[0] >= 2.5:
                                record("No valid Uno telemetry for 2.5 seconds.")
                                waiting = True
                            try:
                                frame = json.loads(raw)
                            except ValueError:
                                continue
                            if isinstance(frame, dict) and frame.get("status") == "ready":
                                latest = None
                                previous_state = None
                                waiting = True
                                record("Uno boot message received; motion resets to disarmed.")
                                continue
                            if not isinstance(frame, dict) or not {
                                "ldr", "pan", "tilt", "tracking", "ina_ok", "voltage_v", "current_ma", "power_mw"
                            }.issubset(frame):
                                continue
                            directional = frame.get("directional_tilt_limit") is True
                            tilt_min = frame.get("tilt_manual_min_deg")
                            if directional and (type(tilt_min) is not int or not 0 <= tilt_min <= 180):
                                if previous_state is not None:
                                    record("Ignored incomplete directional tilt telemetry.")
                                    previous_state = None
                                continue
                            sample = {
                                "online": True, "source": "usb", "ldr": frame["ldr"],
                                "ldr_corner_pins": frame.get("ldr_corner_pins"),
                                "pan_target_deg": frame["pan"], "tilt_target_deg": frame["tilt"],
                                "tracking": frame["tracking"], "ina_ok": frame["ina_ok"],
                                "tilt_limit_open": frame.get("tilt_limit_open"),
                                "mount_calibrated": frame.get("mount_calibrated"),
                                "motion_armed": frame.get("motion_armed"),
                                "tilt_signal_active": frame.get("tilt_signal_active"),
                                "directional_tilt_limit": directional,
                                "tilt_manual_min_deg": tilt_min if directional else max(
                                    MOUNTED_TILT_MIN,
                                    tilt_min if type(tilt_min) is int else (115 if "tilt_signal_active" in frame else 120),
                                ),
                                "pan_goal_deg": frame.get("pan_goal_deg"),
                                "tilt_goal_deg": frame.get("tilt_goal_deg"),
                                "motion_stop_reason": frame.get("motion_stop_reason"),
                                **{key: frame[key] if frame["ina_ok"] else None
                                   for key in ("voltage_v", "current_ma", "power_mw")},
                            }
                            latest = (monotonic(), sample)
                            sampled_at = int(time())
                            if sampled_at != last_saved_at:
                                last_saved_at = sampled_at
                                try:
                                    history.record(sampled_at, sample)
                                except sqlite3.Error:
                                    logging.exception("Could not save telemetry history.")
                            if waiting:
                                record("Uno telemetry received.")
                                waiting = False
                            state = (
                                frame.get("motion_armed"), frame["tracking"],
                                frame.get("tilt_limit_open"), frame.get("motion_stop_reason"),
                            )
                            if state != previous_state:
                                armed, tracking, limit_open, reason = state
                                mode = ("Solar" if tracking else "Manual") if armed else "Disarmed"
                                limit = {True: "open", False: "closed"}.get(limit_open, "unknown")
                                detail = f" · {reason}" if reason else ""
                                if reason == "tilt switch tripped":
                                    detail += f" at {frame['tilt']}° command"
                                record(f"{mode} · Tilt switch {limit}{detail}")
                                previous_state = state
                    finally:
                        with serial_lock:
                            connection = None
                            latest = None
            except OSError as error:
                message = f"Uno USB serial unavailable: {error}"
                if message != last_error:
                    record(message)
                    last_error = message
                waiting = True
                stopped.wait(1)

    class DashboardHandler(BaseHTTPRequestHandler):
        def do_POST(self):
            if self.path != "/api/motion":
                self.send_error(404)
                return
            # Accept dashboard requests only from the two loopback origins.
            host = self.headers.get("Host")
            if (host not in ("127.0.0.1:8765", "localhost:8765")
                    or self.headers.get("Origin") != f"http://{host}"
                    or self.headers.get_content_type() != "application/json"):
                self.send_error(403)
                return
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if not 0 < size <= 64:
                    raise ValueError
                self.connection.settimeout(2)
                payload = json.loads(self.rfile.read(size))
                if isinstance(payload, dict):
                    axis, low, high = ANGLE_AXES[payload["axis"]]
                    angle = payload["angle"]
                    if type(angle) is not int or not low <= angle <= high:
                        raise ValueError
                    action = "angle"
                    command = bytes((axis, 0x90 | (angle >> 4), 0x90 | (angle & 0x0f)))
                else:
                    action = payload
                    command = COMMANDS[action]
            except (ValueError, TypeError, KeyError, OSError):
                self.send_error(400)
                return

            with serial_lock:
                snapshot = latest
                if connection is None:
                    status, message = 503, "Uno disconnected."
                elif action == "stop":
                    status, message = self.write_motion(command)
                elif snapshot is None or monotonic() - snapshot[0] >= 2.5:
                    status, message = 503, "Uno telemetry unavailable."
                else:
                    sample = snapshot[1]
                    if sample["mount_calibrated"] is not True or (
                        not sample["directional_tilt_limit"] and sample["tilt_limit_open"] is not False
                    ):
                        status, message = 409, "Motion locked. Check calibration and the tilt switch."
                    elif isinstance(payload, dict) and payload["axis"] == "tilt" and angle < sample["tilt_manual_min_deg"]:
                        status, message = 409, "Angle is below the tilt limit on this Uno firmware."
                    elif action == "angle" and sample["pan_goal_deg"] is None:
                        status, message = 409, "Update the Uno firmware to use sliders."
                    elif action not in ("manual", "solar") and (
                        sample["motion_armed"] is not True or sample["tracking"]
                    ):
                        status, message = 409, "Select Manual before changing angles."
                    else:
                        status, message = self.write_motion(command)
            record(f"Command {payload!r}: {message}")
            self.respond(status, "application/json", json.dumps({"message": message}).encode())

        def write_motion(self, command):
            try:
                if connection.write(command) == len(command):
                    return 202, "Sent to Uno."
            except OSError:
                pass
            return 503, "Could not send the command to the Uno."

        def do_GET(self):
            if self.path in ("/", "/app"):
                status, content_type, body = 200, "text/html; charset=utf-8", page
            elif self.path in assets:
                status = 200
                content_type, body = assets[self.path]
            elif self.path == "/api/events":
                with events_lock:
                    body = json.dumps(list(events)).encode()
                status, content_type = 200, "application/json"
            elif self.path == "/api/telemetry":
                sample = latest
                if sample is not None and monotonic() - sample[0] < 2.5:
                    status, data = 200, sample[1]
                else:
                    status = 503
                    data = {"online": False, "reason": "telemetry_stale" if sample else "waiting_for_uno"}
                content_type, body = "application/json", json.dumps(data).encode()
            elif self.path == "/api/history":
                try:
                    status, data = 200, {"voltage_v": history.recent_voltages()}
                except sqlite3.Error:
                    logging.exception("Could not read telemetry history.")
                    status, data = 503, {"reason": "history_unavailable"}
                content_type, body = "application/json", json.dumps(data).encode()
            else:
                self.send_error(404)
                return
            self.respond(status, content_type, body)

        def respond(self, status, content_type, body):
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *_):
            pass

    with ThreadingHTTPServer(("127.0.0.1", 8765), DashboardHandler) as server:
        reader = Thread(target=read_uno, daemon=True)
        reader.start()
        print("Solar Tracker: http://127.0.0.1:8765/app", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            stopped.set()
            reader.join()


if __name__ == "__main__":
    main()
