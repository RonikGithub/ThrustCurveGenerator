# Thrust Curve Generator

Design rocket motor thrust curves in the browser and export them as RASP `.eng` files for
OpenRocket and RocketPy, with CSV and a RocketPy `GenericMotor` snippet as extras.

- Pick a curve shape: neutral, progressive, regressive, initial spike, mid-burn hump,
  boost–sustain, regulated liquid, blowdown or hybrid. Tune it with sliders or draw your own.
- Enter the numbers you know. In each group of linked inputs (impulse / burn time / average
  thrust, Isp / propellant mass, dry / total mass) one field is calculated from the others.
- Optionally set a peak thrust and the shape adjusts to hit it.
- Import an existing `.eng` and rescale it to a new impulse, burn time or mass.
- SI or imperial units, shareable links, and your work is saved in the browser.

## Development

```
npm install
npm run dev
npm test
npm run build
```

Static site (Vite + React + TypeScript) with one small Vercel Function for the contact
check. See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for how it works,
[docs/LAUNCH-SECURITY.md](docs/LAUNCH-SECURITY.md) for deployment and security
setup, and [SECURITY.md](SECURITY.md) to report a problem.

Made by Ronik Jagdev.
