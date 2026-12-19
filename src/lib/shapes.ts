import { reduceAdaptive } from './reduce';

/**
 * Normalized thrust-curve shapes. A shape is evaluated on u = t / burnTime in [0, 1] and
 * split into an envelope E(u) (ignition rise and tail-off, 0..1) and a body B(u) (> 0).
 * The final curve is E(u) * (B(u) / max B) ^ p, where p = 1 reproduces the shape and other
 * values sharpen or flatten it to hit a peak-thrust target.
 */

export interface ShapeParams {
  /** Ignition rise duration as a fraction of burn time. */
  rise: number;
  /** Tail-off duration as a fraction of burn time. */
  tail: number;
  /** Progressivity, -1..1: thrust goes from (1 - prog) at start to (1 + prog) at end. */
  prog: number;
  /** Mid-burn hump (+) or dip (-). */
  bulge: number;
  /** Initial spike height relative to the body. */
  spike: number;
  /** Spike decay length as a fraction of burn time. */
  spikeWidth: number;
  /** Boost-phase thrust relative to sustain (1 = no boost phase). */
  boostRatio: number;
  /** End of the boost phase as a fraction of burn time. */
  boostEnd: number;
  /** Combustion roughness amplitude, 0..0.2. */
  rough: number;
  seed: number;
}

export interface ShapePoint {
  u: number;
  v: number;
}

export type ShapeSource =
  | { kind: 'preset'; presetId: string; params: ShapeParams }
  | { kind: 'custom'; points: ShapePoint[] }
  | {
      kind: 'imported';
      points: ShapePoint[];
      label: string;
      /** The file's original curve (s, N), kept for the reference overlay. */
      original: { t: number; F: number }[];
    };

export interface ShapePreset {
  id: string;
  name: string;
  description: string;
  params: ShapeParams;
}

const BASE: ShapeParams = {
  rise: 0.04,
  tail: 0.1,
  prog: 0,
  bulge: 0,
  spike: 0,
  spikeWidth: 0.06,
  boostRatio: 1,
  boostEnd: 0.3,
  rough: 0,
  seed: 1,
};

export const PRESETS: ShapePreset[] = [
  {
    id: 'neutral',
    name: 'Neutral',
    description: 'Flat thrust through the burn, like a well-tuned BATES grain.',
    params: { ...BASE, rise: 0.04, tail: 0.1, bulge: 0.06 },
  },
  {
    id: 'progressive',
    name: 'Progressive',
    description: 'Thrust climbs as burning area grows.',
    params: { ...BASE, rise: 0.04, tail: 0.08, prog: 0.35 },
  },
  {
    id: 'regressive',
    name: 'Regressive',
    description: 'Thrust falls off as burning area shrinks.',
    params: { ...BASE, rise: 0.03, tail: 0.1, prog: -0.35 },
  },
  {
    id: 'spike',
    name: 'Initial spike',
    description: 'Sharp peak at ignition that settles into a slowly falling burn.',
    params: { ...BASE, rise: 0.02, tail: 0.12, prog: -0.12, spike: 0.9, spikeWidth: 0.07 },
  },
  {
    id: 'hump',
    name: 'Mid-burn hump',
    description: 'Progressive then regressive, peaking mid-burn.',
    params: { ...BASE, rise: 0.05, tail: 0.12, bulge: 0.45, prog: -0.05 },
  },
  {
    id: 'boost-sustain',
    name: 'Boost–sustain',
    description: 'High-thrust boost phase followed by a lower sustain phase.',
    params: { ...BASE, rise: 0.03, tail: 0.08, boostRatio: 2.4, boostEnd: 0.28 },
  },
  {
    id: 'liquid',
    name: 'Liquid, regulated',
    description: 'Fast start, steady pressure-regulated thrust and a short shutdown.',
    params: { ...BASE, rise: 0.025, tail: 0.035, prog: -0.03, rough: 0.012, seed: 7 },
  },
  {
    id: 'blowdown',
    name: 'Blowdown',
    description: 'Self-pressurized feed: thrust decays with tank pressure, then a vapor tail.',
    params: { ...BASE, rise: 0.03, tail: 0.22, prog: -0.4, bulge: -0.05, rough: 0.01, seed: 3 },
  },
  {
    id: 'hybrid',
    name: 'Hybrid',
    description: 'Gentle start, slowly regressive burn and a long tail-off.',
    params: { ...BASE, rise: 0.07, tail: 0.2, prog: -0.18, bulge: 0.1, rough: 0.02, seed: 5 },
  },
];

export function getPreset(id: string): ShapePreset {
  return PRESETS.find((p) => p.id === id) ?? PRESETS[0];
}

const smoothstep = (x: number) => x * x * (3 - 2 * x);

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic band-limited noise with roughly unit amplitude. */
function makeNoise(seed: number): (u: number) => number {
  const rand = mulberry32(seed * 9973 + 17);
  const terms = Array.from({ length: 8 }, (_, i) => ({
    f: 4 + i * 5 + rand() * 4,
    phase: rand() * Math.PI * 2,
    amp: 1 / (1 + i * 0.35),
  }));
  const norm = terms.reduce((s, t) => s + t.amp, 0) / 1.6;
  return (u) => terms.reduce((s, t) => s + t.amp * Math.sin(2 * Math.PI * t.f * u + t.phase), 0) / norm;
}

export function envelope(u: number, p: ShapeParams): number {
  let rise = Math.max(p.rise, 0.001);
  let tail = Math.max(p.tail, 0.001);
  if (rise + tail > 0.95) {
    const k = 0.95 / (rise + tail);
    rise *= k;
    tail *= k;
  }
  let e = 1;
  if (u < rise) e *= smoothstep(Math.max(0, u / rise));
  const tailStart = 1 - tail;
  if (u > tailStart) {
    const x = Math.min(1, (u - tailStart) / tail);
    // Fast initial drop with a lingering end, like a real tail-off.
    e *= (1 - smoothstep(x)) * (1 - 0.35 * x) + 0.35 * x * (1 - x) ** 3;
  }
  return e;
}

export function makeBody(p: ShapeParams): (u: number) => number {
  const noise = p.rough > 0 ? makeNoise(p.seed) : null;
  return (u) => {
    let b = 1 - p.prog + 2 * p.prog * u;
    b += p.bulge * Math.sin(Math.PI * u);
    if (p.spike > 0) b += p.spike * Math.exp(-Math.max(0, u - p.rise) / Math.max(p.spikeWidth, 0.003));
    if (p.boostRatio !== 1) {
      const s = 1 / (1 + Math.exp((u - p.boostEnd) / 0.012));
      b *= 1 + (p.boostRatio - 1) * s;
    }
    if (noise) b *= 1 + p.rough * noise(u);
    return Math.max(b, 0.02);
  };
}

/** Monotone cubic (Fritsch–Carlson) interpolation; never overshoots between points. */
export function pchip(points: ShapePoint[]): (u: number) => number {
  const pts = [...points].sort((a, b) => a.u - b.u);
  const n = pts.length;
  if (n === 0) return () => 0;
  if (n === 1) return () => pts[0].v;
  const h: number[] = [];
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    h.push(Math.max(pts[i + 1].u - pts[i].u, 1e-9));
    d.push((pts[i + 1].v - pts[i].v) / h[i]);
  }
  const m: number[] = new Array(n).fill(0);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) m[i] = 0;
    else {
      const w1 = 2 * h[i] + h[i - 1];
      const w2 = h[i] + 2 * h[i - 1];
      m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
    }
  }
  return (u) => {
    if (u <= pts[0].u) return pts[0].v;
    if (u >= pts[n - 1].u) return pts[n - 1].v;
    let i = 0;
    while (i < n - 2 && u > pts[i + 1].u) i++;
    const t = (u - pts[i].u) / h[i];
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * pts[i].v +
      (t3 - 2 * t2 + t) * h[i] * m[i] +
      (-2 * t3 + 3 * t2) * pts[i + 1].v +
      (t3 - t2) * h[i] * m[i + 1]
    );
  };
}

/** Straight-line interpolation through sorted points. */
export function linear(points: ShapePoint[]): (u: number) => number {
  const pts = [...points].sort((a, b) => a.u - b.u);
  return (u) => {
    if (pts.length === 0) return 0;
    if (u <= pts[0].u) return pts[0].v;
    const last = pts[pts.length - 1];
    if (u >= last.u) return last.v;
    let lo = 0;
    let hi = pts.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (pts[mid].u <= u) lo = mid;
      else hi = mid;
    }
    const a = pts[lo];
    const b = pts[hi];
    return a.v + ((b.v - a.v) * (u - a.u)) / Math.max(b.u - a.u, 1e-12);
  };
}

export interface SampledShape {
  u: number[];
  /** Envelope values (all 1 for point-defined shapes). */
  e: number[];
  /** Body values normalized so max = 1. */
  b: number[];
  /** True when the envelope carries the zero endpoints (parametric presets). */
  hasEnvelope: boolean;
}

export function sampleShape(src: ShapeSource, n = 2000): SampledShape {
  const u = Array.from({ length: n }, (_, i) => i / (n - 1));
  let e: number[];
  let b: number[];
  if (src.kind === 'preset') {
    const body = makeBody(src.params);
    e = u.map((x) => envelope(x, src.params));
    b = u.map(body);
  } else {
    const f = src.kind === 'custom' ? pchip(src.points) : linear(src.points);
    e = u.map(() => 1);
    b = u.map((x) => Math.max(0, f(x)));
  }
  const max = Math.max(...b, 1e-12);
  b = b.map((x) => x / max);
  return { u, e, b, hasEnvelope: src.kind === 'preset' };
}

/** Convert any shape into a handful of editable custom points that best preserve it. */
export function toCustomPoints(src: ShapeSource, count = src.kind === 'imported' ? 16 : 11): ShapePoint[] {
  if (src.kind === 'custom') return src.points.map((p) => ({ ...p }));
  if (src.kind === 'imported' && src.points.length <= 30) {
    // Files are already piecewise linear: their own points are the exact shape.
    const last = src.points.length - 1;
    return src.points.map((p, i) => ({ u: round4(p.u), v: i === 0 || i === last ? 0 : round4(p.v) }));
  }
  const s = sampleShape(src, 600);
  const f = s.u.map((_, i) => s.e[i] * s.b[i]);
  const max = Math.max(...f, 1e-12);
  const picked = reduceAdaptive(
    s.u.map((u, i) => ({ t: u, F: f[i] / max })),
    count,
  );
  return picked.map((p, i) => ({
    u: round4(p.t),
    v: i === 0 || i === picked.length - 1 ? 0 : round4(p.F),
  }));
}

const round4 = (x: number) => Math.round(x * 1e4) / 1e4;
