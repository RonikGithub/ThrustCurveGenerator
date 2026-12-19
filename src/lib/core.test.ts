import { describe, expect, it } from 'vitest';
import { buildDenseCurve, curveStats, exportPoints, trapz } from './curve';
import { parseEng, writeEng, sanitizeDelays, fmtSig } from './eng';
import { designation, motorClass } from './motorClass';
import { PRESETS, toCustomPoints, type ShapeSource } from './shapes';
import { resolve } from './solver';
import { computeModel } from './model';
import { decodeShare, defaultState, encodeShare } from './state';
import { G0 } from './units';

const preset = (id: string): ShapeSource => {
  const p = PRESETS.find((x) => x.id === id)!;
  return { kind: 'preset', presetId: id, params: { ...p.params } };
};

describe('motorClass', () => {
  it('assigns letters by doubling impulse ranges', () => {
    expect(motorClass(2.5).letter).toBe('A');
    expect(motorClass(2.51).letter).toBe('B');
    expect(motorClass(10).letter).toBe('C');
    expect(motorClass(200).letter).toBe('H');
    expect(motorClass(320).letter).toBe('H');
    expect(motorClass(321).letter).toBe('I');
    expect(motorClass(1000).letter).toBe('J');
    expect(motorClass(0.5).letter).toBe('1/4A');
    expect(motorClass(1).letter).toBe('1/2A');
  });
  it('builds designations', () => {
    expect(designation(1000, 400.4)).toBe('J400');
  });
});

describe('solver', () => {
  const base = {
    totalImpulse: 1000,
    burnTime: 2.5,
    avgThrust: 999,
    impulseCalc: 'avgThrust' as const,
    isp: 200,
    propMass: 99,
    propellantCalc: 'propMass' as const,
    dryMass: 0.5,
    wetMass: 99,
    massCalc: 'wetMass' as const,
  };
  it('derives the calculated field of each group', () => {
    const { values, issues } = resolve(base);
    expect(values.avgThrust).toBeCloseTo(400);
    expect(values.propMass).toBeCloseTo(1000 / (200 * G0));
    expect(values.wetMass).toBeCloseTo(0.5 + 1000 / (200 * G0));
    expect(issues.filter((i) => i.level === 'error')).toHaveLength(0);
  });
  it('derives Isp from impulse and propellant mass', () => {
    const { values } = resolve({ ...base, propellantCalc: 'isp', propMass: 0.5 });
    expect(values.isp).toBeCloseTo(1000 / (0.5 * G0));
  });
  it('flags negative dry mass', () => {
    const { issues } = resolve({ ...base, massCalc: 'dryMass', wetMass: 0.1 });
    expect(issues.some((i) => i.field === 'dryMass' && i.level === 'error')).toBe(true);
  });
});

describe('curve generation', () => {
  for (const p of PRESETS) {
    it(`${p.name}: dense curve integrates to the target impulse`, () => {
      const c = buildDenseCurve(preset(p.id), { burnTime: 2, totalImpulse: 800, peakTarget: null });
      const I = trapz(
        c.points.map((x) => x.t),
        c.points.map((x) => x.F),
      );
      expect(I).toBeCloseTo(800, 3);
      expect(c.points[0].F).toBeCloseTo(0, 6);
      expect(c.points[c.points.length - 1].F).toBeCloseTo(0, 6);
      expect(c.points.every((x) => x.F >= 0)).toBe(true);
    });
  }

  it('hits a peak thrust target', () => {
    const c = buildDenseCurve(preset('spike'), { burnTime: 2, totalImpulse: 800, peakTarget: 900 });
    const peak = Math.max(...c.points.map((x) => x.F));
    expect(peak).toBeCloseTo(900, 0);
    expect(c.peakClamped).toBeNull();
  });

  it('reports an unreachable low peak', () => {
    const c = buildDenseCurve(preset('neutral'), { burnTime: 2, totalImpulse: 800, peakTarget: 401 });
    expect(c.peakClamped).toBe('low');
  });

  it('exports exactly the requested impulse with a zero last point', () => {
    const dense = buildDenseCurve(preset('boost-sustain'), { burnTime: 3, totalImpulse: 1500, peakTarget: null });
    for (const spacing of ['adaptive', 'uniform'] as const) {
      const pts = exportPoints(dense.points, 1500, { count: 30, spacing, includeZero: false });
      expect(pts).toHaveLength(30);
      expect(pts[0].t).toBeGreaterThan(0);
      expect(pts[pts.length - 1].F).toBe(0);
      for (let i = 1; i < pts.length; i++) expect(pts[i].t).toBeGreaterThan(pts[i - 1].t);
      expect(curveStats(pts).totalImpulse).toBeCloseTo(1500, 6);
      expect(curveStats(pts).burnTime).toBeCloseTo(3, 6);
    }
  });

  it('can include the t = 0 point', () => {
    const dense = buildDenseCurve(preset('neutral'), { burnTime: 1, totalImpulse: 100, peakTarget: null });
    const pts = exportPoints(dense.points, 100, { count: 20, spacing: 'adaptive', includeZero: true });
    expect(pts[0]).toEqual({ t: 0, F: 0 });
  });

  it('supports custom point shapes', () => {
    const shape: ShapeSource = { kind: 'custom', points: toCustomPoints(preset('spike')) };
    const c = buildDenseCurve(shape, { burnTime: 1.5, totalImpulse: 300, peakTarget: null });
    const I = trapz(
      c.points.map((x) => x.t),
      c.points.map((x) => x.F),
    );
    expect(I).toBeCloseTo(300, 3);
  });
});

describe('.eng format', () => {
  it('round-trips through the writer and parser', () => {
    const points = [
      { t: 0.02, F: 120.5 },
      { t: 0.5, F: 100 },
      { t: 1.0, F: 0 },
    ];
    const text = writeEng({
      name: 'H 128',
      diameter: 29,
      length: 194,
      delays: '6-10-14',
      propMass: 0.0939,
      totalMass: 0.206,
      manufacturer: 'My Team',
      comments: ['hello'],
      points,
    });
    expect(text).toContain('H-128 29 194 6-10-14 0.0939 0.206 My-Team');
    const { motor } = parseEng(text);
    expect(motor.name).toBe('H-128');
    expect(motor.diameter).toBe(29);
    expect(motor.propMass).toBeCloseTo(0.0939);
    expect(motor.points).toEqual(points);
    expect(motor.comments).toContain('hello');
  });

  it('parses a typical third-party file with tabs and CRLF', () => {
    const text = '; Example motor\r\nG80T 29 124 4-7-10 0.0625 0.1253 Example\r\n\t0.006\t44.4\r\n\t0.5\t90.1\r\n\t1.3\t0\r\n;\r\n';
    const { motor, motorCount } = parseEng(text);
    expect(motorCount).toBe(1);
    expect(motor.name).toBe('G80T');
    expect(motor.points).toHaveLength(3);
  });

  it('rejects files with no header', () => {
    expect(() => parseEng('0.1 10\n0.2 0\n')).toThrow();
  });

  it('sanitizes delays', () => {
    expect(sanitizeDelays('6, 10, 14')).toBe('6-10-14');
    expect(sanitizeDelays('')).toBe('P');
    expect(sanitizeDelays('plugged')).toBe('P');
    expect(sanitizeDelays('abc')).toBe('P');
  });

  it('never uses exponent notation', () => {
    expect(fmtSig(0.000123456, 4)).toBe('0.0001235');
    expect(fmtSig(12345.678, 5)).toBe('12346');
  });
});

describe('model', () => {
  it('produces a consistent .eng from the default state', () => {
    const m = computeModel(defaultState());
    expect(m.valid).toBe(true);
    expect(m.designation).toBe('J400');
    const parsed = parseEng(m.eng).motor;
    expect(parsed.name).toBe('J400');
    expect(parsed.points).toHaveLength(40);
    expect(curveStats(parsed.points).totalImpulse).toBeCloseTo(1000, 0);
    expect(parsed.totalMass).toBeCloseTo(m.values.wetMass, 3);
  });

  it('splits liquid propellant by O/F and notes it in the exports', () => {
    const s = { ...defaultState(), propellantId: 'n2o-ethanol', ofRatio: 4, propellantCalc: 'isp' as const, propMass: 1 };
    const m = computeModel(s);
    expect(m.oxFuel).not.toBeNull();
    expect(m.oxFuel!.oxidizer).toBeCloseTo(0.8, 10);
    expect(m.oxFuel!.fuel).toBeCloseTo(0.2, 10);
    expect(m.oxFuel!.oxidizer + m.oxFuel!.fuel).toBeCloseTo(m.values.propMass, 10);
    expect(m.oxFuel!.oxidizerFlow).toBeCloseTo(0.8 / m.stats.burnTime, 6);
    expect(m.eng).toContain('; O/F 4.00: oxidizer 0.8000 kg, fuel 0.2000 kg');
    expect(m.rocketpy).toContain('# O/F 4: oxidizer 0.8 kg, fuel 0.2 kg');
    // The split is comment-only: the .eng header still carries the total propellant mass.
    expect(parseEng(m.eng).motor.propMass).toBeCloseTo(1, 4);
  });

  it('has no O/F split for solids', () => {
    const m = computeModel(defaultState());
    expect(m.oxFuel).toBeNull();
    expect(m.eng).not.toContain('O/F');
    expect(m.rocketpy).not.toContain('O/F');
  });

  it('share links round-trip', () => {
    const s = defaultState();
    s.motor.name = 'Prototype ü';
    expect(decodeShare(encodeShare(s))).toEqual(s);
  });
});

describe('adaptive reduction on piecewise-linear input', () => {
  it('spreads extra points instead of clustering them', async () => {
    const { reduceAdaptive } = await import('./reduce');
    const dense = Array.from({ length: 1001 }, (_, i) => ({ t: i / 1000, F: i < 500 ? i : 1000 - i }));
    const pts = reduceAdaptive(dense, 11);
    expect(pts).toHaveLength(11);
    const gaps = pts.slice(1).map((p, i) => p.t - pts[i].t);
    expect(Math.max(...gaps)).toBeLessThan(0.2);
  });
});

describe('untrusted input', () => {
  it('rejects things that are not a saved state', async () => {
    const { sanitizeState } = await import('./sanitize');
    expect(sanitizeState(null, defaultState())).toBeNull();
    expect(sanitizeState('hello', defaultState())).toBeNull();
    expect(sanitizeState({ version: 2 }, defaultState())).toBeNull();
  });

  it('clamps hostile values from a crafted share link', async () => {
    const { sanitizeState } = await import('./sanitize');
    const hostile = {
      ...defaultState(),
      burnTime: 'NaN',
      totalImpulse: -5,
      units: '<script>',
      motor: { name: 'x'.repeat(10_000), manufacturer: 42, diameter: Infinity },
      output: { count: 1e9, spacing: 'weird', includeZero: 'yes' },
      ofRatio: 1e12,
      shape: { kind: 'custom', points: Array.from({ length: 100_000 }, (_, i) => ({ u: i / 1e5, v: 1 })) },
      __proto__: { polluted: true },
      extra: 'dropped',
    };
    const s = sanitizeState(JSON.parse(JSON.stringify(hostile)), defaultState())!;
    expect(s.burnTime).toBe(defaultState().burnTime);
    expect(s.totalImpulse).toBe(0);
    expect(s.units).toBe('SI');
    expect(s.motor.name.length).toBeLessThanOrEqual(40);
    expect(s.motor.manufacturer).toBe('Custom');
    expect(s.motor.diameter).toBe(defaultState().motor.diameter);
    expect(s.output.count).toBe(200);
    expect(s.ofRatio).toBe(100);
    expect(s.output.spacing).toBe('adaptive');
    expect(s.output.includeZero).toBe(false);
    expect(s.shape.kind).toBe('preset');
    expect('extra' in s).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    // The sanitized state must still produce a usable model.
    expect(() => computeModel(s)).not.toThrow();
  });

  it('refuses oversized imports', () => {
    const lines = ['BIG 29 100 P 0.1 0.2 X', ...Array.from({ length: 6000 }, (_, i) => `${(i + 1) / 1000} 10`)];
    expect(() => parseEng(lines.join('\n'))).toThrow(/more than/);
    expect(() => parseEng('x'.repeat(1_000_001))).toThrow(/too large/);
  });
});
