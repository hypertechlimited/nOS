import { apiFetch } from './api';
import { isStaticMode } from './staticMode';
import { vfsReadJson } from './vfs';
import type { WeatherSettings } from '../types/os';

export type WeatherIconKind =
  | 'clear-day'
  | 'clear-night'
  | 'partly-day'
  | 'partly-night'
  | 'cloudy'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'snow'
  | 'thunder';

export interface WeatherCurrent {
  temperature: number;
  feelsLike: number;
  humidity: number;
  windSpeed: number;
  precipitation: number;
  precipitationProbability: number | null;
  weatherCode: number;
  isDay: boolean;
  time: string;
}

export interface WeatherHourly {
  time: string;
  temperature: number;
  precipitationProbability: number | null;
  weatherCode: number;
  isDay: boolean;
}

export interface WeatherDaily {
  date: string;
  weatherCode: number;
  tempMax: number;
  tempMin: number;
  precipitationProbabilityMax: number | null;
}

export interface WeatherForecast {
  latitude: number;
  longitude: number;
  timezone: string;
  unit: 'c' | 'f';
  windUnit: 'km/h' | 'mph';
  fetchedAt: number;
  stale: boolean;
  current: WeatherCurrent;
  hourly: WeatherHourly[];
  daily: WeatherDaily[];
}

export interface WeatherPlaceResult {
  name: string;
  admin1?: string;
  country: string;
  latitude: number;
  longitude: number;
  timezone?: string;
}

export interface SavedMapPlaceLite {
  id: string;
  name: string;
  lat: number;
  lon: number;
  note?: string;
}

const WEATHER_CACHE_KEY = 'nos:weather:cache:v1';
const MAPS_PLACES_VFS_PATH = 'home:/.nos/map-places.json';
const MAPS_PLACES_LS_KEY = 'nos.maps.places.v1';

const DEFAULT_MAP_PLACES: SavedMapPlaceLite[] = [
  { id: 'pl-ktm', name: 'Kathmandu', lat: 27.7172, lon: 85.324, note: 'Nepal capital valley' },
  { id: 'pl-everest', name: 'Sagarmatha (Everest)', lat: 27.9881, lon: 86.925, note: 'Himalayas' },
];

export function describeWeatherCode(code: number, isDay = true): { label: string; icon: WeatherIconKind } {
  if (code === 0) return { label: 'Clear sky', icon: isDay ? 'clear-day' : 'clear-night' };
  if (code === 1) return { label: 'Mainly clear', icon: isDay ? 'partly-day' : 'partly-night' };
  if (code === 2) return { label: 'Partly cloudy', icon: isDay ? 'partly-day' : 'partly-night' };
  if (code === 3) return { label: 'Overcast', icon: 'cloudy' };
  if (code === 45 || code === 48) return { label: 'Foggy', icon: 'fog' };
  if (code >= 51 && code <= 57) return { label: 'Drizzle', icon: 'drizzle' };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { label: 'Rain', icon: 'rain' };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { label: 'Snow', icon: 'snow' };
  if (code >= 95 && code <= 99) return { label: 'Thunderstorm', icon: 'thunder' };
  return { label: 'Variable', icon: 'cloudy' };
}

export function formatTemp(value: number, showUnit = false, unit: 'c' | 'f' = 'c'): string {
  const rounded = Math.round(value);
  return showUnit ? `${rounded}°${unit.toUpperCase()}` : `${rounded}°`;
}

export function formatHourLabel(isoTime: string, idx: number): string {
  if (idx === 0) return 'Now';
  const match = isoTime.match(/T(\d{2}):/);
  if (!match) return isoTime;
  return `${match[1]}:00`;
}

export function formatDayLabel(isoDate: string, idx: number): string {
  if (idx === 0) return 'Today';
  const parsed = new Date(`${isoDate}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString([], { weekday: 'short' });
}

function cacheKeyFor(lat: number, lon: number, unit: 'c' | 'f'): string {
  return `${Math.round(lat * 100) / 100},${Math.round(lon * 100) / 100}:${unit}`;
}

export function readWeatherCache(lat: number, lon: number, unit: 'c' | 'f'): WeatherForecast | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(WEATHER_CACHE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, WeatherForecast>;
    const entry = map[cacheKeyFor(lat, lon, unit)];
    return entry && typeof entry === 'object' && entry.current ? entry : null;
  } catch {
    return null;
  }
}

export function writeWeatherCache(forecast: WeatherForecast): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(WEATHER_CACHE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, WeatherForecast>) : {};
    const key = cacheKeyFor(forecast.latitude, forecast.longitude, forecast.unit);
    map[key] = forecast;
    const keys = Object.keys(map);
    if (keys.length > 8) {
      delete map[keys[0]];
    }
    localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota issues
  }
}

function normalizeStaticForecast(data: Record<string, unknown>, unit: 'c' | 'f', lat: number, lon: number): WeatherForecast {
  const cur = (data.current && typeof data.current === 'object' ? data.current : {}) as Record<string, unknown>;
  const hourly = (data.hourly && typeof data.hourly === 'object' ? data.hourly : {}) as Record<string, unknown>;
  const daily = (data.daily && typeof data.daily === 'object' ? data.daily : {}) as Record<string, unknown>;

  const hTimes = Array.isArray(hourly.time) ? hourly.time : [];
  const hTemps = Array.isArray(hourly.temperature_2m) ? hourly.temperature_2m : [];
  const hPrecip = Array.isArray(hourly.precipitation_probability) ? hourly.precipitation_probability : [];
  const hCodes = Array.isArray(hourly.weather_code) ? hourly.weather_code : [];
  const hIsDay = Array.isArray(hourly.is_day) ? hourly.is_day : [];

  const curTime = typeof cur.time === 'string' ? cur.time : '';
  const startIdx = Math.max(
    0,
    hTimes.findIndex((t) => typeof t === 'string' && t.slice(0, 13) >= curTime.slice(0, 13))
  );

  const normHourly: WeatherHourly[] = [];
  for (let i = startIdx; i < Math.min(hTimes.length, startIdx + 12); i++) {
    if (typeof hTimes[i] !== 'string') continue;
    normHourly.push({
      time: hTimes[i] as string,
      temperature: Number(hTemps[i] ?? 0),
      precipitationProbability: hPrecip[i] == null ? null : Number(hPrecip[i]),
      weatherCode: Number(hCodes[i] ?? 0),
      isDay: hIsDay[i] === undefined ? true : Number(hIsDay[i]) !== 0,
    });
  }

  const dTimes = Array.isArray(daily.time) ? daily.time : [];
  const dCodes = Array.isArray(daily.weather_code) ? daily.weather_code : [];
  const dMax = Array.isArray(daily.temperature_2m_max) ? daily.temperature_2m_max : [];
  const dMin = Array.isArray(daily.temperature_2m_min) ? daily.temperature_2m_min : [];
  const dPrecip = Array.isArray(daily.precipitation_probability_max) ? daily.precipitation_probability_max : [];

  const normDaily: WeatherDaily[] = [];
  for (let i = 0; i < Math.min(dTimes.length, 5); i++) {
    if (typeof dTimes[i] !== 'string') continue;
    normDaily.push({
      date: dTimes[i] as string,
      weatherCode: Number(dCodes[i] ?? 0),
      tempMax: Number(dMax[i] ?? 0),
      tempMin: Number(dMin[i] ?? 0),
      precipitationProbabilityMax: dPrecip[i] == null ? null : Number(dPrecip[i]),
    });
  }

  return {
    latitude: Number(data.latitude ?? lat),
    longitude: Number(data.longitude ?? lon),
    timezone: typeof data.timezone === 'string' ? data.timezone : 'UTC',
    unit,
    windUnit: unit === 'f' ? 'mph' : 'km/h',
    fetchedAt: Date.now(),
    stale: false,
    current: {
      temperature: Number(cur.temperature_2m ?? 0),
      feelsLike: Number(cur.apparent_temperature ?? cur.temperature_2m ?? 0),
      humidity: Math.round(Number(cur.relative_humidity_2m ?? 0)),
      windSpeed: Number(cur.wind_speed_10m ?? 0),
      precipitation: Number(cur.precipitation ?? 0),
      precipitationProbability: normHourly[0]?.precipitationProbability ?? null,
      weatherCode: Number(cur.weather_code ?? 0),
      isDay: cur.is_day === undefined ? true : Number(cur.is_day) !== 0,
      time: curTime,
    },
    hourly: normHourly,
    daily: normDaily,
  };
}

export async function loadWeatherForecast(
  prefs: Pick<WeatherSettings, 'lat' | 'lon' | 'unit'>,
  opts?: { forceFresh?: boolean }
): Promise<WeatherForecast> {
  const cached = readWeatherCache(prefs.lat, prefs.lon, prefs.unit);
  if (!opts?.forceFresh && cached && Date.now() - cached.fetchedAt < 10 * 60 * 1000) {
    return cached;
  }

  try {
    let forecast: WeatherForecast;
    if (isStaticMode()) {
      const url = new URL('https://api.open-meteo.com/v1/forecast');
      url.searchParams.set('latitude', String(prefs.lat));
      url.searchParams.set('longitude', String(prefs.lon));
      url.searchParams.set(
        'current',
        'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,is_day,wind_speed_10m'
      );
      url.searchParams.set('hourly', 'temperature_2m,precipitation_probability,weather_code,is_day');
      url.searchParams.set(
        'daily',
        'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max'
      );
      url.searchParams.set('temperature_unit', prefs.unit === 'f' ? 'fahrenheit' : 'celsius');
      url.searchParams.set('wind_speed_unit', prefs.unit === 'f' ? 'mph' : 'kmh');
      url.searchParams.set('timezone', 'auto');
      url.searchParams.set('forecast_days', '6');
      const res = await fetch(url.toString(), { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const raw = (await res.json()) as Record<string, unknown>;
      forecast = normalizeStaticForecast(raw, prefs.unit, prefs.lat, prefs.lon);
    } else {
      const q = new URLSearchParams({
        lat: String(prefs.lat),
        lon: String(prefs.lon),
        unit: prefs.unit,
      });
      forecast = await apiFetch<WeatherForecast>(`/api/weather?${q.toString()}`);
    }
    writeWeatherCache(forecast);
    return forecast;
  } catch (err) {
    if (cached) {
      return { ...cached, stale: true };
    }
    throw err instanceof Error ? err : new Error('Unable to load weather forecast.');
  }
}

export async function searchCities(query: string): Promise<WeatherPlaceResult[]> {
  const cleaned = query.trim();
  if (cleaned.length < 2) return [];
  if (isStaticMode()) {
    const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
    url.searchParams.set('name', cleaned);
    url.searchParams.set('count', '6');
    url.searchParams.set('language', 'en');
    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return [];
    const data = (await res.json()) as { results?: WeatherPlaceResult[] };
    return Array.isArray(data.results) ? data.results.slice(0, 6) : [];
  }
  const resp = await apiFetch<{ results: WeatherPlaceResult[] }>(
    `/api/weather/geocode?q=${encodeURIComponent(cleaned)}`
  );
  return Array.isArray(resp.results) ? resp.results : [];
}

export async function loadSavedMapPlaces(): Promise<SavedMapPlaceLite[]> {
  const sanitize = (list: unknown): SavedMapPlaceLite[] => {
    if (!Array.isArray(list)) return [];
    return list
      .filter((item): item is SavedMapPlaceLite => {
        if (!item || typeof item !== 'object') return false;
        const r = item as Record<string, unknown>;
        return (
          typeof r.name === 'string' &&
          typeof r.lat === 'number' &&
          Number.isFinite(r.lat) &&
          typeof r.lon === 'number' &&
          Number.isFinite(r.lon)
        );
      })
      .map((item, idx) => ({
        id: typeof item.id === 'string' && item.id ? item.id : `place-${idx}`,
        name: item.name,
        lat: item.lat,
        lon: item.lon,
        note: typeof item.note === 'string' ? item.note : undefined,
      }));
  };

  try {
    const fromVfs = await vfsReadJson<SavedMapPlaceLite[]>(MAPS_PLACES_VFS_PATH, []);
    const valid = sanitize(fromVfs);
    if (valid.length > 0) return valid;
  } catch {
    // Fall through to localStorage
  }

  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(MAPS_PLACES_LS_KEY);
      if (raw) {
        const valid = sanitize(JSON.parse(raw));
        if (valid.length > 0) return valid;
      }
    } catch {
      // Ignore parse error
    }
  }

  return DEFAULT_MAP_PLACES;
}
