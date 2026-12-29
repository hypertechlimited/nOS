import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Compass,
  ExternalLink,
  Globe,
  Layers,
  MapPin,
  Minus,
  Plus,
  Ruler,
  Search,
  Trash2,
} from 'lucide-react';
import {
  MAP_LAYERS,
  OFFLINE_LANDMARKS,
  buildTileUrl,
  clampLat,
  clampZoom,
  formatDistanceKm,
  haversineKm,
  lonLatToTileFloat,
  tileToLonLat,
  wrapLon,
  type MapLayerId,
} from '../lib/mapMath';
import { vfsReadJson, vfsWriteText } from '../lib/vfs';
import type { AppRuntimeProps } from '../types/os';

interface SavedPlace {
  id: string;
  name: string;
  lat: number;
  lon: number;
  zoom: number;
  note?: string;
}

interface SearchHit {
  id: string;
  name: string;
  subtitle: string;
  lat: number;
  lon: number;
  zoom: number;
  source: 'nominatim' | 'offline';
}

const PLACES_VFS_PATH = 'home:/.nos/map-places.json';

const DEFAULT_PLACES: SavedPlace[] = [
  { id: 'pl-ktm', name: 'Kathmandu', lat: 27.7172, lon: 85.324, zoom: 13, note: 'Nepal capital valley' },
  { id: 'pl-everest', name: 'Sagarmatha (Everest)', lat: 27.9881, lon: 86.925, zoom: 12, note: 'Himalayas' },
];

export const MapsApp: React.FC<AppRuntimeProps> = ({ args, settings, layoutMode, notify, playSound }) => {
  const [center, setCenter] = useState<{ lat: number; lon: number }>(() =>
    args?.coords ? { lat: clampLat(args.coords.lat), lon: wrapLon(args.coords.lon) } : { lat: 27.7172, lon: 85.324 }
  );
  const [zoom, setZoom] = useState<number>(() => (args?.coords ? 13 : 12));
  const [layer, setLayer] = useState<MapLayerId>('carto-voyager');
  const [viewMode, setViewMode] = useState<'tiles' | 'osm-embed'>('tiles');
  const [placesOpen, setPlacesOpen] = useState(layoutMode !== 'mobile');
  const [places, setPlaces] = useState<SavedPlace[]>(DEFAULT_PLACES);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [query, setQuery] = useState(args?.search || '');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchHit[]>([]);

  const [rulerMode, setRulerMode] = useState(false);
  const [rulerPoints, setRulerPoints] = useState<Array<{ lat: number; lon: number }>>([]);
  const [failedTiles, setFailedTiles] = useState<Record<string, boolean>>({});
  const [viewport, setViewport] = useState({ width: 520, height: 360 });

  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    lastTs: number;
    vx: number;
    vy: number;
    startTileX: number;
    startTileY: number;
  }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    lastTs: 0,
    vx: 0,
    vy: 0,
    startTileX: 0,
    startTileY: 0,
  });
  const inertiaRafRef = useRef<number | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);

  const loadPlaces = useCallback(async () => {
    const res = await vfsReadJson<SavedPlace[]>(PLACES_VFS_PATH, DEFAULT_PLACES, (v): v is SavedPlace[] =>
      Array.isArray(v)
    );
    setPlaces(res.data);
    setLoadError(
      res.error ? `Could not parse saved places (${res.error}).` : null
    );
  }, []);

  useEffect(() => {
    void loadPlaces();
  }, [loadPlaces]);

  useEffect(() => {
    if (args?.coords) {
      setCenter({ lat: clampLat(args.coords.lat), lon: wrapLon(args.coords.lon) });
      setZoom(13);
    }
  }, [args?.coords]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        setViewport({ width: rect.width, height: rect.height });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    setFailedTiles({});
  }, [layer]);

  useEffect(() => {
    return () => {
      if (inertiaRafRef.current !== null) cancelAnimationFrame(inertiaRafRef.current);
      if (searchAbortRef.current) searchAbortRef.current.abort();
    };
  }, []);

  const persistPlaces = async (next: SavedPlace[]) => {
    setPlaces(next);
    try {
      await vfsWriteText(PLACES_VFS_PATH, JSON.stringify(next, null, 2));
    } catch {
      notify('Could not save place to VFS.', 'error', 'maps');
    }
  };

  const centerTile = useMemo(() => lonLatToTileFloat(center.lon, center.lat, zoom), [center.lon, center.lat, zoom]);

  const visibleTiles = useMemo(() => {
    const halfX = viewport.width / 512;
    const halfY = viewport.height / 512;
    const minTx = Math.floor(centerTile.x - halfX) - 1;
    const maxTx = Math.floor(centerTile.x + halfX) + 1;
    const minTy = Math.floor(centerTile.y - halfY) - 1;
    const maxTy = Math.floor(centerTile.y + halfY) + 1;
    const list: Array<{ tx: number; ty: number; left: number; top: number; url: string; key: string }> = [];
    for (let tx = minTx; tx <= maxTx; tx += 1) {
      for (let ty = minTy; ty <= maxTy; ty += 1) {
        const url = buildTileUrl(layer, zoom, tx, ty);
        const left = viewport.width / 2 + (tx - centerTile.x) * 256;
        const top = viewport.height / 2 + (ty - centerTile.y) * 256;
        list.push({ tx, ty, left, top, url, key: `${layer}:${zoom}:${tx}:${ty}` });
      }
    }
    return list;
  }, [centerTile.x, centerTile.y, viewport.width, viewport.height, layer, zoom]);

  const projectToScreen = useCallback(
    (lat: number, lon: number) => {
      const pt = lonLatToTileFloat(lon, lat, zoom);
      return {
        x: viewport.width / 2 + (pt.x - centerTile.x) * 256,
        y: viewport.height / 2 + (pt.y - centerTile.y) * 256,
      };
    },
    [zoom, viewport.width, viewport.height, centerTile.x, centerTile.y]
  );

  const screenToCoords = useCallback(
    (sx: number, sy: number) => {
      const tx = centerTile.x + (sx - viewport.width / 2) / 256;
      const ty = centerTile.y + (sy - viewport.height / 2) / 256;
      return tileToLonLat(tx, ty, zoom);
    },
    [centerTile.x, centerTile.y, viewport.width, viewport.height, zoom]
  );

  const stopInertia = () => {
    if (inertiaRafRef.current !== null) {
      cancelAnimationFrame(inertiaRafRef.current);
      inertiaRafRef.current = null;
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || viewMode !== 'tiles') return;
    stopInertia();
    e.currentTarget.setPointerCapture(e.pointerId);
    const now = performance.now();
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      lastTs: now,
      vx: 0,
      vy: 0,
      startTileX: centerTile.x,
      startTileY: centerTile.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (Math.hypot(dx, dy) > 4) d.moved = true;

    const now = performance.now();
    const dt = Math.max(8, now - d.lastTs);
    d.vx = ((e.clientX - d.lastX) / dt) * 16.6;
    d.vy = ((e.clientY - d.lastY) / dt) * 16.6;
    d.lastX = e.clientX;
    d.lastY = e.clientY;
    d.lastTs = now;

    const nextGeo = tileToLonLat(d.startTileX - dx / 256, d.startTileY - dy / 256, zoom);
    setCenter({ lat: nextGeo.lat, lon: nextGeo.lon });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active) return;
    d.active = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (!d.moved && rulerMode && stageRef.current) {
      const rect = stageRef.current.getBoundingClientRect();
      const clicked = screenToCoords(e.clientX - rect.left, e.clientY - rect.top);
      setRulerPoints((prev) => (prev.length >= 2 ? [clicked] : [...prev, clicked]));
      playSound('click');
      return;
    }

    if (settings.reducedMotion || (Math.abs(d.vx) < 0.8 && Math.abs(d.vy) < 0.8)) return;
    let vx = d.vx;
    let vy = d.vy;
    let curTile = lonLatToTileFloat(center.lon, center.lat, zoom);
    const stepInertia = () => {
      vx *= 0.9;
      vy *= 0.9;
      curTile = { x: curTile.x - vx / 256, y: curTile.y - vy / 256 };
      const geo = tileToLonLat(curTile.x, curTile.y, zoom);
      setCenter({ lat: geo.lat, lon: geo.lon });
      if (Math.hypot(vx, vy) > 0.35) {
        inertiaRafRef.current = requestAnimationFrame(stepInertia);
      } else {
        inertiaRafRef.current = null;
      }
    };
    inertiaRafRef.current = requestAnimationFrame(stepInertia);
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) {
      setSearchResults([]);
      return;
    }
    const lower = q.toLowerCase();
    const offlineHits: SearchHit[] = OFFLINE_LANDMARKS.filter(
      (l) => l.name.toLowerCase().includes(lower) || l.region.toLowerCase().includes(lower)
    ).map((l) => ({
      id: `off-${l.id}`,
      name: l.name,
      subtitle: l.region,
      lat: l.lat,
      lon: l.lon,
      zoom: l.zoom,
      source: 'offline',
    }));

    if (searchAbortRef.current) searchAbortRef.current.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;

    setSearching(true);
    try {
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`,
        { headers: { Accept: 'application/json' }, signal: controller.signal }
      );
      if (!resp.ok) throw new Error('Search unavailable');
      const json = (await resp.json()) as Array<{
        place_id: number;
        display_name: string;
        lat: string;
        lon: string;
      }>;
      if (controller.signal.aborted) return;
      const remoteHits: SearchHit[] = (Array.isArray(json) ? json : [])
        .map((item): SearchHit | null => {
          const lat = Number(item.lat);
          const lon = Number(item.lon);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
          const parts = String(item.display_name || '').split(',');
          return {
            id: `nom-${item.place_id}`,
            name: parts[0]?.trim() || String(item.display_name || 'Location'),
            subtitle: parts.slice(1, 3).join(',').trim(),
            lat: clampLat(lat),
            lon: wrapLon(lon),
            zoom: 13,
            source: 'nominatim',
          };
        })
        .filter((h): h is SearchHit => h !== null);
      const combined = [...remoteHits, ...offlineHits].slice(0, 6);
      setSearchResults(combined);
      if (combined[0]) {
        setCenter({ lat: combined[0].lat, lon: combined[0].lon });
        setZoom(combined[0].zoom);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setSearchResults(offlineHits);
      if (offlineHits[0]) {
        setCenter({ lat: offlineHits[0].lat, lon: offlineHits[0].lon });
        setZoom(offlineHits[0].zoom);
        notify('Offline search matched built-in landmark.', 'info', 'maps');
      } else {
        notify('Nominatim search offline — try Kathmandu, Tokyo, London, or NYC.', 'warning', 'maps');
      }
    } finally {
      if (searchAbortRef.current === controller) {
        searchAbortRef.current = null;
        setSearching(false);
      }
    }
  };

  const pinCurrentCenter = () => {
    const existing = places.find(
      (p) => Math.abs(p.lat - center.lat) < 0.002 && Math.abs(p.lon - center.lon) < 0.002
    );
    if (existing) {
      notify(`"${existing.name}" is already pinned.`, 'info', 'maps');
      return;
    }
    const label = searchResults[0]?.name || `${center.lat.toFixed(3)}, ${center.lon.toFixed(3)}`;
    const next: SavedPlace = {
      id: `pl-${Date.now()}`,
      name: label,
      lat: Number(center.lat.toFixed(5)),
      lon: Number(center.lon.toFixed(5)),
      zoom,
    };
    void persistPlaces([next, ...places]);
    playSound('open');
    notify(`Pinned "${label}" to Saved Places.`, 'success', 'maps');
  };

  const rulerDistKm =
    rulerPoints.length === 2 ? haversineKm(rulerPoints[0], rulerPoints[1]) : null;
  const layerMeta = MAP_LAYERS.find((l) => l.id === layer) || MAP_LAYERS[0];
  const osmEmbedUrl = `https://www.openstreetmap.org/export/embed.html?bbox=${(center.lon - 0.08).toFixed(4)},${(
    center.lat - 0.05
  ).toFixed(4)},${(center.lon + 0.08).toFixed(4)},${(center.lat + 0.05).toFixed(4)}&layer=mapnik&marker=${center.lat.toFixed(
    5
  )},${center.lon.toFixed(5)}`;
  const osmExternalUrl = `https://www.openstreetmap.org/#map=${zoom}/${center.lat.toFixed(4)}/${center.lon.toFixed(4)}`;

  return (
    <div className="flex h-full w-full flex-col overflow-hidden text-xs">
      {loadError && (
        <div className="flex items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/12 px-3 py-1.5 text-[11px] text-amber-200">
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
            {loadError}
          </span>
          <button type="button" onClick={() => void loadPlaces()} className="nos-btn py-0.5 px-2 text-[10px]">
            Retry
          </button>
        </div>
      )}

      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--nos-border)] bg-black/20 px-3 py-2">
        <form onSubmit={(e) => void handleSearch(e)} className="flex min-w-[180px] flex-1 items-center gap-1.5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--nos-muted)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search place (OSM Nominatim)…"
              className="nos-input w-full py-1.5 pl-8 pr-2.5 text-xs"
            />
          </div>
          <button type="submit" disabled={searching} className="nos-btn nos-btn-primary shrink-0 whitespace-nowrap py-1.5 px-3 text-xs">
            {searching ? 'Finding…' : 'Search'}
          </button>
        </form>

        <div className="flex shrink-0 items-center gap-1">
          <select
            value={layer}
            onChange={(e) => setLayer(e.target.value as MapLayerId)}
            aria-label="Map tile layer"
            className="nos-input py-1.5 pr-6 text-[11px]"
          >
            {MAP_LAYERS.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => {
              setRulerMode((v) => !v);
              if (rulerMode) setRulerPoints([]);
            }}
            className={`nos-btn py-1.5 px-2 text-[11px] whitespace-nowrap ${rulerMode ? 'nos-btn-primary' : ''}`}
            title="Measure distance between 2 clicks"
          >
            <Ruler className="h-3.5 w-3.5" />
            {rulerDistKm !== null ? formatDistanceKm(rulerDistKm) : 'Measure'}
          </button>

          <button
            type="button"
            onClick={pinCurrentCenter}
            className="nos-btn py-1.5 px-2 text-[11px] whitespace-nowrap"
            title="Pin current center"
          >
            <MapPin className="h-3.5 w-3.5 text-[var(--nos-primary)]" /> Pin
          </button>

          <button
            type="button"
            onClick={() => setViewMode((m) => (m === 'tiles' ? 'osm-embed' : 'tiles'))}
            className={`nos-btn py-1.5 px-2 text-[11px] whitespace-nowrap ${viewMode === 'osm-embed' ? 'nos-btn-primary' : ''}`}
            title="Toggle interactive OSM iframe embed"
          >
            <Globe className="h-3.5 w-3.5" /> Web
          </button>

          <button
            type="button"
            onClick={() => setPlacesOpen((v) => !v)}
            className={`nos-btn py-1.5 px-2 text-[11px] whitespace-nowrap ${placesOpen ? 'nos-btn-primary' : ''}`}
            title="Toggle saved places"
          >
            <Bookmark className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Main Map Stage + Drawer */}
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
        {/* Map Canvas */}
        <div
          ref={stageRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onWheel={(e) => {
            if (viewMode !== 'tiles') return;
            e.preventDefault();
            setZoom((z) => clampZoom(z + (e.deltaY < 0 ? 1 : -1), 2, layerMeta.maxZoom));
          }}
          className="relative min-h-[220px] flex-1 select-none overflow-hidden bg-[#0a1322] cursor-grab active:cursor-grabbing touch-none"
        >
          {viewMode === 'osm-embed' ? (
            <iframe
              title="OpenStreetMap Web View"
              src={osmEmbedUrl}
              className="h-full w-full border-0"
              loading="lazy"
            />
          ) : (
            <>
              {/* Mercator XYZ Raster Tiles */}
              <div className="pointer-events-none absolute inset-0">
                {visibleTiles.map((t) =>
                  t.url && !failedTiles[t.key] ? (
                    <img
                      key={t.key}
                      src={t.url}
                      alt=""
                      draggable={false}
                      onError={() => setFailedTiles((prev) => ({ ...prev, [t.key]: true }))}
                      style={{
                        position: 'absolute',
                        width: 256,
                        height: 256,
                        left: Math.round(t.left),
                        top: Math.round(t.top),
                      }}
                    />
                  ) : (
                    <div
                      key={t.key}
                      style={{
                        position: 'absolute',
                        width: 256,
                        height: 256,
                        left: Math.round(t.left),
                        top: Math.round(t.top),
                      }}
                      className="flex items-center justify-center border border-white/10 bg-[#0d182b] font-mono-tabular text-[10px] text-white/30"
                    >
                      z{zoom}/{t.tx}/{t.ty}
                    </div>
                  )
                )}
              </div>

              {/* Ruler Overlay Line */}
              {rulerPoints.length > 0 && (
                <svg className="pointer-events-none absolute inset-0 h-full w-full">
                  {rulerPoints.length === 2 && (() => {
                    const p1 = projectToScreen(rulerPoints[0].lat, rulerPoints[0].lon);
                    const p2 = projectToScreen(rulerPoints[1].lat, rulerPoints[1].lon);
                    return (
                      <line
                        x1={p1.x}
                        y1={p1.y}
                        x2={p2.x}
                        y2={p2.y}
                        stroke="#38bdf8"
                        strokeWidth={2.5}
                        strokeDasharray="6 4"
                      />
                    );
                  })()}
                  {rulerPoints.map((pt, idx) => {
                    const sc = projectToScreen(pt.lat, pt.lon);
                    return (
                      <circle
                        key={idx}
                        cx={sc.x}
                        cy={sc.y}
                        r={5}
                        fill="#38bdf8"
                        stroke="#06101f"
                        strokeWidth={2}
                      />
                    );
                  })}
                </svg>
              )}

              {/* Saved Place Pins */}
              {places.map((p) => {
                const pos = projectToScreen(p.lat, p.lon);
                if (pos.x < -40 || pos.x > viewport.width + 40 || pos.y < -40 || pos.y > viewport.height + 40) {
                  return null;
                }
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setCenter({ lat: p.lat, lon: p.lon });
                      setZoom(p.zoom);
                    }}
                    style={{ left: pos.x, top: pos.y }}
                    className="group absolute -translate-x-1/2 -translate-y-full focus:outline-none"
                    title={p.name}
                  >
                    <span className="flex flex-col items-center">
                      <span className="rounded-md bg-[#06101f]/90 px-1.5 py-0.5 text-[10px] font-medium text-white shadow group-hover:bg-[var(--nos-primary)] group-hover:text-[#06101f]">
                        {p.name}
                      </span>
                      <span className="mt-0.5 h-3 w-3 rounded-full border-2 border-white bg-[var(--nos-primary)] shadow-md" />
                    </span>
                  </button>
                );
              })}

              {/* Center Reticle */}
              <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-[var(--nos-primary)]/80">
                <Compass className="h-4 w-4" />
              </div>

              {/* Zoom Controls */}
              <div className="absolute bottom-3 right-3 flex flex-col gap-1">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setZoom((z) => clampZoom(z + 1, 2, layerMeta.maxZoom));
                  }}
                  className="nos-glass-strong flex h-8 w-8 items-center justify-center rounded-xl text-[var(--nos-text)] hover:bg-white/15"
                  aria-label="Zoom in"
                >
                  <Plus className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setZoom((z) => clampZoom(z - 1, 2, layerMeta.maxZoom));
                  }}
                  className="nos-glass-strong flex h-8 w-8 items-center justify-center rounded-xl text-[var(--nos-text)] hover:bg-white/15"
                  aria-label="Zoom out"
                >
                  <Minus className="h-4 w-4" />
                </button>
              </div>
            </>
          )}

          {/* Coordinate & Attribution HUD */}
          <div className="nos-glass-strong absolute bottom-3 left-3 flex flex-wrap items-center gap-2 rounded-xl px-2.5 py-1 text-[10px] text-[var(--nos-text)]">
            <span className="font-mono-tabular">
              {center.lat.toFixed(4)}, {center.lon.toFixed(4)} · z{zoom}
            </span>
            <span className="text-[var(--nos-muted)]">· {layerMeta.attribution}</span>
            <a
              href={osmExternalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[var(--nos-primary)] hover:underline"
            >
              OSM <ExternalLink className="h-2.5 w-2.5" />
            </a>
          </div>
        </div>

        {/* Saved Places & Search Results Drawer */}
        {placesOpen && (
          <aside className="flex max-h-48 w-full shrink-0 flex-col overflow-y-auto overscroll-contain border-t border-[var(--nos-border)] bg-black/25 p-3 space-y-3 md:max-h-none md:w-56 md:border-t-0 md:border-l">
            {searchResults.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--nos-muted)]">
                  Search Results
                </div>
                {searchResults.map((hit) => (
                  <button
                    key={hit.id}
                    type="button"
                    onClick={() => {
                      setCenter({ lat: hit.lat, lon: hit.lon });
                      setZoom(hit.zoom);
                    }}
                    className="w-full rounded-xl border border-[var(--nos-border)] bg-white/[0.04] px-2.5 py-2 text-left hover:border-[var(--nos-primary)]/50"
                  >
                    <div className="truncate font-semibold text-[var(--nos-text)]">{hit.name}</div>
                    <div className="truncate text-[10px] text-[var(--nos-muted)]">{hit.subtitle || 'OpenStreetMap'}</div>
                  </button>
                ))}
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[var(--nos-muted)]">
                <span className="flex items-center gap-1">
                  <Layers className="h-3 w-3" /> Saved Places ({places.length})
                </span>
              </div>
              {places.map((p) => (
                <div
                  key={p.id}
                  onClick={() => {
                    setCenter({ lat: p.lat, lon: p.lon });
                    setZoom(p.zoom);
                  }}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-[var(--nos-border)] bg-white/[0.03] px-2.5 py-2 hover:bg-white/10"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium">{p.name}</div>
                    <div className="font-mono-tabular truncate text-[10px] text-[var(--nos-muted)]">
                      {p.lat.toFixed(2)}, {p.lon.toFixed(2)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void persistPlaces(places.filter((x) => x.id !== p.id));
                    }}
                    className="rounded p-1 text-[var(--nos-muted)] hover:text-red-400"
                    title="Remove pin"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>

            <div className="space-y-1 border-t border-[var(--nos-border)] pt-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--nos-muted)]">
                Quick Jump
              </div>
              <div className="flex flex-wrap gap-1">
                {OFFLINE_LANDMARKS.slice(0, 6).map((lm) => (
                  <button
                    key={lm.id}
                    type="button"
                    onClick={() => {
                      setCenter({ lat: lm.lat, lon: lm.lon });
                      setZoom(lm.zoom);
                    }}
                    className="nos-btn py-1 px-2 text-[10px]"
                  >
                    {lm.name.split(' ')[0]}
                  </button>
                ))}
              </div>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};

export default MapsApp;
