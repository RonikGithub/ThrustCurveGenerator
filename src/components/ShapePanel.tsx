import { useMemo } from 'react';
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

function Spark({ src }: { src: ShapeSource }) {
  const d = useMemo(() => sparkPath(src, 84, 34), [src]);
  return (
    <svg className="spark" viewBox="0 0 84 34" width="84" height="34" aria-hidden="true">
      <path d={`${d}L84,32L0,32Z`} className="spark-fill" />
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

export function ShapePanel({ shape, onChange }: Props) {
  const presetSources = useMemo(
    () => PRESETS.map((p) => ({ preset: p, src: { kind: 'preset', presetId: p.id, params: p.params } as ShapeSource })),
    [],
  );
  const activeId = shape.kind === 'preset' ? shape.presetId : shape.kind;
  const modified =
    shape.kind === 'preset' && JSON.stringify(shape.params) !== JSON.stringify(getPreset(shape.presetId).params);

  const setParam = (key: keyof ShapeParams, v: number) => {
    if (shape.kind !== 'preset') return;
    onChange({ ...shape, params: { ...shape.params, [key]: v } });
  };

  const customSrc: ShapeSource =
    shape.kind === 'custom' ? shape : { kind: 'custom', points: toCustomPoints(shape) };

  return (
    <div className="shape-panel">
      <div className="shape-grid" role="radiogroup" aria-label="Curve shape">
        {presetSources.map(({ preset, src }) => (
          <button
            key={preset.id}
            type="button"
            role="radio"
            aria-checked={activeId === preset.id}
            className={`shape-tile${activeId === preset.id ? ' active' : ''}`}
            title={preset.description}
            onClick={() => onChange({ kind: 'preset', presetId: preset.id, params: { ...preset.params } })}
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
          onClick={() => shape.kind !== 'custom' && onChange(customSrc)}
        >
          <Spark src={customSrc} />
          <span>Custom</span>
        </button>
        {shape.kind === 'imported' && (
          <button type="button" role="radio" aria-checked className="shape-tile active" title={shape.label}>
            <Spark src={shape} />
            <span className="tile-import">From {shape.label}</span>
          </button>
        )}
      </div>

      {shape.kind === 'preset' && (
        <div className="shape-detail">
          <p className="shape-desc">
            {getPreset(shape.presetId).description}
            {modified && (
              <button
                type="button"
                className="link-btn"
                onClick={() =>
                  onChange({ ...shape, params: { ...getPreset(shape.presetId).params } })
                }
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
            <Slider label="Boost / sustain ratio" value={shape.params.boostRatio} min={0.3} max={5} step={0.05} format={(v) => (v === 1 ? 'None' : `${v.toFixed(2)}×`)} onChange={(v) => setParam('boostRatio', v)} />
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
            <button type="button" className="link-btn" onClick={() => onChange(customSrc)}>
              Edit this shape point by point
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
            Using the shape of <b>{shape.label}</b>, rescaled to your burn time and impulse. The original is drawn in blue.{' '}
            <button type="button" className="link-btn" onClick={() => onChange(customSrc)}>
              Edit it point by point
            </button>
          </p>
        </div>
      )}
    </div>
  );
}
