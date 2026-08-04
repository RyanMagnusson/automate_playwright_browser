/** GeoJSON-ish Pointr ibeacon feature from the draft beacons API. */
export interface BeaconProperties {
  typeCode?: string;
  fid?: string;
  eid?: string;
  sid?: string;
  bid?: string;
  lvl?: number;
  major?: number;
  minor?: number;
  uuid?: string;
  modularName?: string;
  aisleName?: string;
  vusionId?: string;
  extra?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface BeaconFeature {
  type?: string;
  properties?: BeaconProperties;
  geometry?: {
    type?: string;
    coordinates?: number[];
  };
}

export interface BeaconFeatureCollection {
  type?: string;
  features?: BeaconFeature[];
}

/** Normalized beacon record written by extract / consumed by compare. */
export interface BeaconRecord {
  beaconId: string;
  typeCode: string | null;
  featureId: string | null;
  siteId: string | null;
  buildingId: string | null;
  major: number | null;
  minor: number | null;
  uuid: string | null;
  externalId: string | null;
  modularName: string | null;
  aisleName: string | null;
  vusionId: string | null;
  customFields: Record<string, unknown>;
  level: number | null;
  coordinates: number[] | null;
  screenshot?: string;
  neighborCount4m?: number;
  bluedotDeviceCount?: number;
}

export interface ExtractDocument {
  extractedAt: string;
  source: string;
  count: number;
  results: BeaconRecord[];
}

export interface CompareSummary {
  pointrCount: number;
  bluedotUniqueMajorMinor: number;
  bluedotRows: number;
  matched: number;
  missingFromBluedot: number;
}

export interface CompareDocument {
  comparedAt: string;
  bluedotFile: string;
  pointrFile: string;
  summary: CompareSummary;
  missing: BeaconRecord[];
  matched: BeaconRecord[];
}
