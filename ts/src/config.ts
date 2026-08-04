export const CLIENT_ID = "83efe55e-7755-46af-92f4-6442498d1928";
export const SITE_ID = "ac561e35-5a68-4181-9e16-eededacddcae";
export const BUILDING_ID = "5de913dc-385f-4206-8603-4d4477bdcf4b";

export const BEACONS_API =
  process.env.BEACONS_API ??
  `https://vusion-demo.pointr.cloud/api/v9/content/draft/clients/${CLIENT_ID}/sites/${SITE_ID}/beacons`;

export const BEACONS_PAGE =
  process.env.BEACONS_URL ??
  `https://vusion-demo.pointr.cloud/cms/content/clients/${CLIENT_ID}/sites/${SITE_ID}/buildings/${BUILDING_ID}/levels/0/beacons`;

export const KNOWN_EXTRA_FIELDS: ReadonlySet<string> = new Set([
  "modularName",
  "aisleName",
  "vusionId",
]);


export function chromeProfileDir(homedir: string): string {
  return (
    process.env.CHROME_PROFILE_DIR ??
    `${homedir}/Library/Application Support/Google/Chrome-CDP`
  );
}

export function parseLimit(raw: string | undefined): number {
  if (!raw) return Number.POSITIVE_INFINITY;
  const n = Number(raw);
  return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
}
