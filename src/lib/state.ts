import type { UnitSystem } from './units';
import type { ImpulseField, MassField, PropellantField } from './solver';
import { getPreset, type ShapeSource } from './shapes';
import type { OutputOptions } from './curve';
import { LIMITS, sanitizeState } from './sanitize';

export interface AppState {
  version: 1;
  units: UnitSystem;
  motor: {
    /** Empty string means "use the automatic designation". */
    name: string;
    manufacturer: string;
    diameter: number;
    length: number;
    delays: string;
  };
  totalImpulse: number;
  burnTime: number;
  avgThrust: number;
  impulseCalc: ImpulseField;
  peakMode: 'shape' | 'target';
  peakTarget: number;
  propellantId: string;
  isp: number;
  /** Oxidizer-to-fuel mass ratio; only used for hybrids and liquids. */
  ofRatio: number;
  propMass: number;
  propellantCalc: PropellantField;
  dryMass: number;
  wetMass: number;
  massCalc: MassField;
  shape: ShapeSource;
  output: OutputOptions;
  notes: string;
}

export function defaultState(): AppState {
  return {
    version: 1,
    units: 'SI',
    motor: { name: '', manufacturer: 'Custom', diameter: 54, length: 400, delays: 'P' },
    totalImpulse: 1000,
    burnTime: 2.5,
    avgThrust: 400,
    impulseCalc: 'avgThrust',
    peakMode: 'shape',
    peakTarget: 550,
    propellantId: 'apcp',
    isp: 195,
    ofRatio: 4,
    propMass: 0.523,
    propellantCalc: 'propMass',
    dryMass: 0.55,
    wetMass: 1.073,
    massCalc: 'wetMass',
    shape: { kind: 'preset', presetId: 'neutral', params: { ...getPreset('neutral').params } },
    output: { count: 40, spacing: 'adaptive', includeZero: false },
    notes: '',
  };
}

const STORAGE_KEY = 'thrust-curve-generator:v1';

/** Validate untrusted data (links, storage) into a safe state, or null. */
function fromUntrusted(x: unknown): AppState | null {
  return sanitizeState(x, defaultState());
}

function b64encode(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64decode(s: string): string {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

export function encodeShare(state: AppState): string {
  return b64encode(JSON.stringify(state));
}

export function decodeShare(s: string): AppState | null {
  if (s.length > LIMITS.shareChars) return null;
  try {
    return fromUntrusted(JSON.parse(b64decode(s)));
  } catch {
    return null;
  }
}

export function loadInitialState(): AppState {
  if (typeof window === 'undefined') return defaultState();
  const hash = new URLSearchParams(window.location.hash.slice(1)).get('s');
  if (hash) {
    const shared = decodeShare(hash);
    if (shared) return shared;
  }
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const restored = fromUntrusted(JSON.parse(saved));
      if (restored) return restored;
    }
  } catch {
    // Ignore unreadable storage and fall back to defaults.
  }
  return defaultState();
}

export function saveState(state: AppState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage can be full or disabled; persistence is best-effort.
  }
}

export function shareUrl(state: AppState): string {
  const url = new URL(window.location.href);
  url.hash = `s=${encodeShare(state)}`;
  return url.toString();
}
