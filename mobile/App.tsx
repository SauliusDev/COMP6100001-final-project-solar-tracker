import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { demoSample, ENDPOINT, parseSample, type Sample } from './telemetry';
import { PanelOrientation } from './PanelOrientation';

const c = {
  bg: '#09090B', surface: '#121214', outline: '#303036', text: '#FAFAFA',
  muted: '#A1A1AA', solar: '#60A5FA', teal: '#D4D4D8', warning: '#FFCB90',
};
type Mode = 'Demo' | 'Live';
const sensors = [
  ['right', 'Top left', 'A1'],
  ['left', 'Top right', 'A0'],
  ['up', 'Bottom left', 'A2'],
  ['down', 'Bottom right', 'A3'],
] as const;
type Display = { sample: Sample | null; history: number[]; status: string };
const initialDemo = (): Display => ({
  sample: demoSample(0), history: Array.from({ length: 30 }, (_, i) => demoSample(i - 29).voltage_v),
  status: 'Simulated readings',
});
const connecting: Display = { sample: null, history: [], status: 'Connecting to the tracker…' };

function VoltageTrace({ history }: { history: number[] }) {
  const min = Math.min(...history);
  const max = Math.max(...history);
  const span = Math.max(0.5, max - min);
  const points = history.map((n, i) => [8 + (i / 29) * 284, 55 - ((n - (max + min) / 2) / span) * 68]);
  const last = points.at(-1);
  return (
    <Svg width="100%" height="100%" viewBox="0 0 300 100" preserveAspectRatio="none"
      accessible accessibilityLabel="Recent voltage trend">
      {[20, 52, 84].map((y) => <Line key={y} x1="0" x2="300" y1={y} y2={y} stroke={c.outline} strokeDasharray="3 5" />)}
      {points.length > 1 && <Path d={points.map(([x, y], i) => `${i ? 'L' : 'M'}${x},${y}`).join(' ')}
        stroke={c.solar} strokeWidth={2} fill="none" strokeLinejoin="round" />}
      {last && <Circle cx={last[0]} cy={last[1]} r="3.5" fill={c.solar} />}
    </Svg>
  );
}

function Axis({ name, pin, angle }: { name: string; pin: string; angle?: number }) {
  const radians = ((angle ?? 90) * Math.PI) / 180;
  const x = 48 - 33 * Math.cos(radians);
  const y = 45 - 33 * Math.sin(radians);
  return (
    <View style={styles.axis}>
      <View>
        <Text style={styles.label}>{name} · {pin}</Text>
        <Text style={styles.axisValue}>{angle === undefined ? '—' : `${angle}°`}</Text>
      </View>
      <Svg width="44" height="30" viewBox="0 0 96 52" accessible={false}>
        <Path d="M 10 45 A 38 38 0 0 1 86 45" fill="none" stroke={c.outline} strokeWidth="2" />
        {angle !== undefined && <Line x1={48} y1={45} x2={x} y2={y} stroke={c.teal} strokeWidth="2" />}
        <Circle cx={48} cy={45} r={3} fill={c.muted} />
      </Svg>
    </View>
  );
}

function Dashboard() {
  const [mode, setMode] = useState<Mode>('Demo');
  const [display, setDisplay] = useState<Display>(initialDemo);
  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    let t = 0;
    function show(sample: Sample) {
      if (!disposed) setDisplay((previous) => ({
        sample, history: [...previous.history, sample.voltage_v].slice(-30),
        status: mode === 'Demo' ? 'Simulated readings' : 'Receiving from ESP32',
      }));
    }
    async function poll() {
      controller = new AbortController();
      const timeout = setTimeout(() => controller?.abort(), 2600);
      let problem = 'ESP32 unreachable. Join SolarTracker Wi-Fi and keep it connected.';
      try {
        const response = await fetch(ENDPOINT, { signal: controller.signal, cache: 'no-store' });
        if (response.status === 503) {
          problem = 'ESP32 connected. Check that the Uno is sending telemetry.';
        } else if (response.ok) {
          const sample = parseSample(await response.json());
          if (sample) { show(sample); return; }
          problem = 'The ESP32 response does not match the telemetry format.';
        }
      } catch { /* The status below describes the connection failure. */ }
      finally {
        clearTimeout(timeout);
        if (!disposed) timer = setTimeout(poll, 1000);
      }
      if (!disposed) setDisplay({ sample: null, history: [], status: problem });
    }
    if (mode === 'Demo') {
      const tick = () => { show(demoSample(++t)); timer = setTimeout(tick, 1000); };
      timer = setTimeout(tick, 1000);
    } else void poll();
    return () => { disposed = true; clearTimeout(timer); controller?.abort(); };
  }, [mode]);

  const { sample, history, status } = display;
  function changeMode(next: Mode) {
    if (mode === next) return;
    setDisplay(next === 'Demo' ? initialDemo() : connecting);
    setMode(next);
  }
  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <View style={styles.brand}>
            <Image source={require('./assets/solar-panel-mark.png')} style={styles.brandIcon} accessible={false} />
            <Text style={styles.title} accessibilityRole="header">Solar Tracker</Text>
          </View>
          <View style={styles.segment} accessibilityLabel="Data source">
            {(['Live', 'Demo'] as const).map((item) => (
              <Pressable key={item} onPress={() => changeMode(item)} accessibilityRole="button"
                accessibilityState={{ selected: item === mode }}
                style={({ pressed }) => [styles.option, pressed && { opacity: 0.75 }]}>
                <Text style={[styles.optionText, mode === item && styles.selected]}>{item}</Text>
              </Pressable>
            ))}
          </View>
        </View>
        <View style={styles.status}>
          <View style={[styles.dot, { backgroundColor: mode === 'Demo' ? c.teal : sample ? c.solar : c.warning }]} />
          <Text style={styles.statusText} accessibilityLiveRegion="polite">{status}</Text>
        </View>
        <View style={styles.panel}>
          <PanelOrientation pan={sample?.pan_target_deg} tilt={sample?.tilt_target_deg} demo={mode === 'Demo'} />
        </View>
        <View style={styles.panel}>
          <Text style={styles.heading} accessibilityRole="header">Panel output</Text>
          <View style={styles.metrics}>
            <View style={styles.voltage}>
              <Text style={styles.label}>Voltage</Text>
              <Text style={styles.big}>{sample ? sample.voltage_v.toFixed(2) : '—'} <Text style={styles.unit}>V</Text></Text>
            </View>
            <View style={styles.secondary}>
              <Text style={styles.label}>Power</Text>
              <Text style={styles.smallMetric}>{sample?.power_mw?.toFixed(0) ?? '—'} mW</Text>
              <Text style={styles.label}>Current</Text>
              <Text style={styles.smallMetric}>{sample?.current_ma?.toFixed(0) ?? '—'} mA</Text>
            </View>
          </View>
          <View style={styles.chart}><VoltageTrace history={history} /></View>
          <Text style={styles.label}>
            {history.length ? 'Voltage history · up to 30 readings' : 'Waiting for voltage readings'}
          </Text>
          {sample && sample.power_mw === undefined && <Text style={styles.hint}>Live power and current unavailable.</Text>}
        </View>
        <View style={styles.panel}>
          <Text style={styles.heading} accessibilityRole="header">Light sensors</Text>
          <Text style={styles.label}>{mode === 'Live' ? 'Raw ADC · requires wired sensors' : 'Raw ADC · 0–1023'}</Text>
          <View style={styles.sensorGrid}>
          {sensors.map(([key, label, pin]) => (
            <View style={styles.sensor} key={key}>
              <View style={styles.sensorHeader}>
                <Text style={styles.sensorName}>{label} <Text style={styles.label}>{pin}</Text></Text>
                <Text style={styles.sensorValue}>{sample?.ldr[key] ?? '—'}</Text>
              </View>
              <View style={styles.track}><View style={[styles.fill, { width: `${(sample?.ldr[key] ?? 0) / 1023 * 100}%` }]} /></View>
            </View>
          ))}
          </View>
        </View>
        <View style={styles.panel}>
          <Text style={styles.heading} accessibilityRole="header">Servo targets</Text>
          <Text style={styles.label}>{sample ? (sample.tracking ? 'Auto-tracking on' : 'Auto-tracking off') : 'Tracking status unavailable'}</Text>
          <View style={styles.axes}>
            <Axis name="Pan" pin="D9" angle={sample?.pan_target_deg} />
            <Axis name="Tilt" pin="D10" angle={sample?.tilt_target_deg} />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

export default function App() {
  return <SafeAreaProvider><Dashboard /></SafeAreaProvider>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.bg },
  content: { paddingHorizontal: 14, paddingVertical: 10, width: '100%', maxWidth: 560, alignSelf: 'center' },
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 8 },
  brand: { flexDirection: 'row', alignItems: 'center', columnGap: 7 },
  brandIcon: { width: 23, height: 23 },
  title: { color: c.text, fontSize: 23, fontWeight: '700', letterSpacing: -0.5 },
  segment: { flexDirection: 'row', borderRadius: 9, borderWidth: 1, borderColor: c.outline, backgroundColor: c.surface },
  option: { minWidth: 56, minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  optionText: { color: c.muted, fontWeight: '600', fontSize: 12, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 6, overflow: 'hidden' },
  selected: { backgroundColor: c.teal, color: c.bg },
  status: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 4, marginBottom: 10 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  statusText: { color: c.muted, flex: 1, fontSize: 12 },
  panel: { marginBottom: 12, backgroundColor: c.surface, borderColor: c.outline, borderWidth: 1, borderRadius: 12, padding: 14 },
  heading: { color: c.text, fontSize: 17, fontWeight: '700', marginBottom: 3 },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginTop: 4 },
  voltage: { flexGrow: 1 },
  secondary: { minWidth: 92 },
  label: { color: c.muted, fontSize: 13 },
  big: { color: c.solar, fontWeight: '600', fontVariant: ['tabular-nums'], fontSize: 36, letterSpacing: -0.8 },
  unit: { fontSize: 19 },
  smallMetric: { color: c.text, fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
  chart: { height: 100, marginTop: 8 },
  axes: { flexDirection: 'row', gap: 8, marginTop: 6 },
  axis: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4, padding: 8, backgroundColor: c.surface, borderRadius: 12 },
  axisValue: { color: c.text, fontVariant: ['tabular-nums'], fontSize: 22, fontWeight: '600' },
  hint: { color: c.muted, marginTop: 4, fontSize: 12 },
  sensorGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 8, marginTop: 7 },
  sensor: { width: '48%' },
  sensorHeader: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 3, marginBottom: 4 },
  sensorName: { color: c.text, textTransform: 'capitalize', fontSize: 13 },
  track: { height: 4, backgroundColor: c.outline, borderRadius: 3, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: c.teal, borderRadius: 3 },
  sensorValue: { color: c.text, minWidth: 45, textAlign: 'right', fontVariant: ['tabular-nums'] },
});
