# automate_playwright_browser

Playwright tooling to extract Pointr Dallas CEC beacon metadata and compare it against a Bluedot CSV.

## Setup

```bash
npm install
npx playwright install chromium
```

Sync your Chrome login into a Playwright profile (Chrome must be quit first):

```bash
npm run chrome:debug
```

## Extract beacons

```bash
npm run extract
```

Writes under `output/`:

- `beacons-1X1-metadata.json`
- `beacons-1X1-metadata.csv`
- `beacons-api-raw.json`

Optional: `npm run extract:screenshots` also saves metadata panel screenshots.

## Compare to Bluedot

Default Bluedot CSV path:

`../bluedot_analysis/dallascec_beacons.csv`

Override with `BLUEDOT_CSV=/path/to/file.csv`.

```bash
npm run compare:bluedot
```

Writes:

- `output/missing-from-bluedot.json`
- `output/missing-from-bluedot.csv`
- `output/missing-heatmap.html` — open in a browser for the density map
