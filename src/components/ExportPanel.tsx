import { useId, useState } from 'react';
import type { OutputOptions } from '../lib/curve';
import type { Model } from '../lib/model';
import { Segmented } from './controls';

type Tab = 'eng' | 'csv' | 'rocketpy';

export function download(name: string, text: string, type = 'text/plain') {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface Props {
  model: Model;
  output: OutputOptions;
  notes: string;
  onOutput: (o: OutputOptions) => void;
  onNotes: (s: string) => void;
}

export function ExportPanel({ model, output, notes, onOutput, onNotes }: Props) {
  const [tab, setTab] = useState<Tab>('eng');
  const [copied, setCopied] = useState(false);
  const countId = useId();
  const notesId = useId();
  const zeroId = useId();

  const files: Record<Tab, { name: string; text: string; label: string; help: string }> = {
    eng: {
      name: `${model.fileBase}.eng`,
      text: model.eng,
      label: '.eng',
      help: 'RASP format. In OpenRocket, add the folder containing this file under Preferences → Motors; RocketPy reads it directly as a thrust source.',
    },
    csv: {
      name: `${model.fileBase}.csv`,
      text: model.csv,
      label: 'CSV',
      help: 'Two columns, time in seconds and thrust in newtons, with no header row. Works as a RocketPy thrust source or in a spreadsheet.',
    },
    rocketpy: {
      name: `${model.fileBase}_motor.py`,
      text: model.rocketpy,
      label: 'RocketPy',
      help: 'A GenericMotor set up with this curve and mass. Save the .eng file next to the script.',
    },
  };
  const file = files[tab];

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(file.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="export">
      <div className="export-file">
        <div className="tabs" role="tablist" aria-label="File format">
          {(Object.keys(files) as Tab[]).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              className={tab === t ? 'active' : ''}
              onClick={() => setTab(t)}
            >
              {files[t].label}
            </button>
          ))}
          <span className="tabs-file">{file.name}</span>
        </div>
        <pre className="file-preview" tabIndex={0} aria-label={`${file.label} preview`}>
          {file.text}
        </pre>
        <div className="export-actions">
          <p className="export-help">{file.help}</p>
          <div className="btn-row">
            <button type="button" className="btn" onClick={copy}>
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!model.valid}
              onClick={() => download(file.name, file.text)}
            >
              Download {file.label}
            </button>
          </div>
        </div>
      </div>
      <div className="export-settings">
        <div className="field">
          <label htmlFor={countId}>Data points</label>
          <div className="count-row">
            <input
              id={countId}
              type="range"
              min={8}
              max={200}
              step={1}
              value={output.count}
              style={{ ['--pct' as string]: `${((output.count - 8) / 192) * 100}%` }}
              onChange={(e) => onOutput({ ...output, count: Number(e.target.value) })}
            />
            <span className="count-value">{output.count}</span>
          </div>
        </div>
        <Segmented
          label="Point spacing"
          value={output.spacing}
          options={[
            { value: 'adaptive', label: 'Follow the curve' },
            { value: 'uniform', label: 'Even in time' },
          ]}
          onChange={(spacing) => onOutput({ ...output, spacing })}
        />
        <label className="check" htmlFor={zeroId}>
          <input
            id={zeroId}
            type="checkbox"
            checked={output.includeZero}
            onChange={(e) => onOutput({ ...output, includeZero: e.target.checked })}
          />
          Start the file with a 0 s, 0 N point
        </label>
        <div className="field">
          <label htmlFor={notesId}>Comment lines</label>
          <textarea
            id={notesId}
            rows={2}
            value={notes}
            placeholder="Added to the top of the .eng file"
            onChange={(e) => onNotes(e.target.value)}
          />
        </div>
      </div>

      <p className="export-note">
        Curves are idealized shapes scaled to your numbers, for early design work. Use measured static-fire data for
        final flight simulations. Everything runs in your browser; nothing is uploaded.
      </p>
    </div>
  );
}
