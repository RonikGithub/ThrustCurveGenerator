export type PropellantKind = 'solid' | 'hybrid' | 'liquid' | 'other';

export interface Propellant {
  id: string;
  name: string;
  kind: PropellantKind;
  /** Typical delivered sea-level Isp for amateur-scale motors, in seconds. */
  isp: number;
  /** Typical oxidizer-to-fuel mass ratio (hybrids and liquids only). */
  of?: number;
}

/**
 * Typical delivered values for student / amateur hardware at sea level. Real motors vary
 * a lot with chamber pressure, nozzle expansion and efficiency; these are starting points.
 */
export const PROPELLANTS: Propellant[] = [
  { id: 'apcp', name: 'APCP (ammonium perchlorate composite)', kind: 'solid', isp: 195 },
  { id: 'knsb', name: 'KNSB (potassium nitrate / sorbitol)', kind: 'solid', isp: 125 },
  { id: 'kndx', name: 'KNDX (potassium nitrate / dextrose)', kind: 'solid', isp: 120 },
  { id: 'bp', name: 'Black powder', kind: 'solid', isp: 80 },
  { id: 'n2o-paraffin', name: 'N2O / paraffin', kind: 'hybrid', isp: 185, of: 7 },
  { id: 'n2o-htpb', name: 'N2O / HTPB', kind: 'hybrid', isp: 180, of: 7 },
  { id: 'n2o-ethanol', name: 'N2O / ethanol', kind: 'liquid', isp: 205, of: 4 },
  { id: 'n2o-ipa', name: 'N2O / isopropanol', kind: 'liquid', isp: 200, of: 4 },
  { id: 'lox-ethanol', name: 'LOX / ethanol', kind: 'liquid', isp: 230, of: 1.4 },
  { id: 'lox-ipa', name: 'LOX / isopropanol', kind: 'liquid', isp: 235, of: 1.5 },
  { id: 'lox-kerosene', name: 'LOX / kerosene (RP-1)', kind: 'liquid', isp: 250, of: 2.3 },
  { id: 'lox-methane', name: 'LOX / methane', kind: 'liquid', isp: 255, of: 3.2 },
  { id: 'custom', name: 'Other / custom', kind: 'other', isp: 200 },
];

/** Whether a propellant has a separate oxidizer and fuel (so an O/F ratio applies). */
export function hasOxidizer(p: Propellant): boolean {
  return p.kind === 'hybrid' || p.kind === 'liquid' || p.kind === 'other';
}

export interface PropellantSplit {
  oxidizer: number;
  fuel: number;
}

/** Split a propellant mass into oxidizer and fuel by mass ratio O/F. */
export function splitPropellant(mass: number, of: number): PropellantSplit {
  const fuel = mass / (1 + of);
  return { oxidizer: mass - fuel, fuel };
}

export function getPropellant(id: string): Propellant {
  return PROPELLANTS.find((p) => p.id === id) ?? PROPELLANTS[PROPELLANTS.length - 1];
}

export const KIND_LABEL: Record<PropellantKind, string> = {
  solid: 'Solid',
  hybrid: 'Hybrid',
  liquid: 'Liquid',
  other: 'Other',
};
