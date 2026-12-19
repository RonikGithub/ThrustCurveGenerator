import { useRef, useState } from 'react';
import { pchip, type ShapePoint } from '../lib/shapes';
import { LIMITS } from '../lib/sanitize';
import { useElementWidth } from './useElementWidth';

interface Props {
  points: ShapePoint[];
  onChange: (points: ShapePoint[]) => void;
}

const PAD = { top: 14, right: 14, bottom: 30, left: 40 };
const MIN_GAP = 0.004;

/**
 * Point editor in normalized space: x is fraction of burn time, y is thrust relative to
 * the highest point. Endpoints stay pinned at zero thrust at 0 and 100 %.
 */
export function ShapeEditor({ points, onChange }: Props) {
  const [wrapRef, width] = useElementWidth<HTMLDivElement>();
  const height = 240;
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [selected, setSelected] = useState<number | null>(null);

  const pts = [...points].sort((a, b) => a.u - b.u);
  const vMax = 1.25;
  const plotW = Math.max(10, width - PAD.left - PAD.right);
  const plotH = height - PAD.top - PAD.bottom;
  const x = (u: number) => PAD.left + u * plotW;
  const y = (v: number) => PAD.top + plotH - (v / vMax) * plotH;

  const f = pchip(pts);
  const N = 160;
  const curve = Array.from({ length: N + 1 }, (_, i) => {
    const u = i / N;
    return `${i ? 'L' : 'M'}${x(u).toFixed(1)},${y(Math.max(0, f(u))).toFixed(1)}`;
  }).join('');

  const toLocal = (e: { clientX: number; clientY: number }) => {
    const r = svgRef.current!.getBoundingClientRect();
    return {
      u: Math.min(1, Math.max(0, (e.clientX - r.left - PAD.left) / plotW)),
      v: Math.max(0, ((PAD.top + plotH - (e.clientY - r.top)) / plotH) * vMax),
    };
  };

  const isEnd = (i: number) => i === 0 || i === pts.length - 1;

  const move = (i: number, u: number, v: number) => {
    const next = pts.map((p) => ({ ...p }));
    if (isEnd(i)) {
      next[i].v = 0;
    } else {
      next[i].u = Math.min(pts[i + 1].u - MIN_GAP, Math.max(pts[i - 1].u + MIN_GAP, u));
      next[i].v = Math.min(1.2, Math.max(0, v));
    }
    onChange(next.map((p) => ({ u: round(p.u), v: round(p.v) })));
  };

  const addAt = (u: number, v: number) => {
    if (u <= MIN_GAP || u >= 1 - MIN_GAP || pts.length >= LIMITS.customPoints) return;
    if (pts.some((p) => Math.abs(p.u - u) < MIN_GAP)) return;
    const next = [...pts, { u: round(u), v: round(v) }].sort((a, b) => a.u - b.u);
    onChange(next);
    setSelected(next.findIndex((p) => p.u === round(u)));
  };

  const remove = (i: number) => {
    if (isEnd(i) || pts.length <= 3) return;
    onChange(pts.filter((_, j) => j !== i));
    setSelected(null);
  };

  return (
    <div className="shape-detail">
      <p className="shape-desc">
        Drag points to shape the curve. Click empty space to add a point; double-click a point, or select it and
        press Delete, to remove it. Arrow keys nudge the selected point.
      </p>
      <div className="editor" ref={wrapRef}>
        {width > 0 && (
          <svg
            ref={svgRef}
            width={width}
            height={height}
            className={drag !== null ? 'dragging' : ''}
            onPointerMove={(e) => {
              if (drag === null) return;
              const { u, v } = toLocal(e);
              move(drag, u, v);
            }}
            onPointerUp={() => setDrag(null)}
            onPointerLeave={() => setDrag(null)}
            onPointerDown={(e) => {
              if (e.target !== e.currentTarget && !(e.target as Element).classList.contains('editor-bg')) return;
              const { u, v } = toLocal(e);
              addAt(u, v);
            }}
          >
            <rect className="editor-bg plot-bg" x={PAD.left} y={PAD.top} width={plotW} height={plotH} />
            <g className="grid-major">
              {[0, 0.25, 0.5, 0.75, 1].map((u) => (
                <line key={u} x1={x(u)} x2={x(u)} y1={PAD.top} y2={PAD.top + plotH} />
              ))}
              {[0, 0.5, 1].map((v) => (
                <line key={v} x1={PAD.left} x2={PAD.left + plotW} y1={y(v)} y2={y(v)} />
              ))}
            </g>
            <g className="axis">
              {[0, 0.25, 0.5, 0.75, 1].map((u) => (
                <text key={u} x={x(u)} y={height - 10} textAnchor="middle">
                  {u * 100}%
                </text>
              ))}
              {[0, 0.5, 1].map((v) => (
                <text key={v} x={PAD.left - 8} y={y(v) + 4} textAnchor="end">
                  {v.toFixed(1)}
                </text>
              ))}
            </g>
            <path className="trace" d={curve} pointerEvents="none" />
            {pts.map((p, i) => (
              <circle
                key={i}
                className={`handle${isEnd(i) ? ' pinned' : ''}${selected === i ? ' selected' : ''}`}
                cx={x(p.u)}
                cy={y(p.v)}
                r={isEnd(i) ? 5 : 7}
                tabIndex={0}
                role="slider"
                aria-label={`Point ${i + 1}: ${Math.round(p.u * 100)}% of burn, relative thrust ${p.v.toFixed(2)}`}
                aria-valuenow={p.v}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture?.(e.pointerId);
                  setSelected(i);
                  if (!isEnd(i)) setDrag(i);
                }}
                onDoubleClick={() => remove(i)}
                onFocus={() => setSelected(i)}
                onKeyDown={(e) => {
                  const du = e.shiftKey ? 0.05 : 0.01;
                  const dv = (e.shiftKey ? 0.1 : 0.02) * vMax;
                  if (e.key === 'ArrowLeft') move(i, p.u - du, p.v);
                  else if (e.key === 'ArrowRight') move(i, p.u + du, p.v);
                  else if (e.key === 'ArrowUp') move(i, p.u, p.v + dv);
                  else if (e.key === 'ArrowDown') move(i, p.u, p.v - dv);
                  else if (e.key === 'Delete' || e.key === 'Backspace') remove(i);
                  else return;
                  e.preventDefault();
                }}
              />
            ))}
          </svg>
        )}
      </div>
    </div>
  );
}

const round = (x: number) => Math.round(x * 1e4) / 1e4;
