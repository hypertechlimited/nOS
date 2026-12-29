export type MapLayerId =
  | 'carto-voyager'
  | 'osm'
  | 'satellite'
  | 'satellite-hybrid'
  | 'carto-dark'
  | 'topo'
  | 'osm-hot';

export interface MapLayerDef {
  id: MapLayerId;
  label: string;
  shortLabel: string;
  attribution: string;
  maxZoom: number;
  hasLabelOverlay?: boolean;
  isSatellite?: boolean;
}

export const MAP_LAYERS: MapLayerDef[] = [
  {
    id: 'satellite',
    label: 'Satellite (Esri)',
    shortLabel: 'Satellite',
    attribution: 'Tiles © Esri World Imagery',
    maxZoom: 18,
    isSatellite: true,
  },
  {
    id: 'satellite-hybrid',
    label: 'Satellite Hybrid',
    shortLabel: 'Hybrid',
    attribution: '© Esri · Labels © CARTO / OSM',
    maxZoom: 18,
    hasLabelOverlay: true,
    isSatellite: true,
  },
  {
    id: 'osm',
    label: 'OSM Street',
    shortLabel: 'OSM',
    attribution: '© OpenStreetMap contributors',
    maxZoom: 18,
  },
  {
    id: 'carto-voyager',
    label: 'Voyager',
    shortLabel: 'Voyager',
    attribution: '© OpenStreetMap · CARTO',
    maxZoom: 18,
  },
  {
    id: 'topo',
    label: 'Topo Terrain',
    shortLabel: 'Topo',
    attribution: '© OpenTopoMap · OSM',
    maxZoom: 17,
  },
  {
    id: 'osm-hot',
    label: 'OSM Humanitarian',
    shortLabel: 'HOT',
    attribution: '© OpenStreetMap · HOT',
    maxZoom: 18,
  },
  {
    id: 'carto-dark',
    label: 'Night Dark',
    shortLabel: 'Dark',
    attribution: '© OpenStreetMap · CARTO',
    maxZoom: 18,
  },
];

export interface MapLandmark {
  id: string;
  name: string;
  region: string;
  lat: number;
  lon: number;
  zoom: number;
}

export const OFFLINE_LANDMARKS: MapLandmark[] = [
  { id: 'kathmandu', name: 'Kathmandu', region: 'Nepal · Bagmati', lat: 27.7172, lon: 85.324, zoom: 13 },
  { id: 'pokhara', name: 'Pokhara Lakeside', region: 'Nepal · Gandaki', lat: 28.2096, lon: 83.9856, zoom: 13 },
  { id: 'everest', name: 'Mount Everest (Sagarmatha)', region: 'Nepal · Solukhumbu', lat: 27.9881, lon: 86.925, zoom: 12 },
  { id: 'tokyo', name: 'Tokyo Station', region: 'Japan · Kanto', lat: 35.6812, lon: 139.7671, zoom: 14 },
  { id: 'london', name: 'London Westminster', region: 'UK · Greater London', lat: 51.5007, lon: -0.1246, zoom: 14 },
  { id: 'nyc', name: 'Manhattan Midtown', region: 'USA · New York', lat: 40.7549, lon: -73.984, zoom: 14 },
  { id: 'sf', name: 'San Francisco Bay', region: 'USA · California', lat: 37.7749, lon: -122.4194, zoom: 13 },
  { id: 'zurich', name: 'Zurich Old Town', region: 'Switzerland', lat: 47.3769, lon: 8.5417, zoom: 14 },
];

export const MAX_MERCATOR_LAT = 85.05112878;

export function clampZoom(z: number, min = 2, max = 18): number {
  return Math.max(min, Math.min(max, Math.round(z)));
}

export function clampLat(lat: number): number {
  if (!Number.isFinite(lat)) return 0;
  return Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
}

export function wrapLon(lon: number): number {
  if (!Number.isFinite(lon)) return 0;
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

export function clampPitch(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  return Math.max(0, Math.min(64, Math.round(deg)));
}

export function normalizeBearing(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  let norm = ((deg + 180) % 360 + 360) % 360 - 180;
  if (norm === -180) norm = 180;
  return Math.round(norm);
}

/**
 * Computes a compositor-friendly CSS 3D perspective transform for tilted OSM 3D map mode.
 */
export function buildMap3dTransform(enabled: boolean, pitchDeg: number, bearingDeg: number): string {
  if (!enabled) return 'none';
  const pitch = clampPitch(pitchDeg);
  const bearing = normalizeBearing(bearingDeg);
  const scale = pitch > 0 ? Number((1 + pitch * 0.0068).toFixed(3)) : 1;
  return `perspective(1080px) rotateX(${pitch}deg) rotateZ(${bearing}deg) scale(${scale})`;
}

/**
 * Web Mercator (EPSG:3857) projection to fractional XYZ tile coordinates.
 */
export function lonLatToTileFloat(lon: number, lat: number, zoom: number): { x: number; y: number } {
  const n = Math.pow(2, zoom);
  const wLon = wrapLon(lon);
  const cLat = clampLat(lat);
  const latRad = (cLat * Math.PI) / 180;
  const x = ((wLon + 180) / 360) * n;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { x, y };
}

/**
 * Inverse Web Mercator projection from fractional XYZ tile coordinates back to lon/lat.
 */
export function tileToLonLat(tileX: number, tileY: number, zoom: number): { lon: number; lat: number } {
  const n = Math.pow(2, zoom);
  const lon = wrapLon((tileX / n) * 360 - 180);
  const clampedY = Math.max(0, Math.min(n, tileY));
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * clampedY) / n)));
  const lat = clampLat((latRad * 180) / Math.PI);
  return { lon, lat };
}

/**
 * Builds a free open-web XYZ tile URL with wrapped X and bounded Y.
 */
export function buildTileUrl(layer: MapLayerId, zoom: number, tileX: number, tileY: number): string {
  const n = Math.pow(2, zoom);
  if (tileY < 0 || tileY >= n) return '';
  const wx = ((tileX % n) + n) % n;
  const sub = ['a', 'b', 'c'][Math.abs(wx + tileY) % 3];
  switch (layer) {
    case 'satellite':
    case 'satellite-hybrid':
      return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${tileY}/${wx}`;
    case 'osm':
      return `https://tile.openstreetmap.org/${zoom}/${wx}/${tileY}.png`;
    case 'osm-hot':
      return `https://${sub}.tile.openstreetmap.fr/hot/${zoom}/${wx}/${tileY}.png`;
    case 'carto-dark':
      return `https://${sub}.basemaps.cartocdn.com/dark_all/${zoom}/${wx}/${tileY}.png`;
    case 'topo':
      return `https://${sub}.tile.opentopomap.org/${zoom}/${wx}/${tileY}.png`;
    case 'carto-voyager':
    default:
      return `https://${sub}.basemaps.cartocdn.com/rastertiles/voyager/${zoom}/${wx}/${tileY}.png`;
  }
}

/**
 * Optional transparent label overlay tile URL for hybrid Satellite view.
 */
export function buildLabelOverlayUrl(layer: MapLayerId, zoom: number, tileX: number, tileY: number): string {
  if (layer !== 'satellite-hybrid') return '';
  const n = Math.pow(2, zoom);
  if (tileY < 0 || tileY >= n) return '';
  const wx = ((tileX % n) + n) % n;
  const sub = ['a', 'b', 'c'][Math.abs(wx + tileY) % 3];
  return `https://${sub}.basemaps.cartocdn.com/rastertiles/voyager_only_labels/${zoom}/${wx}/${tileY}.png`;
}

/**
 * Great-circle Haversine distance in kilometers.
 */
export function haversineKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function formatDistanceKm(km: number): string {
  if (!Number.isFinite(km) || km < 0) return '0 m';
  if (km < 1) return `${Math.round(km * 1000)} m`;
  if (km < 100) return `${km.toFixed(2)} km`;
  return `${Math.round(km).toLocaleString()} km`;
}

export interface OsmBuildingBlock {
  id: string;
  lat: number;
  lon: number;
  widthPx: number;
  depthPx: number;
  heightPx: number;
  name?: string;
}

/**
 * Deterministic lightweight 3D skyline prism markers positioned relative to a city center
 * so OSM 3D mode always gives rich depth perception even offline or between Overpass calls.
 */
export function generateCityExtrusionMarkers(centerLat: number, centerLon: number): OsmBuildingBlock[] {
  const seed = Math.abs(Math.round(centerLat * 1000 + centerLon * 100));
  const offsets: Array<[number, number, number, number, number]> = [
    [0.0012, -0.0015, 20, 16, 42],
    [-0.0018, 0.0009, 24, 18, 36],
    [0.0024, 0.0018, 18, 18, 54],
    [-0.0009, -0.0024, 22, 14, 30],
    [0.0005, 0.0026, 26, 16, 48],
    [-0.0029, -0.0012, 18, 22, 34],
    [0.0031, -0.0006, 20, 16, 60],
    [-0.0021, 0.0027, 22, 20, 28],
    [0.0016, -0.0031, 16, 16, 44],
    [-0.0004, 0.0011, 18, 14, 66],
    [0.0028, 0.0004, 24, 16, 38],
    [-0.0034, 0.0014, 20, 18, 46],
  ];
  return offsets.map(([dLat, dLon, w, d, h], idx) => {
    const jitter = ((seed + idx * 37) % 15) - 7;
    return {
      id: `b3d-${idx}`,
      lat: clampLat(centerLat + dLat),
      lon: wrapLon(centerLon + dLon),
      widthPx: w + Math.round(jitter * 0.4),
      depthPx: d + Math.round(jitter * 0.3),
      heightPx: Math.max(18, h + jitter * 2),
    };
  });
}
