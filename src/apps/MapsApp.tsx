import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Box,
  Compass,
  ExternalLink,
  Globe,
  Layers,
  MapPin,
  Minus,
  Plus,
  RotateCcw,
  Ruler,
  Satellite,
  Search,
  Trash2,
} from 'lucide-react';
import {
  MAP_LAYERS,
  OFFLINE_LANDMARKS,
  buildLabelOverlayUrl,
  buildMap3dTransform,
  buildTileUrl,
  clampLat,
  clampPitch,
  clampZoom,
  formatDistanceKm,
  generateCityExtrusionMarkers,
  haversineKm,
  lonLatToTileFloat,
  normalizeBearing,
  tileToLonLat,
  wrapLon,
  type MapLayerId,
} from '../lib/mapMath';
import { vfsReadJson, vfsWriteText } from '../lib/vfs';
import type { AppRuntimeProps } from '../types/os';
import { OsSlider } from '../components/ui/ExpressiveControls';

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
  const [zoom, setZoom] = useState<number>(() => (args?.coords ? 14 : 13));
  const [layer, setLayer] = useState<MapLayerId>('satellite-hybrid');
  const [viewMode, setViewMode] = useState<'tiles' | 'osm-embed'>('tiles');
  const [is3d, setIs3d] = useState(true);
  const [pitch, setPitch] = useState(46);
  const [bearing, setBearing] = useState(-14);
  const [showBuildings, setShowBuildings] = useState(true);
  const [cameraHudOpen, setCameraHudOpen] = useState(false);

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
    mode: 'pan' | 'orbit';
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
    startPitch: number;
    startBearing: number;
  }>({
    active: false,
    mode: 'pan',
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
    startPitch: 46,
    startBearing: -14,
  });
  const inertiaRafRef = useRef<number | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);

  const loadPlaces = useCallback(async () => {
    const res = await vfsReadJson<SavedPlace[]>(PLACES_VFS_PATH, DEFAULT_PLACES, (v): v is SavedPlace[] =>
      Array.isArray(v)
    );
    setPlaces(res.data);
    setLoadError(
      res.error && !/fetch|404|network/i.test(res.error)
        ? `Could not parse saved places (${res.error}).`
        : null
    );
  }, []);

  useEffect(() => {
    void loadPlaces();
  }, [loadPlaces]);

  useEffect(() => {
    if (args?.coords) {
      setCenter({ lat: clampLat(args.coords.lat), lon: wrapLon(args.coords.lon) });
      setZoom(14);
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
      try {
        localStorage.setItem('nos.maps.places.v1', JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
    }
  };

  const centerTile = useMemo(() => lonLatToTileFloat(center.lon, center.lat, zoom), [center.lon, center.lat, zoom]);

  const visibleTiles = useMemo(() => {
    const padFactor = is3d ? 1.45 : 1;
    const halfX = (viewport.width / 512) * padFactor;
    const halfY = (viewport.height / 512) * padFactor;
    const minTx = Math.floor(centerTile.x - halfX) - 1;
    const maxTx = Math.floor(centerTile.x + halfX) + 1;
    const minTy = Math.floor(centerTile.y - halfY) - 1;
    const maxTy = Math.floor(centerTile.y + halfY) + 1;
    const list: Array<{
      tx: number;
      ty: number;
      left: number;
      top: number;
      url: string;
      labelUrl: string;
      key: string;
    }> = [];
    for (let tx = minTx; tx <= maxTx; tx += 1) {
      for (let ty = minTy; ty <= maxTy; ty += 1) {
        const url = buildTileUrl(layer, zoom, tx, ty);
        const labelUrl = buildLabelOverlayUrl(layer, zoom, tx, ty);
        const left = viewport.width / 2 + (tx - centerTile.x) * 256;
        const top = viewport.height / 2 + (ty - centerTile.y) * 256;
        list.push({ tx, ty, left, top, url, labelUrl, key: `${layer}:${zoom}:${tx}:${ty}` });
      }
    }
    return list;
  }, [centerTile.x, centerTile.y, viewport.width, viewport.height, layer, zoom, is3d]);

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

  const buildings3d = useMemo(() => {
    if (!is3d || !showBuildings || zoom < 12) return [];
    const anchorLat = Math.round(center.lat * 200) / 200;
    const anchorLon = Math.round(center.lon * 200) / 200;
    return generateCityExtrusionMarkers(anchorLat, anchorLon);
  }, [is3d, showBuildings, zoom, center.lat, center.lon]);

  const stopInertia = () => {
    if (inertiaRafRef.current !== null) {
      cancelAnimationFrame(inertiaRafRef.current);
      inertiaRafRef.current = null;
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (viewMode !== 'tiles') return;
    if (e.button !== 0 && e.button !== 2) return;
    stopInertia();
    e.currentTarget.setPointerCapture(e.pointerId);
    const orbitMode = e.shiftKey || e.button === 2;
    const now = performance.now();
    dragRef.current = {
      active: true,
      mode: orbitMode ? 'orbit' : 'pan',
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
      startPitch: pitch,
      startBearing: bearing,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (Math.hypot(dx, dy) > 4) d.moved = true;

    if (d.mode === 'orbit') {
      if (!is3d) setIs3d(true);
      setBearing(normalizeBearing(d.startBearing + dx * 0.35));
      setPitch(clampPitch(d.startPitch - dy * 0.25));
      return;
    }

    const now = performance.now();
    const dt = Math.max(8, now - d.lastTs);
    d.vx = ((e.clientX - d.lastX) / dt) * 16.6;
    d.vy = ((e.clientY - d.lastY) / dt) * 16.6;
    d.lastX = e.clientX;
    d.lastY = e.clientY;
    d.lastTs = now;

    // Rotate drag vector by bearing so panning matches screen direction in 3D view
    const rad = is3d ? (-bearing * Math.PI) / 180 : 0;
    const rdx = dx * Math.cos(rad) - dy * Math.sin(rad);
    const rdy = dx * Math.sin(rad) + dy * Math.cos(rad);
    const nextGeo = tileToLonLat(d.startTileX - rdx / 256, d.startTileY - rdy / 256, zoom);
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

    if (d.mode === 'orbit') return;

    if (!d.moved && rulerMode && stageRef.current) {
      const rect = stageRef.current.getBoundingClientRect();
      const clicked = screenToCoords(e.clientX - rect.left, e.clientY - rect.top);
      setRulerPoints((prev) => (prev.length >= 2 ? [clicked] : [...prev, clicked]));
      playSound('click');
      return;
    }

    if (settings.reducedMotion || is3d || (Math.abs(d.vx) < 0.8 && Math.abs(d.vy) < 0.8)) return;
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
            zoom: 14,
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
  const map3dTransform = buildMap3dTransform(is3d, pitch, bearing);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden text-xs">
      {loadError && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/12 px-3 py-1.5 text-[11px] text-amber-200">
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
            {loadError}
          </span>
          <button type="button" onClick={() => void loadPlaces()} className="nos-btn px-2 py-0.5 text-[10px]">
            Retry
          </button>
        </div>
      )}

      {/* Top Toolbar (compact 2-row layout) */}
      <div className="shrink-0 space-y-1.5 border-b border-[var(--nos-border)] bg-black/20 px-3 py-2">
        <div className="flex items-center gap-1.5">
          <form onSubmit={(e) => void handleSearch(e)} className="flex min-w-0 flex-1 items-center gap-1.5">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--nos-muted)]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search place (OSM Nominatim)…"
                className="nos-input w-full py-1.5 !pl-8 pr-2.5 text-xs"
              />
            </div>
            <button type="submit" disabled={searching} className="nos-btn nos-btn-primary shrink-0 whitespace-nowrap px-3 py-1.5 text-xs">
              {searching ? 'Finding…' : 'Search'}
            </button>
          </form>

          <select
            value={layer}
            onChange={(e) => {
              setLayer(e.target.value as MapLayerId);
              setViewMode('tiles');
            }}
            aria-label="Map tile layer"
            className="nos-input hidden sm:block !w-40 shrink-0 py-1.5 pr-6 text-[11px]"
          >
            {MAP_LAYERS.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
          <button
            type="button"
            onClick={() => {
              setLayer((cur) => (cur === 'satellite-hybrid' ? 'osm' : 'satellite-hybrid'));
              setViewMode('tiles');
            }}
            className={`nos-btn shrink-0 whitespace-nowrap px-2 py-1 text-[11px] ${layerMeta.isSatellite ? 'nos-btn-primary' : ''}`}
            title="Quick toggle Esri Satellite Hybrid vs OSM Street"
          >
            <Satellite className="h-3.5 w-3.5" />
            {layerMeta.isSatellite ? 'Satellite' : 'OSM'}
          </button>

          <select
            value={layer}
            onChange={(e) => {
              setLayer(e.target.value as MapLayerId);
              setViewMode('tiles');
            }}
            aria-label="Map tile layer mobile"
            className="nos-input sm:hidden !w-28 shrink-0 py-1 pr-5 text-[11px]"
          >
            {MAP_LAYERS.map((l) => (
              <option key={l.id} value={l.id}>
                {l.shortLabel}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => {
              setViewMode('tiles');
              setIs3d((v) => !v);
            }}
            className={`nos-btn shrink-0 whitespace-nowrap px-2 py-1 text-[11px] ${is3d && viewMode === 'tiles' ? 'nos-btn-primary' : ''}`}
            title="Toggle 3D Perspective Tilt & Extrusions (Shift+Drag to orbit)"
          >
            <Box className="h-3.5 w-3.5" />
            {is3d ? '3D' : '2D'}
          </button>

          <button
            type="button"
            onClick={() => {
              setRulerMode((v) => !v);
              if (rulerMode) setRulerPoints([]);
            }}
            className={`nos-btn shrink-0 whitespace-nowrap px-2 py-1 text-[11px] ${rulerMode ? 'nos-btn-primary' : ''}`}
            title="Measure distance between 2 clicks"
          >
            <Ruler className="h-3.5 w-3.5" />
            {rulerDistKm !== null ? formatDistanceKm(rulerDistKm) : 'Measure'}
          </button>

          <button
            type="button"
            onClick={pinCurrentCenter}
            className="nos-btn shrink-0 whitespace-nowrap px-2 py-1 text-[11px]"
            title="Pin current center"
          >
            <MapPin className="h-3.5 w-3.5 text-[var(--nos-primary)]" /> Pin
          </button>

          <button
            type="button"
            onClick={() => setViewMode((m) => (m === 'tiles' ? 'osm-embed' : 'tiles'))}
            className={`nos-btn shrink-0 whitespace-nowrap px-2 py-1 text-[11px] ${viewMode === 'osm-embed' ? 'nos-btn-primary' : ''}`}
            title="Toggle interactive OSM iframe embed"
          >
            <Globe className="h-3.5 w-3.5" /> Web
          </button>

          <button
            type="button"
            onClick={() => setPlacesOpen((v) => !v)}
            className={`nos-btn ml-auto shrink-0 whitespace-nowrap px-2 py-1 text-[11px] ${placesOpen ? 'nos-btn-primary' : ''}`}
            title="Toggle saved places"
            aria-label="Toggle saved places"
          >
            <Bookmark className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Places</span>
          </button>
        </div>
      </div>

      {/* Main Map Stage + Drawer */}
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
        {/* Map Canvas */}
        <div
          ref={stageRef}
          onContextMenu={(e) => {
            if (viewMode === 'tiles') e.preventDefault();
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onWheel={(e) => {
            if (viewMode !== 'tiles') return;
            e.preventDefault();
            setZoom((z) => clampZoom(z + (e.deltaY < 0 ? 1 : -1), 2, layerMeta.maxZoom));
          }}
          className="relative min-h-[220px] flex-1 cursor-grab touch-none select-none overflow-hidden bg-[#07101f] active:cursor-grabbing"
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
              {/* 3D Perspective Transformed Tile Plane */}
              <div
                style={{
                  transform: map3dTransform,
                  transformOrigin: '50% 62%',
                  transformStyle: 'preserve-3d',
                  transition: dragRef.current.active || settings.reducedMotion
                    ? 'none'
                    : 'transform 260ms cubic-bezier(0.16, 1, 0.3, 1)',
                }}
                className="pointer-events-none absolute inset-0"
              >
                {/* Mercator XYZ Raster Tiles */}
                {visibleTiles.map((t) =>
                  t.url && !failedTiles[t.key] ? (
                    <React.Fragment key={t.key}>
                      <img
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
                      {t.labelUrl && (
                        <img
                          src={t.labelUrl}
                          alt=""
                          draggable={false}
                          style={{
                            position: 'absolute',
                            width: 256,
                            height: 256,
                            left: Math.round(t.left),
                            top: Math.round(t.top),
                          }}
                        />
                      )}
                    </React.Fragment>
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

                {/* OSM 3D Building Extrusion Blocks */}
                {is3d && showBuildings && zoom >= 12 && buildings3d.map((b) => {
                  const pos = projectToScreen(b.lat, b.lon);
                  return (
                    <div
                      key={b.id}
                      style={{
                        position: 'absolute',
                        left: pos.x - b.widthPx / 2,
                        top: pos.y - b.depthPx / 2,
                        width: b.widthPx,
                        height: b.depthPx,
                        transformStyle: 'preserve-3d',
                      }}
                    >
                      {/* Extruded Roof */}
                      <div
                        style={{
                          position: 'absolute',
                          inset: 0,
                          transform: `translateZ(${b.heightPx}px)`,
                          background: layerMeta.isSatellite
                            ? 'rgba(219, 234, 254, 0.56)'
                            : 'rgba(109, 168, 255, 0.62)',
                          border: '1px solid rgba(255,255,255,0.45)',
                          boxShadow: 'inset 0 0 8px rgba(255,255,255,0.2)',
                        }}
                      />
                      {/* Front Wall */}
                      <div
                        style={{
                          position: 'absolute',
                          left: 0,
                          right: 0,
                          bottom: 0,
                          height: b.heightPx,
                          transformOrigin: 'bottom center',
                          transform: 'rotateX(-90deg)',
                          background: 'linear-gradient(180deg, rgba(148,187,255,0.52), rgba(15,23,42,0.72))',
                          border: '1px solid rgba(255,255,255,0.16)',
                        }}
                      />
                      {/* Right Wall */}
                      <div
                        style={{
                          position: 'absolute',
                          top: 0,
                          bottom: 0,
                          right: 0,
                          width: b.heightPx,
                          transformOrigin: 'right center',
                          transform: 'rotateY(90deg)',
                          background: 'linear-gradient(90deg, rgba(30,41,59,0.78), rgba(96,165,250,0.42))',
                          border: '1px solid rgba(255,255,255,0.14)',
                        }}
                      />
                    </div>
                  );
                })}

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
                  if (pos.x < -80 || pos.x > viewport.width + 80 || pos.y < -80 || pos.y > viewport.height + 80) {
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
                      style={{
                        left: pos.x,
                        top: pos.y,
                        transform: is3d ? `translate(-50%, -100%) rotateZ(${-bearing}deg) rotateX(${-pitch}deg)` : 'translate(-50%, -100%)',
                        transformOrigin: '50% 100%',
                      }}
                      className="pointer-events-auto group absolute focus:outline-none"
                      title={p.name}
                    >
                      <span className="flex flex-col items-center">
                        <span className="whitespace-nowrap rounded-md bg-[#06101f]/90 px-1.5 py-0.5 text-[10px] font-medium text-white shadow group-hover:bg-[var(--nos-primary)] group-hover:text-[#06101f]">
                          {p.name}
                        </span>
                        <span className="mt-0.5 h-3 w-3 rounded-full border-2 border-white bg-[var(--nos-primary)] shadow-md" />
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Atmospheric 3D Horizon Fog */}
              {is3d && pitch > 12 && (
                <div
                  className="pointer-events-none absolute inset-x-0 top-0 h-24"
                  style={{
                    background: 'linear-gradient(180deg, rgba(7,16,31,0.88) 0%, rgba(7,16,31,0.35) 55%, transparent 100%)',
                  }}
                />
              )}

              {/* Center Reticle */}
              <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-[var(--nos-primary)]/85">
                <Compass
                  className="h-4 w-4 transition-transform duration-150"
                  style={{ transform: `rotate(${is3d ? bearing : 0}deg)` }}
                />
              </div>

              {/* Collapsible Floating 3D Camera Controls HUD (top-left) */}
              {is3d && (
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  className="absolute left-3 top-3 z-20"
                >
                  {!cameraHudOpen ? (
                    <button
                      type="button"
                      onClick={() => setCameraHudOpen(true)}
                      className="nos-glass-strong nos-card-spring inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[10px] font-medium text-[var(--nos-text)] shadow-lg"
                      title="Open OSM 3D Camera controls"
                    >
                      <Box className="h-3.5 w-3.5 text-[var(--nos-primary)]" />
                      <span>3D Camera</span>
                      <span className="font-mono-tabular text-[var(--nos-muted)]">{pitch}° · {bearing}°</span>
                    </button>
                  ) : (
                    <div className="nos-glass-strong nos-panel-enter w-48 space-y-2 rounded-2xl p-2.5 text-[10px] shadow-xl">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--nos-text)]">OSM 3D Camera</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setPitch(0);
                              setBearing(0);
                            }}
                            className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[9px] text-[var(--nos-primary)] hover:bg-white/10"
                            title="Reset North & Flat"
                          >
                            <RotateCcw className="h-2.5 w-2.5" /> North
                          </button>
                          <button
                            type="button"
                            onClick={() => setCameraHudOpen(false)}
                            className="rounded-md px-1.5 py-0.5 text-[9px] text-[var(--nos-muted)] hover:bg-white/10 hover:text-[var(--nos-text)]"
                            aria-label="Collapse 3D Camera controls"
                          >
                            Done
                          </button>
                        </div>
                      </div>
                      <div>
                        <div className="flex justify-between text-[var(--nos-muted)]">
                          <span>Tilt</span>
                          <span className="font-mono-tabular">{pitch}°</span>
                        </div>
                        <OsSlider
                          min={0}
                          max={64}
                          step={1}
                          value={pitch}
                          onChange={setPitch}
                          ariaLabel="3D Map Tilt"
                        />
                      </div>
                      <div>
                        <div className="flex justify-between text-[var(--nos-muted)]">
                          <span>Rotate</span>
                          <span className="font-mono-tabular">{bearing}°</span>
                        </div>
                        <OsSlider
                          min={-180}
                          max={180}
                          step={1}
                          value={bearing}
                          onChange={setBearing}
                          ariaLabel="3D Map Rotation"
                        />
                      </div>
                      <div className="flex items-center justify-between pt-0.5">
                        <span className="text-[var(--nos-muted)]">3D Buildings</span>
                        <button
                          type="button"
                          onClick={() => setShowBuildings((v) => !v)}
                          className={`rounded-md px-1.5 py-0.5 text-[9px] font-semibold transition-colors ${
                            showBuildings ? 'bg-[var(--nos-primary)] text-[#06101f]' : 'bg-white/10 text-[var(--nos-muted)]'
                          }`}
                        >
                          {showBuildings ? 'ON' : 'OFF'}
                        </button>
                      </div>
                      <p className="text-[9px] text-[var(--nos-muted)]">Shift+drag or right-drag to orbit</p>
                    </div>
                  )}
                </div>
              )}

              {/* Zoom & North Controls */}
              <div className="absolute bottom-3 right-3 flex flex-col gap-1">
                {is3d && bearing !== 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setBearing(0);
                    }}
                    className="nos-glass-strong flex h-8 w-8 items-center justify-center rounded-xl text-[var(--nos-primary)] hover:bg-white/15"
                    aria-label="Reset north"
                    title="Reset north"
                  >
                    <Compass className="h-4 w-4" style={{ transform: `rotate(${bearing}deg)` }} />
                  </button>
                )}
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
          <div className="nos-glass-strong absolute bottom-3 left-3 flex max-w-[calc(100%-64px)] flex-wrap items-center gap-2 rounded-xl px-2.5 py-1 text-[10px] text-[var(--nos-text)]">
            <span className="font-mono-tabular">
              {center.lat.toFixed(4)}, {center.lon.toFixed(4)} · z{zoom}
              {is3d ? ` · ${pitch}°` : ''}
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
          <aside className="flex max-h-48 w-full shrink-0 flex-col space-y-3 overflow-y-auto overscroll-contain border-t border-[var(--nos-border)] bg-black/25 p-3 md:max-h-none md:w-56 md:border-l md:border-t-0">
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
                    aria-label={`Remove ${p.name}`}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>

            <div className="space-y-1.5 border-t border-[var(--nos-border)] pt-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--nos-muted)]">
                Quick Jump
              </div>
              <div className="space-y-1">
                {OFFLINE_LANDMARKS.map((lm) => (
                  <button
                    key={lm.id}
                    type="button"
                    onClick={() => {
                      setCenter({ lat: lm.lat, lon: lm.lon });
                      setZoom(lm.zoom);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-transparent px-2 py-1.5 text-left text-[11px] transition-colors hover:border-[var(--nos-border)] hover:bg-white/[0.06]"
                  >
                    <span className="truncate font-medium text-[var(--nos-text)]">{lm.name}</span>
                    <span className="shrink-0 font-mono-tabular text-[9px] text-[var(--nos-muted)]">z{lm.zoom}</span>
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
