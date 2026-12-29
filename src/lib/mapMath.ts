export type MapLayerId = 'carto-voyager' | 'osm' | 'carto-dark' | 'topo';

export interface MapLayerDef {
  id: MapLayerId;
  label: string;
  attribution: string;
  maxZoom: number;
}

export const MAP_LAYERS: MapLayerDef[] = [
  {
    id: 'carto-voyager',
    label: 'Voyager',
    attribution: '© OpenStreetMap · CARTO',
    maxZoom: 18,
  },
  {
    id: 'osm',
    label: 'OSM Street',
    attribution: '© OpenStreetMap contributors',
    maxZoom: 18,
  },
  {
    id: 'carto-dark',
    label: 'Night Dark',
    attribution: '© OpenStreetMap · CARTO',
    maxZoom: 18,
  },
  {
    id: 'topo',
    label: 'Topo Terrain',
    attribution: '© OpenTopoMap · OSM',
    maxZoom: 17,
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
  { id: 'tokyo', name: 'Tokyo Station', region: 'Japan · Kanto', lat: 35.6812, lon: 139.7671, zoom: 13 },
  { id: 'london', name: 'London Westminster', region: 'UK · Greater London', lat: 51.5007, lon: -0.1246, zoom: 13 },
  { id: 'nyc', name: 'Manhattan Midtown', region: 'USA · New York', lat: 40.7549, lon: -73.984, zoom: 13 },
  { id: 'sf', name: 'San Francisco Bay', region: 'USA · California', lat: 37.7749, lon: -122.4194, zoom: 12 },
  { id: 'zurich', name: 'Zurich Old Town', region: 'Switzerland', lat: 47.3769, lon: 8.5417, zoom: 13 },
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
 * Builds an open-web XYZ tile URL with wrapped X and bounded Y.
 */
export function buildTileUrl(layer: MapLayerId, zoom: number, tileX: number, tileY: number): string {
  const n = Math.pow(2, zoom);
  if (tileY < 0 || tileY >= n) return '';
  const wx = ((tileX % n) + n) % n;
  const sub = ['a', 'b', 'c'][Math.abs(wx + tileY) % 3];
  switch (layer) {
    case 'osm':
      return `https://tile.openstreetmap.org/${zoom}/${wx}/${tileY}.png`;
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
