import type { CurvePoint } from './curve';
import { LIMITS } from './sanitize';

export interface EngMotor {
  name: string;
  /** Case diameter in mm. */
  diameter: number;
  /** Case length in mm. */
  length: number;
  /** Dash-separated delays in seconds, or "P" for plugged. */
  delays: string;
  /** Propellant mass in kg. */
  propMass: number;
  /** Total (loaded) mass in kg. */
  totalMass: number;
  manufacturer: string;
  comments: string[];
  points: CurvePoint[];
}

/** .eng header fields are whitespace separated, so names cannot contain spaces. */
export function sanitizeToken(s: string, fallback: string): string {
  const t = s.trim().replace(/\s+/g, '-').replace(/;/g, '');
  return t.length ? t : fallback;
}

export function sanitizeDelays(s: string): string {
  const t = s.trim().toUpperCase().replace(/\s+/g, '');
  if (t === '' || t === 'P' || t === 'PLUGGED') return 'P';
  const parts = t.split(/[-,/]+/).filter(Boolean);
  const valid = parts.every((p) => /^\d+(\.\d+)?$/.test(p) || p === 'P');
  return valid && parts.length ? parts.join('-') : 'P';
}

/** Format without exponent notation, keeping `sig` significant digits. */
export function fmtSig(x: number, sig: number): string {
  if (x === 0) return '0';
  const mag = Math.floor(Math.log10(Math.abs(x)));
  const decimals = Math.max(0, sig - 1 - mag);
  return trimZeros(x.toFixed(Math.min(decimals, 10)));
}

function trimZeros(s: string): string {
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}

/** Enough decimals that consecutive times stay strictly increasing once printed. */
function timeDecimals(points: CurvePoint[]): number {
  let minGap = Infinity;
  let prev = 0;
  for (const p of points) {
    if (p.t - prev > 0) minGap = Math.min(minGap, p.t - prev);
    prev = p.t;
  }
  if (!Number.isFinite(minGap)) return 4;
  return Math.min(7, Math.max(3, Math.ceil(-Math.log10(minGap)) + 1));
}

export function writeEng(m: EngMotor): string {
  const lines: string[] = [];
  // Keep files ASCII: some simulators read .eng with a legacy code page.
  for (const c of m.comments) lines.push(`; ${c.replace(/[^\x20-\x7e]/g, '')}`.trimEnd());
  lines.push(
    [
      sanitizeToken(m.name, 'Motor'),
      fmtSig(m.diameter, 4),
      fmtSig(m.length, 5),
      sanitizeDelays(m.delays),
      fmtSig(m.propMass, 5),
      fmtSig(m.totalMass, 5),
      sanitizeToken(m.manufacturer, 'Custom'),
    ].join(' '),
  );
  const td = timeDecimals(m.points);
  const tw = Math.max(...m.points.map((p) => p.t.toFixed(td).length));
  for (const p of m.points) {
    const F = p.F < 1e-9 ? '0.000' : p.F.toFixed(p.F >= 1000 ? 2 : 3);
    lines.push(`   ${p.t.toFixed(td).padStart(tw)} ${F}`);
  }
  lines.push(';');
  return lines.join('\n') + '\n';
}

export interface ParseResult {
  motor: EngMotor;
  /** Number of motors found in the file; only the first is used. */
  motorCount: number;
}

export class EngParseError extends Error {}

export function parseEng(text: string): ParseResult {
  if (text.length > LIMITS.importBytes) throw new EngParseError('The file is too large to be a thrust curve.');
  const raw = text.replace(/\r\n?/g, '\n').split('\n');
  const comments: string[] = [];
  let header: string[] | null = null;
  const points: CurvePoint[] = [];
  let motorCount = 0;
  let done = false;

  for (const line of raw) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith(';')) {
      if (header && points.length) done = true; // end-of-motor marker
      if (!header && comments.length < 50) comments.push(trimmed.replace(/^;\s?/, '').slice(0, 200));
      continue;
    }
    const code = trimmed.split(';')[0].trim();
    const tokens = code.split(/\s+/);
    const isData = tokens.length === 2 && tokens.every((t) => Number.isFinite(Number(t)));
    if (!isData) {
      if (tokens.length >= 7) {
        motorCount++;
        if (!header) header = tokens;
        else done = true;
      }
      continue;
    }
    if (header && !done) {
      if (points.length >= LIMITS.importPoints) {
        throw new EngParseError(`The curve has more than ${LIMITS.importPoints} points.`);
      }
      points.push({ t: Number(tokens[0]), F: Number(tokens[1]) });
    }
  }

  if (!header) throw new EngParseError('No motor header line found. Expected: NAME DIA LEN DELAYS PROPMASS TOTALMASS MFR');
  if (points.length < 2) throw new EngParseError('The file has fewer than two thrust data points.');

  const [name, dia, len, delays, prop, total, ...mfr] = header.map((h) => h.slice(0, LIMITS.textShort));
  const clean = points
    .filter((p) => p.t >= 0 && p.F >= 0)
    .filter((p, i, arr) => i === 0 || p.t > arr[i - 1].t);
  if (clean.length < 2) throw new EngParseError('Thrust data must have increasing, non-negative times.');

  return {
    motor: {
      name,
      diameter: Number(dia) || 0,
      length: Number(len) || 0,
      delays,
      propMass: Number(prop) || 0,
      totalMass: Number(total) || 0,
      manufacturer: mfr.join(' '),
      comments,
      points: clean,
    },
    motorCount,
  };
}

/** Plain two-column CSV (time in s, thrust in N), no header: RocketPy reads it directly. */
export function writeCsv(points: CurvePoint[]): string {
  const td = timeDecimals(points);
  return points.map((p) => `${p.t.toFixed(td)},${p.F.toFixed(3)}`).join('\n') + '\n';
}

export interface RocketPyInfo {
  fileName: string;
  burnTime: number;
  diameterMm: number;
  lengthMm: number;
  propMass: number;
  dryMass: number;
  /** Oxidizer/fuel split, noted in a comment for hybrids and liquids. */
  oxFuel?: { of: number; oxidizer: number; fuel: number; oxidizerFlow: number; fuelFlow: number } | null;
}

export function writeRocketPy(r: RocketPyInfo): string {
  const radius = r.diameterMm / 2000;
  const f = (x: number) => fmtSig(x, 5);
  const o = r.oxFuel;
  const split = o
    ? `# O/F ${f(o.of)}: oxidizer ${f(o.oxidizer)} kg, fuel ${f(o.fuel)} kg
# Average flow: oxidizer ${f(o.oxidizerFlow)} kg/s, fuel ${f(o.fuelFlow)} kg/s
# GenericMotor treats the propellant as one mass. For separate tanks, build a
# LiquidMotor or HybridMotor with these masses and flow rates.

`
    : '';
  return `from rocketpy import GenericMotor

${split}# Geometry below is estimated from the case size. Replace it with real values
# when you have them, and check the argument names against your RocketPy version.
motor = GenericMotor(
    thrust_source="${r.fileName}",
    burn_time=${f(r.burnTime)},  # s
    chamber_radius=${f(radius)},  # m, assumed equal to case radius
    chamber_height=${f(r.lengthMm / 1000)},  # m, assumed equal to case length
    chamber_position=${f(r.lengthMm / 2000)},  # m, from nozzle exit
    propellant_initial_mass=${f(r.propMass)},  # kg
    nozzle_radius=${f(radius * 0.75)},  # m, assumed 75% of case radius
    dry_mass=${f(r.dryMass)},  # kg
    dry_inertia=(0, 0, 0),
    center_of_dry_mass_position=${f(r.lengthMm / 2000)},  # m
    nozzle_position=0,
    coordinate_system_orientation="nozzle_to_combustion_chamber",
)

motor.info()
`;
}
