import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  BookmarkPlus,
  Camera,
  Captions,
  Check,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Copy,
  Download,
  ExternalLink,
  Film,
  FlipHorizontal2,
  FlipVertical2,
  FolderOpen,
  Grid3x3,
  Info,
  ListVideo,
  Loader2,
  Maximize,
  Minimize,
  Music2,
  Pause,
  PictureInPicture2,
  Play,
  RefreshCw,
  Repeat,
  RotateCcw,
  RotateCw,
  Search,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { OsSegmented, OsSlider, OsSwitch } from '../components/ui/ExpressiveControls';
import { encodeAnimatedGif, type GifFrameInput } from '../lib/gifEncoder';
import { findActiveCues, parseSubtitleText, type SubtitleCue } from '../lib/subtitles';
import { nowPlayingService } from '../services/nowPlayingService';
import {
  buildAudioExportPath,
  buildBookmarksExportPath,
  buildSnapshotPath,
  buildSubtitleSavePath,
  buildVideoFilterCss,
  buildVideoTransformCss,
  computeAspectRatioLabel,
  computeContactSheetLayout,
  computeSampleTimestamps,
  DEFAULT_VIDEO_ADJUSTMENTS,
  encodePcmToMp3,
  formatByteSize,
  hasActiveVideoAdjustments,
  normalizeLoopRange,
  serializeBookmarksMarkdown,
  serializeCuesToSrt,
  serializeCuesToVtt,
  snapshotFormatToMime,
  stepFrameTime,
  type Mp3Bitrate,
  type SnapshotFormat,
  type VideoAdjustments,
} from '../lib/videoExport';
import {
  joinVfsPath,
  parentVfsPath,
  vfsList,
  vfsMediaUrl,
  vfsMkdir,
  vfsReadBuffer,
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

interface SavedExportNotice {
  path: string;
  label: string;
  appId: 'music' | 'preview' | 'textpad' | 'files' | 'video';
  appLabel: string;
}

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
  const [sideTab, setSideTab] = useState<'playlist' | 'bookmarks' | 'subtitles' | 'studio'>('playlist');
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

  // Studio Media Export, A–B Loop & Live Adjustment state
  const [videoDims, setVideoDims] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [mp3Bitrate, setMp3Bitrate] = useState<Mp3Bitrate>(192);
  const [mp3RangeMode, setMp3RangeMode] = useState<'full' | 'range'>('full');
  const [extractingAudio, setExtractingAudio] = useState(false);
  const [extractProgress, setExtractProgress] = useState(0);
  const [extractStatus, setExtractStatus] = useState('');
  const [snapshotFormat, setSnapshotFormat] = useState<SnapshotFormat>('png');
  const [bakeAdjustments, setBakeAdjustments] = useState(true);
  const [burnSubtitlesInSnap, setBurnSubtitlesInSnap] = useState(true);
  const [capturingSnap, setCapturingSnap] = useState(false);
  const [snapFlash, setSnapFlash] = useState(false);
  const [sheetCount, setSheetCount] = useState<'6' | '9' | '12'>('9');
  const [generatingSheet, setGeneratingSheet] = useState(false);
  const [sheetProgress, setSheetProgress] = useState(0);
  const [loopA, setLoopA] = useState<number | null>(null);
  const [loopB, setLoopB] = useState<number | null>(null);
  const [loopEnabled, setLoopEnabled] = useState(false);
  const [jumpInput, setJumpInput] = useState('');
  const [adjustments, setAdjustments] = useState<VideoAdjustments>(DEFAULT_VIDEO_ADJUSTMENTS);
  const [exportNotice, setExportNotice] = useState<SavedExportNotice | null>(null);
  const [gifFps, setGifFps] = useState<'8' | '12'>('8');
  const [gifWidth, setGifWidth] = useState<'320' | '480'>('320');
  const [exportingClip, setExportingClip] = useState<'gif' | 'webm' | null>(null);
  const [clipProgress, setClipProgress] = useState(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const seekTrackRef = useRef<HTMLDivElement | null>(null);
  const uploadRef = useRef<HTMLInputElement | null>(null);
  const subtitleInputRef = useRef<HTMLInputElement | null>(null);
  const extractAbortRef = useRef<AbortController | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const currentPathRef = useRef(currentPath);
  currentPathRef.current = currentPath;

  const activeLoopRange = useMemo(
    () => normalizeLoopRange(loopA, loopB, duration),
    [loopA, loopB, duration]
  );
  const videoFilterCss = useMemo(() => buildVideoFilterCss(adjustments), [adjustments]);
  const videoTransformCss = useMemo(() => buildVideoTransformCss(adjustments), [adjustments]);
  const hasAdjustments = useMemo(() => hasActiveVideoAdjustments(adjustments), [adjustments]);

  const showSavedNotice = useCallback((notice: SavedExportNotice) => {
    setExportNotice(notice);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setExportNotice(null);
      noticeTimerRef.current = null;
    }, 7000);
  }, []);

  useEffect(() => {
    return () => {
      extractAbortRef.current?.abort();
      nowPlayingService.clear('video');
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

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
    extractAbortRef.current?.abort();
    setPlaying(false);
    setCurTime(0);
    setDuration(0);
    setVideoDims({ width: 0, height: 0 });
    setLoopA(null);
    setLoopB(null);
    setLoopEnabled(false);
    setMp3RangeMode('full');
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

  // Publish active video state to global Now Playing service
  const togglePlayRef = useRef(togglePlay);
  togglePlayRef.current = togglePlay;
  const stepTrackRef = useRef(stepTrack);
  stepTrackRef.current = stepTrack;
  const seekToRef = useRef(seekTo);
  seekToRef.current = seekTo;

  useEffect(() => {
    if (!currentPath || !videoUrl) {
      nowPlayingService.clear('video');
      return;
    }
    const baseName = (currentPath.split('/').pop() || currentPath).replace(/\.[a-z0-9]+$/i, '');
    nowPlayingService.publish(
      'video',
      {
        title: baseName,
        path: currentPath,
        playing,
        currentTime: curTime,
        duration,
      },
      {
        togglePlay: () => togglePlayRef.current(),
        prev: () => stepTrackRef.current(-1),
        next: () => stepTrackRef.current(1),
        seek: (sec) => seekToRef.current(sec),
      }
    );
  }, [currentPath, videoUrl, playing, curTime, duration]);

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

  const stepFrame = useCallback(
    (dir: 1 | -1) => {
      const el = videoRef.current;
      if (!el || !videoUrl) return;
      if (!el.paused) el.pause();
      const target = stepFrameTime(el.currentTime, el.duration || duration, dir, 30);
      seekTo(target);
    },
    [duration, seekTo, videoUrl]
  );

  const setLoopPoint = useCallback(
    (which: 'a' | 'b') => {
      const el = videoRef.current;
      if (!el || !videoUrl) return;
      const t = Math.round(el.currentTime * 100) / 100;
      if (which === 'a') {
        setLoopA(t);
        notify(`Loop start (A) set at ${fmtTime(t)}.`, 'info', 'video');
      } else {
        setLoopB(t);
        notify(`Loop end (B) set at ${fmtTime(t)}.`, 'info', 'video');
      }
      playSound('click');
    },
    [notify, playSound, videoUrl]
  );

  const renderFrameToCanvas = useCallback(
    (sourceVideo: HTMLVideoElement, opts?: { applyFilters?: boolean; burnCues?: SubtitleCue[] }): HTMLCanvasElement => {
      const vw = sourceVideo.videoWidth;
      const vh = sourceVideo.videoHeight;
      if (!vw || !vh) {
        throw new Error('Video frame is not ready yet. Wait for playback metadata to load.');
      }
      const applyFilters = opts?.applyFilters ?? bakeAdjustments;
      const swapDims = applyFilters && (adjustments.rotation === 90 || adjustments.rotation === 270);
      const canvas = document.createElement('canvas');
      canvas.width = swapDims ? vh : vw;
      canvas.height = swapDims ? vw : vh;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Could not acquire 2D canvas context.');

      ctx.save();
      if (applyFilters) {
        const cssFilter = buildVideoFilterCss(adjustments);
        if (cssFilter !== 'none' && 'filter' in ctx) {
          ctx.filter = cssFilter;
        }
        ctx.translate(canvas.width / 2, canvas.height / 2);
        if (adjustments.rotation !== 0) {
          ctx.rotate((adjustments.rotation * Math.PI) / 180);
        }
        ctx.scale(adjustments.flipX ? -1 : 1, adjustments.flipY ? -1 : 1);
        ctx.drawImage(sourceVideo, -vw / 2, -vh / 2, vw, vh);
      } else {
        ctx.drawImage(sourceVideo, 0, 0, vw, vh);
      }
      ctx.restore();

      // Burn-in active subtitles when enabled
      const cues = opts?.burnCues || [];
      if (cues.length > 0) {
        const text = cues.map((c) => c.text).join('\n');
        const lines = text.split('\n').filter(Boolean);
        const fontSize = Math.max(16, Math.round(canvas.height * 0.042));
        const lineH = Math.round(fontSize * 1.28);
        const padX = Math.round(fontSize * 0.75);
        const padY = Math.round(fontSize * 0.4);
        ctx.save();
        ctx.font = `600 ${fontSize}px system-ui, -apple-system, BlinkMacSystemFont, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const maxLineW = Math.max(...lines.map((l) => ctx.measureText(l).width), 40);
        const boxW = Math.min(canvas.width - 32, maxLineW + padX * 2);
        const boxH = lines.length * lineH + padY * 2;
        const boxX = (canvas.width - boxW) / 2;
        const boxY = canvas.height - boxH - Math.max(18, Math.round(canvas.height * 0.05));
        ctx.fillStyle = 'rgba(0, 0, 0, 0.76)';
        const radius = Math.min(12, Math.round(fontSize * 0.45));
        ctx.beginPath();
        ctx.roundRect(boxX, boxY, boxW, boxH, radius);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        lines.forEach((line, idx) => {
          ctx.fillText(line, canvas.width / 2, boxY + padY + lineH * idx + lineH / 2, canvas.width - 48);
        });
        ctx.restore();
      }

      return canvas;
    },
    [adjustments, bakeAdjustments]
  );

  const captureSnapshotToVfs = useCallback(
    async (formatOverride?: SnapshotFormat) => {
      const el = videoRef.current;
      if (!el || !videoUrl || !currentPath || capturingSnap) return;
      const fmt = formatOverride ?? snapshotFormat;
      setCapturingSnap(true);
      try {
        const cuesForSnap = burnSubtitlesInSnap && subtitlesEnabled ? activeCues : [];
        const canvas = renderFrameToCanvas(el, { applyFilters: bakeAdjustments, burnCues: cuesForSnap });
        const mime = snapshotFormatToMime(fmt);
        const quality = fmt === 'png' ? undefined : 0.92;
        const blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('Browser failed to encode frame image.'))),
            mime,
            quality
          );
        });
        const buf = await blob.arrayBuffer();
        const outPath = buildSnapshotPath(currentPath, el.currentTime, fmt);
        await vfsMkdir('home:/Pictures').catch(() => {});
        await vfsWriteBuffer(outPath, buf);

        if (!reducedMotion) {
          setSnapFlash(true);
          window.setTimeout(() => setSnapFlash(false), 180);
        }
        playSound('click');
        notify(`Saved ${fmt.toUpperCase()} snapshot (${formatByteSize(buf.byteLength)}) to ${outPath}`, 'success', 'video');
        showSavedNotice({
          path: outPath,
          label: `Saved ${outPath.split('/').pop()}`,
          appId: 'preview',
          appLabel: 'Preview',
        });
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Unable to capture video frame.', 'error', 'video');
      } finally {
        setCapturingSnap(false);
      }
    },
    [
      activeCues,
      bakeAdjustments,
      burnSubtitlesInSnap,
      capturingSnap,
      currentPath,
      notify,
      playSound,
      reducedMotion,
      renderFrameToCanvas,
      showSavedNotice,
      snapshotFormat,
      subtitlesEnabled,
      videoUrl,
    ]
  );

  const copyFrameToClipboard = useCallback(async () => {
    const el = videoRef.current;
    if (!el || !videoUrl) return;
    try {
      const cuesForSnap = burnSubtitlesInSnap && subtitlesEnabled ? activeCues : [];
      const canvas = renderFrameToCanvas(el, { applyFilters: bakeAdjustments, burnCues: cuesForSnap });
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Failed to create PNG image.'))),
          'image/png'
        );
      });
      if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
        throw new Error('Image clipboard is unavailable here. Use Save Frame to save a PNG instead.');
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      playSound('click');
      notify('Copied current video frame to clipboard as PNG.', 'success', 'video');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not copy frame to clipboard.', 'warning', 'video');
    }
  }, [activeCues, bakeAdjustments, burnSubtitlesInSnap, notify, playSound, renderFrameToCanvas, subtitlesEnabled, videoUrl]);

  const extractAudioToMp3 = useCallback(async () => {
    if (!currentPath || !videoUrl || extractingAudio) return;
    const useRange = mp3RangeMode === 'range' && activeLoopRange !== null;
    const targetRange = useRange ? activeLoopRange : null;

    extractAbortRef.current?.abort();
    const controller = new AbortController();
    extractAbortRef.current = controller;

    setExtractingAudio(true);
    setExtractProgress(0.05);
    setExtractStatus('Reading video file…');

    let audioCtx: AudioContext | null = null;
    try {
      let rawBuffer: ArrayBuffer;
      try {
        rawBuffer = await vfsReadBuffer(currentPath);
      } catch {
        const res = await fetch(videoUrl);
        if (!res.ok) throw new Error('Unable to read video bytes for audio extraction.');
        rawBuffer = await res.arrayBuffer();
      }
      if (controller.signal.aborted) throw new Error('MP3 extraction cancelled.');

      setExtractProgress(0.18);
      setExtractStatus('Decoding audio track…');
      const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) throw new Error('Web Audio decoding is not supported in this browser.');
      audioCtx = new AudioCtor();
      let decoded: AudioBuffer;
      try {
        decoded = await audioCtx.decodeAudioData(rawBuffer.slice(0));
      } catch {
        throw new Error('This video has no decodable audio track.');
      }
      if (decoded.numberOfChannels === 0 || decoded.length === 0) {
        throw new Error('This video contains an empty audio track.');
      }

      const channels: Float32Array[] = [];
      for (let c = 0; c < decoded.numberOfChannels; c += 1) {
        channels.push(new Float32Array(decoded.getChannelData(c)));
      }

      setExtractStatus(`Encoding MP3 (${mp3Bitrate} kbps)…`);
      const mp3Bytes = await encodePcmToMp3(channels, decoded.sampleRate, {
        bitrate: mp3Bitrate,
        startSec: targetRange?.startSec,
        endSec: targetRange?.endSec,
        signal: controller.signal,
        onProgress: (ratio) => setExtractProgress(0.24 + ratio * 0.68),
      });

      setExtractStatus('Saving to home:/Music/…');
      setExtractProgress(0.96);
      const exactBuf = mp3Bytes.buffer.slice(
        mp3Bytes.byteOffset,
        mp3Bytes.byteOffset + mp3Bytes.byteLength
      ) as ArrayBuffer;
      const outPath = buildAudioExportPath(currentPath, targetRange);
      await vfsMkdir('home:/Music').catch(() => {});
      await vfsWriteBuffer(outPath, exactBuf);

      setExtractProgress(1);
      playSound('sync');
      notify(`Extracted MP3 (${formatByteSize(exactBuf.byteLength)}) to ${outPath}`, 'success', 'video');
      showSavedNotice({
        path: outPath,
        label: `Saved ${outPath.split('/').pop()}`,
        appId: 'music',
        appLabel: 'Music Player',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'MP3 extraction failed.';
      if (/cancelled/i.test(msg)) {
        notify('MP3 extraction cancelled.', 'info', 'video');
      } else {
        notify(msg, 'error', 'video');
      }
    } finally {
      if (audioCtx) {
        void audioCtx.close().catch(() => {});
      }
      extractAbortRef.current = null;
      setExtractingAudio(false);
      setExtractProgress(0);
      setExtractStatus('');
    }
  }, [activeLoopRange, currentPath, extractingAudio, mp3Bitrate, mp3RangeMode, notify, playSound, showSavedNotice, videoUrl]);

  const generateContactSheet = useCallback(async () => {
    if (!currentPath || !videoUrl || generatingSheet) return;
    const count = Number(sheetCount);
    const totalDur = videoRef.current?.duration || duration;
    if (!Number.isFinite(totalDur) || totalDur <= 0) {
      notify('Load a video with valid duration before generating a contact sheet.', 'warning', 'video');
      return;
    }

    setGeneratingSheet(true);
    setSheetProgress(0.05);
    const tempVideo = document.createElement('video');
    tempVideo.muted = true;
    tempVideo.playsInline = true;
    tempVideo.preload = 'auto';
    tempVideo.src = videoUrl;

    try {
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error('Timed out loading video frames.')), 8000);
        tempVideo.onloadedmetadata = () => {
          window.clearTimeout(timer);
          resolve();
        };
        tempVideo.onerror = () => {
          window.clearTimeout(timer);
          reject(new Error('Could not decode video for contact sheet.'));
        };
      });

      const vw = tempVideo.videoWidth || 640;
      const vh = tempVideo.videoHeight || 360;
      const layout = computeContactSheetLayout(count, vw, vh);
      const timestamps = computeSampleTimestamps(totalDur, count);

      const canvas = document.createElement('canvas');
      canvas.width = layout.totalW;
      canvas.height = layout.totalH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Unable to create contact sheet canvas.');

      ctx.fillStyle = '#070b14';
      ctx.fillRect(0, 0, layout.totalW, layout.totalH);
      const fileName = currentPath.split('/').pop() || currentPath;
      ctx.fillStyle = '#e5edf8';
      ctx.font = '600 18px system-ui, -apple-system, sans-serif';
      ctx.fillText(fileName, layout.pad, 32, layout.totalW - 220);
      ctx.fillStyle = '#7ea3c4';
      ctx.font = '500 13px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(
        `${vw}×${vh} · ${fmtTime(totalDur)} · ${count} frames`,
        layout.totalW - layout.pad,
        32
      );
      ctx.textAlign = 'left';

      for (let i = 0; i < timestamps.length; i += 1) {
        const ts = timestamps[i];
        await new Promise<void>((resolve) => {
          const timer = window.setTimeout(resolve, 2500);
          const done = () => {
            window.clearTimeout(timer);
            tempVideo.removeEventListener('seeked', done);
            resolve();
          };
          tempVideo.addEventListener('seeked', done);
          tempVideo.currentTime = ts;
        });

        const col = i % layout.cols;
        const row = Math.floor(i / layout.cols);
        const x = layout.pad + col * (layout.cellW + layout.pad);
        const y = layout.headerH + layout.pad + row * (layout.cellH + layout.pad);

        ctx.save();
        ctx.beginPath();
        ctx.roundRect(x, y, layout.cellW, layout.cellH, 10);
        ctx.clip();
        if (bakeAdjustments) {
          const f = buildVideoFilterCss(adjustments);
          if (f !== 'none' && 'filter' in ctx) ctx.filter = f;
        }
        ctx.drawImage(tempVideo, x, y, layout.cellW, layout.cellH);
        ctx.restore();

        // Timestamp pill
        const stamp = fmtTime(ts);
        ctx.fillStyle = 'rgba(5, 8, 16, 0.8)';
        ctx.beginPath();
        ctx.roundRect(x + 8, y + layout.cellH - 28, 56, 20, 6);
        ctx.fill();
        ctx.fillStyle = '#eef3fb';
        ctx.font = '600 11px ui-monospace, SFMono-Regular, monospace';
        ctx.fillText(stamp, x + 15, y + layout.cellH - 14);

        setSheetProgress((i + 1) / timestamps.length);
      }

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to encode contact sheet PNG.'))), 'image/png');
      });
      const buf = await blob.arrayBuffer();
      const outPath = buildSnapshotPath(currentPath, totalDur, 'png', 'sheet');
      await vfsMkdir('home:/Pictures').catch(() => {});
      await vfsWriteBuffer(outPath, buf);

      playSound('sync');
      notify(`Saved contact sheet (${count} frames) to ${outPath}`, 'success', 'video');
      showSavedNotice({
        path: outPath,
        label: `Saved ${outPath.split('/').pop()}`,
        appId: 'preview',
        appLabel: 'Preview',
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to generate contact sheet.', 'error', 'video');
    } finally {
      tempVideo.removeAttribute('src');
      tempVideo.load();
      setGeneratingSheet(false);
      setSheetProgress(0);
    }
  }, [adjustments, bakeAdjustments, currentPath, duration, generatingSheet, notify, playSound, sheetCount, showSavedNotice, videoUrl]);

  const computeClipWindow = useCallback(
    (maxLenSec: number): { startSec: number; endSec: number } => {
      const totalDur = videoRef.current?.duration || duration || 0;
      if (activeLoopRange) {
        return {
          startSec: activeLoopRange.startSec,
          endSec: Math.min(activeLoopRange.endSec, activeLoopRange.startSec + maxLenSec),
        };
      }
      const startSec = Math.max(0, Math.min(curTime, Math.max(0, totalDur - 0.5)));
      const endSec = Math.min(totalDur, startSec + Math.min(3, maxLenSec));
      return { startSec, endSec: Math.max(startSec + 0.5, endSec) };
    },
    [activeLoopRange, curTime, duration]
  );

  const exportAnimatedGif = useCallback(async () => {
    if (!currentPath || !videoUrl || exportingClip) return;
    const totalDur = videoRef.current?.duration || duration;
    if (!Number.isFinite(totalDur) || totalDur <= 0) {
      notify('Load a video with valid duration before exporting a GIF.', 'warning', 'video');
      return;
    }
    const { startSec, endSec } = computeClipWindow(8);
    const fps = Number(gifFps);
    const targetW = Number(gifWidth);
    const clipLen = Math.max(0.4, endSec - startSec);
    const frameCount = Math.max(2, Math.min(64, Math.round(clipLen * fps)));
    const delayMs = Math.round((clipLen * 1000) / frameCount);

    setExportingClip('gif');
    setClipProgress(0.04);
    const tempVideo = document.createElement('video');
    tempVideo.muted = true;
    tempVideo.playsInline = true;
    tempVideo.preload = 'auto';
    tempVideo.src = videoUrl;

    try {
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error('Timed out loading video metadata for GIF.')), 8000);
        tempVideo.onloadedmetadata = () => {
          window.clearTimeout(timer);
          resolve();
        };
        tempVideo.onerror = () => {
          window.clearTimeout(timer);
          reject(new Error('Could not decode video for GIF export.'));
        };
      });

      const vw = tempVideo.videoWidth || 640;
      const vh = tempVideo.videoHeight || 360;
      const scale = targetW / vw;
      const outW = Math.max(64, Math.round(vw * scale));
      const outH = Math.max(64, Math.round(vh * scale));

      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Could not create GIF canvas.');

      const frames: GifFrameInput[] = [];
      for (let i = 0; i < frameCount; i += 1) {
        const ts = startSec + (i / frameCount) * clipLen;
        await new Promise<void>((resolve) => {
          const timer = window.setTimeout(resolve, 2500);
          const done = () => {
            window.clearTimeout(timer);
            tempVideo.removeEventListener('seeked', done);
            resolve();
          };
          tempVideo.addEventListener('seeked', done);
          tempVideo.currentTime = Math.min(totalDur - 0.02, Math.max(0, ts));
        });

        ctx.save();
        if (bakeAdjustments) {
          const f = buildVideoFilterCss(adjustments);
          if (f !== 'none' && 'filter' in ctx) ctx.filter = f;
        }
        ctx.drawImage(tempVideo, 0, 0, outW, outH);
        ctx.restore();

        const imgData = ctx.getImageData(0, 0, outW, outH);
        frames.push({
          rgba: new Uint8ClampedArray(imgData.data),
          width: outW,
          height: outH,
          delayMs,
        });
        setClipProgress(0.08 + ((i + 1) / frameCount) * 0.65);
        if (i % 4 === 3) {
          await new Promise((r) => setTimeout(r, 0));
        }
      }

      const gifBytes = encodeAnimatedGif(frames, outW, outH);
      const exactBuf = gifBytes.buffer.slice(
        gifBytes.byteOffset,
        gifBytes.byteOffset + gifBytes.byteLength
      ) as ArrayBuffer;
      const fileBase = (currentPath.split('/').pop() || 'clip')
        .replace(/\.[a-z0-9]+$/i, '')
        .replace(/[^a-zA-Z0-9._-]+/g, '-')
        .slice(0, 48);
      const stamp = Math.floor(Date.now() / 1000).toString(36).slice(-4);
      const outPath = `home:/Pictures/${fileBase}-${Math.round(startSec)}s-${stamp}.gif`;
      await vfsMkdir('home:/Pictures').catch(() => {});
      await vfsWriteBuffer(outPath, exactBuf);

      setClipProgress(1);
      playSound('sync');
      notify(`Saved animated GIF (${frameCount} frames, ${formatByteSize(exactBuf.byteLength)}) to ${outPath}`, 'success', 'video');
      showSavedNotice({
        path: outPath,
        label: `Saved ${outPath.split('/').pop()}`,
        appId: 'preview',
        appLabel: 'Preview',
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'GIF export failed.', 'error', 'video');
    } finally {
      tempVideo.removeAttribute('src');
      tempVideo.load();
      setExportingClip(null);
      setClipProgress(0);
    }
  }, [adjustments, bakeAdjustments, computeClipWindow, currentPath, duration, exportingClip, gifFps, gifWidth, notify, playSound, showSavedNotice, videoUrl]);

  const exportWebmClip = useCallback(async () => {
    if (!currentPath || !videoUrl || exportingClip) return;
    if (typeof MediaRecorder === 'undefined') {
      notify('MediaRecorder is unavailable in this browser.', 'warning', 'video');
      return;
    }
    const totalDur = videoRef.current?.duration || duration;
    if (!Number.isFinite(totalDur) || totalDur <= 0) {
      notify('Load a video with valid duration before exporting WebM.', 'warning', 'video');
      return;
    }
    const { startSec, endSec } = computeClipWindow(12);
    const clipLen = Math.max(0.5, endSec - startSec);

    setExportingClip('webm');
    setClipProgress(0.05);
    const tempVideo = document.createElement('video');
    tempVideo.muted = true;
    tempVideo.playsInline = true;
    tempVideo.preload = 'auto';
    tempVideo.src = videoUrl;
    let rafId = 0;

    try {
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error('Timed out loading video for WebM clip.')), 8000);
        tempVideo.onloadedmetadata = () => {
          window.clearTimeout(timer);
          resolve();
        };
        tempVideo.onerror = () => {
          window.clearTimeout(timer);
          reject(new Error('Could not decode video for WebM export.'));
        };
      });

      const vw = Math.min(1280, tempVideo.videoWidth || 640);
      const vh = Math.round(((tempVideo.videoHeight || 360) / (tempVideo.videoWidth || 640)) * vw);
      const canvas = document.createElement('canvas');
      canvas.width = vw;
      canvas.height = vh;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Unable to create WebM capture canvas.');

      const mimeType = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) =>
        MediaRecorder.isTypeSupported(m)
      );
      if (!mimeType) throw new Error('WebM recording is not supported in this browser.');

      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 2500);
        const onSeeked = () => {
          window.clearTimeout(timer);
          tempVideo.removeEventListener('seeked', onSeeked);
          resolve();
        };
        tempVideo.addEventListener('seeked', onSeeked);
        tempVideo.currentTime = startSec;
      });

      const stream = canvas.captureStream(24);
      const chunks: Blob[] = [];
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_000_000 });
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      const donePromise = new Promise<Blob>((resolve, reject) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }));
        recorder.onerror = () => reject(new Error('WebM encoder error.'));
      });

      recorder.start(150);
      await tempVideo.play();

      await new Promise<void>((resolve) => {
        const draw = () => {
          if (tempVideo.paused || tempVideo.ended || tempVideo.currentTime >= endSec) {
            tempVideo.pause();
            resolve();
            return;
          }
          ctx.save();
          if (bakeAdjustments) {
            const f = buildVideoFilterCss(adjustments);
            if (f !== 'none' && 'filter' in ctx) ctx.filter = f;
          }
          ctx.drawImage(tempVideo, 0, 0, vw, vh);
          ctx.restore();
          setClipProgress(Math.min(0.95, 0.08 + ((tempVideo.currentTime - startSec) / clipLen) * 0.85));
          rafId = requestAnimationFrame(draw);
        };
        rafId = requestAnimationFrame(draw);
      });

      recorder.stop();
      stream.getTracks().forEach((t) => t.stop());
      const blob = await donePromise;
      const buf = await blob.arrayBuffer();

      const fileBase = (currentPath.split('/').pop() || 'clip')
        .replace(/\.[a-z0-9]+$/i, '')
        .replace(/[^a-zA-Z0-9._-]+/g, '-')
        .slice(0, 48);
      const stamp = Math.floor(Date.now() / 1000).toString(36).slice(-4);
      const outPath = `home:/Videos/${fileBase}-clip-${stamp}.webm`;
      await vfsMkdir('home:/Videos').catch(() => {});
      await vfsWriteBuffer(outPath, buf);

      setClipProgress(1);
      playSound('sync');
      notify(`Saved WebM clip (${formatByteSize(buf.byteLength)}) to ${outPath}`, 'success', 'video');
      showSavedNotice({
        path: outPath,
        label: `Saved ${outPath.split('/').pop()}`,
        appId: 'video',
        appLabel: 'Video Player',
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'WebM clip export failed.', 'error', 'video');
    } finally {
      if (rafId) cancelAnimationFrame(rafId);
      tempVideo.pause();
      tempVideo.removeAttribute('src');
      tempVideo.load();
      setExportingClip(null);
      setClipProgress(0);
    }
  }, [adjustments, bakeAdjustments, computeClipWindow, currentPath, duration, exportingClip, notify, playSound, showSavedNotice, videoUrl]);

  const exportBookmarksToVfs = useCallback(
    async (ext: 'md' | 'json') => {
      if (!currentPath || currentBookmarks.length === 0) return;
      try {
        const outPath = buildBookmarksExportPath(currentPath, ext);
        const name = currentPath.split('/').pop() || currentPath;
        const payload =
          ext === 'json'
            ? JSON.stringify({ video: currentPath, bookmarks: currentBookmarks }, null, 2)
            : serializeBookmarksMarkdown(name, currentPath, currentBookmarks);
        await vfsMkdir('home:/Documents').catch(() => {});
        await vfsWriteText(outPath, payload);
        playSound('sync');
        notify(`Exported ${currentBookmarks.length} bookmarks to ${outPath}`, 'success', 'video');
        showSavedNotice({
          path: outPath,
          label: `Saved ${outPath.split('/').pop()}`,
          appId: 'textpad',
          appLabel: 'Textpad',
        });
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to export bookmarks.', 'error', 'video');
      }
    },
    [currentBookmarks, currentPath, notify, playSound, showSavedNotice]
  );

  const exportSubtitlesToVfs = useCallback(
    async (ext: 'vtt' | 'srt') => {
      if (!currentPath || subtitles.length === 0) return;
      try {
        const outPath = buildSubtitleSavePath(currentPath, ext);
        const payload =
          ext === 'vtt'
            ? serializeCuesToVtt(subtitles, subtitleOffsetSec)
            : serializeCuesToSrt(subtitles, subtitleOffsetSec);
        await vfsMkdir('home:/Videos').catch(() => {});
        await vfsWriteText(outPath, payload);
        playSound('sync');
        notify(`Saved synced ${ext.toUpperCase()} subtitles to ${outPath}`, 'success', 'video');
        showSavedNotice({
          path: outPath,
          label: `Saved ${outPath.split('/').pop()}`,
          appId: 'textpad',
          appLabel: 'Textpad',
        });
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to save subtitles.', 'error', 'video');
      }
    },
    [currentPath, notify, playSound, showSavedNotice, subtitleOffsetSec, subtitles]
  );

  const handleJumpToTime = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    let targetSec = NaN;
    if (trimmed.includes(':')) {
      const parts = trimmed.split(':').map((p) => Number(p));
      if (parts.every((n) => Number.isFinite(n) && n >= 0)) {
        targetSec = parts.reduce((acc, n) => acc * 60 + n, 0);
      }
    } else {
      targetSec = Number(trimmed);
    }
    if (!Number.isFinite(targetSec) || targetSec < 0) {
      notify('Enter a timestamp like 1:25 or 85.', 'warning', 'video');
      return;
    }
    seekTo(targetSec);
    setJumpInput('');
  };

  // Scoped video keyboard shortcuts when Video Player window is focused
  useEffect(() => {
    if (!isFocused) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
      if (e.key === ' ') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowLeft' && !e.altKey) {
        e.preventDefault();
        seekBy(-10);
      } else if (e.key === 'ArrowRight' && !e.altKey) {
        e.preventDefault();
        seekBy(10);
      } else if (e.key === ',' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        stepFrame(-1);
      } else if (e.key === '.' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        stepFrame(1);
      } else if (e.key === '[' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setLoopPoint('a');
      } else if (e.key === ']' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setLoopPoint('b');
      } else if (e.key.toLowerCase() === 's' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        void captureSnapshotToVfs();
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
  }, [isFocused, togglePlay, seekBy, stepFrame, setLoopPoint, captureSnapshotToVfs, togglePip, toggleFullscreen, addBookmarkAtCurrent]);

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
      <div className="@container flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--nos-border)] bg-white/[0.03] px-3 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <Film className="h-4 w-4 shrink-0 text-[var(--nos-primary)]" />
            <span className="truncate font-semibold">{activeEntry?.name || 'No video selected'}</span>
            {currentPath && (
              <span className="hidden @2xl:inline truncate font-mono-tabular text-[11px] text-[var(--nos-muted)]">
                · {currentPath}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => void captureSnapshotToVfs('png')}
              disabled={!videoUrl || capturingSnap}
              className="nos-btn py-1 px-2 text-[11px]"
              title="Save PNG snapshot of current frame to home:/Pictures/ (S)"
              aria-label="Save PNG snapshot"
            >
              {capturingSnap ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
              <span className="hidden @lg:inline">PNG</span>
            </button>
            <button
              type="button"
              onClick={() => void extractAudioToMp3()}
              disabled={!videoUrl || extractingAudio}
              className="nos-btn py-1 px-2 text-[11px]"
              title="Extract audio track as MP3 to home:/Music/"
              aria-label="Extract audio as MP3"
            >
              {extractingAudio ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Music2 className="h-3.5 w-3.5" />}
              <span className="hidden @lg:inline">MP3</span>
            </button>
            <button
              type="button"
              onClick={() => subtitleInputRef.current?.click()}
              className="nos-btn py-1 px-2 text-[11px]"
              title="Load external .srt or .vtt subtitles"
              aria-label="Load SRT or VTT subtitles"
            >
              <Captions className="h-3.5 w-3.5" />
              <span className="hidden @xl:inline">SRT/VTT</span>
            </button>
            <button
              type="button"
              onClick={() => uploadRef.current?.click()}
              className="nos-btn py-1 px-2 text-[11px]"
              title="Upload video"
              aria-label="Upload video"
            >
              <Upload className="h-3.5 w-3.5" />
              <span className="hidden @xl:inline">Video</span>
            </button>
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              className={`nos-btn py-1 px-2 text-[11px] ${sidebarOpen ? 'nos-btn-primary' : ''}`}
              title="Toggle Library, Marks, Subs & Studio Drawer"
              aria-label="Toggle side drawer"
            >
              <ListVideo className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Video Stage + Live Subtitle Overlay */}
        <div className="relative isolate flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-black p-3">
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
                onTimeUpdate={(e) => {
                  const t = e.currentTarget.currentTime;
                  setCurTime(t);
                  if (loopEnabled && activeLoopRange && t >= activeLoopRange.endSec) {
                    e.currentTarget.currentTime = activeLoopRange.startSec;
                    setCurTime(activeLoopRange.startSec);
                  }
                }}
                onLoadedMetadata={(e) => {
                  setDuration(e.currentTarget.duration);
                  setVideoDims({
                    width: e.currentTarget.videoWidth || 0,
                    height: e.currentTarget.videoHeight || 0,
                  });
                }}
                onError={() => setError('Browser could not decode this video format.')}
                style={{
                  filter: videoFilterCss === 'none' ? undefined : videoFilterCss,
                  transform: videoTransformCss === 'none' ? undefined : videoTransformCss,
                }}
                className="max-h-full max-w-full cursor-pointer rounded-xl object-contain shadow-2xl transition-[filter,transform] duration-150 ease-out"
                playsInline
              />

              {/* Snapshot Camera Flash */}
              {snapFlash && (
                <div className="pointer-events-none absolute inset-0 z-30 bg-white/60 transition-opacity duration-150" />
              )}

              {/* Active A–B Loop or Filter Indicator (only visible when explicitly active) */}
              {(activeLoopRange && loopEnabled) || hasAdjustments ? (
                <div className="absolute left-3 top-3 z-20 flex flex-wrap items-center gap-1.5">
                  {activeLoopRange && loopEnabled && (
                    <button
                      type="button"
                      onClick={() => setLoopEnabled(false)}
                      className="flex items-center gap-1 rounded-full border border-violet-400/40 bg-[#0b0e1f]/85 px-2.5 py-0.5 font-mono-tabular text-[10px] font-semibold text-violet-200 shadow backdrop-blur-sm hover:border-violet-300/70"
                      title="Click to disable A–B loop"
                    >
                      <Repeat className="h-3 w-3" />
                      {fmtTime(activeLoopRange.startSec)}–{fmtTime(activeLoopRange.endSec)}
                    </button>
                  )}
                  {hasAdjustments && (
                    <button
                      type="button"
                      onClick={() => setAdjustments(DEFAULT_VIDEO_ADJUSTMENTS)}
                      className="flex items-center gap-1 rounded-full border border-cyan-400/35 bg-[#07121e]/85 px-2.5 py-0.5 text-[10px] font-medium text-cyan-200 shadow backdrop-blur-sm hover:border-cyan-300/70"
                      title="Click to reset video color & transform adjustments"
                    >
                      <SlidersHorizontal className="h-3 w-3" />
                      Adjusted · Reset
                    </button>
                  )}
                </div>
              ) : null}

              {/* Inline Extraction / Contact Sheet Progress Banner */}
              {(extractingAudio || generatingSheet) && (
                <div className="absolute inset-x-4 top-3 z-30 mx-auto max-w-sm rounded-xl border border-cyan-400/35 bg-[#070d19]/92 px-3 py-2 shadow-xl backdrop-blur-md">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="flex items-center gap-1.5 truncate font-medium text-white">
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--nos-primary)]" />
                      <span className="truncate">
                        {extractingAudio ? extractStatus : 'Generating contact sheet…'}
                      </span>
                    </span>
                    <span className="font-mono-tabular text-[10px] text-[var(--nos-primary)]">
                      {Math.round((extractingAudio ? extractProgress : sheetProgress) * 100)}%
                    </span>
                    {extractingAudio && (
                      <button
                        type="button"
                        onClick={() => extractAbortRef.current?.abort()}
                        className="rounded px-1.5 py-0.5 text-[10px] text-white/70 hover:bg-white/10 hover:text-white"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/12">
                    <div
                      className="h-full rounded-full bg-[var(--nos-primary)] transition-[width] duration-150"
                      style={{
                        width: `${Math.max(4, Math.round((extractingAudio ? extractProgress : sheetProgress) * 100))}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Saved Export Quick Action Banner */}
              {exportNotice && !extractingAudio && !generatingSheet && (
                <div className="absolute bottom-3 right-3 z-30 flex max-w-[calc(100%-24px)] items-center gap-2 rounded-xl border border-emerald-400/35 bg-[#06131a]/92 px-3 py-2 shadow-xl backdrop-blur-md">
                  <Check className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
                  <span className="truncate font-mono-tabular text-[11px] text-white">{exportNotice.label}</span>
                  <button
                    type="button"
                    onClick={() => {
                      openApp(exportNotice.appId, { path: exportNotice.path });
                      setExportNotice(null);
                    }}
                    className="nos-btn nos-btn-primary shrink-0 py-0.5 px-2 text-[10px]"
                  >
                    <ExternalLink className="h-3 w-3" />
                    {exportNotice.appLabel}
                  </button>
                  <button
                    type="button"
                    onClick={() => setExportNotice(null)}
                    className="rounded p-0.5 text-white/60 hover:bg-white/10 hover:text-white"
                    aria-label="Dismiss saved notification"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}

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
                    {/* A–B Loop / Trim Segment Highlight */}
                    {safeDuration > 0 && activeLoopRange && (
                      <div
                        style={{
                          left: `${(activeLoopRange.startSec / safeDuration) * 100}%`,
                          width: `${Math.max(0.5, ((activeLoopRange.endSec - activeLoopRange.startSec) / safeDuration) * 100)}%`,
                        }}
                        className={`absolute inset-y-0 rounded-full ${
                          loopEnabled ? 'bg-violet-400/55 ring-1 ring-violet-300/60' : 'bg-violet-400/30'
                        }`}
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
              <button type="button" onClick={() => stepTrack(-1)} disabled={videos.length < 2} className="nos-btn hidden p-1.5 @md:inline-flex" title="Previous video">
                <SkipBack className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={() => seekBy(-10)} disabled={!videoUrl} className="nos-btn p-1.5" title="Rewind 10s (Left arrow)">
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => stepFrame(-1)}
                disabled={!videoUrl}
                className="nos-btn hidden p-1.5 @xl:inline-flex"
                title="Previous frame (,)"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={togglePlay} disabled={!videoUrl} className="nos-btn nos-btn-primary px-3 py-1.5" title="Play / Pause (Space)">
                {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => stepFrame(1)}
                disabled={!videoUrl}
                className="nos-btn hidden p-1.5 @xl:inline-flex"
                title="Next frame (.)"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={() => seekBy(10)} disabled={!videoUrl} className="nos-btn p-1.5" title="Forward 10s (Right arrow)">
                <RotateCw className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={() => stepTrack(1)} disabled={videos.length < 2} className="nos-btn hidden p-1.5 @md:inline-flex" title="Next video">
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
                className={`nos-btn ml-0.5 border-amber-400/35 bg-amber-500/12 px-2 py-1.5 text-[11px] font-medium text-amber-200 hover:border-amber-400/60 hover:bg-amber-500/20 ${
                  !reducedMotion ? 'transition-[transform,opacity] duration-150 active:scale-95' : ''
                }`}
                title="Save timestamp bookmark at current position (B)"
                aria-label="Save bookmark"
              >
                {justBookmarked ? (
                  <Check className="h-3.5 w-3.5 text-emerald-300" />
                ) : (
                  <BookmarkPlus className="h-3.5 w-3.5 text-amber-300" />
                )}
                <span className="hidden @xl:inline">{justBookmarked ? 'Saved' : 'Bookmark'}</span>
              </button>
            </div>

            <div className="flex items-center gap-1">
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
              <div className="hidden @lg:flex items-center gap-1.5">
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
                  className="hidden @xl:block w-14 accent-[var(--nos-primary)]"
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
            className="fixed inset-0 z-30 bg-black/50 sm:hidden"
            aria-hidden="true"
          />
          <aside className="absolute inset-y-0 right-0 z-40 flex w-72 max-w-[88vw] shrink-0 flex-col border-l border-[var(--nos-border)] bg-[#070b15]/95 backdrop-blur-md sm:static sm:w-64 sm:max-w-none sm:bg-black/40 sm:backdrop-blur-none lg:w-72">
            <div className="flex items-center gap-1 border-b border-[var(--nos-border)] p-1.5">
              <div className="grid flex-1 grid-cols-4 gap-1">
                {(
                  [
                    ['playlist', `Library`],
                    ['bookmarks', `Marks${currentBookmarks.length ? ` (${currentBookmarks.length})` : ''}`],
                    ['subtitles', `Subs${subtitles.length ? ` (${subtitles.length})` : ''}`],
                    ['studio', 'Studio'],
                  ] as const
                ).map(([id, lbl]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSideTab(id)}
                    className={`truncate rounded-lg py-1.5 px-1 text-[10px] font-medium transition-colors ${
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

                {currentBookmarks.length > 0 && (
                  <div className="flex items-center gap-1.5 border-t border-[var(--nos-border)] p-2">
                    <button
                      type="button"
                      onClick={() => void exportBookmarksToVfs('md')}
                      className="nos-btn flex-1 justify-center py-1 text-[10px]"
                      title="Export bookmarks as Markdown table to home:/Documents/"
                    >
                      <Download className="h-3 w-3" /> Export .MD
                    </button>
                    <button
                      type="button"
                      onClick={() => void exportBookmarksToVfs('json')}
                      className="nos-btn flex-1 justify-center py-1 text-[10px]"
                      title="Export bookmarks as JSON to home:/Documents/"
                    >
                      <Download className="h-3 w-3" /> Export .JSON
                    </button>
                  </div>
                )}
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

                {subtitles.length > 0 && (
                  <div className="flex items-center gap-1.5 border-t border-[var(--nos-border)] p-2">
                    <button
                      type="button"
                      onClick={() => void exportSubtitlesToVfs('vtt')}
                      className="nos-btn flex-1 justify-center py-1 text-[10px]"
                      title="Save synced WebVTT alongside video in home:/Videos/"
                    >
                      <Download className="h-3 w-3" /> Save .VTT
                    </button>
                    <button
                      type="button"
                      onClick={() => void exportSubtitlesToVfs('srt')}
                      className="nos-btn flex-1 justify-center py-1 text-[10px]"
                      title="Save synced SRT alongside video in home:/Videos/"
                    >
                      <Download className="h-3 w-3" /> Save .SRT
                    </button>
                  </div>
                )}
              </div>
            )}

            {sideTab === 'studio' && (
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2.5 space-y-2.5">
                {/* 1. Audio Extraction -> MP3 to home:/Music/ */}
                <section className="space-y-2 rounded-xl border border-[var(--nos-border)] bg-white/[0.03] p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold text-white">
                      <Music2 className="h-3.5 w-3.5 text-rose-300" />
                      Extract Audio (MP3)
                    </span>
                    <button
                      type="button"
                      onClick={() => openApp('files', { path: 'home:/Music' })}
                      className="text-[10px] text-[var(--nos-muted)] hover:text-white"
                      title="Open home:/Music/ in Files"
                    >
                      home:/Music/
                    </button>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] text-[var(--nos-muted)]">
                      <span>Bitrate</span>
                      <span className="font-mono-tabular text-white">{mp3Bitrate} kbps</span>
                    </div>
                    <OsSegmented
                      size="sm"
                      reducedMotion={reducedMotion}
                      value={String(mp3Bitrate) as '128' | '192' | '320'}
                      onChange={(next) => setMp3Bitrate(Number(next) as Mp3Bitrate)}
                      options={[
                        { id: '128', label: '128k' },
                        { id: '192', label: '192k' },
                        { id: '320', label: '320k' },
                      ]}
                    />
                  </div>

                  {activeLoopRange && (
                    <OsSegmented
                      size="sm"
                      reducedMotion={reducedMotion}
                      value={mp3RangeMode}
                      onChange={setMp3RangeMode}
                      options={[
                        { id: 'full', label: 'Full Track' },
                        { id: 'range', label: `A–B (${fmtTime(activeLoopRange.endSec - activeLoopRange.startSec)})` },
                      ]}
                    />
                  )}

                  <button
                    type="button"
                    onClick={() => void extractAudioToMp3()}
                    disabled={!videoUrl || extractingAudio}
                    className="nos-btn nos-btn-primary w-full justify-center py-1.5 text-[11px]"
                  >
                    {extractingAudio ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Encoding {Math.round(extractProgress * 100)}%
                      </>
                    ) : (
                      <>
                        <Music2 className="h-3.5 w-3.5" />
                        {mp3RangeMode === 'range' && activeLoopRange ? 'Extract A–B Clip as MP3' : 'Extract Audio as MP3'}
                      </>
                    )}
                  </button>
                </section>

                {/* 2. Frame Snapshot & Contact Sheet -> home:/Pictures/ */}
                <section className="space-y-2 rounded-xl border border-[var(--nos-border)] bg-white/[0.03] p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold text-white">
                      <Camera className="h-3.5 w-3.5 text-amber-300" />
                      Frame Snapshot
                    </span>
                    <button
                      type="button"
                      onClick={() => openApp('files', { path: 'home:/Pictures' })}
                      className="text-[10px] text-[var(--nos-muted)] hover:text-white"
                      title="Open home:/Pictures/ in Files"
                    >
                      home:/Pictures/
                    </button>
                  </div>

                  <OsSegmented
                    size="sm"
                    reducedMotion={reducedMotion}
                    value={snapshotFormat}
                    onChange={setSnapshotFormat}
                    options={[
                      { id: 'png', label: 'PNG' },
                      { id: 'jpg', label: 'JPG' },
                      { id: 'webp', label: 'WEBP' },
                    ]}
                  />

                  <div className="flex items-center justify-between text-[10px] text-[var(--nos-muted)]">
                    <span>Include color / flip edits</span>
                    <OsSwitch
                      size="sm"
                      checked={bakeAdjustments}
                      onChange={setBakeAdjustments}
                      reducedMotion={reducedMotion}
                      ariaLabel="Include video adjustments in snapshot"
                    />
                  </div>
                  {subtitles.length > 0 && (
                    <div className="flex items-center justify-between text-[10px] text-[var(--nos-muted)]">
                      <span>Burn-in active subtitle</span>
                      <OsSwitch
                        size="sm"
                        checked={burnSubtitlesInSnap}
                        onChange={setBurnSubtitlesInSnap}
                        reducedMotion={reducedMotion}
                        ariaLabel="Burn active subtitle into snapshot"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => void captureSnapshotToVfs()}
                      disabled={!videoUrl || capturingSnap}
                      className="nos-btn nos-btn-primary justify-center py-1.5 text-[11px]"
                      title="Shortcut: S"
                    >
                      {capturingSnap ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
                      Save {snapshotFormat.toUpperCase()}
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyFrameToClipboard()}
                      disabled={!videoUrl}
                      className="nos-btn justify-center py-1.5 text-[11px]"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Copy PNG
                    </button>
                  </div>

                  <div className="space-y-1.5 border-t border-[var(--nos-border)] pt-2">
                    <div className="flex items-center justify-between text-[10px] text-[var(--nos-muted)]">
                      <span className="flex items-center gap-1">
                        <Grid3x3 className="h-3 w-3 text-cyan-300" />
                        Contact Sheet PNG
                      </span>
                      <span className="font-mono-tabular">{sheetCount} frames</span>
                    </div>
                    <OsSegmented
                      size="sm"
                      reducedMotion={reducedMotion}
                      value={sheetCount}
                      onChange={setSheetCount}
                      options={[
                        { id: '6', label: '2×3' },
                        { id: '9', label: '3×3' },
                        { id: '12', label: '3×4' },
                      ]}
                    />
                    <button
                      type="button"
                      onClick={() => void generateContactSheet()}
                      disabled={!videoUrl || generatingSheet || duration <= 0}
                      className="nos-btn w-full justify-center py-1.5 text-[11px]"
                    >
                      {generatingSheet ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Sampling {Math.round(sheetProgress * 100)}%
                        </>
                      ) : (
                        <>
                          <Grid3x3 className="h-3.5 w-3.5" />
                          Save Contact Sheet
                        </>
                      )}
                    </button>
                  </div>
                </section>

                {/* 2b. Animated GIF & WebM Clip Export */}
                <section className="space-y-2 rounded-xl border border-[var(--nos-border)] bg-white/[0.03] p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold text-white">
                      <Clapperboard className="h-3.5 w-3.5 text-emerald-300" />
                      Clip Export (GIF / WebM)
                    </span>
                    <span className="font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                      {activeLoopRange
                        ? `${fmtTime(activeLoopRange.startSec)}–${fmtTime(activeLoopRange.endSec)}`
                        : '3s @ playhead'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <OsSegmented
                      size="sm"
                      reducedMotion={reducedMotion}
                      value={gifFps}
                      onChange={setGifFps}
                      options={[
                        { id: '8', label: '8 fps' },
                        { id: '12', label: '12 fps' },
                      ]}
                    />
                    <OsSegmented
                      size="sm"
                      reducedMotion={reducedMotion}
                      value={gifWidth}
                      onChange={setGifWidth}
                      options={[
                        { id: '320', label: '320px' },
                        { id: '480', label: '480px' },
                      ]}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => void exportAnimatedGif()}
                      disabled={!videoUrl || Boolean(exportingClip) || duration <= 0}
                      className="nos-btn nos-btn-primary justify-center py-1.5 text-[11px]"
                    >
                      {exportingClip === 'gif' ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          {Math.round(clipProgress * 100)}%
                        </>
                      ) : (
                        <>
                          <Clapperboard className="h-3.5 w-3.5" />
                          Save GIF
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void exportWebmClip()}
                      disabled={!videoUrl || Boolean(exportingClip) || duration <= 0}
                      className="nos-btn justify-center py-1.5 text-[11px]"
                    >
                      {exportingClip === 'webm' ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          {Math.round(clipProgress * 100)}%
                        </>
                      ) : (
                        <>
                          <Film className="h-3.5 w-3.5" />
                          Save WebM
                        </>
                      )}
                    </button>
                  </div>
                </section>

                {/* 3. A–B Loop, Frame Step & Jump */}
                <section className="space-y-2 rounded-xl border border-[var(--nos-border)] bg-white/[0.03] p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold text-white">
                      <Repeat className="h-3.5 w-3.5 text-violet-300" />
                      A–B Loop &amp; Frame Step
                    </span>
                    {(loopA !== null || loopB !== null) && (
                      <button
                        type="button"
                        onClick={() => {
                          setLoopA(null);
                          setLoopB(null);
                          setLoopEnabled(false);
                          setMp3RangeMode('full');
                        }}
                        className="text-[10px] text-[var(--nos-muted)] hover:text-white"
                      >
                        Clear
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setLoopPoint('a')}
                      disabled={!videoUrl}
                      className={`nos-btn justify-center py-1 text-[10px] ${loopA !== null ? 'border-violet-400/50 text-violet-200' : ''}`}
                      title="Shortcut: ["
                    >
                      A: {loopA !== null ? fmtTime(loopA) : 'Set ['}
                    </button>
                    <button
                      type="button"
                      onClick={() => setLoopPoint('b')}
                      disabled={!videoUrl}
                      className={`nos-btn justify-center py-1 text-[10px] ${loopB !== null ? 'border-violet-400/50 text-violet-200' : ''}`}
                      title="Shortcut: ]"
                    >
                      B: {loopB !== null ? fmtTime(loopB) : 'Set ]'}
                    </button>
                  </div>

                  {activeLoopRange && (
                    <div className="flex items-center justify-between text-[10px] text-violet-200">
                      <span>Loop playback</span>
                      <OsSwitch
                        size="sm"
                        checked={loopEnabled}
                        onChange={setLoopEnabled}
                        reducedMotion={reducedMotion}
                        ariaLabel="Toggle A–B loop playback"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => stepFrame(-1)}
                      disabled={!videoUrl}
                      className="nos-btn justify-center py-1 text-[10px]"
                      title="Shortcut: ,"
                    >
                      <ChevronLeft className="h-3 w-3" /> -1 Frame
                    </button>
                    <button
                      type="button"
                      onClick={() => stepFrame(1)}
                      disabled={!videoUrl}
                      className="nos-btn justify-center py-1 text-[10px]"
                      title="Shortcut: ."
                    >
                      +1 Frame <ChevronRight className="h-3 w-3" />
                    </button>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleJumpToTime(jumpInput);
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      type="text"
                      value={jumpInput}
                      onChange={(e) => setJumpInput(e.target.value)}
                      disabled={!videoUrl}
                      placeholder="Jump (e.g. 1:25)"
                      className="nos-input flex-1 py-1 text-[11px]"
                    />
                    <button type="submit" disabled={!videoUrl || !jumpInput.trim()} className="nos-btn px-2 py-1 text-[10px]">
                      Go
                    </button>
                  </form>
                </section>

                {/* 4. Picture Adjustments & Transform */}
                <section className="space-y-2 rounded-xl border border-[var(--nos-border)] bg-white/[0.03] p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold text-white">
                      <SlidersHorizontal className="h-3.5 w-3.5 text-cyan-300" />
                      Picture &amp; Transform
                    </span>
                    {hasAdjustments && (
                      <button
                        type="button"
                        onClick={() => setAdjustments(DEFAULT_VIDEO_ADJUSTMENTS)}
                        className="text-[10px] text-[var(--nos-primary)] hover:underline"
                      >
                        Reset
                      </button>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div>
                      <div className="flex justify-between text-[10px] text-[var(--nos-muted)]">
                        <span>Brightness</span>
                        <span className="font-mono-tabular text-white">{Math.round(adjustments.brightness * 100)}%</span>
                      </div>
                      <OsSlider
                        min={0.5}
                        max={1.5}
                        step={0.05}
                        value={adjustments.brightness}
                        onChange={(v) => setAdjustments((prev) => ({ ...prev, brightness: v }))}
                        ariaLabel="Brightness"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[10px] text-[var(--nos-muted)]">
                        <span>Contrast</span>
                        <span className="font-mono-tabular text-white">{Math.round(adjustments.contrast * 100)}%</span>
                      </div>
                      <OsSlider
                        min={0.5}
                        max={1.5}
                        step={0.05}
                        value={adjustments.contrast}
                        onChange={(v) => setAdjustments((prev) => ({ ...prev, contrast: v }))}
                        ariaLabel="Contrast"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[10px] text-[var(--nos-muted)]">
                        <span>Saturation</span>
                        <span className="font-mono-tabular text-white">{Math.round(adjustments.saturation * 100)}%</span>
                      </div>
                      <OsSlider
                        min={0}
                        max={2}
                        step={0.05}
                        value={adjustments.saturation}
                        onChange={(v) => setAdjustments((prev) => ({ ...prev, saturation: v }))}
                        ariaLabel="Saturation"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-1">
                    <button
                      type="button"
                      onClick={() => setAdjustments((p) => ({ ...p, grayscale: !p.grayscale }))}
                      className={`nos-btn justify-center py-1 text-[10px] ${adjustments.grayscale ? 'nos-btn-primary' : ''}`}
                    >
                      B&amp;W
                    </button>
                    <button
                      type="button"
                      onClick={() => setAdjustments((p) => ({ ...p, sepia: !p.sepia }))}
                      className={`nos-btn justify-center py-1 text-[10px] ${adjustments.sepia ? 'nos-btn-primary' : ''}`}
                    >
                      Sepia
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setAdjustments((p) => ({ ...p, rotation: ((p.rotation + 90) % 360) as 0 | 90 | 180 | 270 }))
                      }
                      className={`nos-btn justify-center py-1 text-[10px] ${adjustments.rotation !== 0 ? 'nos-btn-primary' : ''}`}
                      title="Rotate 90 degrees"
                    >
                      {adjustments.rotation}°
                    </button>
                    <button
                      type="button"
                      onClick={() => setAdjustments((p) => ({ ...p, flipX: !p.flipX }))}
                      className={`nos-btn col-span-2 justify-center py-1 text-[10px] ${adjustments.flipX ? 'nos-btn-primary' : ''}`}
                    >
                      <FlipHorizontal2 className="h-3 w-3" /> Flip H
                    </button>
                    <button
                      type="button"
                      onClick={() => setAdjustments((p) => ({ ...p, flipY: !p.flipY }))}
                      className={`nos-btn justify-center py-1 text-[10px] ${adjustments.flipY ? 'nos-btn-primary' : ''}`}
                      title="Flip vertically"
                    >
                      <FlipVertical2 className="h-3 w-3" />
                    </button>
                  </div>
                </section>

                {/* 5. Media Info */}
                <section className="space-y-1.5 rounded-xl border border-[var(--nos-border)] bg-white/[0.03] p-2.5 text-[10px]">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-white">
                    <Info className="h-3.5 w-3.5 text-sky-300" />
                    Media Info
                  </div>
                  <div className="grid grid-cols-2 gap-y-1 text-[var(--nos-muted)]">
                    <span>Resolution</span>
                    <span className="text-right font-mono-tabular text-white">
                      {videoDims.width > 0 ? `${videoDims.width} × ${videoDims.height}` : '—'}
                    </span>
                    <span>Aspect Ratio</span>
                    <span className="text-right font-mono-tabular text-white">
                      {computeAspectRatioLabel(videoDims.width, videoDims.height)}
                    </span>
                    <span>Duration</span>
                    <span className="text-right font-mono-tabular text-white">
                      {duration > 0 ? fmtTime(duration) : '—'}
                    </span>
                    <span>File Size</span>
                    <span className="text-right font-mono-tabular text-white">
                      {activeEntry?.size ? formatByteSize(activeEntry.size) : '—'}
                    </span>
                    <span>Format</span>
                    <span className="text-right font-mono-tabular text-white">
                      {activeEntry?.mime || '—'}
                    </span>
                  </div>
                </section>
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
