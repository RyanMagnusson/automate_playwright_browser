import type { BeaconFeature, BeaconProperties, BeaconRecord } from "./types.js";
import { KNOWN_EXTRA_FIELDS } from "./config.js";

export function beaconListId(props: BeaconProperties): string | null {
  const { major, minor } = props;
  if (major == null || minor == null) return null;
  return `${major}X${minor}`;
}

export function isTargetId(id: string | null | undefined): id is string {
  return typeof id === "string" && /^1X1\d{3}$/.test(id);
}

export function toRecord(feature: BeaconFeature): BeaconRecord | null {
  const p = feature.properties ?? {};
  const beaconId = beaconListId(p);
  if (!beaconId) return null;

  const extra =
    p.extra && typeof p.extra === "object" && !Array.isArray(p.extra)
      ? (p.extra as Record<string, unknown>)
      : {};

  const customFields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(extra)) {
    if (KNOWN_EXTRA_FIELDS.has(key)) continue;
    customFields[key] = value;
  }

  const modularName =
    p.modularName ?? (typeof extra.modularName === "string" ? extra.modularName : null);
  const aisleName = p.aisleName ?? (typeof extra.aisleName === "string" ? extra.aisleName : null);
  const vusionId = p.vusionId ?? (typeof extra.vusionId === "string" ? extra.vusionId : null);

  return {
    beaconId,
    typeCode: p.typeCode ?? null,
    featureId: p.fid ?? null,
    siteId: p.sid ?? null,
    buildingId: p.bid ?? null,
    major: p.major ?? null,
    minor: p.minor ?? null,
    uuid: p.uuid ?? null,
    externalId: p.eid ?? null,
    modularName,
    aisleName,
    vusionId,
    customFields,
    level: p.lvl ?? null,
    coordinates: feature.geometry?.coordinates ?? null,
  };
}

export function csvEscape(value: unknown): string {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

export function majorMinorKey(major: number, minor: number): string {
  return `${major}X${minor}`;
}
