package com.sauliusdev.solartracker.dashboard;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import org.json.JSONArray;
import org.json.JSONObject;

final class TelemetryHistory extends SQLiteOpenHelper {
    private static TelemetryHistory instance;
    private long lastSavedAt = Long.MIN_VALUE;

    static synchronized TelemetryHistory get(Context context) {
        if (instance == null) instance = new TelemetryHistory(context.getApplicationContext());
        return instance;
    }

    private TelemetryHistory(Context context) {
        super(context, "telemetry.sqlite3", null, 1);
        setWriteAheadLoggingEnabled(true);
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE telemetry (sampled_at INTEGER PRIMARY KEY, voltage_v REAL, sample_json TEXT NOT NULL)");
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        throw new IllegalStateException("Unsupported telemetry schema version: " + newVersion);
    }

    synchronized void record(JSONObject sample, long sampledAt) {
        double voltage = sample.optDouble("voltage_v");
        if (!sample.optBoolean("online") || !Double.isFinite(voltage) || sampledAt == lastSavedAt) return;
        ContentValues row = new ContentValues();
        row.put("sampled_at", sampledAt);
        row.put("voltage_v", voltage);
        row.put("sample_json", sample.toString());
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            db.insertWithOnConflict("telemetry", null, row, SQLiteDatabase.CONFLICT_IGNORE);
            db.delete("telemetry", "sampled_at <= ?", new String[]{Long.toString(sampledAt - 3600)});
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
        lastSavedAt = sampledAt;
    }

    JSONArray recentVoltages() {
        JSONArray voltages = new JSONArray();
        try (Cursor rows = getReadableDatabase().rawQuery(
                "SELECT voltage_v FROM (SELECT sampled_at, voltage_v FROM telemetry " +
                "ORDER BY sampled_at DESC LIMIT 30) ORDER BY sampled_at ASC", null)) {
            while (rows.moveToNext()) voltages.put(Double.valueOf(rows.getDouble(0)));
        }
        return voltages;
    }
}
