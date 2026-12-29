import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  BookmarkPlus,
  Captions,
  Check,
  Film,
  FolderOpen,
  ListVideo,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  SkipBack,
  SkipForward,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { findActiveCues, parseSubtitleText, type SubtitleCue } from '../lib/subtitles';
import {
  joinVfsPath,
  parentVfsPath,
  vfsList,
  vfsMediaUrl,
  vfsMkdir,
  vfsReadJson,
  vfsReadText,
  vfsWriteBuffer,
  vfsWriteText,
} from '../lib/vfs';
import type { AppRuntimeProps, VfsEntry } from '../types/os';

const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|ogv)$/i;
const SUBTITLE_EXT_RE = /\.(srt|vtt)$/i;
const PLAYBACK_RATES = [0.5, 1, 1.25, 1.5, 2];
const BOOKMARKS_VFS_PATH = 'home:/.nos/video-bookmarks.json';
const CUE_PAGE_SIZE = 150;

interface VideoBookmark {
  id: string;
  timeSec: number;
  label: string;
  createdAt: number;
}

type BookmarksMap = Record<string, VideoBookmark[]>;

function bookmarkStorageKey(userId: string): string {
  return `nos:video-bookmarks:v1:${userId}`;
}

function isBookmarksMap(val: unknown): val is BookmarksMap {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return false;
  return Object.values(val as Record<string, unknown>).every((list) => Array.isArray(list));
}

function loadLocalBookmarks(userId: string): BookmarksMap {
  try {
    const raw = localStorage.getItem(bookmarkStorageKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return isBookmarksMap(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function saveLocalBookmarks(userId: string, map: BookmarksMap): void {
  try {
    localStorage.setItem(bookmarkStorageKey(userId), JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

function mergeBookmarksMaps(localMap: BookmarksMap, vfsMap: BookmarksMap): BookmarksMap {
  const merged: BookmarksMap = {};
  const keys = new Set([...Object.keys(localMap), ...Object.keys(vfsMap)]);
  for (const pathKey of keys) {
    const byId = new Map<string, VideoBookmark>();
    for (const bm of vfsMap[pathKey] || []) {
      if (bm && typeof bm.id === 'string') byId.set(bm.id, bm);
    }
    for (const bm of localMap[pathKey] || []) {
      if (bm && typeof bm.id === 'string' && !byId.has(bm.id)) byId.set(bm.id, bm);
    }
    merged[pathKey] = Array.from(byId.values()).sort((a, b) => a.timeSec - b.timeSec);
  }
  return merged;
}

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const secs = Math.floor(sec % 60);
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export const VideoPlayerApp: React.FC<AppRuntimeProps> = ({
  isFocused,
  user,
  settings,
  args,
  openApp,
  notify,
  playSound,
  recordRecent,
  onTitleChange,
}) => {
  const reducedMotion = Boolean(settings?.reducedMotion);
  const [videos, setVideos] = useState<VfsEntry[]>([]);
  const [currentPath, setCurrentPath] = useState<string>(args?.path || '');
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [playing, setPlaying] = useState(false);
  const [curTime, setCurTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [pipActive, setPipActive] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [sideTab, setSideTab] = useState<'playlist' | 'bookmarks' | 'subtitles'>('playlist');
  const [dropActive, setDropActive] = useState(false);

  // Seek bar hover & pointer-scrub state
  const [seekHoverRatio, setSeekHoverRatio] = useState<number | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const [scrubRatio, setScrubRatio] = useState<number | null>(null);
  const [hoveredBookmarkId, setHoveredBookmarkId] = useState<string | null>(null);
  const [justBookmarked, setJustBookmarked] = useState(false);

  // Bookmarking state (synced to localStorage + home:/.nos/video-bookmarks.json)
  const [bookmarksByVideo, setBookmarksByVideo] = useState<BookmarksMap>(() => loadLocalBookmarks(user.id));
  const [bookmarkSyncError, setBookmarkSyncError] = useState<string | null>(null);
  const [bookmarkNote, setBookmarkNote] = useState('');
  const [editingBookmarkId, setEditingBookmarkId] = useState<string | null>(null);
  const [editingLabel, setEditingLabel] = useState('');

  // External SRT/VTT Subtitles state
  const [subtitles, setSubtitles] = useState<SubtitleCue[]>([]);
  const [subtitleName, setSubtitleName] = useState<string>('');
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(true);
  const [subtitleOffsetSec, setSubtitleOffsetSec] = useState(0);
  const [subtitleQuery, setSubtitleQuery] = useState('');
  const [cueVisibleLimit, setCueVisibleLimit] = useState(CUE_PAGE_SIZE);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const seekTrackRef = useRef<HTMLDivElement | null>(null);
  const uploadRef = useRef<HTMLInputElement | null>(null);
  const subtitleInputRef = useRef<HTMLInputElement | null>(null);
  const currentPathRef = useRef(currentPath);
  currentPathRef.current = currentPath;

  const currentBookmarks = useMemo(() => {
    if (!currentPath) return [];
    const list = bookmarksByVideo[currentPath] || [];
    return list.slice().sort((a, b) => a.timeSec - b.timeSec);
  }, [bookmarksByVideo, currentPath]);

  const activeCues = useMemo(
    () => (subtitlesEnabled ? findActiveCues(subtitles, curTime, subtitleOffsetSec) : []),
    [subtitlesEnabled, subtitles, curTime, subtitleOffsetSec]
  );

  const filteredCues = useMemo(() => {
    const q = subtitleQuery.trim().toLowerCase();
    if (!q) return subtitles;
    return subtitles.filter((cue) => cue.text.toLowerCase().includes(q));
  }, [subtitles, subtitleQuery]);

  const loadVfsBookmarks = useCallback(async () => {
    const res = await vfsReadJson<BookmarksMap>(BOOKMARKS_VFS_PATH, {}, isBookmarksMap);
    if (res.error) {
      setBookmarkSyncError(res.error);
      return;
    }
    setBookmarkSyncError(null);
    if (!res.notFound) {
      setBookmarksByVideo((prev) => {
        const merged = mergeBookmarksMaps(prev, res.data);
        saveLocalBookmarks(user.id, merged);
        return merged;
      });
    }
  }, [user.id]);

  useEffect(() => {
    void loadVfsBookmarks();
  }, [loadVfsBookmarks]);

  const persistBookmarksMap = useCallback(
    (updater: (prev: BookmarksMap) => BookmarksMap) => {
      setBookmarksByVideo((prev) => {
        const next = updater(prev);
        saveLocalBookmarks(user.id, next);
        void vfsWriteText(BOOKMARKS_VFS_PATH, JSON.stringify(next, null, 2))
          .then(() => setBookmarkSyncError(null))
          .catch((err) => {
            setBookmarkSyncError(err instanceof Error ? err.message : 'VFS bookmark sync failed.');
          });
        return next;
      });
    },
    [user.id]
  );

  const scanLibrary = useCallback(async () => {
    const found: VfsEntry[] = [];
    const seen = new Set<string>();
    for (const dir of ['home:/Videos', 'home:/Desktop', 'home:/Documents', 'opfs:/']) {
      try {
        const list = await vfsList(dir);
        for (const entry of list) {
          if (!entry.isDirectory && VIDEO_EXT_RE.test(entry.name) && !seen.has(entry.path)) {
            seen.add(entry.path);
            found.push(entry);
          }
        }
      } catch {
        // Folder may not exist yet
      }
    }
    if (args?.path && !seen.has(args.path)) {
      const name = args.path.split('/').pop() || args.path;
      found.unshift({
        name,
        path: args.path,
        isDirectory: false,
        size: 0,
        mtime: Date.now(),
        mime: 'video/mp4',
      });
    }
    setVideos(found);
    if (!currentPathRef.current && args?.path) {
      setCurrentPath(args.path);
    } else if (!currentPathRef.current && found.length > 0) {
      setCurrentPath(found[0].path);
    }
  }, [args?.path]);

  useEffect(() => {
    void scanLibrary();
    const onChanged = () => {
      void scanLibrary();
    };
    window.addEventListener('nos:vfs-changed', onChanged);
    return () => window.removeEventListener('nos:vfs-changed', onChanged);
  }, [scanLibrary]);

  useEffect(() => {
    if (args?.path) {
      setCurrentPath(args.path);
    }
  }, [args?.path]);

  // Auto-detect matching sibling .vtt or .srt file when switching VFS video
  useEffect(() => {
    setCueVisibleLimit(CUE_PAGE_SIZE);
    setSubtitleQuery('');
    if (!currentPath) {
      setSubtitles([]);
      setSubtitleName('');
      return;
    }
    let cancelled = false;
    const dot = currentPath.lastIndexOf('.');
    const base = dot > 0 ? currentPath.slice(0, dot) : currentPath;
    const folder = parentVfsPath(currentPath);

    (async () => {
      for (const ext of ['.vtt', '.srt']) {
        const candidate = `${base}${ext}`;
        try {
          const text = await vfsReadText(candidate);
          if (cancelled) return;
          const cues = parseSubtitleText(text);
          if (cues.length > 0) {
            setSubtitles(cues);
            setSubtitleName(candidate.split('/').pop() || candidate);
            setSubtitlesEnabled(true);
            setSubtitleOffsetSec(0);
            return;
          }
        } catch {
          // sibling subtitle not present
        }
      }
      if (!cancelled && folder) {
        setSubtitles([]);
        setSubtitleName('');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [currentPath]);

  // Load selected video URL cleanly and revoke blob URLs on switch
  useEffect(() => {
    setPlaying(false);
    setCurTime(0);
    setDuration(0);
    if (!currentPath) {
      setVideoUrl(null);
      onTitleChange?.('Video Player');
      return;
    }
    let cancelled = false;
    let revokeUrl: string | null = null;
    setLoading(true);
    setError(null);

    const fileName = currentPath.split('/').pop() || currentPath;
    onTitleChange?.(`Video Player — ${fileName}`);
    recordRecent(currentPath, 'video');

    vfsMediaUrl(currentPath)
      .then((res) => {
        if (cancelled) {
          if (res.revoke) URL.revokeObjectURL(res.url);
          return;
        }
        if (res.revoke) revokeUrl = res.url;
        setVideoUrl(res.url);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Unable to open video file.');
        setLoading(false);
      });

    return () => {
      cancelled = true;
      if (revokeUrl) URL.revokeObjectURL(revokeUrl);
    };
  }, [currentPath, onTitleChange, recordRecent]);

  // Keep HTMLMediaElement volume/muted/playbackRate synced
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.volume = muted ? 0 : volume;
    el.muted = muted;
    el.playbackRate = rate;
  }, [volume, muted, rate, videoUrl]);

  useEffect(() => {
    const onFs = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    const onLeavePip = () => setPipActive(false);
    el.addEventListener('leavepictureinpicture', onLeavePip);
    return () => el.removeEventListener('leavepictureinpicture', onLeavePip);
  }, [videoUrl]);

  const togglePlay = useCallback(() => {
    const el = videoRef.current;
    if (!el || !videoUrl) return;
    if (el.paused) {
      el.play().catch((err) => notify(err instanceof Error ? err.message : 'Playback blocked.', 'warning', 'video'));
    } else {
      el.pause();
    }
  }, [notify, videoUrl]);

  const seekTo = useCallback((sec: number) => {
    const el = videoRef.current;
    if (!el) return;
    const limit = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : Math.max(sec, 0);
    const next = Math.max(0, Math.min(limit, sec));
    el.currentTime = next;
    setCurTime(next);
  }, []);

  const seekBy = useCallback(
    (deltaSec: number) => {
      const el = videoRef.current;
      if (!el || !Number.isFinite(el.duration)) return;
      seekTo(el.currentTime + deltaSec);
    },
    [seekTo]
  );

  const addBookmarkAtCurrent = useCallback(
    (customLabel?: string) => {
      if (!currentPath || !videoUrl) return;
      const t = videoRef.current ? videoRef.current.currentTime : curTime;
      const label = (customLabel ?? bookmarkNote).trim() || `Marker @ ${fmtTime(t)}`;
      const entry: VideoBookmark = {
        id: `bm-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        timeSec: Math.round(t * 10) / 10,
        label,
        createdAt: Date.now(),
      };
      persistBookmarksMap((prev) => ({
        ...prev,
        [currentPath]: [...(prev[currentPath] || []), entry],
      }));
      setBookmarkNote('');
      setJustBookmarked(true);
      window.setTimeout(() => setJustBookmarked(false), 900);
      playSound('click');
      notify(`Bookmarked ${fmtTime(t)} — "${label}"`, 'success', 'video');
    },
    [bookmarkNote, curTime, currentPath, notify, persistBookmarksMap, playSound, videoUrl]
  );

  const removeBookmark = (id: string) => {
    if (!currentPath) return;
    persistBookmarksMap((prev) => ({
      ...prev,
      [currentPath]: (prev[currentPath] || []).filter((b) => b.id !== id),
    }));
  };

  const commitBookmarkRename = (id: string) => {
    if (!currentPath) return;
    const trimmed = editingLabel.trim();
    if (trimmed) {
      persistBookmarksMap((prev) => ({
        ...prev,
        [currentPath]: (prev[currentPath] || []).map((b) => (b.id === id ? { ...b, label: trimmed } : b)),
      }));
    }
    setEditingBookmarkId(null);
    setEditingLabel('');
  };

  const loadSubtitleFile = async (file: File) => {
    try {
      const raw = await file.text();
      const parsed = parseSubtitleText(raw);
      if (parsed.length === 0) {
        notify(`No valid SRT or WebVTT cues found in "${file.name}".`, 'warning', 'video');
        return;
      }
      setSubtitles(parsed);
      setSubtitleName(file.name);
      setSubtitlesEnabled(true);
      setSubtitleOffsetSec(0);
      setSubtitleQuery('');
      setCueVisibleLimit(CUE_PAGE_SIZE);
      setSideTab('subtitles');
      setSidebarOpen(true);
      playSound('sync');
      notify(`Loaded ${parsed.length} subtitle cues from ${file.name}.`, 'success', 'video');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to parse subtitle file.', 'error', 'video');
    }
  };

  const stepTrack = useCallback(
    (dir: 1 | -1) => {
      if (videos.length === 0) return;
      const idx = videos.findIndex((v) => v.path === currentPath);
      const nextIdx = idx === -1 ? 0 : (idx + dir + videos.length) % videos.length;
      setCurrentPath(videos[nextIdx].path);
    },
    [videos, currentPath]
  );

  const togglePip = useCallback(async () => {
    const el = videoRef.current as any;
    if (!el) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        setPipActive(false);
      } else if (document.pictureInPictureEnabled && typeof el.requestPictureInPicture === 'function') {
        await el.requestPictureInPicture();
        setPipActive(true);
      } else {
        notify('Picture-in-Picture is not supported in this browser context.', 'warning', 'video');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not enter Picture-in-Picture.', 'warning', 'video');
    }
  }, [notify]);

  const toggleFullscreen = useCallback(async () => {
    const box = containerRef.current;
    if (!box) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await box.requestFullscreen();
      }
    } catch {
      notify('Fullscreen permission blocked.', 'warning', 'video');
    }
  }, [notify]);

  // Scoped video keyboard shortcuts when Video Player window is focused
  useEffect(() => {
    if (!isFocused) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.key === ' ') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowLeft' && !e.altKey) {
        e.preventDefault();
        seekBy(-10);
      } else if (e.key === 'ArrowRight' && !e.altKey) {
        e.preventDefault();
        seekBy(10);
      } else if (e.key.toLowerCase() === 'm' && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setMuted((v) => !v);
      } else if (e.key.toLowerCase() === 'p' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        void togglePip();
      } else if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        void toggleFullscreen();
      } else if (e.key.toLowerCase() === 'b' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        addBookmarkAtCurrent();
      } else if (e.key.toLowerCase() === 'c' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setSubtitlesEnabled((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFocused, togglePlay, seekBy, togglePip, toggleFullscreen, addBookmarkAtCurrent]);

  const handleImportFiles = async (files: FileList) => {
    await vfsMkdir('home:/Videos').catch(() => {});
    let firstLoaded: string | null = null;
    for (const file of Array.from(files)) {
      if (SUBTITLE_EXT_RE.test(file.name)) {
        await loadSubtitleFile(file);
        continue;
      }
      if (!VIDEO_EXT_RE.test(file.name) && !file.type.startsWith('video/')) {
        notify(`Skipped "${file.name}" (unsupported format).`, 'warning', 'video');
        continue;
      }
      if (file.size > 12 * 1024 * 1024) {
        notify(`Skipped "${file.name}" (exceeds 12 MB upload limit).`, 'warning', 'video');
        continue;
      }
      try {
        const dest = joinVfsPath('home:/Videos', file.name);
        await vfsWriteBuffer(dest, await file.arrayBuffer());
        if (!firstLoaded) firstLoaded = dest;
      } catch (err) {
        notify(err instanceof Error ? err.message : `Failed to upload ${file.name}.`, 'error', 'video');
      }
    }
    if (firstLoaded) {
      playSound('sync');
      notify('Imported video into home:/Videos/', 'success', 'video');
      await scanLibrary();
      setCurrentPath(firstLoaded);
    }
  };

  const activeEntry = videos.find((v) => v.path === currentPath);

  return (
    <div
      ref={containerRef}
      className="relative flex h-full w-full overflow-hidden bg-[#050810] text-xs text-[#eef3fb]"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          e.stopPropagation();
          setDropActive(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDropActive(false);
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files?.length) {
          e.preventDefault();
          e.stopPropagation();
          setDropActive(false);
          void handleImportFiles(e.dataTransfer.files);
        }
      }}
    >
      {/* Hidden File Uploaders */}
      <input
        ref={uploadRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime,video/ogg,.mp4,.webm,.mov,.m4v,.ogv"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            void handleImportFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />
      <input
        ref={subtitleInputRef}
        type="file"
        accept=".srt,.vtt,text/vtt,application/x-subrip"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void loadSubtitleFile(file);
          e.target.value = '';
        }}
      />

      {/* Main Theater Viewport */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--nos-border)] bg-white/[0.03] px-3 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <Film className="h-4 w-4 shrink-0 text-[var(--nos-primary)]" />
            <span className="truncate font-semibold">{activeEntry?.name || 'No video selected'}</span>
            {currentPath && (
              <span className="hidden lg:inline truncate font-mono-tabular text-[11px] text-[var(--nos-muted)]">
                · {currentPath}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => subtitleInputRef.current?.click()}
              className="nos-btn py-1 px-2 text-[11px]"
              title="Load external .srt or .vtt subtitles"
            >
              <Captions className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">SRT/VTT</span>
            </button>
            <button type="button" onClick={() => uploadRef.current?.click()} className="nos-btn py-1 px-2 text-[11px]">
              <Upload className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Video</span>
            </button>
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              className={`nos-btn py-1 px-2 text-[11px] ${sidebarOpen ? 'nos-btn-primary' : ''}`}
              title="Toggle Library, Bookmarks & Subtitles Drawer"
            >
              <ListVideo className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Video Stage + Live Subtitle Overlay */}
        <div className="relative flex min-h-0 flex-1 items-center justify-center bg-black p-3">
          {error ? (
            <div className="text-center text-red-300">
              <p className="font-medium">{error}</p>
              <button type="button" onClick={() => void scanLibrary()} className="nos-btn mt-3 text-[11px]">
                Retry
              </button>
            </div>
          ) : !currentPath || !videoUrl ? (
            <div className="flex max-w-sm flex-col items-center gap-3 text-center text-[var(--nos-muted)]">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--nos-primary)]/15 text-[var(--nos-primary)]">
                <Film className="h-7 w-7" />
              </div>
              <p className="text-sm font-semibold text-white">
                {loading ? 'Loading video stream…' : 'Drop a video or .srt/.vtt subtitle file'}
              </p>
              <p className="text-[11px] leading-relaxed">
                Store clips inside <span className="font-mono-tabular text-white">home:/Videos/</span>, drop SRT/VTT captions, or press <kbd className="font-mono-tabular text-white">B</kbd> during playback to drop timestamp bookmarks.
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <button type="button" onClick={() => uploadRef.current?.click()} className="nos-btn nos-btn-primary text-[11px]">
                  <Upload className="h-3.5 w-3.5" /> Upload Video
                </button>
                <button type="button" onClick={() => openApp('files', { path: 'home:/Videos' })} className="nos-btn text-[11px]">
                  <FolderOpen className="h-3.5 w-3.5" /> Open Videos
                </button>
              </div>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                src={videoUrl}
                onClick={togglePlay}
                onDoubleClick={() => void toggleFullscreen()}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onEnded={() => setPlaying(false)}
                onTimeUpdate={(e) => setCurTime(e.currentTarget.currentTime)}
                onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
                onError={() => setError('Browser could not decode this video format.')}
                className="max-h-full max-w-full cursor-pointer rounded-xl object-contain shadow-2xl"
                playsInline
              />

              {/* Styled Live Subtitle Overlay */}
              {activeCues.length > 0 && (
                <div className="pointer-events-none absolute inset-x-6 bottom-5 flex flex-col items-center gap-1 text-center">
                  {activeCues.map((cue) => (
                    <div
                      key={cue.id}
                      className="max-w-xl whitespace-pre-line rounded-lg bg-black/80 px-3 py-1.5 text-sm font-medium leading-snug text-white shadow-lg ring-1 ring-white/15"
                    >
                      {cue.text}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        {/* Transport & Timeline Control Bar */}
        <div className="border-t border-[var(--nos-border)] bg-white/[0.03] px-3 py-2.5 space-y-2.5">
          {/* Interactive Animated Seek Rail with Hover Preview & Bookmark Markers */}
          {(() => {
            const safeDuration = duration > 0 ? duration : 0;
            const playRatio = safeDuration > 0 ? Math.max(0, Math.min(1, curTime / safeDuration)) : 0;
            const displayRatio = scrubbing && scrubRatio !== null ? scrubRatio : playRatio;
            const previewRatio = scrubbing && scrubRatio !== null ? scrubRatio : seekHoverRatio;
            const previewSec = previewRatio !== null && safeDuration > 0 ? previewRatio * safeDuration : null;
            const nearbyBookmark =
              previewRatio !== null && safeDuration > 0
                ? currentBookmarks.find((bm) => Math.abs(bm.timeSec / safeDuration - previewRatio) < 0.018)
                : currentBookmarks.find((bm) => bm.id === hoveredBookmarkId);
            const activeTrackAnim = !reducedMotion ? 'transition-[transform,opacity] duration-150 ease-out' : '';

            const computeRatioFromClientX = (clientX: number): number => {
              const el = seekTrackRef.current;
              if (!el) return 0;
              const rect = el.getBoundingClientRect();
              if (rect.width <= 0) return 0;
              return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
            };

            return (
              <div className="flex items-center gap-2.5">
                <span className="font-mono-tabular w-11 text-right text-[11px] text-[var(--nos-muted)]">
                  {fmtTime(scrubbing && scrubRatio !== null ? scrubRatio * safeDuration : curTime)}
                </span>

                <div
                  ref={seekTrackRef}
                  role="slider"
                  tabIndex={videoUrl ? 0 : -1}
                  aria-label="Seek video timeline"
                  aria-valuemin={0}
                  aria-valuemax={Math.round(safeDuration)}
                  aria-valuenow={Math.round(curTime)}
                  aria-disabled={!videoUrl}
                  onPointerDown={(e) => {
                    if (!videoUrl || safeDuration <= 0) return;
                    if ((e.target as HTMLElement).closest('button[data-bm-pin="true"]')) return;
                    e.preventDefault();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    const ratio = computeRatioFromClientX(e.clientX);
                    setScrubbing(true);
                    setScrubRatio(ratio);
                    setSeekHoverRatio(ratio);
                    seekTo(ratio * safeDuration);
                  }}
                  onPointerMove={(e) => {
                    if (!videoUrl || safeDuration <= 0) return;
                    const ratio = computeRatioFromClientX(e.clientX);
                    setSeekHoverRatio(ratio);
                    if (scrubbing) {
                      setScrubRatio(ratio);
                      seekTo(ratio * safeDuration);
                    }
                  }}
                  onPointerUp={(e) => {
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                    if (scrubbing && scrubRatio !== null && safeDuration > 0) {
                      seekTo(scrubRatio * safeDuration);
                    }
                    setScrubbing(false);
                    setScrubRatio(null);
                  }}
                  onPointerCancel={() => {
                    setScrubbing(false);
                    setScrubRatio(null);
                  }}
                  onPointerLeave={() => {
                    if (!scrubbing) setSeekHoverRatio(null);
                  }}
                  onKeyDown={(e) => {
                    if (!videoUrl || safeDuration <= 0) return;
                    if (e.key === 'ArrowLeft') {
                      e.preventDefault();
                      seekBy(-5);
                    } else if (e.key === 'ArrowRight') {
                      e.preventDefault();
                      seekBy(5);
                    } else if (e.key === 'Home') {
                      e.preventDefault();
                      seekTo(0);
                    } else if (e.key === 'End') {
                      e.preventDefault();
                      seekTo(safeDuration);
                    }
                  }}
                  className={`group/seek relative flex h-6 flex-1 select-none items-center touch-none focus:outline-none ${
                    videoUrl ? 'cursor-pointer' : 'opacity-45 cursor-not-allowed'
                  }`}
                >
                  {/* Hover / Scrub Floating Timestamp Tooltip */}
                  {previewSec !== null && previewRatio !== null && (
                    <div
                      style={{ left: `${Math.max(5, Math.min(95, previewRatio * 100))}%` }}
                      className={`pointer-events-none absolute -top-7 z-20 -translate-x-1/2 whitespace-nowrap rounded-md border border-cyan-400/35 bg-[#08101e]/95 px-2 py-0.5 text-[10px] font-medium text-white shadow-lg ${activeTrackAnim}`}
                    >
                      <span className="font-mono-tabular text-[var(--nos-primary)]">{fmtTime(previewSec)}</span>
                      {nearbyBookmark && (
                        <span className="ml-1.5 text-amber-300">· {nearbyBookmark.label}</span>
                      )}
                    </div>
                  )}

                  {/* Interactive Rail Track (GPU scaleY expansion on hover/scrub) */}
                  <div
                    className={`relative h-1.5 w-full origin-center overflow-hidden rounded-full bg-white/15 ${activeTrackAnim} ${
                      scrubbing
                        ? 'scale-y-[1.9] ring-1 ring-cyan-400/40'
                        : 'group-hover/seek:scale-y-[1.55] group-focus-visible/seek:scale-y-[1.55]'
                    }`}
                  >
                    {/* Hover Ghost Preview Bar */}
                    {seekHoverRatio !== null && (
                      <div
                        style={{ transform: `scaleX(${seekHoverRatio})` }}
                        className="absolute inset-y-0 left-0 w-full origin-left bg-white/20"
                      />
                    )}
                    {/* Active Progress Fill */}
                    <div
                      style={{ transform: `scaleX(${displayRatio})` }}
                      className="absolute inset-y-0 left-0 w-full origin-left bg-gradient-to-r from-[var(--nos-primary)] via-cyan-300 to-sky-400"
                    />
                  </div>

                  {/* Glowing Animated Scrubber Thumb */}
                  {videoUrl && (
                    <div
                      style={{ left: `${displayRatio * 100}%` }}
                      className={`pointer-events-none absolute top-1/2 z-10 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#050810] bg-[var(--nos-primary)] shadow-[0_0_12px_rgba(56,189,248,0.8)] ${activeTrackAnim} ${
                        scrubbing
                          ? 'scale-125 opacity-100'
                          : 'scale-0 opacity-0 group-hover/seek:scale-100 group-hover/seek:opacity-100 group-focus-visible/seek:scale-100 group-focus-visible/seek:opacity-100'
                      }`}
                    />
                  )}

                  {/* Animated Bookmark Marker Pins */}
                  {safeDuration > 0 &&
                    currentBookmarks.map((bm) => {
                      const pct = Math.max(0, Math.min(100, (bm.timeSec / safeDuration) * 100));
                      const isHot =
                        hoveredBookmarkId === bm.id ||
                        (seekHoverRatio !== null && Math.abs(bm.timeSec / safeDuration - seekHoverRatio) < 0.018);
                      return (
                        <button
                          key={bm.id}
                          type="button"
                          data-bm-pin="true"
                          onClick={(e) => {
                            e.stopPropagation();
                            seekTo(bm.timeSec);
                          }}
                          onMouseEnter={() => setHoveredBookmarkId(bm.id)}
                          onMouseLeave={() => setHoveredBookmarkId((cur) => (cur === bm.id ? null : cur))}
                          onFocus={() => setHoveredBookmarkId(bm.id)}
                          onBlur={() => setHoveredBookmarkId((cur) => (cur === bm.id ? null : cur))}
                          style={{ left: `${pct}%` }}
                          title={`${fmtTime(bm.timeSec)} — ${bm.label}`}
                          aria-label={`Jump to bookmark ${bm.label} at ${fmtTime(bm.timeSec)}`}
                          className={`absolute top-1/2 z-20 flex h-3.5 w-2.5 -translate-x-1/2 -translate-y-1/2 items-center justify-center ${activeTrackAnim} ${
                            isHot ? 'scale-125' : 'scale-100 hover:scale-125'
                          }`}
                        >
                          <span
                            className={`h-2.5 w-1.5 rotate-45 rounded-[2px] border border-[#050810] shadow-md ${
                              isHot ? 'bg-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.9)]' : 'bg-amber-400'
                            }`}
                          />
                        </button>
                      );
                    })}
                </div>

                <span className="font-mono-tabular w-11 text-[11px] text-[var(--nos-muted)]">
                  {fmtTime(duration)}
                </span>
              </div>
            );
          })()}

          {/* Playback Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              <button type="button" onClick={() => stepTrack(-1)} disabled={videos.length < 2} className="nos-btn p-1.5" title="Previous video">
                <SkipBack className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={() => seekBy(-10)} disabled={!videoUrl} className="nos-btn p-1.5" title="Rewind 10s (Left arrow)">
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={togglePlay} disabled={!videoUrl} className="nos-btn nos-btn-primary px-3 py-1.5" title="Play / Pause (Space)">
                {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </button>
              <button type="button" onClick={() => seekBy(10)} disabled={!videoUrl} className="nos-btn p-1.5" title="Forward 10s (Right arrow)">
                <RotateCw className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={() => stepTrack(1)} disabled={videos.length < 2} className="nos-btn p-1.5" title="Next video">
                <SkipForward className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  addBookmarkAtCurrent();
                  setSideTab('bookmarks');
                  setSidebarOpen(true);
                }}
                disabled={!videoUrl}
                className={`nos-btn ml-1 border-amber-400/35 bg-amber-500/12 px-2.5 py-1.5 text-[11px] font-medium text-amber-200 hover:border-amber-400/60 hover:bg-amber-500/20 ${
                  !reducedMotion ? 'transition-[transform,opacity] duration-150 active:scale-95' : ''
                }`}
                title="Save timestamp bookmark at current position (B)"
              >
                {justBookmarked ? (
                  <Check className="h-3.5 w-3.5 text-emerald-300" />
                ) : (
                  <BookmarkPlus className="h-3.5 w-3.5 text-amber-300" />
                )}
                <span>{justBookmarked ? 'Saved' : 'Bookmark'}</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              {/* Subtitles CC toggle */}
              <button
                type="button"
                onClick={() => {
                  if (subtitles.length === 0) {
                    subtitleInputRef.current?.click();
                  } else {
                    setSubtitlesEnabled((v) => !v);
                  }
                }}
                className={`nos-btn px-2 py-1 text-[11px] font-semibold ${
                  subtitles.length > 0 && subtitlesEnabled ? 'nos-btn-primary' : ''
                }`}
                title={subtitles.length > 0 ? 'Toggle Captions (C)' : 'Load .srt or .vtt subtitles'}
              >
                CC
              </button>

              {/* Playback Speed */}
              <button
                type="button"
                onClick={() => {
                  const idx = PLAYBACK_RATES.indexOf(rate);
                  setRate(PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length]);
                }}
                className="nos-btn font-mono-tabular px-2 py-1 text-[11px]"
                title="Cycle playback speed"
              >
                {rate}x
              </button>

              {/* Volume */}
              <div className="hidden sm:flex items-center gap-1.5">
                <button type="button" onClick={() => setMuted((v) => !v)} className="nos-btn p-1.5" title="Mute (M)">
                  {muted || volume === 0 ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setVolume(next);
                    if (next > 0 && muted) setMuted(false);
                  }}
                  className="w-14 accent-[var(--nos-primary)]"
                  aria-label="Volume"
                />
              </div>

              <button
                type="button"
                onClick={() => void togglePip()}
                disabled={!videoUrl}
                className={`nos-btn p-1.5 ${pipActive ? 'nos-btn-primary' : ''}`}
                title="Picture-in-Picture (P)"
              >
                <PictureInPicture2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                disabled={!videoUrl}
                className="nos-btn p-1.5"
                title="Fullscreen (F)"
              >
                {isFullscreen ? <Minimize className="h-3.5 w-3.5" /> : <Maximize className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Responsive Drawer: Inline side column on sm+, slide-over drawer on mobile/compact */}
      {sidebarOpen && (
        <>
          <div
            onClick={() => setSidebarOpen(false)}
            className="fixed inset-0 z-10 bg-black/50 sm:hidden"
            aria-hidden="true"
          />
          <aside className="absolute inset-y-0 right-0 z-20 flex w-72 max-w-[88vw] shrink-0 flex-col border-l border-[var(--nos-border)] bg-[#070b15]/95 backdrop-blur-md sm:static sm:w-64 sm:max-w-none sm:bg-black/40 sm:backdrop-blur-none">
            <div className="flex items-center gap-1 border-b border-[var(--nos-border)] p-1.5">
              <div className="grid flex-1 grid-cols-3 gap-1">
                {(
                  [
                    ['playlist', `Library (${videos.length})`],
                    ['bookmarks', `Marks (${currentBookmarks.length})`],
                    ['subtitles', `Subs (${subtitles.length})`],
                  ] as const
                ).map(([id, lbl]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSideTab(id)}
                    className={`rounded-lg py-1.5 text-[10px] font-medium transition-colors ${
                      sideTab === id ? 'bg-[var(--nos-primary)] text-[#06101f] font-semibold' : 'text-[var(--nos-muted)] hover:text-white'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="rounded-lg p-1.5 text-[var(--nos-muted)] hover:bg-white/10 hover:text-white sm:hidden"
                aria-label="Close drawer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {bookmarkSyncError && sideTab === 'bookmarks' && (
              <div className="flex items-center justify-between gap-2 border-b border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[10px] text-amber-200">
                <span className="flex items-center gap-1 truncate">
                  <AlertTriangle className="h-3 w-3 shrink-0 text-amber-400" />
                  <span className="truncate">{bookmarkSyncError}</span>
                </span>
                <button type="button" onClick={() => void loadVfsBookmarks()} className="nos-btn shrink-0 py-0.5 px-1.5 text-[10px]">
                  Retry
                </button>
              </div>
            )}

            {sideTab === 'playlist' && (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="flex items-center justify-between border-b border-[var(--nos-border)] px-3 py-1.5">
                  <span className="text-[11px] text-[var(--nos-muted)]">VFS Videos</span>
                  <button
                    type="button"
                    onClick={() => void scanLibrary()}
                    className="rounded-lg p-1 text-[var(--nos-muted)] hover:bg-white/10 hover:text-white"
                    title="Rescan VFS folders"
                  >
                    <RefreshCw className="h-3 w-3" />
                  </button>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 space-y-1">
                  {videos.length === 0 ? (
                    <p className="px-2 py-4 text-center text-[11px] leading-relaxed text-[var(--nos-muted)]">
                      No MP4 or WebM videos found yet. Import or drop one here.
                    </p>
                  ) : (
                    videos.map((v) => {
                      const active = v.path === currentPath;
                      return (
                        <button
                          key={v.path}
                          type="button"
                          onClick={() => setCurrentPath(v.path)}
                          className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left transition-colors ${
                            active ? 'bg-[var(--nos-primary)]/20 text-white' : 'text-[var(--nos-muted)] hover:bg-white/8 hover:text-white'
                          }`}
                        >
                          <Film className="h-3.5 w-3.5 shrink-0 text-[var(--nos-primary)]" />
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-medium">{v.name}</div>
                            <div className="truncate font-mono-tabular text-[10px] opacity-70">{v.path}</div>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {sideTab === 'bookmarks' && (
              <div className="flex min-h-0 flex-1 flex-col">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    addBookmarkAtCurrent();
                  }}
                  className="flex items-center gap-1.5 border-b border-[var(--nos-border)] p-2"
                >
                  <input
                    type="text"
                    value={bookmarkNote}
                    onChange={(e) => setBookmarkNote(e.target.value)}
                    disabled={!videoUrl}
                    placeholder={`Label @ ${fmtTime(curTime)}`}
                    className="nos-input flex-1 py-1 text-[11px]"
                  />
                  <button
                    type="submit"
                    disabled={!videoUrl}
                    className="nos-btn nos-btn-primary py-1 px-2 text-[11px]"
                    title="Save Timestamp Marker"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" />
                  </button>
                </form>

                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 space-y-1.5">
                  {currentBookmarks.length === 0 ? (
                    <p className="px-2 py-6 text-center text-[11px] leading-relaxed text-[var(--nos-muted)]">
                      Press <kbd className="font-mono-tabular text-white">B</kbd> or click Bookmark to jump cleanly between key moments.
                    </p>
                  ) : (
                    currentBookmarks.map((bm) => (
                      <div
                        key={bm.id}
                        className="group rounded-xl border border-[var(--nos-border)] bg-white/[0.03] px-2.5 py-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => seekTo(bm.timeSec)}
                            className="flex items-center gap-1.5 font-mono-tabular text-[11px] font-semibold text-amber-300 hover:underline"
                          >
                            <Bookmark className="h-3 w-3 shrink-0" />
                            {fmtTime(bm.timeSec)}
                          </button>
                          <button
                            type="button"
                            onClick={() => removeBookmark(bm.id)}
                            className="rounded p-1 text-[var(--nos-muted)] opacity-70 hover:text-red-400 hover:opacity-100"
                            title="Delete bookmark"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                        {editingBookmarkId === bm.id ? (
                          <input
                            type="text"
                            value={editingLabel}
                            onChange={(e) => setEditingLabel(e.target.value)}
                            onBlur={() => commitBookmarkRename(bm.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') commitBookmarkRename(bm.id);
                              if (e.key === 'Escape') setEditingBookmarkId(null);
                            }}
                            className="nos-input mt-1 py-0.5 text-[11px]"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => seekTo(bm.timeSec)}
                            onDoubleClick={() => {
                              setEditingBookmarkId(bm.id);
                              setEditingLabel(bm.label);
                            }}
                            className="mt-1 block w-full truncate text-left text-[11px] text-white/90 hover:text-white"
                            title="Click to jump · Double-click to rename"
                          >
                            {bm.label}
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {sideTab === 'subtitles' && (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="space-y-2 border-b border-[var(--nos-border)] p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[11px] font-medium text-white">
                      {subtitleName || 'No subtitles loaded'}
                    </span>
                    <button
                      type="button"
                      onClick={() => subtitleInputRef.current?.click()}
                      className="nos-btn shrink-0 py-1 px-2 text-[10px]"
                    >
                      Load .SRT/.VTT
                    </button>
                  </div>

                  {subtitles.length > 0 && (
                    <>
                      <div className="flex items-center justify-between text-[10px] text-[var(--nos-muted)]">
                        <span>Sync Offset: {subtitleOffsetSec >= 0 ? '+' : ''}{subtitleOffsetSec.toFixed(1)}s</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setSubtitleOffsetSec((s) => Math.round((s - 0.5) * 10) / 10)}
                            className="nos-btn py-0.5 px-1.5 text-[10px]"
                          >
                            -0.5s
                          </button>
                          <button
                            type="button"
                            onClick={() => setSubtitleOffsetSec(0)}
                            className="nos-btn py-0.5 px-1.5 text-[10px]"
                          >
                            0
                          </button>
                          <button
                            type="button"
                            onClick={() => setSubtitleOffsetSec((s) => Math.round((s + 0.5) * 10) / 10)}
                            className="nos-btn py-0.5 px-1.5 text-[10px]"
                          >
                            +0.5s
                          </button>
                        </div>
                      </div>
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--nos-muted)]" />
                        <input
                          type="text"
                          value={subtitleQuery}
                          onChange={(e) => {
                            setSubtitleQuery(e.target.value);
                            setCueVisibleLimit(CUE_PAGE_SIZE);
                          }}
                          placeholder="Search subtitle cues…"
                          className="nos-input py-1 pl-7 text-[11px]"
                        />
                      </div>
                    </>
                  )}
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 space-y-1">
                  {subtitles.length === 0 ? (
                    <p className="px-2 py-6 text-center text-[11px] leading-relaxed text-[var(--nos-muted)]">
                      Load any external <span className="font-mono-tabular text-white">.srt</span> or{' '}
                      <span className="font-mono-tabular text-white">.vtt</span> file, or place a matching file beside your VFS video.
                    </p>
                  ) : filteredCues.length === 0 ? (
                    <p className="px-2 py-6 text-center text-[11px] text-[var(--nos-muted)]">
                      No subtitle cues match "{subtitleQuery}".
                    </p>
                  ) : (
                    <>
                      {filteredCues.slice(0, cueVisibleLimit).map((cue) => {
                        const active = activeCues.some((a) => a.id === cue.id);
                        return (
                          <button
                            key={cue.id}
                            type="button"
                            onClick={() => seekTo(Math.max(0, cue.startSec + subtitleOffsetSec))}
                            className={`w-full rounded-xl px-2.5 py-1.5 text-left transition-colors ${
                              active ? 'bg-[var(--nos-primary)]/20 text-white' : 'text-[var(--nos-muted)] hover:bg-white/8 hover:text-white'
                            }`}
                          >
                            <div className="font-mono-tabular text-[10px] text-[var(--nos-primary)]">
                              {fmtTime(cue.startSec)} → {fmtTime(cue.endSec)}
                            </div>
                            <div className="mt-0.5 line-clamp-2 text-[11px]">{cue.text}</div>
                          </button>
                        );
                      })}
                      {filteredCues.length > cueVisibleLimit && (
                        <div className="flex items-center justify-between gap-2 pt-2 px-1">
                          <button
                            type="button"
                            onClick={() => setCueVisibleLimit((n) => n + CUE_PAGE_SIZE)}
                            className="nos-btn flex-1 py-1 text-[10px]"
                          >
                            Show {Math.min(CUE_PAGE_SIZE, filteredCues.length - cueVisibleLimit)} more (
                            {filteredCues.length - cueVisibleLimit} left)
                          </button>
                          <button
                            type="button"
                            onClick={() => setCueVisibleLimit(filteredCues.length)}
                            className="nos-btn py-1 px-2 text-[10px]"
                          >
                            All
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </aside>
        </>
      )}

      {dropActive && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-[#060a14]/80 backdrop-blur-sm">
          <div className="nos-glass flex flex-col items-center gap-2 rounded-3xl px-8 py-6 text-center">
            <Upload className="h-7 w-7 text-[var(--nos-primary)]" />
            <div className="text-sm font-semibold">Drop video or .srt/.vtt subtitles</div>
          </div>
        </div>
      )}
    </div>
  );
};

export default VideoPlayerApp;
