#!/usr/bin/env python3
"""Live terminal dashboard for the Uno LDR, servo, and INA219 test sketch."""

import argparse
import asyncio
import json
import time

import serial
from serial.tools import list_ports
from rich.text import Text
from textual.app import App, ComposeResult
from textual.containers import Horizontal
from textual.widgets import Button, Footer, Header, RichLog, Static


def ldr_bar(value: int, width: int = 24) -> Text:
    filled = max(0, min(width, round(value * width / 1023)))
    bar = Text("█" * filled, style="bright_yellow")
    bar.append("·" * (width - filled), style="dim")
    return bar


class SensorDashboard(App):
    TITLE = "Solar Tracker · Sensor Test"
    SUB_TITLE = "Uno telemetry · 115200 baud"
    CSS = """
    Screen { padding: 1 2; }
    #connection { height: 1; color: $text-muted; }
    #controls { height: 3; margin: 1 0; }
    #controls Button { width: 1fr; height: 3; margin-right: 1; }
    #state { height: 3; content-align: center middle; border: round $primary; }
    #dashboard { height: 1fr; border: round $surface; padding: 1 2; }
    #raw { height: 1fr; border: round $surface; }
    """
    BINDINGS = [
        ("a", "enable_tracking", "Auto track"),
        ("m", "disable_tracking", "Stop tracking"),
        ("c", "center", "Center servos"),
        ("q", "quit", "Quit"),
    ]

    def __init__(self, port: str):
        super().__init__()
        self.port_name = port
        self.board = None
        self.tracking = False
        self.pan = 90
        self.tilt = 90
        self.last_data_at = 0.0
        self.reader_task = None

    def compose(self) -> ComposeResult:
        yield Header()
        yield Static(f"Connecting to {self.port_name}…", id="connection")
        with Horizontal(id="controls"):
            yield Button("START AUTO TRACKING", id="start", variant="success")
            yield Button("STOP", id="stop", variant="warning")
            yield Button("CENTER SERVOS", id="center")
        yield Static("Waiting for sensor data…", id="state")
        yield Static("Connect the Uno test circuit; values and light bars will appear here.", id="dashboard")
        yield RichLog(id="raw", markup=False, wrap=True)
        yield Footer()

    async def on_mount(self) -> None:
        try:
            self.board = await asyncio.to_thread(
                serial.Serial, self.port_name, 115200, timeout=0.25, write_timeout=1
            )
            # Opening the USB serial port resets the Uno.
            await asyncio.sleep(2)
            await asyncio.to_thread(self.board.reset_input_buffer)
            self.query_one("#connection", Static).update(f"Connected · {self.port_name}")
            self.reader_task = asyncio.create_task(self.read_serial())
        except (serial.SerialException, OSError) as exc:
            self.query_one("#connection", Static).update(f"Connection failed · {exc}")
            self.write_log("Close any other serial monitor and check the selected port.")

    def write_log(self, line: str) -> None:
        self.query_one("#raw", RichLog).write(line)

    async def read_serial(self) -> None:
        while self.board is not None and self.board.is_open:
            raw = await asyncio.to_thread(self.board.readline)
            if not raw:
                continue
            line = raw.decode("utf-8", errors="replace").strip()
            try:
                data = json.loads(line)
            except json.JSONDecodeError:
                self.write_log(line)
                continue
            if data.get("status") == "ready":
                self.write_log("Sensor test sketch ready; tracking starts OFF.")
                continue
            self.update_dashboard(data)

    def update_dashboard(self, data: dict) -> None:
        ldr = data.get("ldr", {})
        self.pan = int(data.get("pan", self.pan))
        self.tilt = int(data.get("tilt", self.tilt))
        self.tracking = bool(data.get("tracking", False))
        self.last_data_at = time.monotonic()
        dashboard = Text()
        dashboard.append("LIGHT SENSORS (raw ADC: dark 0 ─ bright 1023)\n\n", style="bold")
        sensors = (
            ("right", "A1 Top left"),
            ("left", "A0 Top right"),
            ("up", "A2 Bottom left"),
            ("down", "A3 Bottom right"),
        )
        for key, label in sensors:
            value = int(ldr.get(key, 0))
            dashboard.append(f"{label:<16} ")
            dashboard.append(ldr_bar(value))
            dashboard.append(f"  {value:4d}\n")

        top_left, top_right, bottom_left, bottom_right = (
            int(ldr.get(key, 0)) for key, _ in sensors
        )
        horizontal = int((top_left + bottom_left - top_right - bottom_right) / 2)
        vertical = int((top_left + top_right - bottom_left - bottom_right) / 2)
        dashboard.append(f"\nBalance: horizontal {horizontal:+4d}   vertical {vertical:+4d}\n\n")
        dashboard.append("SERVO TARGETS\n", style="bold")
        dashboard.append(f"Pan  D9:  {self.pan:3d}°       Tilt D10: {self.tilt:3d}°\n")
        dashboard.append(f"Tracking: {'ON' if self.tracking else 'OFF'}\n\n")
        dashboard.append("PANEL / INA219\n", style="bold")
        if data.get("ina_ok"):
            dashboard.append(
                f"{float(data.get('voltage_v', 0)):.3f} V   "
                f"{float(data.get('current_ma', 0)):.1f} mA   "
                f"{float(data.get('power_mw', 0)):.1f} mW\n"
            )
        else:
            dashboard.append("INA219 not detected; LDR and servo telemetry are still active.\n", style="yellow")
        dashboard.append("\nServo values are commanded targets, not position feedback.", style="dim")
        self.query_one("#dashboard", Static).update(dashboard)
        self.query_one("#state", Static).update(
            f"{'AUTO TRACKING ON' if self.tracking else 'TRACKING OFF'}  ·  "
            f"Last update {time.strftime('%H:%M:%S')}"
        )

    async def send_command(self, command: str) -> None:
        if self.board is None or not self.board.is_open:
            self.write_log("No serial connection.")
            return
        try:
            await asyncio.to_thread(self.board.write, command.encode("ascii"))
            await asyncio.to_thread(self.board.flush)
        except (serial.SerialException, OSError) as exc:
            self.write_log(f"Serial error: {exc}")

    async def on_button_pressed(self, event: Button.Pressed) -> None:
        actions = {
            "start": self.action_enable_tracking,
            "stop": self.action_disable_tracking,
            "center": self.action_center,
        }
        action = actions.get(event.button.id)
        if action:
            await action()

    async def action_enable_tracking(self) -> None:
        await self.send_command("a")

    async def action_disable_tracking(self) -> None:
        await self.send_command("m")

    async def action_center(self) -> None:
        await self.send_command("c")

    async def on_unmount(self) -> None:
        if self.board is not None and self.board.is_open:
            self.board.close()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", help="Uno serial port, e.g. /dev/cu.usbserial-A5069RR4")
    args = parser.parse_args()
    port = args.port
    if not port:
        ports = list(list_ports.comports())
        if len(ports) == 1:
            port = ports[0].device
        elif ports:
            print("Available serial ports:")
            for item in ports:
                print(f"  {item.device}  {item.description}")
            port = input("Uno port to use: ").strip()
        else:
            parser.error("No serial ports found; connect the Uno or pass --port.")
    SensorDashboard(port).run()


if __name__ == "__main__":
    main()
