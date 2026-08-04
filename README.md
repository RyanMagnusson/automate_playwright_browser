# automate_playwright_browser

Playwright tooling to extract Pointr Dallas CEC beacon metadata and compare it against a Bluedot CSV.

This repo has two implementations:

| Folder | Stack |
|--------|--------|
| [`js/`](js/) | Original JavaScript (CommonJS) |
| [`ts/`](ts/) | TypeScript rewrite (preferred) |

## TypeScript (`ts/`)

```bash
cd ts
npm install
npx playwright install chromium
npm run chrome:debug   # quit Chrome first; syncs login profile
npm run extract
npm run compare:bluedot
```

Outputs land in `ts/output/`:

- `beacons-1X1-metadata.json` / `.csv`
- `beacons-api-raw.json`
- `missing-from-bluedot.json` / `.csv`
- `missing-heatmap.html`

Typecheck: `npm run typecheck`

## JavaScript (`js/`)

Same scripts as before the TypeScript port:

```bash
cd js
npm install
npm run chrome:debug
npm run extract
npm run compare:bluedot
```

Outputs land in `js/output/`.

## Bluedot CSV

Default path (from either package):

`../../bluedot_analysis/dallascec_beacons.csv`

Override with `BLUEDOT_CSV=/path/to/file.csv`.
