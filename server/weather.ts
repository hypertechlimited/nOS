export type WeatherUnit = 'c' | 'f';

export interface NormalizedWeatherCurrent {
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

export interface NormalizedWeatherHourly {
  time: string;
  temperature: number;
  precipitationProbability: number | null;
  weatherCode: number;
  isDay: boolean;
}

export interface NormalizedWeatherDaily {
  date: string;
  weatherCode: number;
  tempMax: number;
  tempMin: number;
  precipitationProbabilityMax: number | null;
}

export interface NormalizedWeatherForecast {
  latitude: number;
  longitude: number;
  timezone: string;
  unit: WeatherUnit;
  windUnit: 'km/h' | 'mph';
  fetchedAt: number;
  stale: boolean;
  current: NormalizedWeatherCurrent;
  hourly: NormalizedWeatherHourly[];
  daily: NormalizedWeatherDaily[];
}

export interface NormalizedGeoResult {
  name: string;
  admin1?: string;
  country: string;
  latitude: number;
  longitude: number;
  timezone?: string;
}

const FORECAST_HOST = 'https://api.open-meteo.com/v1/forecast';
const GEOCODE_HOST = 'https://geocoding-api.open-meteo.com/v1/search';

const FORECAST_TTL_MS = 10 * 60 * 1000; // 10 minutes
const GEOCODE_TTL_MS = 60 * 60 * 1000; // 1 hour
const REQUEST_TIMEOUT_MS = 8000;
const MAX_CACHE_ENTRIES = 120;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  storedAt: number;
}

const forecastCache = new Map<string, CacheEntry<NormalizedWeatherForecast>>();
const geocodeCache = new Map<string, CacheEntry<NormalizedGeoResult[]>>();

function setBoundedCache<T>(map: Map<string, CacheEntry<T>>, key: string, value: T, ttlMs: number) {
  if (map.size >= MAX_CACHE_ENTRIES && !map.has(key)) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) {
      map.delete(oldestKey);
    }
  }
  const now = Date.now();
  map.set(key, { value, expiresAt: now + ttlMs, storedAt: now });
}

export function validateCoordinates(rawLat: unknown, rawLon: unknown): { lat: number; lon: number } | null {
  const latStr = typeof rawLat === 'string' ? rawLat.trim() : typeof rawLat === 'number' ? String(rawLat) : '';
  const lonStr = typeof rawLon === 'string' ? rawLon.trim() : typeof rawLon === 'number' ? String(rawLon) : '';
  if (!latStr || !lonStr) return null;

  const lat = Number(latStr);
  const lon = Number(lonStr);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;

  return { lat, lon };
}

export function normalizeWeatherUnit(raw: unknown): WeatherUnit {
  return String(raw || '').toLowerCase() === 'f' ? 'f' : 'c';
}

export function sanitizeGeocodeQuery(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  // Strip ASCII control characters and collapse whitespace
  let filtered = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code >= 32 && code !== 127) {
      filtered += raw[i];
    }
  }
  const cleaned = filtered.replace(/\s+/g, ' ').trim();
  if (cleaned.length < 2 || cleaned.length > 80) return null;
  return cleaned;
}

function asFiniteNumber(val: unknown, fallback = 0): number {
  const num = Number(val);
  return Number.isFinite(num) ? num : fallback;
}

function asNullableNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

export function normalizeOpenMeteoForecast(
  payload: unknown,
  unit: WeatherUnit,
  fallbackLat: number,
  fallbackLon: number,
  now = Date.now()
): NormalizedWeatherForecast {
  const obj = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
  const current = (obj.current && typeof obj.current === 'object' ? obj.current : {}) as Record<string, unknown>;
  const hourly = (obj.hourly && typeof obj.hourly === 'object' ? obj.hourly : {}) as Record<string, unknown>;
  const daily = (obj.daily && typeof obj.daily === 'object' ? obj.daily : {}) as Record<string, unknown>;

  const hourlyTimes = Array.isArray(hourly.time) ? hourly.time : [];
  const hourlyTemps = Array.isArray(hourly.temperature_2m) ? hourly.temperature_2m : [];
  const hourlyPrecip = Array.isArray(hourly.precipitation_probability) ? hourly.precipitation_probability : [];
  const hourlyCodes = Array.isArray(hourly.weather_code) ? hourly.weather_code : [];
  const hourlyIsDay = Array.isArray(hourly.is_day) ? hourly.is_day : [];

  const currentTimeStr = typeof current.time === 'string' ? current.time : '';
  const currentHourPrefix = currentTimeStr.slice(0, 13);
  let startIdx = hourlyTimes.findIndex((t) => typeof t === 'string' && t.slice(0, 13) >= currentHourPrefix);
  if (startIdx < 0) startIdx = 0;

  const normalizedHourly: NormalizedWeatherHourly[] = [];
  for (let i = startIdx; i < Math.min(hourlyTimes.length, startIdx + 12); i++) {
    const t = hourlyTimes[i];
    if (typeof t !== 'string') continue;
    normalizedHourly.push({
      time: t,
      temperature: asFiniteNumber(hourlyTemps[i], 0),
      precipitationProbability: asNullableNumber(hourlyPrecip[i]),
      weatherCode: asFiniteNumber(hourlyCodes[i], 0),
      isDay: hourlyIsDay[i] === undefined ? true : Number(hourlyIsDay[i]) !== 0,
    });
  }

  const dailyTimes = Array.isArray(daily.time) ? daily.time : [];
  const dailyCodes = Array.isArray(daily.weather_code) ? daily.weather_code : [];
  const dailyMax = Array.isArray(daily.temperature_2m_max) ? daily.temperature_2m_max : [];
  const dailyMin = Array.isArray(daily.temperature_2m_min) ? daily.temperature_2m_min : [];
  const dailyPrecip = Array.isArray(daily.precipitation_probability_max)
    ? daily.precipitation_probability_max
    : [];

  const normalizedDaily: NormalizedWeatherDaily[] = [];
  for (let i = 0; i < Math.min(dailyTimes.length, 5); i++) {
    const d = dailyTimes[i];
    if (typeof d !== 'string') continue;
    normalizedDaily.push({
      date: d,
      weatherCode: asFiniteNumber(dailyCodes[i], 0),
      tempMax: asFiniteNumber(dailyMax[i], 0),
      tempMin: asFiniteNumber(dailyMin[i], 0),
      precipitationProbabilityMax: asNullableNumber(dailyPrecip[i]),
    });
  }

  const currentPrecipProb =
    normalizedHourly.length > 0 ? normalizedHourly[0].precipitationProbability : null;

  return {
    latitude: asFiniteNumber(obj.latitude, fallbackLat),
    longitude: asFiniteNumber(obj.longitude, fallbackLon),
    timezone: typeof obj.timezone === 'string' && obj.timezone ? obj.timezone : 'UTC',
    unit,
    windUnit: unit === 'f' ? 'mph' : 'km/h',
    fetchedAt: now,
    stale: false,
    current: {
      temperature: asFiniteNumber(current.temperature_2m, 0),
      feelsLike: asFiniteNumber(current.apparent_temperature, asFiniteNumber(current.temperature_2m, 0)),
      humidity: Math.max(0, Math.min(100, Math.round(asFiniteNumber(current.relative_humidity_2m, 0)))),
      windSpeed: Math.max(0, asFiniteNumber(current.wind_speed_10m, 0)),
      precipitation: Math.max(0, asFiniteNumber(current.precipitation, 0)),
      precipitationProbability: currentPrecipProb,
      weatherCode: asFiniteNumber(current.weather_code, 0),
      isDay: current.is_day === undefined ? true : Number(current.is_day) !== 0,
      time: currentTimeStr,
    },
    hourly: normalizedHourly,
    daily: normalizedDaily,
  };
}

export function normalizeOpenMeteoGeocode(payload: unknown): NormalizedGeoResult[] {
  const obj = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
  const results = Array.isArray(obj.results) ? obj.results : [];
  const out: NormalizedGeoResult[] = [];
  for (const item of results) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const coords = validateCoordinates(rec.latitude, rec.longitude);
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    const country = typeof rec.country === 'string' ? rec.country.trim() : '';
    if (!coords || !name) continue;
    out.push({
      name,
      admin1: typeof rec.admin1 === 'string' && rec.admin1.trim() ? rec.admin1.trim() : undefined,
      country: country || 'Unknown',
      latitude: coords.lat,
      longitude: coords.lon,
      timezone: typeof rec.timezone === 'string' && rec.timezone.trim() ? rec.timezone.trim() : undefined,
    });
    if (out.length >= 6) break;
  }
  return out;
}

export async function fetchWeatherForecast(
  lat: number,
  lon: number,
  unit: WeatherUnit
): Promise<NormalizedWeatherForecast> {
  const roundedLat = Math.round(lat * 100) / 100;
  const roundedLon = Math.round(lon * 100) / 100;
  const cacheKey = `${roundedLat},${roundedLon}:${unit}`;
  const cached = forecastCache.get(cacheKey);
  const now = Date.now();

  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  const url = new URL(FORECAST_HOST);
  url.searchParams.set('latitude', String(lat));
  url.searchParams.set('longitude', String(lon));
  url.searchParams.set(
    'current',
    'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,is_day,wind_speed_10m'
  );
  url.searchParams.set(
    'hourly',
    'temperature_2m,precipitation_probability,weather_code,is_day'
  );
  url.searchParams.set(
    'daily',
    'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max'
  );
  url.searchParams.set('temperature_unit', unit === 'f' ? 'fahrenheit' : 'celsius');
  url.searchParams.set('wind_speed_unit', unit === 'f' ? 'mph' : 'kmh');
  url.searchParams.set('timezone', 'auto');
  url.searchParams.set('forecast_days', '6');

  try {
    const res = await fetch(url.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`Weather provider responded with HTTP ${res.status}.`);
    }
    const data = await res.json();
    const normalized = normalizeOpenMeteoForecast(data, unit, lat, lon, now);
    setBoundedCache(forecastCache, cacheKey, normalized, FORECAST_TTL_MS);
    return normalized;
  } catch (err) {
    if (cached) {
      return { ...cached.value, stale: true };
    }
    throw err instanceof Error ? err : new Error('Unable to fetch weather forecast.');
  }
}

export async function searchWeatherLocations(query: string): Promise<NormalizedGeoResult[]> {
  const key = query.toLowerCase();
  const cached = geocodeCache.get(key);
  const now = Date.now();
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  const url = new URL(GEOCODE_HOST);
  url.searchParams.set('name', query);
  url.searchParams.set('count', '6');
  url.searchParams.set('language', 'en');

  try {
    const res = await fetch(url.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`Geocoding provider responded with HTTP ${res.status}.`);
    }
    const data = await res.json();
    const results = normalizeOpenMeteoGeocode(data);
    setBoundedCache(geocodeCache, key, results, GEOCODE_TTL_MS);
    return results;
  } catch (err) {
    if (cached) {
      return cached.value;
    }
    throw err instanceof Error ? err : new Error('Unable to search locations.');
  }
}
