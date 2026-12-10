export const ENDPOINT = 'http://192.168.4.1/api/telemetry';
export const directions = ['left', 'right', 'up', 'down'] as const;
type Direction = (typeof directions)[number];

export type Sample = {
  ldr: Record<Direction, number>;
  pan_target_deg: number;
  tilt_target_deg: number;
  tracking: boolean;
  voltage_v: number;
  current_ma?: number;
  power_mw?: number;
};

const numberIn = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

export function parseSample(data: unknown): Sample | null {
  if (!data || typeof data !== 'object') return null;
  const value = data as Partial<Sample> & { online?: boolean };
  const { ldr, pan_target_deg, tilt_target_deg, tracking, voltage_v } = value;
  if (
    value.online !== true || !ldr || !directions.every((key) => numberIn(ldr[key], 0, 1023)) ||
    !numberIn(pan_target_deg, 0, 180) || !numberIn(tilt_target_deg, 0, 180) ||
    typeof tracking !== 'boolean' || !numberIn(voltage_v, 0, 32)
  ) return null;
  return {
    ldr, pan_target_deg, tilt_target_deg, tracking, voltage_v,
    current_ma: numberIn(value.current_ma, -10000, 10000) ? value.current_ma : undefined,
    power_mw: numberIn(value.power_mw, 0, 320000) ? value.power_mw : undefined,
  };
}

export function demoSample(t: number): Sample {
  const voltage = 5.12 + Math.sin(t / 6) * 0.18;
  const current = 125 + Math.sin(t / 4) * 25;
  return {
    ldr: {
      left: Math.round(742 + Math.sin(t / 5) * 70),
      right: Math.round(668 + Math.sin(t / 6) * 80),
      up: Math.round(883 + Math.cos(t / 7) * 49),
      down: Math.round(495 + Math.cos(t / 8) * 64),
    },
    pan_target_deg: Math.round(94 + Math.sin(t / 8) * 12),
    tilt_target_deg: Math.round(76 + Math.cos(t / 9) * 8),
    tracking: true,
    voltage_v: voltage,
    current_ma: current,
    power_mw: voltage * current,
  };
}
