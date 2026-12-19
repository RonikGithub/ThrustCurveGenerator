import { useEffect, useMemo, useRef, useState } from 'react';
import { computeModel } from './lib/model';
import { EngParseError, parseEng } from './lib/eng';
import { PROPELLANTS, KIND_LABEL, getPropellant } from './lib/propellants';
import { resolve, type ImpulseField, type MassField, type PropellantField } from './lib/solver';
import { defaultState, loadInitialState, saveState, shareUrl, type AppState } from './lib/state';
import { curveStats } from './lib/curve';
import { LIMITS } from './lib/sanitize';
import { formatQuantity, unitLabel, type UnitSystem } from './lib/units';
import { Group, NumberField, Segmented, TextField } from './components/controls';
import { ThrustChart } from './components/ThrustChart';
import { ShapeMenu, ShapeSettings } from './components/ShapePanel';
import { ExportPanel, download } from './components/ExportPanel';
import { ContactDialog } from './components/ContactDialog';

type Drawer = null | 'shape' | 'export';

export default function App() {
  const [state, setState] = useState<AppState>(loadInitialState);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [showPoints, setShowPoints] = useState(true);
  const [drawer, setDrawer] = useState<Drawer>(null);
  const [contactOpen, setContactOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const model = useMemo(() => computeModel(state), [state]);
  const u = state.units;

  // Persist locally; drop a shared-state hash once it's been loaded so edits don't look shared.
  useEffect(() => {
    const id = setTimeout(() => saveState(state), 250);
    return () => clearTimeout(id);
  }, [state]);
  useEffect(() => {
    if (window.location.hash.includes('s=')) history.replaceState(null, '', window.location.pathname + window.location.search);
  }, []);
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.shape-popover') && !document.querySelector('dialog[open]')) setDrawer(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [drawer]);
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(null), notice.kind === 'error' ? 6000 : 2400);
    return () => clearTimeout(id);
  }, [notice]);

  const patch = (p: Partial<AppState>) => setState((s) => ({ ...s, ...p }));
  /** Switch the calculated field, first freezing current values so nothing jumps. */
  const setCalc = (p: Partial<Pick<AppState, 'impulseCalc' | 'propellantCalc' | 'massCalc'>>) =>
    setState((s) => ({ ...s, ...resolve(s).values, ...p }));

  const issueFor = (field: string) => model.issues.find((i) => i.field === field && i.level === 'error');

  const onImport = async (file: File) => {
    if (file.size > LIMITS.importBytes) {
      setNotice({ kind: 'error', text: `${file.name} is too large to be a thrust curve file.` });
      return;
    }
    try {
      const { motor, motorCount } = parseEng(await file.text());
      const pts = motor.points[0].t > 0 ? [{ t: 0, F: 0 }, ...motor.points] : motor.points;
      const tEnd = pts[pts.length - 1].t;
      const fMax = Math.max(...pts.map((p) => p.F));
      const stats = curveStats(motor.points);
      const label = (motor.name || file.name.replace(/\.eng$/i, '')).slice(0, LIMITS.label);
      setState((s) => ({
        ...s,
        motor: {
          name: '',
          manufacturer: motor.manufacturer || s.motor.manufacturer,
          diameter: motor.diameter || s.motor.diameter,
          length: motor.length || s.motor.length,
          delays: motor.delays || s.motor.delays,
        },
        totalImpulse: stats.totalImpulse,
        burnTime: stats.burnTime,
        avgThrust: stats.avgThrust,
        impulseCalc: 'avgThrust',
        peakMode: 'shape',
        peakTarget: stats.peakThrust,
        propMass: motor.propMass > 0 ? motor.propMass : s.propMass,
        propellantCalc: motor.propMass > 0 ? 'isp' : s.propellantCalc,
        wetMass: motor.totalMass > 0 ? motor.totalMass : s.wetMass,
        massCalc: motor.totalMass > 0 ? 'dryMass' : s.massCalc,
        shape: {
          kind: 'imported',
          label,
          points: pts.map((p) => ({ u: p.t / tEnd, v: p.F / fMax })),
          original: motor.points,
        },
      }));
      setNotice({
        kind: 'ok',
        text:
          motorCount > 1
            ? `Loaded ${label}, the first of ${motorCount} motors in the file.`
            : `Loaded ${label}. Change any value to rescale it.`,
      });
    } catch (e) {
      setNotice({
        kind: 'error',
        text: e instanceof EngParseError ? `Couldn't read ${file.name}: ${e.message}` : `Couldn't read ${file.name}.`,
      });
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl(state));
      setNotice({ kind: 'ok', text: 'Link copied. It opens this exact motor.' });
    } catch {
      setNotice({ kind: 'error', text: 'Your browser blocked clipboard access.' });
    }
  };

  const prop = getPropellant(state.propellantId);
  const v = model.values;
  const fmt = (q: Parameters<typeof formatQuantity>[0], x: number) => `${formatQuantity(q, u, x)} ${unitLabel(q, u)}`;
  const errors = model.issues.filter((i) => i.level === 'error');
  const warnings = model.issues.filter((i) => i.level === 'warning');

  const toggleDrawer = (d: Exclude<Drawer, null>) => setDrawer((cur) => (cur === d ? null : d));

  return (
    <div className={`app${drawer ? ' drawer-open' : ''}`}>
      <header className="topbar">
        <div className="brand">
          <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
            <path d="M4 26 L7 6 Q9 4 11 9 L14 14 Q20 15 24 17 L27 26" fill="none" stroke="var(--trace)" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" />
            <path d="M4 26.5 H28" stroke="var(--ink)" strokeWidth="1.6" />
          </svg>
          <div>
            <h1>Thrust Curve Generator</h1>
            <p>Design a motor curve, export .eng for OpenRocket and RocketPy</p>
          </div>
        </div>
        <div className="topbar-actions">
          <button type="button" className="btn btn-quiet credit-btn" onClick={() => setContactOpen(true)}>
            <img
              className="credit-logo"
              src="/arbalest-rocketry.webp"
              alt=""
              width={83}
              height={34}
              decoding="async"
            />
            Made by Ronik Jagdev
          </button>
          <Segmented<UnitSystem>
            label="Units"
            hideLabel
            value={u}
            options={[
              { value: 'SI', label: 'SI' },
              { value: 'imperial', label: 'Imperial' },
            ]}
            onChange={(units) => patch({ units })}
          />
          <input
            ref={fileRef}
            type="file"
            accept=".eng,text/plain"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onImport(f);
              e.target.value = '';
            }}
          />
          <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
            Import .eng
          </button>
          <button type="button" className="btn" onClick={copyLink}>
            Copy link
          </button>
          <button
            type="button"
            className="btn btn-quiet"
            onClick={() => {
              if (confirm('Reset every input to the defaults?')) setState({ ...defaultState(), units: state.units });
            }}
          >
            Reset
          </button>
          <span className="topbar-divider" aria-hidden="true" />
          <button type="button" className="btn" aria-pressed={drawer === 'export'} onClick={() => toggleDrawer('export')}>
            Export options
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!model.valid}
            title={`Download ${model.fileBase}.eng`}
            onClick={() => download(`${model.fileBase}.eng`, model.eng)}
          >
            Download .eng
          </button>
        </div>
      </header>

      {notice && (
        <div className={`notice notice-${notice.kind}`} role="status">
          {notice.text}
        </div>
      )}

      <main className="layout">
        <aside className="inputs" aria-label="Motor inputs">
          <Group
            title="Performance"
            note="Pick which value is calculated, then enter the others."
            action={
              <Segmented<ImpulseField>
                label="Calculate"
                hideLabel
                value={state.impulseCalc}
                options={[
                  { value: 'totalImpulse', label: 'Impulse' },
                  { value: 'burnTime', label: 'Burn time' },
                  { value: 'avgThrust', label: 'Avg thrust' },
                ]}
                onChange={(impulseCalc) => setCalc({ impulseCalc })}
              />
            }
          >
            <NumberField label="Total impulse" quantity="impulse" units={u} value={v.totalImpulse} calculated={state.impulseCalc === 'totalImpulse'} invalid={!!issueFor('totalImpulse')} onChange={(totalImpulse) => patch({ totalImpulse })} />
            <NumberField label="Burn time" quantity="time" units={u} value={v.burnTime} calculated={state.impulseCalc === 'burnTime'} invalid={!!issueFor('burnTime')} onChange={(burnTime) => patch({ burnTime })} />
            <NumberField label="Avg thrust" title="Average thrust" quantity="force" units={u} value={v.avgThrust} calculated={state.impulseCalc === 'avgThrust'} invalid={!!issueFor('avgThrust')} onChange={(avgThrust) => patch({ avgThrust })} />
            <NumberField
              label="Peak thrust"
              quantity="force"
              units={u}
              value={state.peakMode === 'target' ? state.peakTarget : model.stats.peakThrust}
              calculated={state.peakMode === 'shape'}
              onChange={(peakTarget) => patch({ peakTarget })}
              labelExtra={
                <button
                  type="button"
                  className="pill"
                  title={
                    state.peakMode === 'shape'
                      ? 'Enter your own peak thrust; the shape adjusts to hit it'
                      : 'Let the shape decide the peak thrust'
                  }
                  onClick={() =>
                    setState((s) => ({
                      ...s,
                      peakMode: s.peakMode === 'shape' ? 'target' : 'shape',
                      peakTarget: s.peakMode === 'shape' ? model.stats.peakThrust : s.peakTarget,
                    }))
                  }
                >
                  {state.peakMode === 'shape' ? 'Set' : 'Auto'}
                </button>
              }
              hint={
                state.peakMode === 'target' && model.valid
                  ? `Lowest peak this shape allows: ${fmt('force', model.peakRange.min)}`
                  : undefined
              }
            />
          </Group>

          <Group
            title="Propellant"
            action={
              <Segmented<PropellantField>
                label="Calculate"
                hideLabel
                value={state.propellantCalc}
                options={[
                  { value: 'propMass', label: 'Mass' },
                  { value: 'isp', label: 'Isp' },
                ]}
                onChange={(propellantCalc) => setCalc({ propellantCalc })}
              />
            }
          >
            <div className="field field-row">
              <div className="field-label">
                <label htmlFor="propellant">Type</label>
              </div>
              <div className="field-input">
                <select
                  id="propellant"
                  value={state.propellantId}
                  title="Choosing a propellant fills in a typical Isp"
                  onChange={(e) => {
                    const p = getPropellant(e.target.value);
                    setState((s) => ({
                      ...s,
                      ...resolve(s).values,
                      propellantId: p.id,
                      ...(p.id === 'custom' ? {} : { isp: p.isp, propellantCalc: 'propMass' as const }),
                      ...(p.of ? { ofRatio: p.of } : {}),
                    }));
                  }}
                >
                  {(['solid', 'hybrid', 'liquid', 'other'] as const).map((kind) => (
                    <optgroup key={kind} label={KIND_LABEL[kind]}>
                      {PROPELLANTS.filter((p) => p.kind === kind).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                          {p.id !== 'custom' ? ` (≈${p.isp} s)` : ''}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
            </div>
            <NumberField
              label="Isp"
              title="Specific impulse"
              quantity="isp"
              units={u}
              value={v.isp}
              calculated={state.propellantCalc === 'isp'}
              invalid={!!issueFor('isp')}
              onChange={(isp) => patch({ isp })}
              hint={
                state.propellantCalc === 'propMass' && prop.id !== 'custom' && Math.abs(v.isp - prop.isp) > 0.05
                  ? `Typical for ${prop.name.split(' (')[0]}: ${prop.isp} s`
                  : undefined
              }
            />
            <NumberField label="Propellant mass" quantity="mass" units={u} value={v.propMass} calculated={state.propellantCalc === 'propMass'} invalid={!!issueFor('propMass')} onChange={(propMass) => patch({ propMass })} />
            {model.oxFuel && (
              <NumberField
                label="O/F ratio"
                title="Oxidizer-to-fuel mass ratio, averaged over the burn"
                quantity="ratio"
                units={u}
                value={state.ofRatio}
                onChange={(ofRatio) => ofRatio > 0 && patch({ ofRatio })}
                hint={
                  <>
                    <span
                      title={
                        model.valid
                          ? `Average flow: oxidizer ${fmt('massFlow', model.oxFuel.oxidizerFlow)}, fuel ${fmt('massFlow', model.oxFuel.fuelFlow)}`
                          : undefined
                      }
                    >
                      Oxidizer {fmt('mass', model.oxFuel.oxidizer)}, fuel {fmt('mass', model.oxFuel.fuel)}
                    </span>
                    {prop.of && Math.abs(state.ofRatio - prop.of) > 0.005 && (
                      <>
                        <br />
                        Typical for {prop.name.split(' (')[0]}: {prop.of}
                      </>
                    )}
                  </>
                }
              />
            )}
          </Group>

          <Group
            title="Mass"
            action={
              <Segmented<MassField>
                label="Calculate"
                hideLabel
                value={state.massCalc}
                options={[
                  { value: 'wetMass', label: 'Total' },
                  { value: 'dryMass', label: 'Dry' },
                ]}
                onChange={(massCalc) => setCalc({ massCalc })}
              />
            }
          >
            <NumberField label="Dry mass" title="Empty motor or engine: case, nozzle, tanks, plumbing" quantity="mass" units={u} value={v.dryMass} calculated={state.massCalc === 'dryMass'} invalid={!!issueFor('dryMass')} onChange={(dryMass) => patch({ dryMass })} />
            <NumberField label="Total mass" title="Loaded mass: dry mass plus propellant" quantity="mass" units={u} value={v.wetMass} calculated={state.massCalc === 'wetMass'} invalid={!!issueFor('wetMass')} onChange={(wetMass) => patch({ wetMass })} />
          </Group>

          <details className="group group-collapsible">
            <summary>
              <h2>Motor details</h2>
              <span className="summary-meta">
                {formatQuantity('length', u, state.motor.diameter)} × {fmt('length', state.motor.length)}
              </span>
            </summary>
            <div className="group-body">
              <TextField
                label="Designation"
                value={state.motor.name}
                placeholder={`${model.designation} (auto)`}
                onChange={(name) => patch({ motor: { ...state.motor, name } })}
              />
              <TextField label="Manufacturer" value={state.motor.manufacturer} onChange={(manufacturer) => patch({ motor: { ...state.motor, manufacturer } })} />
              <NumberField label="Diameter" quantity="length" units={u} value={state.motor.diameter} onChange={(diameter) => patch({ motor: { ...state.motor, diameter } })} />
              <NumberField label="Length" quantity="length" units={u} value={state.motor.length} onChange={(length) => patch({ motor: { ...state.motor, length } })} />
              <TextField
                label="Delays"
                value={state.motor.delays}
                onChange={(delays) => patch({ motor: { ...state.motor, delays } })}
                hint="Seconds, separated by dashes (6-10-14), or P for plugged."
              />
            </div>
          </details>
        </aside>

        <div className="workspace">
          <section className="readout" aria-label="Motor summary">
            <div className="designation">
              <span className="designation-code">{model.name}</span>
              <div className="class-bar" aria-hidden="true">
                <span style={{ width: `${model.motorClass.percent}%` }} />
              </div>
              <span className="designation-meta" title={`Class ${model.motorClass.letter} spans ${fmt('impulse', model.motorClass.lower)} to ${fmt('impulse', model.motorClass.upper)}`}>
                {model.motorClass.percent.toFixed(0)}% through class {model.motorClass.letter}
              </span>
            </div>
            <dl className="stats">
              <div>
                <dt>Total impulse</dt>
                <dd>{fmt('impulse', model.stats.totalImpulse)}</dd>
              </div>
              <div>
                <dt>Avg thrust</dt>
                <dd>{fmt('force', model.stats.avgThrust)}</dd>
              </div>
              <div>
                <dt>Peak thrust</dt>
                <dd>{fmt('force', model.stats.peakThrust)}</dd>
              </div>
              <div>
                <dt>Burn time</dt>
                <dd>{formatQuantity('time', u, model.stats.burnTime)} s</dd>
              </div>
              <div>
                <dt>Isp</dt>
                <dd>{Number.isFinite(v.isp) ? `${v.isp.toFixed(1)} s` : '—'}</dd>
              </div>
              <div>
                <dt>Prop. fraction</dt>
                <dd title="Propellant mass as a share of total mass">
                  {v.wetMass > 0 ? `${((v.propMass / v.wetMass) * 100).toFixed(1)}%` : '—'}
                </dd>
              </div>
            </dl>
          </section>

          {(errors.length > 0 || warnings.length > 0) && (
            <ul className="issues">
              {errors.map((i, k) => (
                <li key={`e${k}`} className="issue-error">
                  {i.message}
                </li>
              ))}
              {warnings.map((i, k) => (
                <li key={`w${k}`} className="issue-warning">
                  {i.message}
                </li>
              ))}
            </ul>
          )}

          <section className="panel chart-panel" aria-label="Thrust curve">
            <ThrustChart
              points={model.points}
              dense={model.dense}
              reference={state.shape.kind === 'imported' ? state.shape.original : undefined}
              referenceLabel={state.shape.kind === 'imported' ? state.shape.label : undefined}
              avgThrust={model.stats.avgThrust}
              propMass={v.propMass}
              units={u}
              showPoints={showPoints}
              dimmed={!model.valid}
            />
            <div className="chart-toolbar">
              <ShapeMenu shape={state.shape} onChange={(shape) => patch({ shape })} />
              <button type="button" className="btn" aria-pressed={drawer === 'shape'} onClick={() => toggleDrawer('shape')}>
                Adjust shape
              </button>
              <span className="toolbar-spacer" />
              <label className="check">
                <input type="checkbox" checked={showPoints} onChange={(e) => setShowPoints(e.target.checked)} />
                Show points ({model.points.length})
              </label>
            </div>
          </section>
        </div>

        {drawer && (
          <aside className="drawer" aria-label={drawer === 'shape' ? 'Shape settings' : 'Export options'}>
            <div className="drawer-head">
              <div className="drawer-tabs" role="tablist">
                <button type="button" role="tab" aria-selected={drawer === 'shape'} onClick={() => setDrawer('shape')}>
                  Shape
                </button>
                <button type="button" role="tab" aria-selected={drawer === 'export'} onClick={() => setDrawer('export')}>
                  Export
                </button>
              </div>
              <button type="button" className="icon-btn" aria-label="Close panel" onClick={() => setDrawer(null)}>
                <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                  <path d="M2 2 12 12M12 2 2 12" stroke="currentColor" strokeWidth="1.8" />
                </svg>
              </button>
            </div>
            <div className="drawer-body">
              {drawer === 'shape' ? (
                <ShapeSettings shape={state.shape} onChange={(shape) => patch({ shape })} />
              ) : (
                <ExportPanel
                  model={model}
                  output={state.output}
                  notes={state.notes}
                  onOutput={(output) => patch({ output })}
                  onNotes={(notes) => patch({ notes })}
                />
              )}
            </div>
          </aside>
        )}
      </main>
      <ContactDialog open={contactOpen} onClose={() => setContactOpen(false)} />
    </div>
  );
}
