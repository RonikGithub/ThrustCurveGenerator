import { useEffect, useMemo, useRef, useState } from 'react';
import {
  PRESETS,
  getPreset,
  sampleShape,
  toCustomPoints,
  type ShapeParams,
  type ShapeSource,
} from '../lib/shapes';
import { Slider } from './controls';
import { ShapeEditor } from './ShapeEditor';

function sparkPath(src: ShapeSource, w: number, h: number): string {
  const s = sampleShape(src, 90);
  const f = s.u.map((_, i) => s.e[i] * s.b[i]);
  const max = Math.max(...f, 1e-9);
  return f
    .map((v, i) => `${i ? 'L' : 'M'}${(s.u[i] * w).toFixed(1)},${(h - 2 - (v / max) * (h - 6)).toFixed(1)}`)
    .join('');
}

function Spark({ src, width = 84, height = 34 }: { src: ShapeSource; width?: number; height?: number }) {
  const d = useMemo(() => sparkPath(src, width, height), [src, width, height]);
  return (
    <svg className="spark" viewBox={`0 0 ${width} ${height}`} width={width} height={height} preserveAspectRatio="none" aria-hidden="true">
      <path d={`${d}L${width},${height - 2}L0,${height - 2}Z`} className="spark-fill" />
      <path d={d} className="spark-line" />
    </svg>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const signed = (v: number) => (v > 0 ? `+${v.toFixed(2)}` : v.toFixed(2));

interface Props {
  shape: ShapeSource;
  onChange: (s: ShapeSource) => void;
}

function isModified(shape: ShapeSource): boolean {
  return shape.kind === 'preset' && JSON.stringify(shape.params) !== JSON.stringify(getPreset(shape.presetId).params);
}

export function shapeName(shape: ShapeSource): string {
  if (shape.kind === 'preset') return getPreset(shape.presetId).name + (isModified(shape) ? ' (edited)' : '');
  if (shape.kind === 'custom') return 'Custom';
  return `From ${shape.label}`;
}

const asCustom = (shape: ShapeSource): ShapeSource =>
  shape.kind === 'custom' ? shape : { kind: 'custom', points: toCustomPoints(shape) };

/** Grid of shape choices. */
function ShapeTiles({ shape, onChange, onPicked }: Props & { onPicked?: () => void }) {
  const presetSources = useMemo(
    () => PRESETS.map((p) => ({ preset: p, src: { kind: 'preset', presetId: p.id, params: p.params } as ShapeSource })),
    [],
  );
  const activeId = shape.kind === 'preset' ? shape.presetId : shape.kind;
  const modified = isModified(shape);
  const customSrc = useMemo(() => asCustom(shape), [shape]);
  const pick = (s: ShapeSource) => {
    onChange(s);
    onPicked?.();
  };

  return (
    <div className="shape-grid" role="radiogroup" aria-label="Curve shape">
      {presetSources.map(({ preset, src }) => (
        <button
          key={preset.id}
          type="button"
          role="radio"
          aria-checked={activeId === preset.id}
          className={`shape-tile${activeId === preset.id ? ' active' : ''}`}
          title={preset.description}
          onClick={() =>
            activeId === preset.id
              ? onPicked?.()
              : pick({ kind: 'preset', presetId: preset.id, params: { ...preset.params } })
          }
        >
          <Spark src={activeId === preset.id && shape.kind === 'preset' ? shape : src} />
          <span>
            {preset.name}
            {activeId === preset.id && modified && <em className="tile-mod"> (edited)</em>}
          </span>
        </button>
      ))}
      <button
        type="button"
        role="radio"
        aria-checked={activeId === 'custom'}
        className={`shape-tile${activeId === 'custom' ? ' active' : ''}`}
        title="Draw your own shape by dragging points"
        onClick={() => (shape.kind === 'custom' ? onPicked?.() : pick(customSrc))}
      >
        <Spark src={customSrc} />
        <span>Custom</span>
      </button>
      {shape.kind === 'imported' && (
        <button type="button" role="radio" aria-checked className="shape-tile active" title={shape.label} onClick={() => onPicked?.()}>
          <Spark src={shape} />
          <span className="tile-import">From {shape.label}</span>
        </button>
      )}
    </div>
  );
}

/** Compact dropdown for choosing a shape without opening the full settings. */
export function ShapeMenu({ shape, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="shape-menu" ref={ref}>
      <button
        type="button"
        className="shape-menu-btn"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Spark src={shape} width={44} height={22} />
        <span className="shape-menu-text">
          <span className="shape-menu-label">Shape</span>
          <span className="shape-menu-name">{shapeName(shape)}</span>
        </span>
        <svg className="caret" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M1 3.5 5 7.5 9 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      </button>
      {open && (
        <div className="shape-popover" role="dialog" aria-label="Choose a curve shape">
          <ShapeTiles shape={shape} onChange={onChange} onPicked={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}

/** Full shape settings: choice of shape plus its sliders or point editor. */
export function ShapeSettings({ shape, onChange }: Props) {
  const modified = isModified(shape);
  const setParam = (key: keyof ShapeParams, v: number) => {
    if (shape.kind !== 'preset') return;
    onChange({ ...shape, params: { ...shape.params, [key]: v } });
  };

  return (
    <div className="shape-panel">
      <ShapeTiles shape={shape} onChange={onChange} />

      {shape.kind === 'preset' && (
        <div className="shape-detail">
          <p className="shape-desc">
            {getPreset(shape.presetId).description}
            {modified && (
              <button
                type="button"
                className="link-btn"
                onClick={() => onChange({ ...shape, params: { ...getPreset(shape.presetId).params } })}
              >
                Reset shape
              </button>
            )}
          </p>
          <div className="slider-grid">
            <Slider label="Ignition rise" value={shape.params.rise} min={0.005} max={0.3} step={0.005} format={pct} onChange={(v) => setParam('rise', v)} />
            <Slider label="Tail-off" value={shape.params.tail} min={0.005} max={0.5} step={0.005} format={pct} onChange={(v) => setParam('tail', v)} />
            <Slider label="Progressivity" value={shape.params.prog} min={-0.8} max={0.8} step={0.01} format={signed} onChange={(v) => setParam('prog', v)} />
            <Slider label="Mid-burn hump" value={shape.params.bulge} min={-0.5} max={1} step={0.01} format={signed} onChange={(v) => setParam('bulge', v)} />
            <Slider label="Initial spike" value={shape.params.spike} min={0} max={3} step={0.02} format={(v) => (v === 0 ? 'None' : `+${Math.round(v * 100)}%`)} onChange={(v) => setParam('spike', v)} />
            <Slider label="Spike decay" value={shape.params.spikeWidth} min={0.01} max={0.4} step={0.005} format={pct} onChange={(v) => setParam('spikeWidth', v)} inactive={shape.params.spike === 0} />
            <Slider label="Boost ratio" value={shape.params.boostRatio} min={0.3} max={5} step={0.05} format={(v) => (v === 1 ? 'None' : `${v.toFixed(2)}×`)} onChange={(v) => setParam('boostRatio', v)} />
            <Slider label="Boost ends at" value={shape.params.boostEnd} min={0.05} max={0.9} step={0.01} format={pct} onChange={(v) => setParam('boostEnd', v)} inactive={shape.params.boostRatio === 1} />
            <Slider label="Roughness" value={shape.params.rough} min={0} max={0.15} step={0.002} format={(v) => (v === 0 ? 'Smooth' : pct(v))} onChange={(v) => setParam('rough', v)} />
            {shape.params.rough > 0 && (
              <div className="slider seed">
                <div className="slider-head">
                  <span>Roughness pattern</span>
                  <button type="button" className="link-btn" onClick={() => setParam('seed', (shape.params.seed % 997) + 1)}>
                    Shuffle
                  </button>
                </div>
              </div>
            )}
          </div>
          <p className="shape-foot">
            Percentages are fractions of the burn time.{' '}
            <button type="button" className="link-btn" onClick={() => onChange(asCustom(shape))}>
              Edit point by point
            </button>
          </p>
        </div>
      )}

      {shape.kind === 'custom' && (
        <ShapeEditor points={shape.points} onChange={(points) => onChange({ kind: 'custom', points })} />
      )}

      {shape.kind === 'imported' && (
        <div className="shape-detail">
          <p className="shape-desc">
            Using the shape of <b>{shape.label}</b>, rescaled to your burn time and impulse. The original is drawn
            dashed in blue.{' '}
            <button type="button" className="link-btn" onClick={() => onChange(asCustom(shape))}>
              Edit point by point
            </button>
          </p>
        </div>
      )}
    </div>
  );
}
