export interface CurvePoint {
  t: number;
  F: number;
}

/**
 * Pick `count` points from a dense curve that best preserve its shape, by repeatedly adding
 * the sample with the largest vertical error against the current polyline. Start, end and
 * peak are always kept.
 */
export function reduceAdaptive(dense: CurvePoint[], count: number): CurvePoint[] {
  const n = dense.length;
  if (count >= n) return dense.slice();
  let peak = 0;
  for (let i = 1; i < n; i++) if (dense[i].F > dense[peak].F) peak = i;
  const keep = new Set<number>([0, n - 1, peak]);

  type Seg = { a: number; b: number; best: number; err: number };
  const evalSeg = (a: number, b: number): Seg => {
    let best = -1;
    let err = -1;
    const pa = dense[a];
    const pb = dense[b];
    const span = pb.t - pa.t || 1e-12;
    for (let i = a + 1; i < b; i++) {
      const lin = pa.F + ((pb.F - pa.F) * (dense[i].t - pa.t)) / span;
      const e = Math.abs(dense[i].F - lin);
      if (e > err) {
        err = e;
        best = i;
      }
    }
    return { a, b, best, err };
  };

  const sorted = [...keep].sort((x, y) => x - y);
  const segs: Seg[] = [];
  for (let i = 1; i < sorted.length; i++) segs.push(evalSeg(sorted[i - 1], sorted[i]));

  const peakF = Math.max(dense[peak].F, 1e-12);
  while (keep.size < count) {
    let bi = -1;
    for (let i = 0; i < segs.length; i++) if (segs[i].best >= 0 && (bi < 0 || segs[i].err > segs[bi].err)) bi = i;
    if (bi < 0) break;
    let s = segs[bi];
    let pick = s.best;
    if (s.err < peakF * 1e-6) {
      // The polyline is already exact (piecewise-linear input): spread the remaining
      // points by splitting the longest segment instead of piling them up.
      bi = -1;
      for (let i = 0; i < segs.length; i++) {
        if (segs[i].b - segs[i].a < 2) continue;
        if (bi < 0 || dense[segs[i].b].t - dense[segs[i].a].t > dense[segs[bi].b].t - dense[segs[bi].a].t) bi = i;
      }
      if (bi < 0) break;
      s = segs[bi];
      const mid = 0.5 * (dense[s.a].t + dense[s.b].t);
      pick = s.a + 1;
      for (let i = s.a + 1; i < s.b; i++) if (Math.abs(dense[i].t - mid) < Math.abs(dense[pick].t - mid)) pick = i;
    }
    keep.add(pick);
    segs.splice(bi, 1, evalSeg(s.a, pick), evalSeg(pick, s.b));
  }
  return [...keep].sort((x, y) => x - y).map((i) => dense[i]);
}

