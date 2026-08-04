# TypeScript implementation

Typed rewrite of the Playwright Pointr extract / Bluedot compare tooling.

```bash
npm install
npx playwright install chromium
npm run chrome:debug
npm run extract
npm run compare:bluedot
npm run typecheck
```

Source lives in `src/`:

- `config.ts` / `types.ts` / `beacons.ts` — shared config & models
- `extract-beacons.ts` — Playwright extract
- `compare-bluedot.ts` — Bluedot diff + heatmap HTML
- `probe-beacons.ts` — DOM/API probe helper
