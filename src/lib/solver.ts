import { G0 } from './units';

export type ImpulseField = 'totalImpulse' | 'burnTime' | 'avgThrust';
export type PropellantField = 'isp' | 'propMass';
export type MassField = 'dryMass' | 'wetMass';

export interface SolverInputs {
  totalImpulse: number;
  burnTime: number;
  avgThrust: number;
  impulseCalc: ImpulseField;
  isp: number;
  propMass: number;
  propellantCalc: PropellantField;
  dryMass: number;
  wetMass: number;
  massCalc: MassField;
}

export interface Resolved {
  totalImpulse: number;
  burnTime: number;
  avgThrust: number;
  isp: number;
  propMass: number;
  dryMass: number;
  wetMass: number;
}

export interface Issue {
  level: 'error' | 'warning';
  field?: keyof Resolved;
  message: string;
}

const ok = (x: number) => Number.isFinite(x) && x > 0;

/**
 * Resolve the calculated field in each group. Groups chain: impulse feeds propellant,
 * propellant mass feeds mass. Inputs for calculated fields are ignored.
 */
export function resolve(inp: SolverInputs): { values: Resolved; issues: Issue[] } {
  const issues: Issue[] = [];
  let { totalImpulse, burnTime, avgThrust, isp, propMass, dryMass, wetMass } = inp;

  switch (inp.impulseCalc) {
    case 'totalImpulse':
      totalImpulse = avgThrust * burnTime;
      break;
    case 'burnTime':
      burnTime = totalImpulse / avgThrust;
      break;
    case 'avgThrust':
      avgThrust = totalImpulse / burnTime;
      break;
  }

  if (inp.propellantCalc === 'isp') isp = totalImpulse / (propMass * G0);
  else propMass = totalImpulse / (isp * G0);

  if (inp.massCalc === 'wetMass') wetMass = dryMass + propMass;
  else dryMass = wetMass - propMass;

  const values = { totalImpulse, burnTime, avgThrust, isp, propMass, dryMass, wetMass };

  for (const [field, label] of [
    ['totalImpulse', 'Total impulse'],
    ['burnTime', 'Burn time'],
    ['avgThrust', 'Average thrust'],
    ['isp', 'Isp'],
    ['propMass', 'Propellant mass'],
    ['wetMass', 'Total mass'],
  ] as const) {
    if (!ok(values[field])) issues.push({ level: 'error', field, message: `${label} must be greater than zero.` });
  }
  if (!(dryMass >= 0) || !Number.isFinite(dryMass)) {
    issues.push({
      level: 'error',
      field: 'dryMass',
      message: 'Total mass is less than the propellant mass, so the dry mass would be negative.',
    });
  }

  if (ok(isp)) {
    if (isp > 460) {
      issues.push({ level: 'warning', field: 'isp', message: `Isp of ${isp.toFixed(0)} s is beyond chemical rockets at sea level.` });
    } else if (isp < 50) {
      issues.push({ level: 'warning', field: 'isp', message: `Isp of ${isp.toFixed(0)} s is unusually low.` });
    }
  }
  if (ok(propMass) && ok(wetMass) && dryMass >= 0) {
    const frac = propMass / wetMass;
    if (frac > 0.9) {
      issues.push({
        level: 'warning',
        field: 'wetMass',
        message: `Propellant is ${(frac * 100).toFixed(0)}% of total mass, which is very optimistic for real hardware.`,
      });
    }
  }
  return { values, issues };
}
