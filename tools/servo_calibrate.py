#!/usr/bin/env python3
"""Textual terminal UI for setting and calibrating the Uno pan/tilt servos."""

import argparse
import asyncio
import time

import serial
from serial.tools import list_ports
from rich.text import Text
from textual.app import App, ComposeResult
from textual.containers import Grid, Horizontal, Vertical
from textual.message import Message
from textual.widgets import Button, Footer, Header, RichLog, Static

ANGLE_MAX = 180


class AngleSlider(Static):
    """Mouse-draggable 0–180 degree slider."""

    class Changed(Message):
        def __init__(self, value: int) -> None:
            super().__init__()
            self.value = value

    DEFAULT_CSS = """
    AngleSlider {
        height: 3;
        border: round $primary;
        content-align: center middle;
    }
    AngleSlider.disabled { color: $text-muted; }
    """

    def __init__(self, value: int = 90, **kwargs):
        super().__init__("", **kwargs)
        self.value = value
        self.enabled = False
        self.dragging = False

    def render(self) -> Text:
        width = max(12, self.content_size.width)
        track_width = max(3, width - 10)
        mark = round(self.value / ANGLE_MAX * (track_width - 1))
        result = Text("0° ")
        result.append("─" * mark, style="dim")
        result.append("●", style="bold bright_cyan")
        result.append("─" * (track_width - mark - 1), style="dim")
        result.append(f" {self.value}° ")
        result.append(" " * max(0, width - track_width - len(str(self.value)) - 8))
        result.append(f"{ANGLE_MAX}°")
        return result

    def set_value(self, value: int, *, notify: bool = True) -> None:
        self.value = max(0, min(ANGLE_MAX, int(value)))
        self.refresh()
        if notify and self.enabled:
            self.post_message(self.Changed(self.value))

    def _set_from_mouse(self, screen_x: int) -> None:
        content = self.content_region
        if screen_x <= content.x + 1:
            self.set_value(0)
            return
        if screen_x >= content.right - 2:
            self.set_value(ANGLE_MAX)
            return
        span = max(1, content.width - 4)
        local_x = max(0, min(span, screen_x - content.x - 2))
        self.set_value(round(local_x * ANGLE_MAX / span))

    def on_mouse_down(self, event) -> None:
        if self.enabled:
            self.dragging = True
            self.capture_mouse()
            self._set_from_mouse(event.screen_x)
            event.stop()

    def on_mouse_move(self, event) -> None:
        if self.enabled and self.dragging:
            self._set_from_mouse(event.screen_x)
            event.stop()

    def on_mouse_up(self, event) -> None:
        if self.dragging:
            self.dragging = False
            self.release_mouse()
            event.stop()


class ServoCalibrationApp(App):
    TITLE = "Solar Tracker · Servo Calibration"
    SUB_TITLE = "Arduino Uno · 9600 baud"
    CSS = """
    Screen { padding: 1 2; }
    #connection { height: 1; color: $text-muted; }
    #selectors { height: 5; margin: 1 0; }
    #selectors Button { width: 1fr; height: 3; margin-right: 1; }
    #selectors Button.-selected { background: $success; color: $text; text-style: bold; }
    #position { height: 5; content-align: center middle; border: round $primary; margin-bottom: 1; }
    #slider-label { height: 1; margin-top: 1; }
    #angle-slider { height: 3; }
    #quick-controls { grid-size: 3 1; grid-columns: 1fr 1fr 1fr; grid-rows: 3; grid-gutter: 1 1; height: 3; margin-top: 1; }
    #quick-controls Button { width: 100%; height: 3; }
    #nudge-controls { grid-size: 2 1; grid-columns: 1fr 1fr; grid-rows: 3; grid-gutter: 1 2; height: 3; margin-top: 1; }
    #nudge-controls Button { width: 100%; height: 3; }
    #detach { width: 100%; height: 3; margin-top: 1; }
    #warning { height: 2; color: $warning; margin-top: 1; }
    #log { height: 1fr; border: round $surface; }
    """
    BINDINGS = [
        ("left", "action_jog(-1)", "−1°"),
        ("right", "action_jog(1)", "+1°"),
        ("1", "select_pan", "Pan"),
        ("2", "select_tilt", "Tilt"),
        ("c", "center", "Center"),
        ("q", "quit", "Quit"),
    ]

    def __init__(self, port: str):
        super().__init__()
        self.port_name = port
        self.board = None
        self.selected = None
        self.commanded_angle = None
        self.last_sent_angle = None
        self.busy = False
        self.pending_angle = None
        self.slider_task = None

    def compose(self) -> ComposeResult:
        yield Header()
        yield Static(f"Connecting to {self.port_name}…", id="connection")
        with Horizontal(id="selectors"):
            yield Button("PAN  ·  D9", id="pan", variant="primary")
            yield Button("TILT  ·  D10", id="tilt", variant="primary")
        yield Static("Select a servo to begin", id="position")
        yield Static("Drag the slider to choose an angle", id="slider-label")
        yield AngleSlider(id="angle-slider")
        with Grid(id="quick-controls"):
            yield Button("0°", id="zero")
            yield Button("CENTER 90°", id="center", variant="success")
            yield Button("180°", id="full")
        with Grid(id="nudge-controls"):
            yield Button("−1°", id="minus1")
            yield Button("+1°", id="plus1")
        with Vertical():
            yield Button("DETACH", id="detach", variant="error")
        yield Static("Stop before binding, strain, or buzzing. Target angle is a command, not measured feedback.", id="warning")
        yield RichLog(id="log", markup=False, wrap=True)
        yield Footer()

    async def on_mount(self) -> None:
        try:
            self.board = await asyncio.to_thread(
                serial.Serial, self.port_name, 9600, timeout=0.2, write_timeout=1
            )
            await asyncio.sleep(2)
            await asyncio.to_thread(self.board.reset_input_buffer)
            self.query_one("#connection", Static).update(f"Connected · {self.port_name}")
            self.write_log("Select PAN or TILT. Selecting commands 90°.")
        except (serial.SerialException, OSError) as exc:
            self.query_one("#connection", Static).update(f"Connection failed · {exc}")
            self.write_log("Close PlatformIO Serial Monitor if it has this port open, then restart this app.")

    def write_log(self, message: str) -> None:
        self.query_one("#log", RichLog).write(message)

    async def send(self, command: str, repeat: int = 1) -> None:
        if self.board is None or self.busy:
            return
        self.busy = True
        try:
            await asyncio.to_thread(self.board.write, command.encode("ascii") * repeat)
            await asyncio.to_thread(self.board.flush)
            expected = repeat if command in ("+", "-") else (2 if command in ("p", "t") else 1)
            lines = await asyncio.to_thread(self.read_response, expected)
            self.log_responses(lines)
            if command in ("p", "t"):
                self.selected = "pan" if command == "p" else "tilt"
                self.pending_angle = None
                self.commanded_angle = 90
                self.last_sent_angle = 90
                slider = self.query_one("#angle-slider", AngleSlider)
                slider.enabled = True
                slider.remove_class("disabled")
                slider.set_value(90, notify=False)
                self.update_selection()
            elif command == "x":
                self.selected = None
                self.pending_angle = None
                self.commanded_angle = None
                self.last_sent_angle = None
                slider = self.query_one("#angle-slider", AngleSlider)
                slider.enabled = False
                slider.add_class("disabled")
                self.update_selection()
            elif command == "c":
                self.commanded_angle = 90
                self.last_sent_angle = 90
                self.query_one("#angle-slider", AngleSlider).set_value(90, notify=False)
            self.update_position()
        except (serial.SerialException, OSError) as exc:
            self.write_log(f"Serial error: {exc}")
        finally:
            self.busy = False

    async def send_absolute(self, target: int) -> None:
        if self.board is None or self.selected is None:
            return
        axis = self.selected
        target = max(0, min(ANGLE_MAX, target))
        if self.last_sent_angle is None:
            self.write_log("No known servo target yet; select the servo again.")
            return
        # Use the original one-character +/- protocol so the slider works with
        # the firmware already on the Uno; no firmware reflash is required.
        while True:
            while self.busy:
                await asyncio.sleep(0.01)
            previous_angle = self.last_sent_angle
            if self.selected != axis or previous_angle is None or previous_angle == target:
                return
            difference = target - previous_angle
            batch = min(8, abs(difference))
            await self.send("+" if difference > 0 else "-", batch)
            if self.last_sent_angle is None:
                return
            if self.last_sent_angle == previous_angle:
                self.write_log("No angle acknowledgement received; check the serial log and connection.")
                return

    def log_responses(self, lines: list[str]) -> None:
        for line in lines:
            self.write_log(line)
            if "command:" in line:
                try:
                    self.last_sent_angle = int(line.rsplit(" ", 1)[-1])
                except ValueError:
                    pass

    def read_response(self, expected_lines: int) -> list[str]:
        lines = []
        deadline = time.monotonic() + 2.0
        while len(lines) < expected_lines and time.monotonic() < deadline:
            line = self.board.readline()
            if line:
                lines.append(line.decode("utf-8", errors="replace").strip())
        return lines

    def update_selection(self) -> None:
        for servo in ("pan", "tilt"):
            self.query_one(f"#{servo}", Button).set_class(self.selected == servo, "-selected")

    def update_position(self) -> None:
        label = {"pan": "PAN · D9", "tilt": "TILT · D10"}.get(self.selected)
        if label and self.commanded_angle is not None:
            self.query_one("#position", Static).update(
                f"{label}\nCommanded target: [b]{self.commanded_angle}°[/b]"
            )
        elif self.selected is None:
            self.query_one("#position", Static).update("Select a servo to begin")

    def on_angle_slider_changed(self, event: AngleSlider.Changed) -> None:
        if self.selected is None:
            return
        self.commanded_angle = event.value
        self.update_position()
        self.pending_angle = self.commanded_angle
        if self.slider_task is None or self.slider_task.done():
            self.slider_task = asyncio.create_task(self.flush_slider_targets())

    async def flush_slider_targets(self) -> None:
        while self.pending_angle is not None:
            target = self.pending_angle
            self.pending_angle = None
            await self.send_absolute(target)

    def set_target(self, angle: int) -> None:
        if self.selected is None:
            self.write_log("Select PAN or TILT first.")
            return
        slider = self.query_one("#angle-slider", AngleSlider)
        slider.set_value(angle)

    async def on_button_pressed(self, event: Button.Pressed) -> None:
        actions = {
            "pan": self.action_select_pan,
            "tilt": self.action_select_tilt,
            "zero": lambda: self.set_target(0),
            "center": lambda: self.set_target(90),
            "full": lambda: self.set_target(ANGLE_MAX),
            "minus1": lambda: self.action_jog(-1),
            "plus1": lambda: self.action_jog(1),
            "detach": self.action_detach,
        }
        action = actions.get(event.button.id)
        if action:
            result = action()
            if asyncio.iscoroutine(result):
                await result

    async def action_select_pan(self) -> None:
        await self.send("p")

    async def action_select_tilt(self) -> None:
        await self.send("t")

    async def action_jog(self, degrees: int) -> None:
        if self.selected is None:
            self.write_log("Select PAN or TILT first.")
            return
        start = self.commanded_angle if self.commanded_angle is not None else self.last_sent_angle
        self.set_target(start + degrees)

    async def action_center(self) -> None:
        self.set_target(90)

    async def action_detach(self) -> None:
        await self.send("x")

    async def on_unmount(self) -> None:
        if self.board is not None and self.board.is_open:
            self.board.close()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", help="serial port, e.g. /dev/cu.usbserial-A5069RR4")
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
            port = input("Port to use: ").strip()
        else:
            parser.error("No serial ports found; connect the Uno or pass --port.")
    ServoCalibrationApp(port).run()


if __name__ == "__main__":
    main()
