import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudMoon,
  CloudRain,
  CloudSnow,
  CloudSun,
  Droplets,
  MapPin,
  Moon,
  Navigation,
  RefreshCw,
  Search,
  Sun,
  Thermometer,
  Wind,
} from 'lucide-react';
import { privacyMonitor } from '../../services/privacyMonitor';
import {
  describeWeatherCode,
  formatDayLabel,
  formatHourLabel,
  formatTemp,
  loadSavedMapPlaces,
  loadWeatherForecast,
  readWeatherCache,
  searchCities,
  type SavedMapPlaceLite,
  type WeatherForecast,
  type WeatherIconKind,
  type WeatherPlaceResult,
} from '../../lib/weather';
import { DEFAULT_WEATHER, type UserSettings, type WeatherSettings } from '../../types/os';

interface WeatherWidgetProps {
  open: boolean;
  onToggle: () => void;
  weatherSettings?: WeatherSettings;
  onUpdateSettings: (patch: Partial<UserSettings>) => Promise<void>;
  onNotify: (message: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

const WeatherIcon: React.FC<{ kind: WeatherIconKind; className?: string }> = ({ kind, className = 'h-4 w-4' }) => {
  switch (kind) {
    case 'clear-day':
      return <Sun className={`${className} text-amber-300`} />;
    case 'clear-night':
      return <Moon className={`${className} text-sky-200`} />;
    case 'partly-day':
      return <CloudSun className={`${className} text-amber-200`} />;
    case 'partly-night':
      return <CloudMoon className={`${className} text-sky-200`} />;
    case 'fog':
      return <CloudFog className={`${className} text-slate-300`} />;
    case 'drizzle':
      return <CloudDrizzle className={`${className} text-sky-300`} />;
    case 'rain':
      return <CloudRain className={`${className} text-sky-400`} />;
    case 'snow':
      return <CloudSnow className={`${className} text-cyan-100`} />;
    case 'thunder':
      return <CloudLightning className={`${className} text-yellow-300`} />;
    case 'cloudy':
    default:
      return <Cloud className={`${className} text-slate-300`} />;
  }
};

export const WeatherWidget: React.FC<WeatherWidgetProps> = ({
  open,
  onToggle,
  weatherSettings,
  onUpdateSettings,
  onNotify,
}) => {
  const prefs: WeatherSettings = {
    ...DEFAULT_WEATHER,
    ...(weatherSettings || {}),
  };

  const [forecast, setForecast] = useState<WeatherForecast | null>(() =>
    readWeatherCache(prefs.lat, prefs.lon, prefs.unit)
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<WeatherPlaceResult[]>([]);
  const [mapPlaces, setMapPlaces] = useState<SavedMapPlaceLite[]>([]);
  const [locating, setLocating] = useState(false);

  const fetchForecast = useCallback(
    async (forceFresh = false) => {
      setLoading(true);
      setError(null);
      try {
        const next = await loadWeatherForecast(prefs, { forceFresh });
        setForecast(next);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Weather unavailable.');
      } finally {
        setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [prefs.lat, prefs.lon, prefs.unit]
  );

  // Initial load + periodic refresh every 15 minutes
  useEffect(() => {
    void fetchForecast(false);
    const id = window.setInterval(() => {
      void fetchForecast(true);
    }, 15 * 60 * 1000);
    return () => window.clearInterval(id);
  }, [fetchForecast]);

  // Refresh saved Maps places whenever picker opens
  useEffect(() => {
    if (!open || !pickerOpen) return;
    let cancelled = false;
    void loadSavedMapPlaces().then((places) => {
      if (!cancelled) setMapPlaces(places);
    });
    return () => {
      cancelled = true;
    };
  }, [open, pickerOpen]);

  // Debounced city search
  useEffect(() => {
    if (!open || !pickerOpen) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setSearching(true);
      void searchCities(trimmed)
        .then((hits) => setResults(hits))
        .catch(() => setResults([]))
        .finally(() => setSearching(false));
    }, 320);
    return () => window.clearTimeout(timer);
  }, [open, pickerOpen, query]);

  const applyLocation = async (next: WeatherSettings) => {
    await onUpdateSettings({ weather: next });
    setPickerOpen(false);
    setQuery('');
    setResults([]);
  };

  const handleToggleUnit = () => {
    const nextUnit = prefs.unit === 'c' ? 'f' : 'c';
    void onUpdateSettings({ weather: { ...prefs, unit: nextUnit } });
  };

  const handleGeolocate = () => {
    if (privacyMonitor.isBlocked('location')) {
      privacyMonitor.recordBlockedAttempt('location', 'Weather', 'Weather geolocation blocked by Security policy');
      setPickerOpen(true);
      onNotify('Location access is blocked in Security settings. Pick a city manually.', 'warning');
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setPickerOpen(true);
      onNotify('Geolocation is unavailable in this browser. Choose a city manually.', 'warning');
      return;
    }
    setLocating(true);
    const stopLoc = privacyMonitor.startActivity('location', 'Weather', 'Fetching local weather position');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        stopLoc();
        setLocating(false);
        void applyLocation({
          lat: Math.round(pos.coords.latitude * 1000) / 1000,
          lon: Math.round(pos.coords.longitude * 1000) / 1000,
          label: 'Current Location',
          unit: prefs.unit,
          source: 'geolocation',
        });
        onNotify('Updated weather location from device.', 'success');
      },
      (geoErr) => {
        stopLoc();
        setLocating(false);
        setPickerOpen(true);
        const msg =
          geoErr.code === 1
            ? 'Location access denied. Search a city or pick a saved Maps place.'
            : 'Unable to determine your location right now.';
        onNotify(msg, 'warning');
      },
      { timeout: 8000, maximumAge: 5 * 60 * 1000 }
    );
  };

  const curMeta = forecast
    ? describeWeatherCode(forecast.current.weatherCode, forecast.current.isDay)
    : { label: 'Loading weather', icon: 'cloudy' as WeatherIconKind };

  return (
    <div className="relative" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`Weather in ${prefs.label}: ${forecast ? formatTemp(forecast.current.temperature, true, prefs.unit) : 'loading'}`}
        title={`Weather — ${prefs.label}`}
        className={`flex h-7 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-[11px] font-medium transition-colors ${
          open
            ? 'bg-[var(--nos-primary)]/20 text-[var(--nos-primary)]'
            : 'text-[var(--nos-text)] hover:bg-white/10'
        }`}
      >
        <WeatherIcon kind={curMeta.icon} className="h-3.5 w-3.5 shrink-0" />
        <span className="font-mono-tabular">
          {forecast ? formatTemp(forecast.current.temperature, false, prefs.unit) : '—°'}
        </span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Weather forecast"
          className="nos-glass-strong nos-panel-enter fixed inset-x-3 top-[calc(var(--nos-topbar-h)+env(safe-area-inset-top,0px)+8px)] z-[75] mx-auto flex max-h-[calc(100vh-76px)] w-auto max-w-[340px] flex-col overflow-hidden rounded-2xl p-3.5 text-xs shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-9 sm:mx-0 sm:w-[336px] sm:max-w-[92vw]"
        >
          {/* Header */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--nos-border)] pb-2.5">
            <button
              type="button"
              onClick={() => setPickerOpen((prev) => !prev)}
              className="flex min-w-0 items-center gap-1.5 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-white/10"
              title="Change weather location"
            >
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--nos-primary)]" />
              <span className="truncate font-semibold text-[var(--nos-text)]">{prefs.label}</span>
              <span className="text-[10px] text-[var(--nos-muted)]">{pickerOpen ? '▲' : '▼'}</span>
            </button>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={handleToggleUnit}
                className="font-mono-tabular rounded-lg border border-[var(--nos-border)] bg-white/5 px-2 py-1 text-[10px] font-semibold transition-colors hover:bg-white/12"
                title="Switch temperature unit"
              >
                °{prefs.unit.toUpperCase()}
              </button>
              <button
                type="button"
                onClick={() => void fetchForecast(true)}
                disabled={loading}
                aria-label="Refresh weather"
                title="Refresh forecast"
                className="flex h-6 w-6 items-center justify-center rounded-lg text-[var(--nos-muted)] transition-colors hover:bg-white/10 hover:text-[var(--nos-text)] disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          <div className="mt-2.5 min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain pr-0.5">
            {/* Location Picker Panel */}
            {pickerOpen && (
              <div className="space-y-2 rounded-xl border border-[var(--nos-border)] bg-black/20 p-2.5">
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--nos-muted)]" />
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Search city…"
                      aria-label="Search city"
                      className="nos-input w-full py-1.5 pl-8 pr-2.5 text-[11px]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleGeolocate}
                    disabled={locating}
                    title="Use my current location"
                    aria-label="Use my current location"
                    className="nos-btn shrink-0 px-2 py-1.5 text-[10px]"
                  >
                    <Navigation className={`h-3.5 w-3.5 text-[var(--nos-primary)] ${locating ? 'animate-pulse' : ''}`} />
                  </button>
                </div>

                {searching && (
                  <p className="px-1 text-[10px] text-[var(--nos-muted)]">Searching locations…</p>
                )}

                {results.length > 0 && (
                  <div className="space-y-1">
                    {results.map((r) => (
                      <button
                        key={`${r.latitude}-${r.longitude}-${r.name}`}
                        type="button"
                        onClick={() =>
                          void applyLocation({
                            lat: r.latitude,
                            lon: r.longitude,
                            label: r.name,
                            unit: prefs.unit,
                            source: 'manual',
                          })
                        }
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] hover:bg-white/10"
                      >
                        <span className="truncate font-medium text-[var(--nos-text)]">{r.name}</span>
                        <span className="truncate text-[10px] text-[var(--nos-muted)]">
                          {[r.admin1, r.country].filter(Boolean).join(', ')}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {mapPlaces.length > 0 && (
                  <div className="border-t border-[var(--nos-border)] pt-2">
                    <div className="mb-1 flex items-center gap-1 text-[10px] font-semibold text-[var(--nos-muted)]">
                      <Bookmark className="h-3 w-3" />
                      Saved Maps Places
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {mapPlaces.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() =>
                            void applyLocation({
                              lat: p.lat,
                              lon: p.lon,
                              label: p.name,
                              unit: prefs.unit,
                              source: 'maps',
                            })
                          }
                          className="rounded-lg border border-[var(--nos-border)] bg-white/5 px-2 py-1 text-[10px] text-[var(--nos-text)] transition-colors hover:bg-[var(--nos-primary)]/20"
                        >
                          {p.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Error State */}
            {error && !forecast && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-medium">Could not load forecast</p>
                  <p className="mt-0.5 text-[10px] opacity-85">{error}</p>
                </div>
              </div>
            )}

            {/* Current Conditions */}
            {forecast && (
              <>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/[0.06] border border-[var(--nos-border)]">
                      <WeatherIcon kind={curMeta.icon} className="h-7 w-7" />
                    </div>
                    <div>
                      <div className="font-mono-tabular text-2xl font-bold leading-none text-[var(--nos-text)]">
                        {formatTemp(forecast.current.temperature, true, forecast.unit)}
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[var(--nos-muted)]">
                        <span>{curMeta.label}</span>
                        {forecast.stale && (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-amber-200">
                            Cached
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Metrics Row */}
                <div className="grid grid-cols-3 gap-1.5">
                  <div className="rounded-xl border border-[var(--nos-border)] bg-white/[0.04] p-2">
                    <div className="flex items-center gap-1 text-[10px] text-[var(--nos-muted)]">
                      <Thermometer className="h-3 w-3" />
                      Feels
                    </div>
                    <div className="font-mono-tabular mt-0.5 text-[12px] font-semibold text-[var(--nos-text)]">
                      {formatTemp(forecast.current.feelsLike, true, forecast.unit)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[var(--nos-border)] bg-white/[0.04] p-2">
                    <div className="flex items-center gap-1 text-[10px] text-[var(--nos-muted)]">
                      <Droplets className="h-3 w-3" />
                      Humidity
                    </div>
                    <div className="font-mono-tabular mt-0.5 text-[12px] font-semibold text-[var(--nos-text)]">
                      {forecast.current.humidity}%
                    </div>
                  </div>
                  <div className="rounded-xl border border-[var(--nos-border)] bg-white/[0.04] p-2">
                    <div className="flex items-center gap-1 text-[10px] text-[var(--nos-muted)]">
                      <Wind className="h-3 w-3" />
                      Wind
                    </div>
                    <div className="font-mono-tabular mt-0.5 text-[12px] font-semibold text-[var(--nos-text)]">
                      {Math.round(forecast.current.windSpeed)} {forecast.windUnit}
                    </div>
                  </div>
                </div>

                {/* Hourly Strip */}
                {forecast.hourly.length > 0 && (
                  <div>
                    <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--nos-muted)]">
                      Next 12 Hours
                    </div>
                    <div className="flex gap-1.5 overflow-x-auto pb-1">
                      {forecast.hourly.map((h, idx) => {
                        const hm = describeWeatherCode(h.weatherCode, h.isDay);
                        return (
                          <div
                            key={h.time}
                            className={`flex min-w-[48px] shrink-0 flex-col items-center gap-1 rounded-xl border px-1.5 py-2 text-center ${
                              idx === 0
                                ? 'border-[var(--nos-primary)]/40 bg-[var(--nos-primary)]/12'
                                : 'border-[var(--nos-border)] bg-white/[0.03]'
                            }`}
                          >
                            <span className="font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                              {formatHourLabel(h.time, idx)}
                            </span>
                            <WeatherIcon kind={hm.icon} className="h-3.5 w-3.5" />
                            <span className="font-mono-tabular text-[11px] font-semibold text-[var(--nos-text)]">
                              {formatTemp(h.temperature)}
                            </span>
                            {h.precipitationProbability !== null && h.precipitationProbability > 0 && (
                              <span className="font-mono-tabular text-[9px] text-sky-300">
                                {Math.round(h.precipitationProbability)}%
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 5-Day Forecast */}
                {forecast.daily.length > 0 && (
                  <div className="space-y-1">
                    <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--nos-muted)]">
                      5-Day Forecast
                    </div>
                    {forecast.daily.map((d, idx) => {
                      const dm = describeWeatherCode(d.weatherCode, true);
                      return (
                        <div
                          key={d.date}
                          className="flex items-center justify-between gap-2 rounded-lg px-2 py-1 hover:bg-white/[0.04]"
                        >
                          <span className="w-12 text-[11px] font-medium text-[var(--nos-text)]">
                            {formatDayLabel(d.date, idx)}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <WeatherIcon kind={dm.icon} className="h-3.5 w-3.5" />
                            {d.precipitationProbabilityMax !== null && d.precipitationProbabilityMax >= 20 ? (
                              <span className="font-mono-tabular w-7 text-[10px] text-sky-300">
                                {Math.round(d.precipitationProbabilityMax)}%
                              </span>
                            ) : (
                              <span className="w-7" />
                            )}
                          </div>
                          <div className="flex items-center gap-2 font-mono-tabular text-[11px]">
                            <span className="text-[var(--nos-muted)]">{formatTemp(d.tempMin)}</span>
                            <span className="font-semibold text-[var(--nos-text)]">{formatTemp(d.tempMax)}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
