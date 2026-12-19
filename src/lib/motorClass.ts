export interface MotorClass {
  /** Class code: "1/4A", "1/2A", "A" ... "Z". */
  letter: string;
  lower: number;
  upper: number;
  /** Position inside the class, 0–100 %. */
  percent: number;
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Impulse class per NAR/TRA convention: A = 1.25–2.5 N·s, doubling per letter. */
export function motorClass(totalImpulse: number): MotorClass {
  const I = Math.max(totalImpulse, 1e-9);
  const pct = (lo: number, hi: number) => Math.min(100, Math.max(0, ((I - lo) / (hi - lo)) * 100));
  if (I <= 0.625) return { letter: '1/4A', lower: 0.3125, upper: 0.625, percent: pct(0.3125, 0.625) };
  if (I <= 1.25) return { letter: '1/2A', lower: 0.625, upper: 1.25, percent: pct(0.625, 1.25) };
  // Class n (A = 0) spans 1.25 * 2^n .. 2.5 * 2^n.
  let n = Math.ceil(Math.log2(I / 2.5) - 1e-12);
  n = Math.max(0, Math.min(LETTERS.length - 1, n));
  const upper = 2.5 * 2 ** n;
  const lower = upper / 2;
  return { letter: LETTERS[n], lower, upper, percent: pct(lower, upper) };
}

/** Standard designation: class letter + rounded average thrust, e.g. "H128". */
export function designation(totalImpulse: number, avgThrust: number): string {
  return `${motorClass(totalImpulse).letter}${Math.round(avgThrust)}`;
}
