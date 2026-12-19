import { useEffect, useId, useState, type ReactNode } from 'react';
import { formatQuantity, fromDisplay, toDisplay, unitLabel, formatNumber, type Quantity, type UnitSystem } from '../lib/units';

interface NumberFieldProps {
  label: string;
  quantity: Quantity;
  units: UnitSystem;
  value: number;
  onChange?: (si: number) => void;
  /** Shown read-only with a "calculated" style. */
  calculated?: boolean;
  invalid?: boolean;
  hint?: ReactNode;
  /** Extra control shown beside the label, e.g. a mode toggle. */
  labelExtra?: ReactNode;
  /** Longer explanation shown as a tooltip on the label. */
  title?: string;
}

export function NumberField({ label, quantity, units, value, onChange, calculated, invalid, hint, labelExtra, title }: NumberFieldProps) {
  const id = useId();
  const [text, setText] = useState(() => formatQuantity(quantity, units, value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setText(formatQuantity(quantity, units, value));
  }, [value, units, quantity, focused]);
  // A unit switch must always refresh the text, even mid-edit, or it would show the old number.
  useEffect(() => {
    setText(formatQuantity(quantity, units, value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [units]);

  const unit = unitLabel(quantity, units);
  return (
    <div className={`field field-row${calculated ? ' is-calculated' : ''}${invalid ? ' is-invalid' : ''}`}>
      <div className="field-label">
        <label htmlFor={id} title={title}>
          {label}
          {calculated && <span className="sr-only"> (calculated)</span>}
        </label>
        {labelExtra}
      </div>
      <div className="field-input" title={calculated ? 'Calculated from the other fields' : undefined}>
        {calculated ? (
          <output id={id} aria-live="polite">
            {Number.isFinite(value) ? formatQuantity(quantity, units, value) : '—'}
          </output>
        ) : (
          <input
            id={id}
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            value={text}
            aria-invalid={invalid || undefined}
            onFocus={(e) => {
              setFocused(true);
              e.currentTarget.select();
            }}
            onBlur={() => {
              setFocused(false);
              setText(formatQuantity(quantity, units, value));
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault();
                const cur = toDisplay(quantity, units, value);
                const step = stepFor(cur) * (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1);
                const next = Math.max(0, cur + step);
                setText(formatNumber(next, 6));
                onChange?.(fromDisplay(quantity, units, next));
              }
            }}
            onChange={(e) => {
              setText(e.target.value);
              const v = Number(e.target.value.replace(',', '.'));
              if (e.target.value.trim() !== '' && Number.isFinite(v) && v >= 0) onChange?.(fromDisplay(quantity, units, v));
            }}
          />
        )}
        {unit && <span className="unit">{unit}</span>}
      </div>
      {hint && <div className="field-hint">{hint}</div>}
    </div>
  );
}

function stepFor(v: number): number {
  const a = Math.abs(v);
  if (a === 0) return 0.1;
  return 10 ** (Math.floor(Math.log10(a)) - 1);
}

interface TextFieldProps {
  label: string;
  value: string;
  placeholder?: string;
  onChange: (v: string) => void;
  hint?: ReactNode;
}

export function TextField({ label, value, placeholder, onChange, hint }: TextFieldProps) {
  const id = useId();
  return (
    <div className="field field-row">
      <div className="field-label">
        <label htmlFor={id}>{label}</label>
      </div>
      <div className="field-input">
        <input id={id} value={value} placeholder={placeholder} spellCheck={false} onChange={(e) => onChange(e.target.value)} />
      </div>
      {hint && <div className="field-hint">{hint}</div>}
    </div>
  );
}

interface SegmentedProps<T extends string> {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  size?: 'sm' | 'md';
  hideLabel?: boolean;
}

export function Segmented<T extends string>({ label, options, value, onChange, size = 'sm', hideLabel }: SegmentedProps<T>) {
  const id = useId();
  return (
    <div className={`segmented-wrap${hideLabel ? ' label-hidden' : ''}`}>
      <span id={id} className="segmented-label">
        {label}
      </span>
      <div className={`segmented segmented-${size}`} role="radiogroup" aria-labelledby={id}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={o.value === value}
            className={o.value === value ? 'active' : ''}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
  /** Visually de-emphasized because it has no effect with the current settings. */
  inactive?: boolean;
}

export function Slider({ label, value, min, max, step, format, onChange, inactive }: SliderProps) {
  const id = useId();
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className={`slider${inactive ? ' is-inactive' : ''}`}>
      <div className="slider-head">
        <label htmlFor={id}>{label}</label>
        <span className="slider-value">{format(value)}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ ['--pct' as string]: `${pct}%` }}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

export function Group({ title, action, children, note }: { title: string; action?: ReactNode; children: ReactNode; note?: ReactNode }) {
  return (
    <section className="group">
      <header className="group-head">
        <h2>{title}</h2>
        {action}
      </header>
      {note && <p className="group-note">{note}</p>}
      <div className="group-body">{children}</div>
    </section>
  );
}
