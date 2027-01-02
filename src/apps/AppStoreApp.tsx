import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Globe,
  Layers,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { APP_REGISTRY } from '../lib/apps';
import {
  STORE_APPLETS,
  STORE_CAPABILITY_TAGS,
  STORE_CATEGORIES,
  buildAppletSearchIndex,
  computeAppletRatingMap,
  filterAndSortAppletsByRating,
  getStoreCapabilityCounts,
  getStoreCategoryCounts,
  isValidStoreReview,
  searchAndFilterApplets,
  type StoreAppletManifest,
  type StoreAppletReview,
  type StoreCategory,
  type StoreRatingSortMode,
} from '../lib/storeCatalog';
import { auditWrappedPackage } from '../lib/securityScanner';
import { slugifyAppId } from '../lib/pwaManifestValidator';
import { vfsMoveToTrash, vfsReadJson, vfsWriteText } from '../lib/vfs';
import { antivirusService } from '../services/antivirusService';
import { nativeKernel } from '../services/kernel';
import { pwaStore } from '../services/pwaStore';
import {
  buildWrappedPackageFromCatalogEntry,
  fetchPwaCatalog,
  fetchPwaManifestForEntry,
  pwaCatalogSearchFilter,
  resolvePwaStartUrl,
  type PwaCatalogEntry,
} from '../services/pwaCatalog';
import { AppIconBadge } from '../components/AppIconBadge';
import { ExpressiveCard, OsSwitch, ShapeIcon } from '../components/ui/ExpressiveControls';
import type { AppId, AppRuntimeProps, KernelCapability } from '../types/os';

interface InstalledAppletRecord {
  id: string;
  slug: string;
  name: string;
  vfsPath: string;
  version: string;
  category?: StoreCategory;
  installedAt: string;
}

const STORE_VFS_PATH = 'home:/.nos/appstore.json';
const REVIEWS_VFS_PATH = 'home:/.nos/appstore-reviews.json';

type FilterTab = 'All' | StoreCategory;

const FILTER_TABS: readonly FilterTab[] = ['All', ...STORE_CATEGORIES];

const RATING_SORT_OPTIONS: ReadonlyArray<{ value: StoreRatingSortMode; label: string }> = [
  { value: 'default', label: 'Sort: Default' },
  { value: 'rating-desc', label: 'Highest rated' },
  { value: 'rating-asc', label: 'Lowest rated' },
  { value: 'most-reviewed', label: 'Most reviewed' },
  { value: 'min-4', label: '4★ & up' },
  { value: 'min-3', label: '3★ & up' },
  { value: 'unrated', label: 'Unrated only' },
];

export const AppStoreApp: React.FC<AppRuntimeProps> = ({
  user,
  settings,
  updateSettings,
  openApp,
  notify,
  playSound,
}) => {
  const [tab, setTab] = useState<'applets' | 'pwa' | 'native' | 'installed'>('applets');
  const [category, setCategory] = useState<FilterTab>('All');
  const [ratingSort, setRatingSort] = useState<StoreRatingSortMode>('default');
  const [selectedCapabilities, setSelectedCapabilities] = useState<KernelCapability[]>([]);
  const [query, setQuery] = useState('');
  const [installed, setInstalled] = useState<InstalledAppletRecord[]>([]);
  const [pwaEntries, setPwaEntries] = useState<PwaCatalogEntry[]>([]);
  const [pwaInstalled, setPwaInstalled] = useState<string[]>([]);
  const [pwaBusyId, setPwaBusyId] = useState<string | null>(null);
  const [pwaLoadError, setPwaLoadError] = useState<string | null>(null);
  const [customPwaUrl, setCustomPwaUrl] = useState('');
  const [reviews, setReviews] = useState<StoreAppletReview[]>([]);
  const [draftReviewId, setDraftReviewId] = useState<string | null>(null);
  const [draftComment, setDraftComment] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const searchIndex = useMemo(() => buildAppletSearchIndex(STORE_APPLETS), []);
  const categoryCounts = useMemo(() => getStoreCategoryCounts(STORE_APPLETS), []);
  const capabilityCounts = useMemo(() => getStoreCapabilityCounts(STORE_APPLETS), []);
  const ratingMap = useMemo(() => computeAppletRatingMap(reviews), [reviews]);
  const userRatingsByApplet = useMemo(() => {
    const out: Record<string, StoreAppletReview> = {};
    for (const r of reviews) {
      if (r.author === user.username) {
        out[r.appletId] = r;
      }
    }
    return out;
  }, [reviews, user.username]);

  const loadInstalled = useCallback(async () => {
    const [storeRes, reviewRes] = await Promise.all([
      vfsReadJson<InstalledAppletRecord[]>(
        STORE_VFS_PATH,
        [],
        (v): v is InstalledAppletRecord[] => Array.isArray(v)
      ),
      vfsReadJson<StoreAppletReview[]>(
        REVIEWS_VFS_PATH,
        [],
        (v): v is StoreAppletReview[] => Array.isArray(v) && v.every(isValidStoreReview)
      ),
    ]);
    setInstalled(storeRes.data);
    setReviews(reviewRes.data);
    setLoadError(
      storeRes.error
        ? `Could not parse store index (${storeRes.error}).`
        : reviewRes.error
          ? `Could not parse reviews (${reviewRes.error}).`
          : null
    );
  }, []);

  useEffect(() => {
    void loadInstalled();
  }, [loadInstalled]);

  const syncPwaCatalog = useCallback(async () => {
    try {
      const entries = await fetchPwaCatalog();
      setPwaEntries(entries);
      setPwaLoadError(null);
    } catch (err) {
      setPwaLoadError(err instanceof Error ? err.message : 'Could not load the PWA catalog.');
    }
    setPwaInstalled(pwaStore.list().filter((p) => p.mode === 'url').map((p) => p.id));
  }, []);

  useEffect(() => {
    void syncPwaCatalog();
    return pwaStore.subscribe(() => {
      setPwaInstalled(pwaStore.list().filter((p) => p.mode === 'url').map((p) => p.id));
    });
  }, [syncPwaCatalog]);

  const installedIds = useMemo(() => new Set(installed.map((i) => i.id)), [installed]);

  const filteredApplets = useMemo(() => {
    const matched = searchAndFilterApplets(searchIndex, {
      category,
      query,
      capabilities: selectedCapabilities,
    });
    return filterAndSortAppletsByRating(matched, ratingMap, ratingSort);
  }, [searchIndex, category, query, selectedCapabilities, ratingMap, ratingSort]);

  const filteredNativeApps = useMemo(() => {
    const q = query.trim().toLowerCase();
    return APP_REGISTRY.filter(
      (a) =>
        !q ||
        a.name.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q)
    );
  }, [query]);

  const filteredInstalled = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return installed;
    return installed.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.slug.toLowerCase().includes(q) ||
        (r.category || '').toLowerCase().includes(q)
    );
  }, [installed, query]);

  const handleInstallApplet = async (manifest: StoreAppletManifest) => {
    setBusyId(manifest.id);
    try {
      const audit = auditWrappedPackage({
        id: manifest.id,
        name: manifest.name,
        mode: 'html',
        html: manifest.htmlContent,
        capabilities: manifest.capabilities,
      });
      const decision = await antivirusService.scanIncomingPayload(
        `${manifest.slug}.html`,
        manifest.htmlContent,
        'appstore',
        'home:/Applications'
      );
      if (!decision.allowed) {
        playSound('error');
        notify(
          `Blocked unsafe package "${manifest.name}" — moved to Quarantine Vault.`,
          'error',
          'security'
        );
        return;
      }
      if (audit.riskLevel === 'high') {
        notify(
          `Installed "${manifest.name}" with elevated permissions (${audit.highRiskCapabilities.join(', ')}).`,
          'warning',
          'security'
        );
      }

      const vfsPath = `home:/Applications/${manifest.slug}.html`;
      await vfsWriteText(vfsPath, manifest.htmlContent);

      // Register in wrapped PWA store & kernel sandbox with declared capabilities
      nativeKernel.grantCapabilities(manifest.id, manifest.capabilities);
      pwaStore.install({
        id: manifest.id,
        name: manifest.name,
        shortName: manifest.name.slice(0, 12),
        description: manifest.tagline,
        version: manifest.version,
        accent: manifest.accent,
        mode: 'html',
        html: manifest.htmlContent,
        capabilities: manifest.capabilities,
        installedAt: Date.now(),
        updatedAt: Date.now(),
      });

      const record: InstalledAppletRecord = {
        id: manifest.id,
        slug: manifest.slug,
        name: manifest.name,
        vfsPath,
        version: manifest.version,
        category: manifest.category,
        installedAt: new Date().toISOString(),
      };
      const next = [record, ...installed.filter((r) => r.id !== manifest.id)];
      await vfsWriteText(STORE_VFS_PATH, JSON.stringify(next, null, 2));
      setInstalled(next);
      playSound('sync');
      notify(`Installed "${manifest.name}" to Applications & Desktop.`, 'success', 'appstore');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Installation failed.', 'error', 'appstore');
    } finally {
      setBusyId(null);
    }
  };

  const handleLaunchApplet = (manifestOrRec: { id: string; vfsPath?: string; name: string }) => {
    const pkg = pwaStore.get(manifestOrRec.id);
    if (pkg) {
      openApp('webapp', { webappPkgId: pkg.id });
    } else if (manifestOrRec.vfsPath) {
      openApp('htmlviewer', { path: manifestOrRec.vfsPath });
    } else {
      notify(`"${manifestOrRec.name}" is not installed yet.`, 'warning', 'appstore');
    }
  };

  const handleUninstallApplet = async (record: InstalledAppletRecord) => {
    setBusyId(record.id);
    try {
      try {
        await vfsMoveToTrash(record.vfsPath);
      } catch {
        // file may already have been deleted manually
      }
      pwaStore.uninstall(record.id);
      const next = installed.filter((r) => r.id !== record.id);
      await vfsWriteText(STORE_VFS_PATH, JSON.stringify(next, null, 2));
      setInstalled(next);
      playSound('trash');
      notify(`Uninstalled "${record.name}" (moved to Trash).`, 'info', 'appstore');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Uninstall failed.', 'error', 'appstore');
    } finally {
      setBusyId(null);
    }
  };

  const toggleDockPin = (appId: AppId) => {
    const pinned = settings.pinnedApps.includes(appId);
    const nextPins = pinned
      ? settings.pinnedApps.filter((id) => id !== appId)
      : [...settings.pinnedApps, appId];
    void updateSettings({ pinnedApps: nextPins });
    playSound('click');
  };

  const filteredPwaEntries = useMemo(
    () => pwaCatalogSearchFilter(pwaEntries, query, tab === 'pwa' ? category : null),
    [pwaEntries, query, category, tab]
  );

  const handleInstallPwa = async (entry: PwaCatalogEntry) => {
    setPwaBusyId(entry.id);
    try {
      const startUrl = resolvePwaStartUrl(entry);
      const audit = auditWrappedPackage({
        id: entry.id,
        name: entry.name,
        mode: 'url',
        url: startUrl,
        capabilities: entry.capabilities,
      });
      const decision = await antivirusService.scanIncomingPayload(
        `${entry.id}.url`,
        startUrl,
        'appstore',
        'home:/Applications'
      );
      if (!decision.allowed) {
        playSound('error');
        notify(
          `Blocked unsafe PWA "${entry.name}" — moved to Quarantine Vault.`,
          'error',
          'security'
        );
        return;
      }
      if (audit.riskLevel === 'high') {
        notify(
          `Installed "${entry.name}" with elevated permissions (${audit.highRiskCapabilities.join(', ')}).`,
          'warning',
          'security'
        );
      }
      let manifest;
      try {
        manifest = await fetchPwaManifestForEntry(entry);
      } catch {
        manifest = undefined; // manifest is optional; the start URL still installs
      }
      const pkg = buildWrappedPackageFromCatalogEntry(entry, manifest);
      nativeKernel.grantCapabilities(pkg.id, pkg.capabilities);
      pwaStore.install(pkg);
      setPwaInstalled((prev) => (prev.includes(pkg.id) ? prev : [...prev, pkg.id]));
      playSound('sync');
      notify(`Installed PWA "${entry.name}" — launches inside nOS with the SDK bridge.`, 'success', 'appstore');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'PWA installation failed.', 'error', 'appstore');
    } finally {
      setPwaBusyId(null);
    }
  };

  const handleLaunchPwa = (id: string) => {
    openApp('webapp', { webappPkgId: id });
  };

  const handleUninstallPwa = (entry: PwaCatalogEntry) => {
    pwaStore.uninstall(entry.id);
    setPwaInstalled((prev) => prev.filter((id) => id !== entry.id));
    playSound('trash');
    notify(`Uninstalled PWA "${entry.name}".`, 'info', 'appstore');
  };

  const toggleCapabilityTag = (cap: KernelCapability) => {
    setSelectedCapabilities((prev) =>
      prev.includes(cap) ? prev.filter((c) => c !== cap) : [...prev, cap]
    );
    playSound('click');
  };

  const handleSaveReview = async (appletId: string, rating: number, comment?: string) => {
    const cleanRating = Math.max(1, Math.min(5, Math.round(rating)));
    const existing = userRatingsByApplet[appletId];
    const nextReview: StoreAppletReview = {
      id: existing?.id || `rev-${appletId}-${user.username}`,
      appletId,
      author: user.username,
      rating: cleanRating,
      comment: comment !== undefined ? comment.trim().slice(0, 180) || undefined : existing?.comment,
      updatedAt: new Date().toISOString(),
    };
    const nextReviews = [
      nextReview,
      ...reviews.filter((r) => !(r.appletId === appletId && r.author === user.username)),
    ];
    try {
      await vfsWriteText(REVIEWS_VFS_PATH, JSON.stringify(nextReviews, null, 2));
      setReviews(nextReviews);
      playSound('click');
      notify(`Saved ${cleanRating}★ review.`, 'success', 'appstore');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save review.', 'error', 'appstore');
    }
  };

  const resetFilters = () => {
    setCategory('All');
    setRatingSort('default');
    setSelectedCapabilities([]);
    setQuery('');
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden text-xs text-[var(--nos-text)]">
      {loadError && (
        <div className="flex items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/12 px-3 py-1.5 text-[11px] text-amber-200">
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
            {loadError}
          </span>
          <button type="button" onClick={() => void loadInstalled()} className="nos-btn py-0.5 px-2 text-[10px]">
            Retry
          </button>
        </div>
      )}

      {/* Header Controls */}
      <div
        style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
        className="flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2.5"
      >
        <div className="flex items-center gap-1.5 overflow-x-auto" role="tablist" aria-label="App Store sections">
          {(
            [
              ['applets', 'Web Applets', Sparkles],
              ['pwa', 'PWA Apps', Globe],
              ['native', 'Native Apps', Layers],
              ['installed', `Installed (${installed.length + pwaInstalled.length})`, CheckCircle2],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`nos-btn shrink-0 whitespace-nowrap py-1 px-2.5 text-[11px] ${
                tab === id ? 'nos-btn-primary' : ''
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              {label}
            </button>
          ))}
        </div>

        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2">
          <div className="relative min-w-[160px] flex-1 sm:max-w-[210px]">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--nos-muted)]" />
            <input
              type="search"
              aria-label="Search indexed applets and apps"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search applets or tags…"
              className="nos-input w-full py-1 pl-8 pr-7 text-xs"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search query"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[var(--nos-muted)] hover:text-[var(--nos-text)]"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {tab === 'applets' && (
            <div
              className="flex flex-wrap items-center gap-1"
              role="group"
              aria-label="Filter applets by capabilities"
            >
              {STORE_CAPABILITY_TAGS.map((cap) => {
                const active = selectedCapabilities.includes(cap);
                const count = capabilityCounts[cap] ?? 0;
                return (
                  <button
                    key={cap}
                    type="button"
                    aria-pressed={active}
                    title={`${cap} (${count} applets)`}
                    onClick={() => toggleCapabilityTag(cap)}
                    style={{
                      background: active
                        ? 'color-mix(in srgb, var(--nos-primary) 18%, transparent)'
                        : 'var(--nos-input-bg)',
                      color: active ? 'var(--nos-primary)' : 'var(--nos-muted)',
                      borderColor: active
                        ? 'color-mix(in srgb, var(--nos-primary) 48%, transparent)'
                        : 'var(--nos-border)',
                    }}
                    className="whitespace-nowrap shrink-0 rounded-lg border px-1.5 py-0.5 font-mono-tabular text-[10px] font-medium transition-colors hover:text-[var(--nos-text)]"
                  >
                    {cap}
                  </button>
                );
              })}
              {selectedCapabilities.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedCapabilities([])}
                  className="whitespace-nowrap shrink-0 rounded-lg px-1.5 py-0.5 text-[10px] font-medium text-[var(--nos-primary)] hover:underline"
                >
                  Clear ({selectedCapabilities.length})
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Category & Rating Filter Bar for Web Applets */}
      {tab === 'applets' && (
        <div
          style={{ borderColor: 'var(--nos-border)' }}
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-black/5 px-3.5 py-2 dark:bg-black/15"
        >
          <div
            className="flex items-center gap-1.5 overflow-x-auto"
            role="tablist"
            aria-label="Filter web applets by category"
          >
            {FILTER_TABS.map((cat) => {
              const active = category === cat;
              const count = categoryCounts[cat] ?? 0;
              return (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCategory(cat)}
                  className={`nos-btn shrink-0 whitespace-nowrap py-1 px-2.5 text-[11px] ${
                    active ? 'nos-btn-primary' : ''
                  }`}
                >
                  <span>{cat}</span>
                  <span className="font-mono-tabular opacity-75">{count}</span>
                </button>
              );
            })}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <select
              aria-label="Filter and sort applets by user rating"
              value={ratingSort}
              onChange={(e) => {
                setRatingSort(e.target.value as StoreRatingSortMode);
                playSound('click');
              }}
              className="nos-input py-1 pl-2.5 pr-7 text-[11px] font-medium"
            >
              {RATING_SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <span className="hidden sm:inline shrink-0 font-mono-tabular text-[11px] text-[var(--nos-muted)]">
              {filteredApplets.length} result{filteredApplets.length === 1 ? '' : 's'}
            </span>
          </div>
        </div>
      )}

      {/* Main Store Grid */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
        {tab === 'applets' && (
          <>
            {filteredApplets.length === 0 ? (
              <div
                style={{ borderColor: 'var(--nos-border)', background: 'var(--nos-fill)' }}
                className="rounded-2xl border p-8 text-center"
              >
                <p className="text-xs font-semibold text-[var(--nos-text)]">No matching web applets found</p>
                <p className="mt-1 text-[11px] text-[var(--nos-muted)]">
                  Try searching for tags like &ldquo;puzzle&rdquo;, &ldquo;pomodoro&rdquo;, &ldquo;base64&rdquo;, or &ldquo;json&rdquo;, or switch categories.
                </p>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="nos-btn nos-btn-primary mt-3 px-4 py-1.5 text-xs"
                >
                  Reset filters
                </button>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {filteredApplets.map((item) => {
                  const isInst = installedIds.has(item.id);
                  const rec = installed.find((r) => r.id === item.id);
                  const busy = busyId === item.id;
                  const summary = ratingMap[item.id];
                  const myReview = userRatingsByApplet[item.id];
                  const isEditingReview = draftReviewId === item.id;
                  return (
                    <ExpressiveCard
                      key={item.id}
                      reducedMotion={settings.reducedMotion}
                      className={`group flex flex-col justify-between space-y-3 p-3.5 ${
                        settings.reducedMotion
                          ? ''
                          : 'hover:-translate-y-1 hover:scale-[1.018] active:scale-[0.988] hover:shadow-[0_14px_28px_-12px_rgba(var(--nos-glow-rgb),0.32)]'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <div
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#06101f] shadow-md"
                          style={{ background: item.accent }}
                        >
                          <ShapeIcon shapeId={item.shapeId} className="h-5 w-5" strokeWidth={2.1} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-semibold text-[var(--nos-text)]">{item.name}</div>
                          <div className="mt-0.5 line-clamp-2 text-[11px] text-[var(--nos-muted)]">{item.tagline}</div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                            <span
                              className={`inline-flex items-center rounded-md border border-[var(--nos-border)] bg-white/[0.045] px-2 py-0.5 font-semibold tracking-tight text-[var(--nos-text)]/85 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] group-hover:border-[var(--nos-primary)]/55 group-hover:bg-[var(--nos-primary)]/14 group-hover:text-[var(--nos-primary)] ${
                                settings.reducedMotion
                                  ? 'transition-colors duration-0'
                                  : 'will-change-transform origin-center transition-[transform,box-shadow,border-color,background-color,color] duration-[280ms] ease-[var(--nos-ease)] group-hover:scale-[1.06] group-hover:-translate-y-[0.5px] group-hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_0_14px_rgba(var(--nos-glow-rgb),0.34),0_2px_6px_rgba(var(--nos-glow-rgb),0.2)] hover:!scale-[1.11] hover:!-translate-y-[1px] hover:!shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_0_20px_rgba(var(--nos-glow-rgb),0.52),0_4px_10px_rgba(var(--nos-glow-rgb),0.26)]'
                              }`}
                            >
                              {item.category}
                            </span>
                            <span>
                              v{item.version} · {item.sizeLabel} · {item.capabilities.join(' · ')}
                            </span>
                          </div>

                          {/* Real user review & rating bar */}
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
                            <div className="flex items-center gap-0.5" role="group" aria-label={`Rate ${item.name}`}>
                              {[1, 2, 3, 4, 5].map((star) => {
                                const filled = (myReview?.rating ?? Math.round(summary?.average ?? 0)) >= star;
                                return (
                                  <button
                                    key={star}
                                    type="button"
                                    aria-label={`Rate ${item.name} ${star} star${star === 1 ? '' : 's'}`}
                                    aria-pressed={myReview?.rating === star}
                                    onClick={() => void handleSaveReview(item.id, star)}
                                    className="rounded p-0.5 transition-transform duration-150 hover:scale-115 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--nos-primary)]"
                                  >
                                    <Star
                                      className={`h-3 w-3 ${
                                        filled
                                          ? 'fill-amber-400 text-amber-400'
                                          : 'text-[var(--nos-muted)]/60 hover:text-amber-300'
                                      }`}
                                    />
                                  </button>
                                );
                              })}
                              <span className="ml-1 font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                                {summary ? `${summary.average.toFixed(1)} (${summary.count})` : 'Unrated'}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                if (isEditingReview) {
                                  setDraftReviewId(null);
                                  setDraftComment('');
                                } else {
                                  setDraftReviewId(item.id);
                                  setDraftComment(myReview?.comment || '');
                                }
                              }}
                              className="text-[10px] font-medium text-[var(--nos-muted)] hover:text-[var(--nos-primary)] hover:underline"
                            >
                              {isEditingReview ? 'Cancel' : myReview?.comment ? 'Edit note' : 'Add note'}
                            </button>
                          </div>

                          {!isEditingReview && summary?.latestComment && (
                            <p className="mt-1 truncate text-[10px] italic text-[var(--nos-muted)]/90">
                              &ldquo;{summary.latestComment}&rdquo;
                            </p>
                          )}

                          {isEditingReview && (
                            <form
                              className="mt-1.5 flex items-center gap-1"
                              onSubmit={(e) => {
                                e.preventDefault();
                                void handleSaveReview(item.id, myReview?.rating ?? 5, draftComment);
                                setDraftReviewId(null);
                                setDraftComment('');
                              }}
                            >
                              <input
                                type="text"
                                value={draftComment}
                                onChange={(e) => setDraftComment(e.target.value)}
                                maxLength={180}
                                placeholder="Short review note…"
                                aria-label={`Review note for ${item.name}`}
                                className="nos-input min-w-0 flex-1 py-0.5 px-2 text-[10px]"
                              />
                              <button type="submit" className="nos-btn nos-btn-primary shrink-0 py-0.5 px-2 text-[10px]">
                                Save
                              </button>
                            </form>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 border-t border-[var(--nos-border)] pt-2.5">
                        {isInst && rec ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleLaunchApplet(rec)}
                              className="nos-btn nos-btn-primary flex-1 whitespace-nowrap py-1 text-[11px]"
                            >
                              <Play className="h-3.5 w-3.5" /> Launch
                            </button>
                            <button
                              type="button"
                              onClick={() => openApp('htmlviewer', { path: rec.vfsPath })}
                              className="nos-btn py-1 px-2.5 text-[11px]"
                              title={`Inspect source for ${rec.name}`}
                              aria-label={`Inspect source for ${rec.name}`}
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleUninstallApplet(rec)}
                              className="nos-btn py-1 px-2.5 text-[11px] text-[var(--nos-text-danger)]"
                              title={`Uninstall ${rec.name}`}
                              aria-label={`Uninstall ${rec.name}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleInstallApplet(item)}
                            className="nos-btn nos-btn-primary w-full whitespace-nowrap py-1.5 text-[11px]"
                          >
                            <Download className="h-3.5 w-3.5" /> {busy ? 'Installing…' : 'Install Applet'}
                          </button>
                        )}
                      </div>
                    </ExpressiveCard>
                  );
                })}
              </div>
            )}
          </>
        )}

        {tab === 'pwa' && (
          <div className="space-y-3">
            <div
              style={{ borderColor: 'var(--nos-border)', background: 'var(--nos-fill)' }}
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5"
            >
              <div className="min-w-0">
                <div className="font-semibold text-[var(--nos-text)]">Progressive Web Apps</div>
                <div className="text-[10px] text-[var(--nos-muted)]">
                  Real PWAs installed by URL/manifest. They launch in the Web App host with the live nOS SDK bridge and your granted capabilities.
                </div>
              </div>
              <button
                type="button"
                onClick={() => void syncPwaCatalog()}
                className="nos-btn shrink-0 py-1 px-2 text-[11px]"
                title="Refresh PWA catalog"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Refresh
              </button>
            </div>

            {pwaLoadError && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/12 px-3 py-2 text-[11px] text-amber-200">
                {pwaLoadError}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const url = customPwaUrl.trim();
                if (!url) return;
                void handleInstallPwa({
                  id: `pwa-${slugifyAppId(new URL(url).hostname)}`,
                  name: new URL(url).hostname,
                  tagline: 'Custom PWA installed by URL',
                  developer: 'Custom',
                  version: '1.0.0',
                  url,
                  category: 'Utilities',
                  tags: ['custom'],
                  accent: '#3b82f6',
                  capabilities: ['storage'],
                  embed: 'unknown',
                });
                setCustomPwaUrl('');
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <input
                type="url"
                value={customPwaUrl}
                onChange={(e) => setCustomPwaUrl(e.target.value)}
                placeholder="https://example.com/ — install any PWA by URL"
                aria-label="PWA URL to install"
                className="nos-input min-w-[200px] flex-1 py-1.5 px-2.5 text-xs"
              />
              <button type="submit" className="nos-btn nos-btn-primary shrink-0 py-1.5 px-3 text-[11px]">
                <Download className="h-3.5 w-3.5" /> Install by URL
              </button>
            </form>

            {filteredPwaEntries.length === 0 ? (
              <div
                style={{ borderColor: 'var(--nos-border)', background: 'var(--nos-fill)' }}
                className="rounded-2xl border p-8 text-center"
              >
                <p className="text-xs font-medium text-[var(--nos-text)]">
                  No PWAs match &ldquo;{query}&rdquo;
                </p>
                <button type="button" onClick={() => setQuery('')} className="nos-btn mt-3 px-3 py-1 text-xs">
                  Clear search
                </button>
              </div>
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-2">
                {filteredPwaEntries.map((entry) => {
                  const isInst = pwaInstalled.includes(entry.id);
                  const busy = pwaBusyId === entry.id;
                  return (
                    <ExpressiveCard key={entry.id} className="p-3.5">
                      <div className="flex items-start gap-3">
                        <div
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white"
                          style={{ background: entry.accent }}
                        >
                          <Globe className="h-5 w-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate font-semibold text-[var(--nos-text)]">{entry.name}</span>
                            {entry.featured && (
                              <span className="rounded-full bg-amber-400/20 px-1.5 py-0.5 text-[9px] font-semibold text-amber-300">
                                Featured
                              </span>
                            )}
                            <span className="rounded-full px-1.5 py-0.5 text-[9px] font-medium" style={{ background: 'var(--nos-fill)', color: 'var(--nos-muted)' }}>
                              {entry.category}
                            </span>
                          </div>
                          <div className="truncate text-[11px] text-[var(--nos-muted)]">{entry.tagline}</div>
                          <div className="mt-0.5 truncate font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                            {resolvePwaStartUrl(entry)} · v{entry.version} · {entry.developer}
                          </div>
                          {entry.description && (
                            <p className="mt-1 line-clamp-2 text-[11px] text-[var(--nos-muted)]">{entry.description}</p>
                          )}
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {entry.capabilities.map((cap) => (
                              <span key={cap} className="rounded-md px-1.5 py-0.5 font-mono-tabular text-[9px]" style={{ background: 'var(--nos-fill)', color: 'var(--nos-muted)' }}>
                                {cap}
                              </span>
                            ))}
                            {entry.tags.slice(0, 3).map((tag) => (
                              <span key={tag} className="rounded-md px-1.5 py-0.5 text-[9px]" style={{ background: 'var(--nos-fill)', color: 'var(--nos-muted)' }}>
                                #{tag}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--nos-border)] pt-2.5">
                        {isInst ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleLaunchPwa(entry.id)}
                              className="nos-btn nos-btn-primary flex-1 whitespace-nowrap py-1 text-[11px]"
                            >
                              <Play className="h-3.5 w-3.5" /> Launch
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleUninstallPwa(entry)}
                              className="nos-btn py-1 px-2.5 text-[11px] text-[var(--nos-text-danger)]"
                              title={`Uninstall ${entry.name}`}
                              aria-label={`Uninstall ${entry.name}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleInstallPwa(entry)}
                            className="nos-btn nos-btn-primary w-full whitespace-nowrap py-1.5 text-[11px]"
                          >
                            <Download className="h-3.5 w-3.5" /> {busy ? 'Installing…' : 'Install PWA'}
                          </button>
                        )}
                      </div>
                    </ExpressiveCard>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'native' && (
          <div className="grid gap-2.5 sm:grid-cols-2">
            {filteredNativeApps.length === 0 ? (
              <div
                style={{ borderColor: 'var(--nos-border)', background: 'var(--nos-fill)' }}
                className="col-span-full rounded-2xl border p-8 text-center"
              >
                <p className="text-xs font-medium text-[var(--nos-text)]">No native apps match &ldquo;{query}&rdquo;</p>
                <button type="button" onClick={() => setQuery('')} className="nos-btn mt-3 px-3 py-1 text-xs">
                  Clear search
                </button>
              </div>
            ) : (
              filteredNativeApps.map((app) => {
                const pinned = settings.pinnedApps.includes(app.id);
                return (
                  <div
                    key={app.id}
                    style={{ borderColor: 'var(--nos-border)', background: 'var(--nos-fill)' }}
                    className="flex items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => openApp(app.id)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    >
                      <AppIconBadge appId={app.id} size="sm" />
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-[var(--nos-text)]">{app.name}</div>
                        <div className="truncate text-[10px] text-[var(--nos-muted)]">{app.category}</div>
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-2">
                      <span className="text-[10px] text-[var(--nos-muted)]">Dock</span>
                      <OsSwitch
                        size="sm"
                        checked={pinned}
                        reducedMotion={settings.reducedMotion}
                        ariaLabel={`Pin ${app.name} to Dock`}
                        onChange={() => toggleDockPin(app.id)}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {tab === 'installed' && (
          <div className="space-y-2.5">
            {filteredInstalled.length === 0 ? (
              <div
                style={{ borderColor: 'var(--nos-border)', background: 'var(--nos-fill)' }}
                className="rounded-2xl border p-8 text-center"
              >
                <p className="text-xs font-medium text-[var(--nos-text)]">
                  {installed.length === 0 ? 'No web applets installed yet' : `No installed applets match "${query}"`}
                </p>
                <p className="mt-1 text-[11px] text-[var(--nos-muted)]">
                  {installed.length === 0
                    ? 'Install any applet from the Web Applets tab — they live as standalone HTML files in home:/Applications/ and run directly inside nOS.'
                    : 'Try clearing your search query.'}
                </p>
                <button
                  type="button"
                  onClick={() => (installed.length === 0 ? setTab('applets') : setQuery(''))}
                  className="nos-btn nos-btn-primary mt-3 px-4 py-1.5 text-xs"
                >
                  {installed.length === 0 ? 'Browse Web Applets' : 'Clear search'}
                </button>
              </div>
            ) : (
              filteredInstalled.map((rec) => (
                <div
                  key={rec.id}
                  style={{ borderColor: 'var(--nos-border)', background: 'var(--nos-fill)' }}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold text-[var(--nos-text)]">{rec.name}</div>
                    <div className="font-mono-tabular truncate text-[10px] text-[var(--nos-muted)]">
                      {rec.vfsPath} · v{rec.version}{rec.category ? ` · ${rec.category}` : ''}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleLaunchApplet(rec)}
                      className="nos-btn nos-btn-primary whitespace-nowrap py-1 px-2.5 text-[11px]"
                    >
                      <Play className="h-3.5 w-3.5" /> Launch
                    </button>
                    <button
                      type="button"
                      onClick={() => openApp('htmlviewer', { path: rec.vfsPath })}
                      className="nos-btn py-1 px-2 text-[11px]"
                      title={`View source for ${rec.name}`}
                      aria-label={`View source for ${rec.name}`}
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleUninstallApplet(rec)}
                      className="nos-btn py-1 px-2 text-[11px] text-[var(--nos-text-danger)]"
                      title={`Uninstall ${rec.name}`}
                      aria-label={`Uninstall ${rec.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default AppStoreApp;
