#pragma once

#include <Arduino.h>

// Served directly from flash, without internet or a filesystem upload.
const char kDashboard[] PROGMEM = R"dashboard(<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0b1717">
<title>Solar Tracker</title>
<style>
:root{color-scheme:dark;--bg:#0b1717;--surface:#142626;--line:#334a48;--ink:#edf5eb;--muted:#a7bbb3;--solar:#e8f59d;--mint:#9ee1d6;--warning:#ffcb90}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:15px system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{max-width:540px;margin:auto;padding:16px;display:flex;flex-direction:column;gap:14px}
h1,h2,p,dl,dd{margin:0}
header,.section-title{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
h1{font-size:26px;letter-spacing:-.03em}h2{font-size:17px}
small,dt,.caption{color:var(--muted);font-size:13px}
#status{font-size:13px;color:var(--warning)}
#status[data-live="true"]{color:var(--mint)}
#tilt-limit[data-open="true"]{color:var(--warning);font-weight:650}
.panel{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:12px}
.metrics,.pair,.sensors{display:grid;gap:8px}
.metrics{grid-template-columns:repeat(3,minmax(0,1fr));margin-top:9px}
.metrics dd,.pair dd{font-size:22px;font-weight:650;overflow-wrap:anywhere}
#voltage{color:var(--solar)}
.trend{width:100%;height:clamp(62px,13vh,126px);display:block;margin:4px 0}
.gridline{stroke:var(--line);stroke-dasharray:3 5}
#trace,#dot{stroke:var(--solar)}
.pair,.sensors{grid-template-columns:repeat(2,minmax(0,1fr));margin-top:7px}
.pair div{background:var(--surface);border-radius:12px;padding:8px 10px}
.sensor{display:flex;justify-content:space-between;align-items:baseline;gap:6px;margin-bottom:3px}
meter{display:block;width:100%;height:8px;appearance:none}
meter::-webkit-meter-bar{background:var(--line);border:0;border-radius:6px}
meter::-webkit-meter-optimum-value{background:var(--mint);border-radius:6px}
meter::-moz-meter-bar{background:var(--mint)}
</style>
</head>
<body>
<main>
  <header><h1>Solar Tracker</h1><p id="status" role="status">Connecting…</p></header>
  <section class="panel" aria-labelledby="panel-title">
    <h2 id="panel-title">Panel output</h2>
    <dl class="metrics">
      <div><dt>Voltage</dt><dd id="voltage">—</dd></div>
      <div><dt>Power</dt><dd id="power">—</dd></div>
      <div><dt>Current</dt><dd id="current">—</dd></div>
    </dl>
    <svg class="trend" viewBox="0 0 300 100" preserveAspectRatio="none" role="img" aria-label="Recent panel voltage">
      <path class="gridline" d="M0 20H300 M0 50H300 M0 80H300"/>
      <polyline id="trace" fill="none" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
      <circle id="dot" r="3" fill="var(--solar)" visibility="hidden"/>
    </svg>
    <p class="caption" id="history">Waiting for voltage readings</p>
    <p class="caption" id="panel-note" hidden></p>
  </section>
  <section aria-labelledby="servo-title">
    <div class="section-title"><h2 id="servo-title">Servo targets</h2><small id="tracking">Tracking —</small></div>
    <dl class="pair">
      <div><dt>Pan · D9</dt><dd id="pan">—</dd></div>
      <div><dt>Tilt · D10</dt><dd id="tilt">—</dd></div>
    </dl>
    <p class="caption">Commanded angles, not measured positions.</p>
    <p class="caption" id="tilt-limit" role="status" hidden></p>
  </section>
  <section aria-labelledby="sensor-title">
    <div class="section-title"><h2 id="sensor-title">Light sensors</h2><small>Raw ADC · 0–1023</small></div>
    <div class="sensors" id="sensors"></div>
    <p class="caption">Readings are meaningful only when the sensors are wired.</p>
  </section>
</main>
<script>
const $ = id => document.getElementById(id);
const text = (id, value) => { if ($(id).textContent !== value) $(id).textContent = value; };
const channels = ['left', 'right', 'up', 'down'];
const corners = [['right', 'Top left', 'A1'], ['left', 'Top right', 'A0'],
  ['up', 'Bottom left', 'A2'], ['down', 'Bottom right', 'A3']];
corners.forEach(([key, label, pin]) => {
  const item = document.createElement('div');
  item.innerHTML = `<div class="sensor"><span>${label} <small>${pin}</small></span><strong id="${key}">—</strong></div>
    <meter id="${key}-bar" min="0" max="1023" value="0" aria-label="${label} light level"></meter>`;
  $('sensors').append(item);
});
const voltageHistory = [];
const number = (value, unit, digits = 0) => Number.isFinite(value) ? `${value.toFixed(digits)} ${unit}` : '—';

function render(sample, status) {
  text('status', status);
  $('status').dataset.live = Boolean(sample);
  text('voltage', number(sample?.voltage_v, 'V', 2));
  text('power', number(sample?.power_mw, 'mW'));
  text('current', number(sample?.current_ma, 'mA'));
  text('pan', Number.isFinite(sample?.pan_target_deg) ? `${sample.pan_target_deg}°` : '—');
  text('tilt', Number.isFinite(sample?.tilt_target_deg) ? `${sample.tilt_target_deg}°` : '—');
  text('tracking', sample ? `Tracking ${sample.tracking ? 'on' : 'off'}` : 'Tracking —');
  const limitOpen = sample?.tilt_limit_open;
  if (sample?.source === 'usb') $('tilt-limit').hidden = false;
  $('tilt-limit').dataset.open = limitOpen === true;
  text('tilt-limit', limitOpen === true ? 'Tilt switch · Pressed or disconnected'
    : limitOpen === false ? 'Tilt switch · Released' : 'Tilt switch · No reading');
  $('panel-note').hidden = !sample || (Number.isFinite(sample.power_mw) && Number.isFinite(sample.current_ma));
  text('panel-note', sample?.ina_ok === false
    ? 'INA219 not detected.'
    : 'Some panel measurements are unavailable.');
  channels.forEach(key => {
    const value = sample?.ldr?.[key];
    text(key, Number.isFinite(value) ? String(value) : '—');
    $(`${key}-bar`).value = value ?? 0;
  });
  if (Number.isFinite(sample?.voltage_v)) {
    voltageHistory.push(sample.voltage_v);
    if (voltageHistory.length > 30) voltageHistory.shift();
  } else {
    voltageHistory.length = 0;
  }
  const low = Math.min(...voltageHistory), high = Math.max(...voltageHistory);
  const span = Math.max(0.5, high - low);
  const points = voltageHistory.map((v, i) => [8 + i * 284 / 29, 50 - (v - (low + high) / 2) / span * 72]);
  $('trace').setAttribute('points', points.map(p => p.join(',')).join(' '));
  const last = points[points.length - 1];
  $('dot').setAttribute('visibility', last ? 'visible' : 'hidden');
  if (last) {
    $('dot').setAttribute('cx', last[0]);
    $('dot').setAttribute('cy', last[1]);
  }
  text('history', voltageHistory.length ? `Voltage history · ${voltageHistory.length} / 30 readings` : 'Waiting for voltage readings');
}

async function poll() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);
  try {
    const response = await fetch('/api/telemetry', {cache:'no-store', signal:controller.signal});
    const sample = await response.json();
    if (response.ok && sample.online && (Number.isFinite(sample.voltage_v) || sample.ina_ok === false)) {
      render(sample, sample.source === 'usb' ? 'Live · Uno USB' : 'Live · ESP32 connected');
    } else if (response.status === 503) {
      render(null, sample.reason === 'telemetry_stale' ? 'Uno data stopped' : 'Waiting for the Uno');
    } else {
      render(null, 'Unreadable tracker response');
    }
  } catch {
    render(null, 'Disconnected · check the tracker connection');
  } finally {
    clearTimeout(timeout);
    setTimeout(poll, 1000);
  }
}
poll();
</script>
</body>
</html>)dashboard";
