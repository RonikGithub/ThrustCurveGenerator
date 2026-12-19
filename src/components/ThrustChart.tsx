import { useMemo, useRef, useState } from 'react';
import type { CurvePoint } from '../lib/curve';
import { cumulativeImpulse } from '../lib/curve';
import { formatNumber, toDisplay, unitLabel, type UnitSystem } from '../lib/units';
import { useElementSize } from './useElementWidth';

interface Props {
  points: CurvePoint[];
  dense: CurvePoint[];
  reference?: CurvePoint[];
  referenceLabel?: string;
  avgThrust: number;
  propMass: number;
  units: UnitSystem;
  showPoints: boolean;
  dimmed?: boolean;
}

export function niceStep(range: number, target: number): number {
  const raw = range / Math.max(target, 1);
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const norm = raw / mag;
  const step = norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10;
  return step * mag;
}

const PAD = { top: 18, right: 18, bottom: 44, left: 58 };

export function ThrustChart({ points, dense, reference, referenceLabel, avgThrust, propMass, units, showPoints, dimmed }: Props) {
  const [wrapRef, size] = useElementSize<HTMLDivElement>();
  const width = size.width;
  // Fill the space the layout gives us, within sensible limits.
  const height = Math.max(220, Math.min(size.height || 320, 900));
  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const conv = (F: number) => toDisplay('force', units, F);
  const fUnit = unitLabel('force', units);

  const geom = useMemo(() => {
    const tMax = Math.max(points[points.length - 1]?.t ?? 1, ...(reference?.map((p) => p.t) ?? [0]));
    const fMaxRaw = Math.max(...points.map((p) => conv(p.F)), ...(reference?.map((p) => conv(p.F)) ?? [0]), 1e-6);
    const yStep = niceStep(fMaxRaw * 1.08, height < 300 ? 4 : 6);
    const fMax = Math.ceil((fMaxRaw * 1.08) / yStep) * yStep;
    const xStep = niceStep(tMax, width < 560 ? 4 : 8);
    const plotW = Math.max(10, width - PAD.left - PAD.right);
    const plotH = height - PAD.top - PAD.bottom;
    const x = (t: number) => PAD.left + (t / tMax) * plotW;
    const y = (F: number) => PAD.top + plotH - (conv(F) / fMax) * plotH;
    return { tMax, fMax, yStep, xStep, plotW, plotH, x, y };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, reference, width, height, units]);

  const { x, y, tMax, fMax, xStep, yStep, plotW, plotH } = geom;
  const withOrigin = points[0] && points[0].t > 0 ? [{ t: 0, F: 0 }, ...points] : points;
  const path = withOrigin.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.F).toFixed(1)}`).join('');
  const area = `${path}L${x(tMax).toFixed(1)},${y(0)}L${x(0)},${y(0)}Z`;
  const step = Math.max(1, Math.floor(dense.length / 600));
  const densePath = dense
    .filter((_, i) => i % step === 0 || i === dense.length - 1)
    .map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.F).toFixed(1)}`)
    .join('');
  const refPath = reference?.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.F).toFixed(1)}`).join('');

  const xTicks: number[] = [];
  for (let t = 0; t <= tMax + 1e-9; t += xStep) xTicks.push(t);
  const yTicks: number[] = [];
  for (let f = 0; f <= fMax + 1e-9; f += yStep) yTicks.push(f);
  const minorY = yStep / 5;
  const minorX = xStep / 5;

  const cum = useMemo(() => cumulativeImpulse(withOrigin), [withOrigin]);
  const totalI = cum[cum.length - 1] || 1;
  let peakIdx = 0;
  withOrigin.forEach((p, i) => {
    if (p.F > withOrigin[peakIdx].F) peakIdx = i;
  });
  const peak = withOrigin[peakIdx];

  let readout: { t: number; F: number; I: number } | null = null;
  if (hover !== null && withOrigin.length > 1) {
    const t = Math.min(tMax, Math.max(0, hover));
    let i = 0;
    while (i < withOrigin.length - 2 && withOrigin[i + 1].t < t) i++;
    const a = withOrigin[i];
    const b = withOrigin[i + 1] ?? a;
    const k = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 0;
    const F = a.F + (b.F - a.F) * k;
    const I = cum[i] + 0.5 * (a.F + F) * (t - a.t);
    readout = { t, F, I };
  }

  const onMove = (e: React.PointerEvent) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const px = e.clientX - rect.left;
    if (px < PAD.left - 4 || px > PAD.left + plotW + 4) return setHover(null);
    setHover(((px - PAD.left) / plotW) * tMax);
  };

  const fmtT = (t: number) => formatNumber(t, tMax < 1 ? 3 : 2);
  const fmtF = (F: number) => formatNumber(conv(F), conv(peak?.F ?? 0) >= 100 ? 0 : 1);

  return (
    <div className={`chart${dimmed ? ' is-dimmed' : ''}`}>
      <ul className="legend" aria-hidden="true">
        <li>
          <i className="key key-trace" />
          Exported curve
        </li>
        <li>
          <i className="key key-avg" />
          Average thrust, {fmtF(avgThrust)} {fUnit}
        </li>
        {reference && (
          <li>
            <i className="key key-ref" />
            Original file{referenceLabel ? `, ${referenceLabel}` : ''}
          </li>
        )}
      </ul>
      <div className="chart-plot" ref={wrapRef}>
      {width > 0 && (
        <svg
          ref={svgRef}
          width={width}
          height={height}
          role="img"
          aria-label={`Thrust curve: peak ${fmtF(peak?.F ?? 0)} ${fUnit} at ${fmtT(peak?.t ?? 0)} s, burn time ${fmtT(tMax)} s`}
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
        >
          <defs>
            <clipPath id="plot-clip">
              <rect x={PAD.left} y={PAD.top - 2} width={plotW + 2} height={plotH + 4} />
            </clipPath>
          </defs>
          <rect className="plot-bg" x={PAD.left} y={PAD.top} width={plotW} height={plotH} />
          <g className="grid-minor">
            {Array.from({ length: Math.round(fMax / minorY) + 1 }, (_, i) => i * minorY).map((f) => (
              <line key={`my${f}`} x1={PAD.left} x2={PAD.left + plotW} y1={y(f / conv(1))} y2={y(f / conv(1))} />
            ))}
            {Array.from({ length: Math.floor(tMax / minorX) + 1 }, (_, i) => i * minorX).map((t) => (
              <line key={`mx${t}`} y1={PAD.top} y2={PAD.top + plotH} x1={x(t)} x2={x(t)} />
            ))}
          </g>
          <g className="grid-major">
            {yTicks.map((f) => (
              <line key={`y${f}`} x1={PAD.left} x2={PAD.left + plotW} y1={y(f / conv(1))} y2={y(f / conv(1))} />
            ))}
            {xTicks.map((t) => (
              <line key={`x${t}`} y1={PAD.top} y2={PAD.top + plotH} x1={x(t)} x2={x(t)} />
            ))}
          </g>
          <g className="axis">
            <line x1={PAD.left} x2={PAD.left + plotW} y1={PAD.top + plotH} y2={PAD.top + plotH} />
            <line x1={PAD.left} x2={PAD.left} y1={PAD.top} y2={PAD.top + plotH} />
            {yTicks.map((f) => (
              <text key={`yl${f}`} x={PAD.left - 8} y={y(f / conv(1)) + 4} textAnchor="end">
                {formatNumber(f, 2)}
              </text>
            ))}
            {xTicks.map((t) => (
              <text key={`xl${t}`} x={x(t)} y={PAD.top + plotH + 18} textAnchor="middle">
                {formatNumber(t, 3)}
              </text>
            ))}
            <text className="axis-title" x={PAD.left + plotW / 2} y={height - 6} textAnchor="middle">
              Time (s)
            </text>
            <text
              className="axis-title"
              transform={`translate(14 ${PAD.top + plotH / 2}) rotate(-90)`}
              textAnchor="middle"
            >
              Thrust ({fUnit})
            </text>
          </g>

          <g clipPath="url(#plot-clip)">
            <path className="trace-fill" d={area} />
            {refPath && <path className="trace-ref" d={refPath} />}
            <path className="trace-dense" d={densePath} />
            <line className="avg-line" x1={PAD.left} x2={PAD.left + plotW} y1={y(avgThrust)} y2={y(avgThrust)} />
            <path className="trace" d={path} />
            {showPoints &&
              points.map((p, i) => <circle key={i} className="trace-point" cx={x(p.t)} cy={y(p.F)} r={2.4} />)}
          </g>

          {peak && (
            <g className="peak-mark">
              <circle cx={x(peak.t)} cy={y(peak.F)} r={4.5} />
              <text
                x={Math.min(x(peak.t) + 8, PAD.left + plotW - 4)}
                y={y(peak.F) - 8}
                textAnchor={x(peak.t) + 120 > PAD.left + plotW ? 'end' : 'start'}
              >
                Peak {fmtF(peak.F)} {fUnit} at {fmtT(peak.t)} s
              </text>
            </g>
          )}

          {readout && (
            <g className="hover" pointerEvents="none">
              <line x1={x(readout.t)} x2={x(readout.t)} y1={PAD.top} y2={PAD.top + plotH} />
              <circle cx={x(readout.t)} cy={y(readout.F)} r={4} />
            </g>
          )}
        </svg>
      )}
      {readout && (
        <div
          className="chart-tip"
          style={{
            left: Math.min(x(readout.t) + 12, width - 190),
            top: PAD.top + 8,
          }}
        >
          <div>
            <span>Time</span>
            <b>{fmtT(readout.t)} s</b>
          </div>
          <div>
            <span>Thrust</span>
            <b>
              {fmtF(readout.F)} {fUnit}
            </b>
          </div>
          <div>
            <span>Impulse delivered</span>
            <b>{((readout.I / totalI) * 100).toFixed(0)}%</b>
          </div>
          <div>
            <span>Propellant left</span>
            <b>
              {formatNumber(toDisplay('mass', units, propMass * (1 - readout.I / totalI)), 3)} {unitLabel('mass', units)}
            </b>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
