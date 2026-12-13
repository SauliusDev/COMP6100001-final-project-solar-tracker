package com.sauliusdev.solartracker.dashboard;

import android.app.Activity;
import android.database.sqlite.SQLiteException;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Collections;

public final class DashboardActivity extends Activity {
    private static final String APP_HOST = "appassets.androidplatform.net";
    private static final String ENTRY_URL = "https://" + APP_HOST + "/index.html";
    private static final String TELEMETRY_PATH = "/api/telemetry";
    private static final String ESP32_URL = "http://192.168.4.1" + TELEMETRY_PATH;
    private WebView webView;
    private TelemetryHistory history;

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        history = TelemetryHistory.get(this);
        getWindow().setDecorFitsSystemWindows(false);
        int background = Color.rgb(9, 9, 11);
        FrameLayout content = new FrameLayout(this);
        content.setBackgroundColor(background);
        content.setOnApplyWindowInsetsListener((view, insets) -> {
            Insets safeArea = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            view.setPadding(safeArea.left, safeArea.top, safeArea.right, safeArea.bottom);
            return WindowInsets.CONSUMED;
        });
        webView = new WebView(this);
        webView.setBackgroundColor(background);
        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setAllowFileAccess(false);
        webView.getSettings().setAllowContentAccess(false);
        webView.getSettings().setUseWideViewPort(true);
        webView.getSettings().setBuiltInZoomControls(true);
        webView.getSettings().setDisplayZoomControls(false);
        webView.setWebViewClient(new DashboardClient());
        content.addView(webView, new FrameLayout.LayoutParams(-1, -1));
        setContentView(content);
        WindowInsetsController bars = getWindow().getInsetsController();
        if (bars != null) {
            bars.setSystemBarsAppearance(0, WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS |
                WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
        }
        webView.loadUrl(ENTRY_URL);
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            ((FrameLayout) webView.getParent()).removeView(webView);
            webView.destroy();
        }
        super.onDestroy();
    }

    private final class DashboardClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return !ENTRY_URL.equals(request.getUrl().toString());
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (!"GET".equals(request.getMethod()) || !"https".equals(url.getScheme()) ||
                    !APP_HOST.equals(url.getAuthority())) {
                return missing();
            }

            String path = url.getEncodedPath();
            if (TELEMETRY_PATH.equals(path)) return readTelemetry();
            if ("/api/history".equals(path)) return readHistory();
            if ("/index.html".equals(path)) return asset("index.html", "text/html", "UTF-8");
            if (path == null || !path.matches("/assets/[\\w.-]+\\.(js|css|png)")) return missing();
            if (path.endsWith(".js")) return asset(path.substring(1), "text/javascript", "UTF-8");
            if (path.endsWith(".css")) return asset(path.substring(1), "text/css", "UTF-8");
            return asset(path.substring(1), "image/png", null);
        }
    }

    private WebResourceResponse readHistory() {
        try {
            String json = new JSONObject().put("voltage_v", history.recentVoltages()).toString();
            return response("application/json", 200, "OK", json.getBytes(StandardCharsets.UTF_8));
        } catch (SQLiteException | JSONException e) {
            Log.w("SolarTracker", "Could not read saved telemetry", e);
            return response("application/json", 503, "Unavailable",
                "{\"reason\":\"history_unavailable\"}".getBytes(StandardCharsets.UTF_8));
        }
    }

    private WebResourceResponse asset(String name, String mime, String encoding) {
        try {
            return new WebResourceResponse(mime, encoding, getAssets().open(name));
        } catch (IOException e) {
            return missing();
        }
    }

    private WebResourceResponse readTelemetry() {
        HttpURLConnection connection = null;
        try {
            URL endpoint = new URL(ESP32_URL);
            ConnectivityManager manager = getSystemService(ConnectivityManager.class);
            // The ESP32 has no internet; Android can keep cellular as its default route.
            for (Network network : manager.getAllNetworks()) {
                NetworkCapabilities capabilities = manager.getNetworkCapabilities(network);
                if (capabilities != null && capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) {
                    connection = (HttpURLConnection) network.openConnection(endpoint);
                    break;
                }
            }
            if (connection == null) connection = (HttpURLConnection) endpoint.openConnection();
            connection.setConnectTimeout(750);
            connection.setReadTimeout(750);
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            int status = connection.getResponseCode();
            if (status == 200 || status == 503) {
                try (InputStream stream = status == 200 ? connection.getInputStream() : connection.getErrorStream()) {
                    if (stream != null) {
                        ByteArrayOutputStream body = new ByteArrayOutputStream();
                        byte[] buffer = new byte[512];
                        int count;
                        while (body.size() <= 8192 && (count = stream.read(buffer)) != -1) {
                            body.write(buffer, 0, count);
                        }
                        if (body.size() <= 8192) {
                            byte[] bytes = body.toByteArray();
                            if (status == 200) {
                                try {
                                    history.record(new JSONObject(new String(bytes, StandardCharsets.UTF_8)),
                                        System.currentTimeMillis() / 1000);
                                } catch (SQLiteException | JSONException e) {
                                    Log.w("SolarTracker", "Could not save telemetry", e);
                                }
                            }
                            return response("application/json", status, status == 200 ? "OK" : "Unavailable", bytes);
                        }
                    }
                }
            }
        } catch (IOException e) {
            // Report connection loss through the same dashboard state as any failed fetch.
        } finally {
            if (connection != null) connection.disconnect();
        }
        return response("application/json", 503, "Unavailable",
            "{\"online\":false,\"reason\":\"wifi_unavailable\"}".getBytes(StandardCharsets.UTF_8));
    }

    private static WebResourceResponse missing() {
        return response("text/plain", 404, "Not Found", new byte[0]);
    }

    private static WebResourceResponse response(String mime, int status, String reason, byte[] body) {
        return new WebResourceResponse(mime, "UTF-8", status, reason,
            Collections.singletonMap("Cache-Control", "no-store"), new ByteArrayInputStream(body));
    }
}
