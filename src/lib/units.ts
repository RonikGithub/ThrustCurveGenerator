export type UnitSystem = 'SI' | 'imperial';
export type Quantity = 'force' | 'impulse' | 'mass' | 'massFlow' | 'length' | 'time' | 'isp' | 'ratio';

interface UnitDef {
  label: string;
  /** Multiply a display value by this to get SI. */
  toSI: number;
  /** Decimal places used when formatting for display. */
  decimals: number;
}

const LBF = 4.4482216152605;
const LB = 0.45359237;
const INCH = 25.4;

const UNITS: Record<Quantity, Record<UnitSystem, UnitDef>> = {
  force: { SI: { label: 'N', toSI: 1, decimals: 1 }, imperial: { label: 'lbf', toSI: LBF, decimals: 2 } },
  impulse: {
    SI: { label: 'N·s', toSI: 1, decimals: 1 },
    imperial: { label: 'lbf·s', toSI: LBF, decimals: 2 },
  },
  mass: { SI: { label: 'kg', toSI: 1, decimals: 3 }, imperial: { label: 'lb', toSI: LB, decimals: 3 } },
  massFlow: {
    SI: { label: 'kg/s', toSI: 1, decimals: 3 },
    imperial: { label: 'lb/s', toSI: LB, decimals: 3 },
  },
  ratio: { SI: { label: '', toSI: 1, decimals: 2 }, imperial: { label: '', toSI: 1, decimals: 2 } },
  length: { SI: { label: 'mm', toSI: 1, decimals: 1 }, imperial: { label: 'in', toSI: INCH, decimals: 2 } },
  time: { SI: { label: 's', toSI: 1, decimals: 3 }, imperial: { label: 's', toSI: 1, decimals: 3 } },
  isp: { SI: { label: 's', toSI: 1, decimals: 1 }, imperial: { label: 's', toSI: 1, decimals: 1 } },
};

export function unitLabel(q: Quantity, sys: UnitSystem): string {
  return UNITS[q][sys].label;
}

export function toDisplay(q: Quantity, sys: UnitSystem, si: number): number {
  return si / UNITS[q][sys].toSI;
}

export function fromDisplay(q: Quantity, sys: UnitSystem, value: number): number {
  return value * UNITS[q][sys].toSI;
}

/** Format an SI value for display in the chosen system, trimming needless zeros. */
export function formatQuantity(q: Quantity, sys: UnitSystem, si: number, decimals?: number): string {
  const v = toDisplay(q, sys, si);
  return formatNumber(v, decimals ?? UNITS[q][sys].decimals);
}

/**
 * Format with a fixed number of decimals, but keep at least 3 significant digits for small
 * values (e.g. 0.0042 kg) and strip trailing zeros.
 */
export function formatNumber(v: number, decimals: number): string {
  if (!Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  let d = decimals;
  if (abs > 0 && abs < 1) {
    const needed = Math.ceil(-Math.log10(abs)) + 2;
    d = Math.max(d, Math.min(needed, 8));
  }
  const s = v.toFixed(d);
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}

export const G0 = 9.80665;
