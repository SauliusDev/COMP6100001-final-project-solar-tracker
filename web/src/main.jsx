import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Activity, ArrowLeftRight, ArrowUpDown, CircleAlert, CircleCheck, CircleDashed, Grid2X2, Hand, LockKeyhole, Square, Sun, Usb } from 'lucide-react';
import panelMark from '../../mobile/assets/solar-panel-mark.png';
import { demoSample } from '../../mobile/telemetry';
import { Card, Toggle } from './ui';
import { PanelPreview } from './PanelPreview';
import './style.css';

const android = import.meta.env.MODE === 'android';
const wifiHint = 'Join the SolarTracker Wi-Fi network for Live data.';

const corners = [
  ['right', 'Top left', 'A1'],
  ['left', 'Top right', 'A0'],
  ['up', 'Bottom left', 'A2'],
  ['down', 'Bottom right', 'A3'],
];

function useTelemetry(demo) {
  const [reading, setReading] = useState(() => demo
    ? { sample: { ...demoSample(0), tilt_limit_open: false }, status: 'Simulated readings' }
    : { sample: null, status: 'Connecting' });
  const [history, setHistory] = useState(() => demo
    ? Array.from({ length: 30 }, (_, index) => demoSample(index - 29).voltage_v)
    : []);
  useEffect(() => {
    if (demo) {
      let tick = 0;
      const interval = setInterval(() => {
        const sample = { ...demoSample(++tick), tilt_limit_open: false };
        setReading({ sample, status: 'Simulated readings' });
        setHistory(previous => [...previous.slice(-29), sample.voltage_v]);
      }, 1000);
      return () => clearInterval(interval);
    }
    let active = true;
    let timer;
    let controller;
    let historyController;
    let historyTimer;

    function update(sample, status) {
      if (!active) return;
      setReading({ sample, status });
    }

    async function refreshHistory() {
      historyController = new AbortController();
      const timeout = setTimeout(() => historyController.abort(), 1500);
      try {
        const response = await fetch('/api/history', { cache: 'no-store', signal: historyController.signal });
        if (!response.ok) return;
        const data = await response.json();
        if (active && Array.isArray(data.voltage_v)) setHistory(data.voltage_v.filter(Number.isFinite));
      } catch {
        // Keep the displayed history if the database is temporarily unavailable.
      } finally {
        clearTimeout(timeout);
        if (active) historyTimer = setTimeout(refreshHistory, 1000);
      }
    }

    async function poll() {
      controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 2000);
      let delay = android ? 500 : 100;
      try {
        const response = await fetch('/api/telemetry', { cache: 'no-store', signal: controller.signal });
        const sample = await response.json();
        if (response.ok && sample.online) {
          update(sample, android ? 'ESP32 Wi-Fi connected' : 'Uno USB connected');
        } else {
          delay = 500;
          const status = sample.reason === 'telemetry_stale' ? 'Uno data stopped'
            : sample.reason === 'wifi_unavailable' ? wifiHint : 'Waiting for the Uno';
          update(null, status);
        }
      } catch {
        delay = 500;
        update(null, android ? wifiHint : 'Dashboard disconnected');
      } finally {
        clearTimeout(timeout);
        if (active) timer = setTimeout(poll, delay);
      }
    }
    poll();
    refreshHistory();
    return () => {
      active = false;
      clearTimeout(timer);
      clearTimeout(historyTimer);
      controller?.abort();
      historyController?.abort();
    };
  }, [demo]);
  return { ...reading, history };
}

function format(value, unit, digits = 0) {
  return Number.isFinite(value) ? `${value.toFixed(digits)}${unit}` : '—';
}

function VoltageChart({ history, demo }) {
  const low = Math.max(0, Math.min(...history) - 0.2);
  const high = Math.max(low + 0.5, Math.max(...history) + 0.2);
  const points = history.map((value, index) => {
    const x = 8 + (index + 30 - history.length) * 584 / 29;
    return [x, 8 + (high - value) / (high - low) * 144];
  });
  const last = points.at(-1);
  return (
    <figure className="mt-6">
      <div className="relative grid grid-cols-[3rem_minmax(0,1fr)] gap-2">
        <div aria-hidden="true" className="flex h-36 flex-col justify-between py-0.5 text-xs text-muted-foreground sm:h-44">
          {last && [high, (high + low) / 2, low].map(value => <span key={value}>{value.toFixed(2)} V</span>)}
        </div>
        <svg className="h-36 w-full sm:h-44" viewBox="0 0 600 160" preserveAspectRatio="none"
          role="img" aria-label={last ? `Voltage history, latest ${history.at(-1).toFixed(2)} volts` : 'No voltage samples'}>
          <path d="M0 8H600 M0 80H600 M0 152H600" fill="none" className="stroke-border" strokeDasharray="3 5" />
          {last && <>
            <polyline points={points.map(point => point.join(',')).join(' ')} fill="none"
              className="stroke-voltage" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
              vectorEffect="non-scaling-stroke" />
            <circle cx={last[0]} cy={last[1]} r="3.5" className="fill-voltage" />
          </>}
        </svg>
        {!last && <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">Waiting for voltage readings</p>}
      </div>
      <figcaption className="mt-2 flex justify-between gap-3 pl-14 text-xs text-muted-foreground">
        <span>{demo ? '30 simulated samples' : 'Last 30 saved readings'}</span><span>Latest</span>
      </figcaption>
    </figure>
  );
}

function TiltSwitch({ open }) {
  const released = open === false;
  const pressed = open === true;
  const Icon = pressed ? CircleAlert : released ? CircleCheck : CircleDashed;
  return (
    <section aria-labelledby="switch-title" className={`rounded-lg border px-4 py-3 ${pressed ? 'border-amber-800 bg-amber-950/30' : 'border-border'}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id="switch-title" className="text-sm font-medium">
          Tilt limit switch <span className="ml-2 text-xs text-muted-foreground">D4 · NC</span>
        </h2>
        <p role="status" className={`flex items-center gap-2 font-medium ${pressed ? 'text-xs text-amber-300 sm:text-sm' : released ? 'text-sm text-emerald-300' : 'text-sm text-muted-foreground'}`}>
          <Icon size={17} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
          {pressed ? 'Lever pressed or switch wire disconnected.' : released ? 'Released' : 'No reading'}
        </p>
      </div>
    </section>
  );
}

function AngleSlider({ axis, label, min, max, goal, disabled, onCommit, fixedScale = false }) {
  const input = useRef(null);
  const reset = useRef(null);
  const [draft, setDraft] = useState(null);
  const value = Math.max(min, disabled ? goal : draft ?? goal);
  const scaleMin = fixedScale ? 0 : min;
  const commit = useEffectEvent(async event => {
    const angle = Math.max(min, event.currentTarget.valueAsNumber);
    clearTimeout(reset.current);
    if (disabled || angle === goal) {
      setDraft(null);
      return;
    }
    setDraft(angle);
    const sent = await onCommit({ axis, angle });
    if (sent) reset.current = setTimeout(() => setDraft(null), 500);
    else setDraft(null);
  });

  useEffect(() => {
    const slider = input.current;
    const handleChange = event => { void commit(event); };
    slider.addEventListener('change', handleChange);
    return () => {
      slider.removeEventListener('change', handleChange);
      clearTimeout(reset.current);
    };
  }, []);

  return (
    <label className="block text-sm">
      <span className="flex justify-between gap-3 font-medium">
        <span>{label}</span><span aria-hidden="true">{value}°</span>
      </span>
      <input ref={input} type="range" min={scaleMin} max={max} step="1" value={value} disabled={disabled}
        aria-label={label} aria-valuetext={`${value} degrees`}
        className="angle-slider"
        style={{ '--angle-fill': `${100 * (value - scaleMin) / Math.max(1, max - scaleMin)}%` }}
        onChange={event => {
          clearTimeout(reset.current);
          setDraft(Math.max(min, event.target.valueAsNumber));
        }}
        onPointerCancel={() => setDraft(null)} />
      <span aria-hidden="true" className="flex justify-between text-xs text-muted-foreground">
        <span>{scaleMin}°</span><span>{max}°</span>
      </span>
      {fixedScale && min > scaleMin && <span className="mt-1 block text-xs text-muted-foreground">Tilt below {min}° is blocked while the limit is open.</span>}
    </label>
  );
}

function MotionControls({ sample, status }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const ready = sample?.mount_calibrated === true &&
    (sample.directional_tilt_limit || sample.tilt_limit_open === false);
  const mode = sample?.motion_armed ? (sample.tracking ? 'solar' : 'manual') : null;
  const [manualGoals, setManualGoals] = useState(null);
  useEffect(() => {
    if (mode === 'manual' && Number.isFinite(sample.pan_goal_deg) && Number.isFinite(sample.tilt_goal_deg)) {
      setManualGoals([sample.pan_goal_deg, sample.tilt_goal_deg, sample.tilt_manual_min_deg ?? 120]);
    } else if (mode === 'solar') {
      setManualGoals(null);
    }
  }, [mode, sample?.pan_goal_deg, sample?.tilt_goal_deg, sample?.tilt_manual_min_deg]);
  const slidersEnabled = ready && mode === 'manual';
  const note = !sample ? `${status}. Servo controls unavailable.`
    : sample.mount_calibrated == null ? 'Update the Uno firmware to use controls.'
    : sample.tilt_limit_open ? (sample.directional_tilt_limit
      ? 'Tilt limit open. Pan still works; tilt can only move toward 180°.'
      : 'Tilt switch open. Clear it before selecting a mode.')
    : !sample.mount_calibrated ? 'Calibration required: confirm safe minimum, maximum, and starting angles for pan and tilt.'
    : !mode && sample.motion_stop_reason === 'tilt switch tripped' ? 'Tilt switch tripped. Select a mode to re-arm.'
    : !mode ? 'Select a mode to enable the servos.' : '';
  const button = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-border px-3 text-sm font-medium enabled:hover:bg-muted disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-voltage';
  const selected = ' aria-pressed:bg-foreground aria-pressed:text-background aria-pressed:enabled:hover:bg-foreground';

  async function send(action) {
    setPending(true);
    setError('');
    try {
      const response = await fetch('/api/motion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action),
        signal: AbortSignal.timeout(2000),
      });
      if (!response.ok) {
        const data = await response.json();
        setError(data.message);
        return false;
      }
      if (action === 'stop') setManualGoals(null);
      return true;
    } catch {
      setError('Could not reach the Uno controls. Check the connection.');
      return false;
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mt-4 border-t border-border pt-4">
      {note && <p role="status" className="mb-3 flex items-start gap-2 text-xs text-muted-foreground">
        {!ready && <LockKeyhole size={14} className="shrink-0" aria-hidden="true" />}
        {note}
      </p>}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Servo mode">
        <button type="button" className={button + selected} aria-pressed={mode === 'manual'} disabled={!ready || pending} onClick={() => send('manual')}>
          <Hand size={15} aria-hidden="true" /> Manual
        </button>
        <button type="button" className={button + selected} aria-pressed={mode === 'solar'} disabled={!ready || pending} onClick={() => send('solar')}>
          <Sun size={15} aria-hidden="true" /> Solar
        </button>
        <button type="button" className={button} disabled={(!mode && !sample?.tilt_signal_active) || pending} onClick={() => send('stop')}>
          <Square size={13} aria-hidden="true" /> Stop
        </button>
      </div>
      {mode !== 'solar' && manualGoals && <div className={`mt-4 grid gap-4 ${slidersEnabled ? '' : 'opacity-50'}`}>
        <AngleSlider axis="pan" label="Pan" min={0} max={180} goal={slidersEnabled ? sample.pan_goal_deg : manualGoals[0]} disabled={!slidersEnabled} onCommit={send} />
        <AngleSlider axis="tilt" label="Tilt" min={slidersEnabled ? sample.tilt_manual_min_deg ?? 120 : manualGoals[2]} max={180} goal={slidersEnabled ? sample.tilt_goal_deg : manualGoals[1]} disabled={!slidersEnabled} onCommit={send} fixedScale />
      </div>}
      {slidersEnabled && sample.pan_goal_deg == null && <p className="mt-3 text-xs text-muted-foreground">Update the Uno firmware to use sliders.</p>}
      {error && <p role="alert" className="mt-3 text-xs text-amber-300">{error}</p>}
    </div>
  );
}

function Diagnostics({ status }) {
  const [open, setOpen] = useState(false);
  const [events, setEvents] = useState([]);
  const [available, setAvailable] = useState(true);
  const [browserEvents, setBrowserEvents] = useState([]);
  useEffect(() => {
    setBrowserEvents(previous => [{ time: new Date().toTimeString().slice(0, 8), message: `Browser: ${status}` }, ...previous].slice(0, 12));
  }, [status]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    let timer;
    async function refresh() {
      try {
        const response = await fetch('/api/events', { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(2000)]) });
        if (!response.ok) throw new Error('Events unavailable');
        setEvents(await response.json());
        setAvailable(true);
      } catch {
        if (!controller.signal.aborted) setAvailable(false);
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, 1000);
      }
    }
    refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [open]);

  const combined = [...browserEvents, ...events].sort((a, b) => b.time.localeCompare(a.time));
  return (
    <Card className="p-4 sm:p-6" aria-label="Diagnostics">
      <details className="text-sm" onToggle={event => setOpen(event.currentTarget.open)}>
        <summary className="w-fit cursor-pointer font-medium">Diagnostics</summary>
        {!available && <p className="mt-2 text-xs text-muted-foreground">Uno event log unavailable.</p>}
        <ul className="mt-3 max-h-48 space-y-2 overflow-auto text-xs text-muted-foreground">
          {combined.map(({ time, message }, index) => (
            <li key={`${time}-${index}`}><span className="mr-2 font-mono">{time}</span>{message}</li>
          ))}
        </ul>
      </details>
    </Card>
  );
}

function App() {
  const [demo, setDemo] = useState(android);
  return (
    <main className="mx-auto max-w-5xl px-4 py-6 sm:px-8 sm:py-10">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3 sm:mb-7">
        <div className="flex items-center gap-3">
          <img src={panelMark} width="28" height="28" alt="" />
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Solar Tracker</h1>
        </div>
        <div role="group" aria-label="Data source" className="flex gap-1 rounded-lg border border-border bg-card p-1">
          <Toggle aria-pressed={!demo} onClick={() => setDemo(false)}>Live</Toggle>
          <Toggle aria-pressed={demo} onClick={() => setDemo(true)}>Demo</Toggle>
        </div>
      </header>
      <Dashboard key={demo ? 'demo' : 'live'} demo={demo} />
    </main>
  );
}

function Dashboard({ demo }) {
  const { sample, status, history } = useTelemetry(demo);
  return (
    <>
      <p role="status" className="mb-3 flex items-center gap-2 text-xs text-muted-foreground">
        {demo || android ? <Activity size={16} className="shrink-0" aria-hidden="true" /> : <Usb size={16} aria-hidden="true" />} {status}
      </p>
      {!android && <TiltSwitch open={sample?.tilt_limit_open} />}
      <PanelPreview pan={sample?.pan_target_deg} tilt={sample?.tilt_target_deg} touchLayout={android} simulated={demo} />

      <Card aria-labelledby="output-title" className="mt-3 p-4 sm:p-6">
        <h2 id="output-title" className="flex items-center gap-2 text-sm font-semibold">
          <Activity size={17} strokeWidth={1.75} className="text-voltage" aria-hidden="true" /> Panel output
        </h2>
        <dl className={`mt-4 grid gap-2 ${android && !demo ? 'grid-cols-1' : 'grid-cols-3'}`}>
          <div><dt className="text-xs text-muted-foreground">Voltage</dt><dd className="mt-1 text-2xl font-semibold tracking-tight text-voltage sm:text-3xl">{format(sample?.voltage_v, ' V', 2)}</dd></div>
          {(!android || demo) && <>
            <div><dt className="text-xs text-muted-foreground">Power</dt><dd className="mt-1 text-lg font-medium sm:text-xl">{format(sample?.power_mw, ' mW', 1)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Current</dt><dd className="mt-1 text-lg font-medium sm:text-xl">{format(sample?.current_ma, ' mA', 1)}</dd></div>
          </>}
        </dl>
        {sample?.ina_ok === false && <p className="mt-3 text-xs text-amber-200">INA219 not detected.</p>}
        <VoltageChart history={history} demo={demo} />
      </Card>

      <div className="mt-3 grid gap-3">
        <Card aria-labelledby="sensor-title" className="p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="sensor-title" className="flex items-center gap-2 text-sm font-semibold"><Grid2X2 size={16} strokeWidth={1.75} aria-hidden="true" /> Light sensors</h2>
            <span className="text-xs text-muted-foreground">Raw ADC · 0–1023</span>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-x-7 gap-y-5">
            {corners.map(([key, label, pin]) => (
              <div key={key}>
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
                  <span>{label} <span className="ml-1 text-xs text-muted-foreground">{pin}</span></span>
                  <strong className="font-medium">{format(sample?.ldr?.[key], '')}</strong>
                </div>
                <meter aria-label={`${label} light level`} min="0" max="1023" value={sample?.ldr?.[key] ?? 0} />
              </div>
            ))}
          </div>
        </Card>
        <Card aria-labelledby="servo-title" className="p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="servo-title" className="text-sm font-semibold">Servo targets</h2>
            <span className="text-xs text-muted-foreground">{sample ? `Tracking ${sample.tracking ? 'on' : 'off'}` : 'Tracking —'}</span>
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-4">
            <div>
              <dt className="flex items-center gap-2 text-xs text-muted-foreground"><ArrowLeftRight size={15} strokeWidth={1.75} aria-hidden="true" /> Pan · D9</dt>
              <dd className="mt-1 text-xl font-semibold">{format(sample?.pan_target_deg, '°')}</dd>
            </div>
            <div>
              <dt className="flex items-center gap-2 text-xs text-muted-foreground"><ArrowUpDown size={15} strokeWidth={1.75} aria-hidden="true" /> Tilt · D10</dt>
              <dd className="mt-1 text-xl font-semibold">{format(sample?.tilt_target_deg, '°')}</dd>
            </div>
          </dl>
          <p className="mt-3 text-xs text-muted-foreground">Commanded angles, not measured positions.</p>
          {demo
            ? <p className="mt-3 text-xs text-muted-foreground">Demo mode doesn’t send servo commands.</p>
            : android
              ? <p className="mt-2 text-xs text-muted-foreground">Live Wi-Fi is read-only. Use the USB dashboard to move the servos.</p>
              : <MotionControls sample={sample} status={status} />}
        </Card>
        {!demo && !android && <Diagnostics status={status} />}
      </div>
    </>
  );
}

createRoot(document.getElementById('root')).render(<App />);
