import { useEffect, useMemo, useRef, useState } from 'react';
import { computeModel } from './lib/model';
import { EngParseError, parseEng } from './lib/eng';
import { PROPELLANTS, KIND_LABEL, getPropellant } from './lib/propellants';
import { resolve, type ImpulseField, type MassField, type PropellantField } from './lib/solver';
import { defaultState, loadInitialState, saveState, shareUrl, type AppState } from './lib/state';
import { curveStats } from './lib/curve';
import { formatQuantity, unitLabel, type UnitSystem } from './lib/units';
import { Group, NumberField, Segmented, TextField } from './components/controls';
import { ThrustChart } from './components/ThrustChart';
import { ShapePanel } from './components/ShapePanel';
import { ExportPanel, download } from './components/ExportPanel';

export default function App() {
  const [state, setState] = useState<AppState>(loadInitialState);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [showPoints, setShowPoints] = useState(true);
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
    try {
      const { motor, motorCount } = parseEng(await file.text());
      const pts = motor.points[0].t > 0 ? [{ t: 0, F: 0 }, ...motor.points] : motor.points;
      const tEnd = pts[pts.length - 1].t;
      const fMax = Math.max(...pts.map((p) => p.F));
      const stats = curveStats(motor.points);
      const label = motor.name || file.name.replace(/\.eng$/i, '');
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

  return (
    <div className="app">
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
            note="Enter two of these three; the third is calculated."
            action={
              <Segmented<ImpulseField>
                label="Calculate"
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
            <NumberField label="Average thrust" quantity="force" units={u} value={v.avgThrust} calculated={state.impulseCalc === 'avgThrust'} invalid={!!issueFor('avgThrust')} onChange={(avgThrust) => patch({ avgThrust })} />
            <div className="peak-row">
              <Segmented<'shape' | 'target'>
                label="Peak thrust source"
                hideLabel
                value={state.peakMode}
                options={[
                  { value: 'shape', label: 'Set by shape' },
                  { value: 'target', label: 'Set a value' },
                ]}
                onChange={(peakMode) =>
                  setState((s) => ({
                    ...s,
                    peakMode,
                    peakTarget: peakMode === 'target' && s.peakMode === 'shape' ? model.stats.peakThrust : s.peakTarget,
                  }))
                }
              />
              <NumberField
                label="Peak thrust"
                quantity="force"
                units={u}
                value={state.peakMode === 'target' ? state.peakTarget : model.stats.peakThrust}
                calculated={state.peakMode === 'shape'}
                onChange={(peakTarget) => patch({ peakTarget })}
                hint={
                  state.peakMode === 'target' && model.valid
                    ? `The lowest peak this shape allows is ${fmt('force', model.peakRange.min)}.`
                    : undefined
                }
              />
            </div>
          </Group>

          <Group
            title="Propellant"
            note="Choosing a propellant fills in a typical Isp. Calculate Isp instead if you know the propellant mass."
            action={
              <Segmented<PropellantField>
                label="Calculate"
                value={state.propellantCalc}
                options={[
                  { value: 'propMass', label: 'Mass' },
                  { value: 'isp', label: 'Isp' },
                ]}
                onChange={(propellantCalc) => setCalc({ propellantCalc })}
              />
            }
          >
            <div className="field">
              <label htmlFor="propellant">Propellant</label>
              <div className="field-input">
                <select
                  id="propellant"
                  value={state.propellantId}
                  onChange={(e) => {
                    const p = getPropellant(e.target.value);
                    setState((s) => ({
                      ...s,
                      ...resolve(s).values,
                      propellantId: p.id,
                      ...(p.id === 'custom' ? {} : { isp: p.isp, propellantCalc: 'propMass' as const }),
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
              label="Specific impulse (Isp)"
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
          </Group>

          <Group
            title="Mass"
            note="Dry mass is the empty motor or engine: case, nozzle, tanks, plumbing."
            action={
              <Segmented<MassField>
                label="Calculate"
                value={state.massCalc}
                options={[
                  { value: 'wetMass', label: 'Total' },
                  { value: 'dryMass', label: 'Dry' },
                ]}
                onChange={(massCalc) => setCalc({ massCalc })}
              />
            }
          >
            <NumberField label="Dry mass" quantity="mass" units={u} value={v.dryMass} calculated={state.massCalc === 'dryMass'} invalid={!!issueFor('dryMass')} onChange={(dryMass) => patch({ dryMass })} />
            <NumberField label="Total mass (loaded)" quantity="mass" units={u} value={v.wetMass} calculated={state.massCalc === 'wetMass'} invalid={!!issueFor('wetMass')} onChange={(wetMass) => patch({ wetMass })} />
          </Group>

          <Group title="Motor">
            <TextField
              label="Designation"
              value={state.motor.name}
              placeholder={model.designation}
              onChange={(name) => patch({ motor: { ...state.motor, name } })}
              hint={state.motor.name ? undefined : 'Leave blank to use the impulse class and average thrust.'}
            />
            <TextField label="Manufacturer" value={state.motor.manufacturer} onChange={(manufacturer) => patch({ motor: { ...state.motor, manufacturer } })} />
            <div className="field-pair">
              <NumberField label="Diameter" quantity="length" units={u} value={state.motor.diameter} onChange={(diameter) => patch({ motor: { ...state.motor, diameter } })} />
              <NumberField label="Length" quantity="length" units={u} value={state.motor.length} onChange={(length) => patch({ motor: { ...state.motor, length } })} />
            </div>
            <TextField
              label="Ejection delays"
              value={state.motor.delays}
              onChange={(delays) => patch({ motor: { ...state.motor, delays } })}
              hint="Seconds, separated by dashes (6-10-14), or P for plugged."
            />
          </Group>
        </aside>

        <div className="workspace">
          <section className="readout" aria-label="Motor summary">
            <div className="designation">
              <span className="designation-code">{model.name}</span>
              <span className="designation-meta">
                Class {model.motorClass.letter} spans {formatQuantity('impulse', u, model.motorClass.lower)} to{' '}
                {fmt('impulse', model.motorClass.upper)}; this motor sits at {model.motorClass.percent.toFixed(0)}%
              </span>
              <div className="class-bar" aria-hidden="true">
                <span style={{ width: `${model.motorClass.percent}%` }} />
              </div>
            </div>
            <dl className="stats">
              <div>
                <dt>Total impulse</dt>
                <dd>{fmt('impulse', model.stats.totalImpulse)}</dd>
              </div>
              <div>
                <dt>Average thrust</dt>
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
                <dt>Propellant fraction</dt>
                <dd>{v.wetMass > 0 ? `${((v.propMass / v.wetMass) * 100).toFixed(1)}%` : '—'}</dd>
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

          <section className="panel chart-panel">
            <div className="panel-head">
              <h2>Thrust curve</h2>
              <label className="check">
                <input type="checkbox" checked={showPoints} onChange={(e) => setShowPoints(e.target.checked)} />
                Show exported points ({model.points.length})
              </label>
            </div>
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
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2>Shape</h2>
            </div>
            <ShapePanel shape={state.shape} onChange={(shape) => patch({ shape })} />
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2>Export</h2>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!model.valid}
                onClick={() => download(`${model.fileBase}.eng`, model.eng)}
              >
                Download {model.fileBase}.eng
              </button>
            </div>
            <ExportPanel
              model={model}
              output={state.output}
              notes={state.notes}
              onOutput={(output) => patch({ output })}
              onNotes={(notes) => patch({ notes })}
            />
          </section>
        </div>
      </main>

      <footer className="footer">
        <p>
          Curves are idealized shapes scaled to your numbers, for early design work. Use measured static-fire data for
          final flight simulations. Everything runs in your browser; nothing is uploaded.
        </p>
      </footer>
    </div>
  );
}
