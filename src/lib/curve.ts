import { sampleShape, type ShapeSource, type SampledShape } from './shapes';
import { reduceAdaptive, type CurvePoint } from './reduce';

export { reduceAdaptive };
export type { CurvePoint };

export interface CurveRequest {
  burnTime: number;
  totalImpulse: number;
  /** Desired peak thrust, or null to let the shape decide. */
  peakTarget: number | null;
}

export interface DenseCurve {
  points: CurvePoint[];
  /** Exponent applied to the body to meet the peak target (1 = unmodified shape). */
  exponent: number;
  /** Range of peak thrust this shape can reach at the requested average thrust. */
  peakRange: { min: number; max: number };
  /** Set when the peak target was out of reach and had to be clamped. */
  peakClamped: 'low' | 'high' | null;
}

export function trapz(xs: number[], ys: number[]): number {
  let s = 0;
  for (let i = 1; i < xs.length; i++) s += 0.5 * (ys[i] + ys[i - 1]) * (xs[i] - xs[i - 1]);
  return s;
}

function shaped(s: SampledShape, p: number): number[] {
  return s.b.map((b, i) => s.e[i] * (p === 1 ? b : b ** p));
}

function peakRatio(s: SampledShape, p: number): number {
  const g = shaped(s, p);
  const mean = trapz(s.u, g);
  return Math.max(...g) / Math.max(mean, 1e-12);
}

const P_MAX = 40;

export function buildDenseCurve(shape: ShapeSource, req: CurveRequest, n = 2000): DenseCurve {
  const s = sampleShape(shape, n);
  const avg = req.totalImpulse / req.burnTime;
  // Point-defined shapes need p > 0 so their zero endpoints stay at zero.
  const pMin = s.hasEnvelope ? 0 : 0.05;
  const rMin = peakRatio(s, pMin);
  const rMax = peakRatio(s, P_MAX);

  let p = 1;
  let peakClamped: DenseCurve['peakClamped'] = null;
  if (req.peakTarget !== null && Number.isFinite(req.peakTarget)) {
    const target = req.peakTarget / avg;
    if (target <= rMin) {
      p = pMin;
      peakClamped = target < rMin * 0.999 ? 'low' : null;
    } else if (target >= rMax) {
      p = P_MAX;
      peakClamped = target > rMax * 1.001 ? 'high' : null;
    } else {
      // Bisection in log space; the ratio rises monotonically with p.
      let lo = Math.log(Math.max(pMin, 1e-3));
      let hi = Math.log(P_MAX);
      for (let i = 0; i < 60; i++) {
        const mid = 0.5 * (lo + hi);
        if (peakRatio(s, Math.exp(mid)) < target) lo = mid;
        else hi = mid;
      }
      p = Math.exp(0.5 * (lo + hi));
    }
  }

  const g = shaped(s, p);
  const mean = trapz(s.u, g);
  const points = s.u.map((u, i) => ({ t: u * req.burnTime, F: (avg * g[i]) / mean }));
  return { points, exponent: p, peakRange: { min: rMin * avg, max: rMax * avg }, peakClamped };
}

/** Evenly spaced in time, linearly interpolated from the dense curve. */
export function reduceUniform(dense: CurvePoint[], count: number): CurvePoint[] {
  const tEnd = dense[dense.length - 1].t;
  const out: CurvePoint[] = [];
  let j = 0;
  for (let k = 0; k < count; k++) {
    const t = (tEnd * k) / (count - 1);
    while (j < dense.length - 2 && dense[j + 1].t < t) j++;
    const a = dense[j];
    const b = dense[j + 1];
    const F = a.F + ((b.F - a.F) * (t - a.t)) / Math.max(b.t - a.t, 1e-12);
    out.push({ t, F });
  }
  return out;
}

export interface OutputOptions {
  /** Number of data points in the exported curve (excluding an optional t = 0 point). */
  count: number;
  spacing: 'adaptive' | 'uniform';
  includeZero: boolean;
}

/**
 * Produce the exported point list: reduced to `count` points, last point forced to zero
 * thrust, time strictly increasing, and thrust rescaled so the trapezoidal impulse (as
 * simulators compute it, from an implicit 0,0 start) equals the requested total impulse.
 */
export function exportPoints(dense: CurvePoint[], totalImpulse: number, opts: OutputOptions): CurvePoint[] {
  const count = Math.max(3, Math.round(opts.count)) + 1; // +1 for the t = 0 sample we may drop
  let pts = opts.spacing === 'adaptive' ? reduceAdaptive(dense, count) : reduceUniform(dense, count);
  pts = pts.map((p) => ({ t: p.t, F: Math.max(0, p.F) }));
  pts[pts.length - 1] = { ...pts[pts.length - 1], F: 0 };

  const startsAtZero = pts[0].t <= 1e-12;
  if (startsAtZero && !opts.includeZero && pts[0].F <= 1e-9) pts = pts.slice(1);

  const withOrigin = pts[0].t > 1e-12 ? [{ t: 0, F: 0 }, ...pts] : pts;
  const area = trapz(
    withOrigin.map((p) => p.t),
    withOrigin.map((p) => p.F),
  );
  const k = area > 0 ? totalImpulse / area : 1;
  return pts.map((p) => ({ t: p.t, F: p.F * k }));
}

export interface CurveStats {
  totalImpulse: number;
  burnTime: number;
  avgThrust: number;
  peakThrust: number;
  timeToPeak: number;
}

export function curveStats(points: CurvePoint[]): CurveStats {
  const withOrigin = points[0].t > 1e-12 ? [{ t: 0, F: 0 }, ...points] : points;
  const I = trapz(
    withOrigin.map((p) => p.t),
    withOrigin.map((p) => p.F),
  );
  const burnTime = points[points.length - 1].t;
  let peak = points[0];
  for (const p of points) if (p.F > peak.F) peak = p;
  return { totalImpulse: I, burnTime, avgThrust: I / burnTime, peakThrust: peak.F, timeToPeak: peak.t };
}

/** Cumulative impulse at each point (implicit 0,0 start), for mass-remaining readouts. */
export function cumulativeImpulse(points: CurvePoint[]): number[] {
  const out: number[] = [];
  let acc = 0;
  let prev = { t: 0, F: 0 };
  for (const p of points) {
    acc += 0.5 * (p.F + prev.F) * (p.t - prev.t);
    out.push(acc);
    prev = p;
  }
  return out;
}
