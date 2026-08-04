/**
 * Diff Pointr 1X1### extract against Bluedot dallascec_beacons.csv (major/minor).
 * Writes missing list + density, and a fitted Leaflet heatmap HTML.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { csvEscape, majorMinorKey } from "./beacons.js";
import type {
  BeaconRecord,
  CompareDocument,
  CompareSummary,
  ExtractDocument,
} from "./types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const OUT_DIR = path.join(ROOT, "output");
const DEFAULT_POINTR = path.join(OUT_DIR, "beacons-1X1-metadata.json");
const DEFAULT_BLUEDOT =
  process.env.BLUEDOT_CSV ??
  path.join(ROOT, "..", "..", "bluedot_analysis", "dallascec_beacons.csv");

interface BluedotIndex {
  keys: Set<string>;
  deviceCounts: Map<string, number>;
  rows: number;
}

interface HeatmapPayload {
  missing: BeaconRecord[];
  allBeacons: BeaconRecord[];
  summary: CompareSummary;
  boundsPoints: BeaconRecord[];
}

function parseBluedot(csvPath: string): BluedotIndex {
  const text = fs.readFileSync(csvPath, "utf8");
  const keys = new Set<string>();
  const deviceCounts = new Map<string, number>();
  let rows = 0;

  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split(",");
    if (parts.length < 4) continue;
    const major = Number(parts[2]);
    const minor = Number(parts[3]);
    if (!Number.isFinite(major) || !Number.isFinite(minor)) continue;
    const key = majorMinorKey(major, minor);
    keys.add(key);
    deviceCounts.set(key, (deviceCounts.get(key) ?? 0) + 1);
    rows += 1;
  }

  return { keys, deviceCounts, rows };
}

function neighborCount(points: BeaconRecord[], radiusM = 4): number[] {
  return points.map((a, i) => {
    const coords = a.coordinates;
    if (!coords || coords.length < 2) return 0;
    const [lon, lat] = coords as [number, number];
    const cos = Math.cos((lat * Math.PI) / 180);
    let n = 0;
    for (let j = 0; j < points.length; j++) {
      if (i === j) continue;
      const other = points[j]?.coordinates;
      if (!other || other.length < 2) continue;
      const [lon2, lat2] = other as [number, number];
      const dy = (lat - lat2) * 111_000;
      const dx = (lon - lon2) * 111_000 * cos;
      if (dx * dx + dy * dy <= radiusM * radiusM) n += 1;
    }
    return n;
  });
}

function buildHeatmapHtml({ missing, allBeacons, summary }: HeatmapPayload): string {
  const boundsPoints = allBeacons.length ? allBeacons : missing;
  const payload = { missing, allBeacons, summary, boundsPoints };
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Missing from Bluedot — density map</title>
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <style>
    html, body { margin: 0; height: 100%; font-family: ui-sans-serif, system-ui, sans-serif; }
    #map { position: absolute; inset: 0; }
    .panel {
      position: absolute; z-index: 1000; top: 12px; left: 12px;
      background: rgba(255,255,255,0.92); border: 1px solid #ccc; border-radius: 8px;
      padding: 10px 12px; max-width: 320px; font-size: 13px; line-height: 1.35;
    }
    .panel h1 { font-size: 14px; margin: 0 0 6px; }
    .panel .muted { color: #666; font-size: 11px; }
    .legend span { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 4px; vertical-align: middle; }
  </style>
</head>
<body>
  <div class="panel">
    <h1>Pointr beacons missing from Bluedot</h1>
    <div><strong>${summary.missingFromBluedot}</strong> missing · ${summary.matched} matched · ${summary.pointrCount} Pointr 1X1###</div>
    <div class="legend" style="margin-top:8px">
      <div><span style="background:#2563eb"></span> All Pointr (context)</div>
      <div><span style="background:#dc2626"></span> Missing (size ∝ local density)</div>
    </div>
    <div class="muted" style="margin-top:8px">Map fitted to Pointr beacon bounds (padding ~4px).</div>
  </div>
  <div id="map"></div>
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script src="https://unpkg.com/leaflet.heat@0.2.0/dist/leaflet-heat.js"></script>
  <script>
    const data = ${JSON.stringify(payload)};
    const map = L.map("map", { zoomControl: true, attributionControl: true });

    L.tileLayer("https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png", {
      maxZoom: 22,
      attribution: "&copy; OpenStreetMap &copy; CARTO"
    }).addTo(map);

    const allLatLngs = data.boundsPoints.map(b => [b.coordinates[1], b.coordinates[0]]);
    if (allLatLngs.length) {
      map.fitBounds(allLatLngs, { padding: [4, 4], maxZoom: 22 });
    }

    for (const b of data.allBeacons) {
      L.circleMarker([b.coordinates[1], b.coordinates[0]], {
        radius: 3,
        color: "#2563eb",
        weight: 0,
        fillColor: "#2563eb",
        fillOpacity: 0.35
      }).addTo(map);
    }

    const heatPts = data.missing.map(b => {
      const intensity = 0.45 + Math.min(0.55, (b.neighborCount4m || 0) * 0.12);
      return [b.coordinates[1], b.coordinates[0], intensity];
    });
    if (heatPts.length && L.heatLayer) {
      L.heatLayer(heatPts, { radius: 28, blur: 22, maxZoom: 20, minOpacity: 0.35 }).addTo(map);
    }

    for (const b of data.missing) {
      const r = 5 + Math.min(10, (b.neighborCount4m || 0) * 1.5);
      L.circleMarker([b.coordinates[1], b.coordinates[0]], {
        radius: r,
        color: "#991b1b",
        weight: 1,
        fillColor: "#dc2626",
        fillOpacity: 0.85
      }).bindPopup(
        "<strong>" + b.beaconId + "</strong><br/>" +
        (b.externalId || "") + "<br/>" +
        "neighbors@4m: " + (b.neighborCount4m || 0)
      ).addTo(map);
    }
  </script>
</body>
</html>`;
}

function main(): void {
  const pointrPath = process.env.POINTR_JSON ?? DEFAULT_POINTR;
  const bluedotPath = DEFAULT_BLUEDOT;

  if (!fs.existsSync(pointrPath)) {
    console.error(`Missing Pointr extract: ${pointrPath}\nRun: npm run extract`);
    process.exit(1);
  }
  if (!fs.existsSync(bluedotPath)) {
    console.error(`Missing Bluedot CSV: ${bluedotPath}`);
    process.exit(1);
  }

  const pointrDoc = JSON.parse(fs.readFileSync(pointrPath, "utf8")) as ExtractDocument;
  const allBeacons = (pointrDoc.results ?? []).filter(
    (r): r is BeaconRecord & { coordinates: number[] } =>
      Array.isArray(r.coordinates) && r.coordinates.length >= 2,
  );

  const { keys: bluedotKeys, deviceCounts, rows: bluedotRows } = parseBluedot(bluedotPath);

  const missing: BeaconRecord[] = [];
  const matched: BeaconRecord[] = [];
  for (const r of allBeacons) {
    const key =
      r.major != null && r.minor != null ? majorMinorKey(r.major, r.minor) : r.beaconId;
    if (bluedotKeys.has(key) || bluedotKeys.has(r.beaconId)) {
      matched.push({
        ...r,
        bluedotDeviceCount: deviceCounts.get(key) ?? deviceCounts.get(r.beaconId) ?? 1,
      });
    } else {
      missing.push({ ...r });
    }
  }

  const densities = neighborCount(missing, 4);
  missing.forEach((r, i) => {
    r.neighborCount4m = densities[i] ?? 0;
  });
  missing.sort((a, b) => a.beaconId.localeCompare(b.beaconId));

  const summary: CompareSummary = {
    pointrCount: allBeacons.length,
    bluedotUniqueMajorMinor: bluedotKeys.size,
    bluedotRows,
    matched: matched.length,
    missingFromBluedot: missing.length,
  };

  const payload: CompareDocument = {
    comparedAt: new Date().toISOString(),
    bluedotFile: bluedotPath,
    pointrFile: pointrPath,
    summary,
    missing,
    matched,
  };

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const outJson = path.join(OUT_DIR, "missing-from-bluedot.json");
  const outCsv = path.join(OUT_DIR, "missing-from-bluedot.csv");
  const outHtml = path.join(OUT_DIR, "missing-heatmap.html");

  fs.writeFileSync(outJson, JSON.stringify(payload, null, 2));

  const headers = [
    "beaconId",
    "major",
    "minor",
    "uuid",
    "externalId",
    "modularName",
    "aisleName",
    "vusionId",
    "lon",
    "lat",
    "neighborCount4m",
  ] as const;

  const lines = [
    headers.join(","),
    ...missing.map((r) => {
      const row: Record<(typeof headers)[number], unknown> = {
        beaconId: r.beaconId,
        major: r.major,
        minor: r.minor,
        uuid: r.uuid,
        externalId: r.externalId,
        modularName: r.modularName,
        aisleName: r.aisleName,
        vusionId: r.vusionId,
        lon: r.coordinates?.[0],
        lat: r.coordinates?.[1],
        neighborCount4m: r.neighborCount4m,
      };
      return headers.map((h) => csvEscape(row[h])).join(",");
    }),
  ];
  fs.writeFileSync(outCsv, lines.join("\n"));
  fs.writeFileSync(outHtml, buildHeatmapHtml({ missing, allBeacons, summary, boundsPoints: allBeacons }));

  console.log(JSON.stringify(summary, null, 2));
  console.log(`\nWrote:\n  ${outJson}\n  ${outCsv}\n  ${outHtml}`);
  console.log("\nMost clustered missing (neighbors within 4m):");
  for (const r of [...missing].sort((a, b) => (b.neighborCount4m ?? 0) - (a.neighborCount4m ?? 0)).slice(0, 8)) {
    console.log(`  ${r.beaconId}  ${r.externalId ?? ""}  n=${r.neighborCount4m ?? 0}`);
  }
}

main();
