# Thrust Curve Generator: development notes

A browser "playground" for designing rocket motor thrust curves and exporting them as
RASP `.eng` files for OpenRocket and RocketPy. Built for prototyping: when the motor you
are designing doesn't exist yet, pick a curve shape, enter the performance numbers you
want, and download a file the simulators accept.

## Goals

- **Fast**: every edit re-renders the curve instantly; no server round trips.
- **Simple but professional**: one screen, sensible defaults, nothing hidden behind wizards.
- **Correct files**: output must load cleanly in OpenRocket and RocketPy.
- **Consistent numbers**: the inputs are over-determined (impulse = avg thrust x burn time,
  impulse = Isp x g0 x propellant mass, wet = dry + propellant). The UI always keeps them
  consistent by letting the user choose which field in each group is *calculated*.

## Stack

- Vite + React 19 + TypeScript, static SPA (no backend). Deploys to Vercel with zero config
  (`npm run build` -> `dist/`).
- Plain CSS with custom properties (`src/styles.css`); no CSS framework.
- Charts are hand-written SVG (no chart library) so the shape editor can be interactive.
- Fonts self-hosted via `@fontsource/barlow` and `@fontsource/barlow-condensed`.
- Vitest for unit tests of the core math in `src/lib`.

## Commands

```
npm install
npm run dev       # local dev server
npm test          # vitest (core math)
npm run build     # type-check + production build to dist/
```

## Layout

```
src/
  lib/            pure, framework-free logic (unit tested in core.test.ts)
    units.ts        SI <-> imperial conversions per quantity
    propellants.ts  propellant presets with typical delivered Isp
    shapes.ts       normalized curve shapes f(u), u = t/tb in [0,1]; presets; PCHIP
    reduce.ts       greedy max-error point reduction (shared by curve + shapes)
    solver.ts       resolves the calculated field in each group, plus warnings
    curve.ts        dense curve, peak-target solve, export resampling, stats
    eng.ts          .eng writer + parser (import), CSV + RocketPy exporters
    motorClass.ts   impulse class letter and designation (e.g. "H128")
    state.ts        app state type, defaults, URL-hash/localStorage persistence
    model.ts        state -> everything the UI shows (values, curve, files)
  components/
    controls.tsx    NumberField (unit-aware), TextField, Segmented, Slider, Group
    ThrustChart.tsx main SVG chart with hover readout
    ShapePanel.tsx  ShapeMenu (dropdown) + ShapeSettings (tiles, sliders) for the drawer
    ShapeEditor.tsx draggable point editor for custom shapes
    ExportPanel.tsx file preview, copy/download, output settings (drawer Export tab)
    ContactDialog.tsx "Made by Ronik Jagdev" dialog; Turnstile challenge, reveals Discord name
  App.tsx         layout, inputs, import, share link
server/contact.ts   Turnstile siteverify + Discord reveal (shared by Vercel + vite dev/preview)
api/contact.ts      Vercel Function entry (Node runtime, Web handler)
src/lib/sanitize.ts validation/limits for untrusted input (share links, storage, imports)
```

Deploy: Vercel (config in `vercel.json`: build runs `npm test && npm run build`, output
`dist/`, security headers + CSP). Cloudflare is DNS only (no proxy). Env vars, all set in
Vercel, never committed (public repo): `VITE_TURNSTILE_SITE_KEY` (public), `TURNSTILE_SECRET_KEY`,
`CONTACT_DISCORD`, optional `ALLOWED_HOSTNAMES`. See `.env.example` and
`docs/LAUNCH-SECURITY.md`. `npm run preview` serves the build with the production headers.

## Security rules

- The repo is **public**: no secrets, keys or the owner's Discord name in source. Server-only
  values never get a `VITE_` prefix.
- All untrusted input (share-link hash, localStorage, imported files) goes through
  `sanitize.ts`; add limits there when adding state fields.
- Never render raw HTML. Keep the CSP in `vercel.json` strict; if a new third-party origin
  is truly needed, add it to the narrowest directive.
- Turnstile script loads lazily, only when the contact dialog opens.

## Physics model

Curve generation is split into a **shape** (normalized, dimensionless) and **scaling**.

1. A shape is `f(u) = E(u) * B(u)` on `u in [0, 1]`:
   - `E(u)` is the envelope: ignition rise (fraction `rise` of the burn, smoothstep) and
     tail-off (fraction `tail`, cosine to zero at `u = 1`).
   - `B(u)` is the body: linear progressivity (start level `1 - prog`, end `1 + prog`),
     a mid-burn bulge (`bulge * sin(pi u)`), an initial spike that decays exponentially
     after ignition (`spike`, `spikeWidth`), a boost-sustain step (`boostRatio`,
     `boostEnd`), and optional deterministic roughness. Clamped positive.
   - Custom shapes use monotone cubic (PCHIP) interpolation through draggable points.
   - Imported shapes use a parsed `.eng` curve normalized to unit time and unit mean.
2. Scaling: `F(t) = Favg * f(t/tb) / mean(f)`, so the integral is exactly the total impulse.
3. Peak thrust target (optional): body is replaced with `(B / max B)^p`; `p` is found by
   bisection so `max(F) = Fpeak`. Peak/avg ratio is monotonic in `p`, so this is robust.
   The minimum achievable ratio (`p = 0`) is `1 / mean(E)`; below that we warn.
4. Output: the dense curve (2000 samples) is reduced to N points by greedy
   max-error insertion (always keeps start, end and peak), then thrust values are
   rescaled so the trapezoidal impulse of the exported points matches the target exactly.

### Solver groups (exactly one calculated field per group)

| Group      | Fields                           | Relation                    |
|------------|----------------------------------|-----------------------------|
| Impulse    | total impulse, burn time, avg F  | `I = Favg * tb`             |
| Propellant | Isp, propellant mass             | `I = Isp * g0 * mp`         |
| Mass       | dry mass, wet (total) mass       | `m_wet = m_dry + mp`        |

Groups resolve in that order; impulse feeds propellant, propellant mass feeds mass.
`g0 = 9.80665 m/s^2`. Peak thrust is either derived from the shape or a target.

Hybrids and liquids also take an O/F ratio (oxidizer-to-fuel mass, averaged over the burn).
It only splits the propellant mass: `m_fuel = mp / (1 + O/F)`, `m_ox = mp - m_fuel`, plus
average flow rates over the burn time. It does not change Isp (each preset's Isp assumes its
typical O/F). The split goes into the `.eng` and RocketPy comments; the `.eng` header still
carries the total propellant mass.

## .eng (RASP) format

```
; comments
NAME DIA_mm LEN_mm DELAYS PROP_MASS_kg TOTAL_MASS_kg MFR
  t1 F1
  ...
  tn 0
;
```

- Header has exactly 7 whitespace-separated fields; name and manufacturer must not contain
  spaces (we replace with `-`). Delays are dash-separated seconds (`0-6-10`) or `P` (plugged).
- Time in seconds strictly increasing, thrust in newtons, final point thrust `0`.
- A leading `0 0` point is optional (OpenRocket and RocketPy both accept it); off by default
  to match ThrustCurve.org convention.
- Simulators assume mass decreases in proportion to delivered impulse; we show this in the
  hover readout for reference.

## Motor class

Letter from total impulse: A = 1.26-2.5 N*s, doubling each letter (B 2.5-5, ... O 20480-40960,
and so on). 1/4A and 1/2A below A. Designation = letter + rounded average thrust, e.g. `H128`.

## Design direction

Static-fire strip-chart recorder: cool paper background, pale recorder-green grid, ink-red
trace.

**One screen, no page scroll on desktop.** The app is a full-height shell: compact input rail
on the left (one-line label/input rows; motor details collapsed), the chart filling the
middle, and a toolbar under it with a shape dropdown. Shape sliders/point editor and export
options live in a right-hand drawer (Shape / Export tabs) that pushes the chart narrower on
wide screens and floats over it below 1180px. Panels scroll internally if they must. Below
820px it falls back to a normal scrolling page with the chart first. Barlow for UI, Barlow Condensed for the big readouts (designation, stats). One bold
element (the chart + designation); everything else quiet. Sentence-case labels, no all-caps
eyebrows, tabular numerals. Responsive down to mobile, visible focus states.

| Token   | Hex       | Use                         |
|---------|-----------|-----------------------------|
| paper   | `#F5F7F6` | page background             |
| ink     | `#1C2430` | text, axes                  |
| grid    | `#D3E3DE` | chart grid                  |
| trace   | `#C8102E` | thrust trace, primary action|
| ref     | `#2B5CAA` | reference/imported overlay  |
| muted   | `#66727F` | secondary text              |

## Conventions

- Internal values are always SI (N, s, kg, mm). Convert only at the input/display edge.
- `src/lib` must stay free of React and DOM so it can be tested and reused.

## Roadmap / ideas

- RockSim `.rse` export.
- Overlay several curves to compare.
- Chamber-pressure-based curve generation from grain geometry (BATES/Finocyl) for solids.
- Blowdown model from tank pressure for N2O liquids/hybrids.
