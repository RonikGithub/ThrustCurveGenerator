/**
 * Untrusted-input validation. Share links, saved browser state and imported files can be
 * crafted by anyone, so everything is rebuilt field by field from known-good defaults:
 * unknown keys are dropped, numbers are clamped to sane ranges, strings and arrays are
 * length-capped. This keeps a malicious link from freezing the page or feeding the curve
 * math absurd values.
 */
import type { AppState } from './state';
import { PRESETS, type ShapeParams, type ShapePoint, type ShapeSource } from './shapes';
import { PROPELLANTS } from './propellants';

export const LIMITS = {
  /** Largest .eng file we will read. Real files are a few kB. */
  importBytes: 1_000_000,
  /** Most thrust points accepted from an imported file. */
  importPoints: 5000,
  customPoints: 64,
  outputPointsMin: 8,
  outputPointsMax: 200,
  textShort: 40,
  label: 60,
  notes: 2000,
  ofMin: 0.01,
  ofMax: 100,
  /** Largest encoded share-link payload we will try to decode (characters). */
  shareChars: 400_000,
} as const;

type Json = Record<string, unknown>;

const isObj = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x);

function num(x: unknown, fallback: number, min: number, max: number): number {
  return typeof x === 'number' && Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : fallback;
}

function str(x: unknown, fallback: string, maxLen: number): string {
  return typeof x === 'string' ? x.slice(0, maxLen) : fallback;
}

function oneOf<T extends string>(x: unknown, options: readonly T[], fallback: T): T {
  return options.includes(x as T) ? (x as T) : fallback;
}

/** Physical quantities: positive and finite, but otherwise unconstrained in scale. */
const QTY_MAX = 1e9;

const PARAM_RANGES: Record<keyof ShapeParams, [number, number]> = {
  rise: [0.001, 0.5],
  tail: [0.001, 0.8],
  prog: [-0.95, 0.95],
  bulge: [-0.9, 2],
  spike: [0, 5],
  spikeWidth: [0.003, 0.6],
  boostRatio: [0.1, 10],
  boostEnd: [0.01, 0.99],
  rough: [0, 0.3],
  seed: [1, 1_000_000],
};

function sanitizeParams(x: unknown, base: ShapeParams): ShapeParams {
  const src = isObj(x) ? x : {};
  const out = { ...base };
  for (const key of Object.keys(PARAM_RANGES) as (keyof ShapeParams)[]) {
    const [lo, hi] = PARAM_RANGES[key];
    out[key] = num(src[key], base[key], lo, hi);
  }
  out.seed = Math.round(out.seed);
  return out;
}

function sanitizePoints(x: unknown, max: number, vMax: number): ShapePoint[] | null {
  if (!Array.isArray(x) || x.length < 2 || x.length > max) return null;
  const pts: ShapePoint[] = [];
  for (const p of x) {
    if (!isObj(p)) return null;
    const u = num(p.u, NaN, 0, 1);
    const v = num(p.v, NaN, 0, vMax);
    if (Number.isNaN(u) || Number.isNaN(v)) return null;
    pts.push({ u, v });
  }
  pts.sort((a, b) => a.u - b.u);
  return pts;
}

function sanitizeCurve(x: unknown, max: number): { t: number; F: number }[] | null {
  if (!Array.isArray(x) || x.length < 2 || x.length > max) return null;
  const out: { t: number; F: number }[] = [];
  for (const p of x) {
    if (!isObj(p)) return null;
    const t = num(p.t, NaN, 0, QTY_MAX);
    const F = num(p.F, NaN, 0, QTY_MAX);
    if (Number.isNaN(t) || Number.isNaN(F)) return null;
    if (out.length && t <= out[out.length - 1].t) continue;
    out.push({ t, F });
  }
  return out.length >= 2 ? out : null;
}

export function sanitizeShape(x: unknown, fallback: ShapeSource): ShapeSource {
  if (!isObj(x)) return fallback;
  if (x.kind === 'preset') {
    const preset = PRESETS.find((p) => p.id === x.presetId);
    if (!preset) return fallback;
    return { kind: 'preset', presetId: preset.id, params: sanitizeParams(x.params, preset.params) };
  }
  if (x.kind === 'custom') {
    const points = sanitizePoints(x.points, LIMITS.customPoints, 1.2);
    return points ? { kind: 'custom', points } : fallback;
  }
  if (x.kind === 'imported') {
    const points = sanitizePoints(x.points, LIMITS.importPoints + 1, 1);
    const original = sanitizeCurve(x.original, LIMITS.importPoints);
    if (!points || !original) return fallback;
    return { kind: 'imported', points, original, label: str(x.label, 'Imported', LIMITS.label) };
  }
  return fallback;
}

/** Rebuild a complete, safe AppState from anything. Returns null if it isn't one of ours. */
export function sanitizeState(x: unknown, defaults: AppState): AppState | null {
  if (!isObj(x) || x.version !== 1) return null;
  const d = defaults;
  const m = isObj(x.motor) ? x.motor : {};
  const o = isObj(x.output) ? x.output : {};
  const propellantId = oneOf(
    x.propellantId,
    PROPELLANTS.map((p) => p.id),
    d.propellantId,
  );
  // Links saved before O/F existed fall back to the propellant's typical ratio.
  const typicalOf = PROPELLANTS.find((p) => p.id === propellantId)?.of ?? d.ofRatio;
  return {
    version: 1,
    units: oneOf(x.units, ['SI', 'imperial'] as const, d.units),
    motor: {
      name: str(m.name, d.motor.name, LIMITS.textShort),
      manufacturer: str(m.manufacturer, d.motor.manufacturer, LIMITS.textShort),
      diameter: num(m.diameter, d.motor.diameter, 0, 100_000),
      length: num(m.length, d.motor.length, 0, 1_000_000),
      delays: str(m.delays, d.motor.delays, LIMITS.textShort),
    },
    totalImpulse: num(x.totalImpulse, d.totalImpulse, 0, QTY_MAX),
    burnTime: num(x.burnTime, d.burnTime, 0, 100_000),
    avgThrust: num(x.avgThrust, d.avgThrust, 0, QTY_MAX),
    impulseCalc: oneOf(x.impulseCalc, ['totalImpulse', 'burnTime', 'avgThrust'] as const, d.impulseCalc),
    peakMode: oneOf(x.peakMode, ['shape', 'target'] as const, d.peakMode),
    peakTarget: num(x.peakTarget, d.peakTarget, 0, QTY_MAX),
    propellantId,
    isp: num(x.isp, d.isp, 0, 100_000),
    ofRatio: num(x.ofRatio, typicalOf, LIMITS.ofMin, LIMITS.ofMax),
    propMass: num(x.propMass, d.propMass, 0, QTY_MAX),
    propellantCalc: oneOf(x.propellantCalc, ['isp', 'propMass'] as const, d.propellantCalc),
    dryMass: num(x.dryMass, d.dryMass, 0, QTY_MAX),
    wetMass: num(x.wetMass, d.wetMass, 0, QTY_MAX),
    massCalc: oneOf(x.massCalc, ['dryMass', 'wetMass'] as const, d.massCalc),
    shape: sanitizeShape(x.shape, d.shape),
    output: {
      count: Math.round(num(o.count, d.output.count, LIMITS.outputPointsMin, LIMITS.outputPointsMax)),
      spacing: oneOf(o.spacing, ['adaptive', 'uniform'] as const, d.output.spacing),
      includeZero: typeof o.includeZero === 'boolean' ? o.includeZero : d.output.includeZero,
    },
    notes: str(x.notes, d.notes, LIMITS.notes),
  };
}
