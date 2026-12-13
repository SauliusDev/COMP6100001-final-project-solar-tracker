"""Store recent live telemetry for the USB dashboard."""

import json
import sqlite3
from contextlib import closing
from pathlib import Path


class TelemetryHistory:
    def __init__(self, path: Path):
        self.path = path
        path.parent.mkdir(parents=True, exist_ok=True)
        with closing(sqlite3.connect(path)) as db, db:
            db.execute("PRAGMA journal_mode = WAL")
            db.execute("""
                CREATE TABLE IF NOT EXISTS telemetry (
                    sampled_at INTEGER PRIMARY KEY,
                    voltage_v REAL,
                    sample_json TEXT NOT NULL
                )
            """)

    def record(self, sampled_at, sample):
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute(
                "INSERT OR IGNORE INTO telemetry VALUES (?, ?, ?)",
                (sampled_at, sample["voltage_v"], json.dumps(sample)),
            )
            db.execute("DELETE FROM telemetry WHERE sampled_at <= ?", (sampled_at - 3600,))

    def recent_voltages(self):
        with closing(sqlite3.connect(self.path)) as db:
            rows = db.execute("""
                SELECT voltage_v FROM telemetry WHERE voltage_v IS NOT NULL
                ORDER BY sampled_at DESC LIMIT 30
            """).fetchall()
        return [voltage for voltage, in reversed(rows)]
