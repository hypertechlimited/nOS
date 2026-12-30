import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AudioWaveform,
  Disc3,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { OsSegmented, OsSlider, OsSwitch } from '../components/ui/ExpressiveControls';
import { findActiveLyricIndex, parseLrcText, type ParsedLrc } from '../lib/lrcParser';
import { vfsList, vfsMediaUrl, vfsWriteBuffer, vfsReadText } from '../lib/vfs';
import { nowPlayingService } from '../services/nowPlayingService';
import type { AppRuntimeProps, VfsEntry } from '../types/os';

const EQ_BANDS = [
  { freq: 60, label: '60', type: 'lowshelf' as BiquadFilterType },
  { freq: 230, label: '230', type: 'peaking' as BiquadFilterType },
  { freq: 910, label: '910', type: 'peaking' as BiquadFilterType },
  { freq: 3600, label: '3.6k', type: 'peaking' as BiquadFilterType },
  { freq: 14000, label: '14k', type: 'highshelf' as BiquadFilterType },
];

const EQ_PRESETS: Record<string, number[]> = {
  Flat: [0, 0, 0, 0, 0],
  Bass: [6, 4, 0, -1, -1],
  Vocal: [-2, 1, 4, 3, -1],
  Treble: [-1, 0, 1, 4, 6],
  Electronic: [5, 3, -1, 3, 5],
  Acoustic: [3, 2, 1, 2, 3],
};

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const MusicPlayerApp: React.FC<AppRuntimeProps> = ({ args, openApp, notify, onTitleChange }) => {
  const [tracks, setTracks] = useState<VfsEntry[]>([]);
  const [currentIdx, setCurrentIdx] = useState<number>(-1);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<'off' | 'all' | 'one'>('all');
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [curTime, setCurTime] = useState(0);
  const [duration, setDuration] = useState(0);

  // Enhanced tabs, visualizer, EQ & synced lyrics
  const [tab, setTab] = useState<'library' | 'eq' | 'lyrics'>('library');
  const [vizMode, setVizMode] = useState<'bars' | 'wave'>('bars');
  const [eqEnabled, setEqEnabled] = useState(true);
  const [eqGains, setEqGains] = useState<number[]>([0, 0, 0, 0, 0]);
  const [eqPreset, setEqPreset] = useState<string>('Flat');
  const [lyrics, setLyrics] = useState<ParsedLrc | null>(null);
  const [lyricsSource, setLyricsSource] = useState<string>('');
  const [lyricsOffset, setLyricsOffset] = useState<number>(0);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const lrcInputRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lyricsScrollRef = useRef<HTMLDivElement | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const filtersRef = useRef<BiquadFilterNode[]>([]);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const currentIdxRef = useRef(currentIdx);
  currentIdxRef.current = currentIdx;
  const playingRef = useRef(playing);
  playingRef.current = playing;

  const ensureAudioGraph = useCallback(() => {
    const el = audioRef.current;
    if (!el) return;
    try {
      if (!audioCtxRef.current) {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return;
        const ctx = new Ctx();
        const source = ctx.createMediaElementSource(el);
        const filters = EQ_BANDS.map((band, idx) => {
          const f = ctx.createBiquadFilter();
          f.type = band.type;
          f.frequency.value = band.freq;
          if (band.type === 'peaking') f.Q.value = 1.1;
          f.gain.value = eqEnabled ? eqGains[idx] : 0;
          return f;
        });
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.8;

        source.connect(filters[0]);
        for (let i = 0; i < filters.length - 1; i += 1) {
          filters[i].connect(filters[i + 1]);
        }
        filters[filters.length - 1].connect(analyser);
        analyser.connect(ctx.destination);

        audioCtxRef.current = ctx;
        sourceNodeRef.current = source;
        filtersRef.current = filters;
        analyserRef.current = analyser;
      }
      if (audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => {});
      }
    } catch {
      // Fallback: continue standard audio element playback if Web Audio attach fails
    }
  }, [eqEnabled, eqGains]);

  // Apply live EQ filter changes
  useEffect(() => {
    const filters = filtersRef.current;
    if (filters.length !== EQ_BANDS.length) return;
    const ctx = audioCtxRef.current;
    const now = ctx ? ctx.currentTime : 0;
    for (let i = 0; i < filters.length; i += 1) {
      const target = eqEnabled ? eqGains[i] : 0;
      if (ctx) {
        filters[i].gain.setTargetAtTime(target, now, 0.02);
      } else {
        filters[i].gain.value = target;
      }
    }
  }, [eqEnabled, eqGains]);

  // Clean up Web Audio & Now Playing on unmount
  useEffect(() => {
    return () => {
      nowPlayingService.clear('music');
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
        sourceNodeRef.current = null;
        filtersRef.current = [];
        analyserRef.current = null;
      }
    };
  }, []);

  // Visualizer render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    const freqData = new Uint8Array(128);
    const timeData = new Uint8Array(128);
    let phase = 0;

    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const targetW = Math.max(120, Math.round(rect.width * dpr));
      const targetH = Math.max(36, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const primary = getComputedStyle(document.documentElement).getPropertyValue('--nos-primary').trim() || '#38bdf8';
      const analyser = analyserRef.current;
      const activeAudio = Boolean(analyser && playingRef.current);

      if (vizMode === 'bars') {
        const barCount = 32;
        const gap = Math.max(2, Math.round(w * 0.008));
        const barW = Math.max(2, (w - gap * (barCount - 1)) / barCount);

        if (activeAudio && analyser) {
          analyser.getByteFrequencyData(freqData);
        }

        for (let i = 0; i < barCount; i += 1) {
          let norm = 0.08 + 0.05 * Math.sin(phase * 1.4 + i * 0.45);
          if (activeAudio) {
            const bin = Math.min(freqData.length - 1, Math.floor((i / barCount) * 72));
            norm = Math.max(0.06, freqData[bin] / 255);
          }
          const barH = Math.max(3 * dpr, norm * h * 0.9);
          const x = i * (barW + gap);
          const y = h - barH;
          ctx.fillStyle = primary;
          ctx.globalAlpha = activeAudio ? 0.38 + norm * 0.62 : 0.25;
          ctx.beginPath();
          ctx.roundRect(x, y, barW, barH, Math.min(barW / 2, 4 * dpr));
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      } else {
        if (activeAudio && analyser) {
          analyser.getByteTimeDomainData(timeData);
        }
        ctx.strokeStyle = primary;
        ctx.lineWidth = Math.max(1.5, 1.8 * dpr);
        ctx.globalAlpha = activeAudio ? 0.95 : 0.35;
        ctx.beginPath();
        const slices = 96;
        for (let i = 0; i < slices; i += 1) {
          const x = (i / (slices - 1)) * w;
          let y = h / 2 + Math.sin(phase * 2 + i * 0.22) * (h * 0.08);
          if (activeAudio) {
            const idx = Math.floor((i / slices) * timeData.length);
            const v = (timeData[idx] - 128) / 128;
            y = h / 2 + v * h * 0.44;
          }
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      phase += activeAudio ? 0.08 : 0.025;
      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [vizMode]);

  const scanLibrary = useCallback(async () => {
    const found: VfsEntry[] = [];
    const seen = new Set<string>();
    for (const dir of ['home:/Music', 'opfs:/']) {
      try {
        const list = await vfsList(dir);
        for (const entry of list) {
          if (!entry.isDirectory && /\.(wav|mp3|ogg|m4a)$/i.test(entry.name) && !seen.has(entry.path)) {
            seen.add(entry.path);
            found.push(entry);
          }
        }
      } catch {
        // ignore missing folder
      }
    }
    setTracks(found);
    if (args?.path) {
      const idx = found.findIndex((t) => t.path === args.path);
      if (idx >= 0) setCurrentIdx(idx);
      else if (found.length > 0 && currentIdxRef.current === -1) setCurrentIdx(0);
    } else if (found.length > 0 && currentIdxRef.current === -1) {
      setCurrentIdx(0);
    } else if (currentIdxRef.current >= found.length) {
      setCurrentIdx(found.length > 0 ? 0 : -1);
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

  const active = tracks[currentIdx] || null;

  // Load audio URL + auto-detect sibling .lrc lyrics
  useEffect(() => {
    onTitleChange?.(active ? `Music — ${active.name}` : 'Music Player');
    if (!active) {
      setAudioUrl(null);
      setLyrics(null);
      setLyricsSource('');
      return;
    }
    let cancelled = false;
    let revoke: string | null = null;
    vfsMediaUrl(active.path)
      .then((res) => {
        if (cancelled) {
          if (res.revoke) URL.revokeObjectURL(res.url);
          return;
        }
        setAudioUrl(res.url);
        if (res.revoke) revoke = res.url;
      })
      .catch(() => {
        if (!cancelled) setAudioUrl(null);
      });

    // Auto-detect matching sibling .lrc file
    const dot = active.path.lastIndexOf('.');
    const lrcCandidate = `${dot > 0 ? active.path.slice(0, dot) : active.path}.lrc`;
    vfsReadText(lrcCandidate)
      .then((raw) => {
        if (cancelled) return;
        const parsed = parseLrcText(raw);
        if (parsed.lines.length > 0) {
          setLyrics(parsed);
          setLyricsSource(lrcCandidate.split('/').pop() || lrcCandidate);
          setLyricsOffset(parsed.offsetSec);
        } else {
          setLyrics(null);
          setLyricsSource('');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLyrics(null);
          setLyricsSource('');
        }
      });

    return () => {
      cancelled = true;
      if (revoke) URL.revokeObjectURL(revoke);
    };
  }, [active, onTitleChange]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = muted ? 0 : volume;
    }
  }, [volume, muted, audioUrl]);

  const togglePlay = useCallback(() => {
    const el = audioRef.current;
    if (!el || !audioUrl) return;
    ensureAudioGraph();
    if (playingRef.current || !el.paused) {
      el.pause();
    } else {
      el.play().catch(() => {});
    }
  }, [audioUrl, ensureAudioGraph]);

  const seekTo = useCallback((sec: number) => {
    const el = audioRef.current;
    if (!el) return;
    const limit = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : Math.max(sec, 0);
    const next = Math.max(0, Math.min(limit, sec));
    el.currentTime = next;
    setCurTime(next);
  }, []);

  const skip = useCallback(
    (dir: 1 | -1, fromEnd = false) => {
      if (tracks.length === 0) return;
      if (fromEnd && repeat === 'one') {
        if (audioRef.current) {
          audioRef.current.currentTime = 0;
          audioRef.current.play().catch(() => {});
        }
        return;
      }
      if (fromEnd && repeat === 'off' && !shuffle && currentIdx >= tracks.length - 1) {
        setPlaying(false);
        return;
      }
      if (shuffle && tracks.length > 1) {
        let next = Math.floor(Math.random() * tracks.length);
        if (next === currentIdx) next = (next + 1) % tracks.length;
        setCurrentIdx(next);
      } else {
        setCurrentIdx((currentIdx + dir + tracks.length) % tracks.length);
      }
      setPlaying(true);
    },
    [currentIdx, repeat, shuffle, tracks.length]
  );

  // Sync global Now Playing service for TopBar & ControlCenter
  const togglePlayRef = useRef(togglePlay);
  togglePlayRef.current = togglePlay;
  const skipRef = useRef(skip);
  skipRef.current = skip;
  const seekRef = useRef(seekTo);
  seekRef.current = seekTo;

  useEffect(() => {
    if (!active) {
      nowPlayingService.clear('music');
      return;
    }
    nowPlayingService.publish(
      'music',
      {
        title: active.name.replace(/\.[a-z0-9]+$/i, ''),
        path: active.path,
        playing,
        currentTime: curTime,
        duration,
      },
      {
        togglePlay: () => togglePlayRef.current(),
        prev: () => skipRef.current(-1),
        next: () => skipRef.current(1),
        seek: (sec) => seekRef.current(sec),
      }
    );
  }, [active, playing, curTime, duration]);

  const activeLyricIdx = useMemo(
    () => (lyrics ? findActiveLyricIndex(lyrics.lines, curTime, lyricsOffset) : -1),
    [lyrics, curTime, lyricsOffset]
  );

  // Keep active lyric centered inside its container without scrollIntoView
  useEffect(() => {
    if (tab !== 'lyrics' || activeLyricIdx < 0) return;
    const container = lyricsScrollRef.current;
    if (!container) return;
    const row = container.querySelector<HTMLElement>(`[data-lrc-idx="${activeLyricIdx}"]`);
    if (!row) return;
    const targetTop = row.offsetTop - container.clientHeight / 2 + row.offsetHeight / 2;
    container.scrollTop = Math.max(0, targetTop);
  }, [activeLyricIdx, tab]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    let added = 0;
    for (const f of files) {
      try {
        const buf = await f.arrayBuffer();
        await vfsWriteBuffer(`home:/Music/${f.name}`, buf);
        added += 1;
      } catch (err) {
        notify(err instanceof Error ? err.message : `Failed to upload ${f.name}`, 'error');
      }
    }
    if (added > 0) {
      notify(`Added ${added} track(s) to home:/Music.`, 'success');
      await scanLibrary();
    }
  };

  const handleLoadLrc = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseLrcText(text);
      if (parsed.lines.length === 0) {
        notify(`No timestamped lyric lines found in "${file.name}".`, 'warning', 'music');
        return;
      }
      setLyrics(parsed);
      setLyricsSource(file.name);
      setLyricsOffset(parsed.offsetSec);
      setTab('lyrics');
      notify(`Loaded ${parsed.lines.length} lyric lines from ${file.name}.`, 'success', 'music');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to read .lrc file.', 'error', 'music');
    }
  };

  const applyPreset = (name: string) => {
    const gains = EQ_PRESETS[name];
    if (!gains) return;
    setEqPreset(name);
    setEqGains(gains.slice());
    if (!eqEnabled) setEqEnabled(true);
  };

  return (
    <div className="@container flex h-full w-full flex-col bg-black/15 text-xs text-[var(--nos-text)]">
      {/* Header: Track Info + Live Visualizer */}
      <div className="flex flex-col gap-2 border-b border-[var(--nos-border)] bg-white/[0.03] px-3.5 py-2.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--nos-primary)]/20 text-[var(--nos-primary)]">
            <Disc3 className={`h-5 w-5 ${playing ? 'animate-spin' : ''}`} style={{ animationDuration: '5s' }} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold">{active ? active.name : 'No audio selected'}</div>
            <div className="truncate font-mono-tabular text-[10px] text-[var(--nos-muted)]">
              {active ? active.path : 'Export from Video Player / Synth Studio or upload audio'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setVizMode((m) => (m === 'bars' ? 'wave' : 'bars'))}
            className="nos-btn shrink-0 p-1.5"
            title={vizMode === 'bars' ? 'Switch to waveform visualizer' : 'Switch to spectrum bars'}
            aria-label="Toggle visualizer mode"
          >
            {vizMode === 'bars' ? <Activity className="h-3.5 w-3.5" /> : <AudioWaveform className="h-3.5 w-3.5" />}
          </button>
        </div>

        <canvas
          ref={canvasRef}
          aria-label="Audio visualizer"
          className="h-8 w-full rounded-lg border border-white/10 bg-black/25"
        />

        <div className="flex items-center gap-2">
          <span className="font-mono-tabular text-[10px] text-[var(--nos-muted)]">{fmtTime(curTime)}</span>
          <input
            type="range"
            min={0}
            max={duration || 1}
            step={0.1}
            value={curTime}
            onChange={(e) => seekTo(Number(e.target.value))}
            aria-label="Seek track"
            className="flex-1"
          />
          <span className="font-mono-tabular text-[10px] text-[var(--nos-muted)]">{fmtTime(duration)}</span>
        </div>
      </div>

      {/* Transport Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--nos-border)] px-3 py-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShuffle((v) => !v)}
            className={`nos-btn p-1.5 ${shuffle ? 'nos-btn-primary' : ''}`}
            title="Shuffle"
            aria-label="Toggle shuffle"
          >
            <Shuffle className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={() => skip(-1)} className="nos-btn p-1.5" title="Previous" aria-label="Previous track">
            <SkipBack className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={togglePlay}
            className="nos-btn nos-btn-primary px-3.5 py-1.5"
            title={playing ? 'Pause' : 'Play'}
            aria-label={playing ? 'Pause' : 'Play'}
          >
            {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          </button>
          <button type="button" onClick={() => skip(1)} className="nos-btn p-1.5" title="Next" aria-label="Next track">
            <SkipForward className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setRepeat((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'))}
            className={`nos-btn p-1.5 ${repeat !== 'off' ? 'nos-btn-primary' : ''}`}
            title={`Repeat: ${repeat}`}
            aria-label={`Repeat: ${repeat}`}
          >
            {repeat === 'one' ? <Repeat1 className="h-3.5 w-3.5" /> : <Repeat className="h-3.5 w-3.5" />}
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="hidden @sm:flex items-center gap-1">
            <button type="button" onClick={() => setMuted((m) => !m)} className="nos-btn p-1.5" title={muted ? 'Unmute' : 'Mute'}>
              {muted || volume === 0 ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={muted ? 0 : volume}
              onChange={(e) => {
                setMuted(false);
                setVolume(Number(e.target.value));
              }}
              aria-label="Volume"
              className="w-14"
            />
          </div>
          <input ref={uploadInputRef} type="file" accept="audio/*" multiple className="hidden" onChange={handleUpload} />
          <input ref={lrcInputRef} type="file" accept=".lrc,text/plain" className="hidden" onChange={handleLoadLrc} />
          <button type="button" onClick={() => uploadInputRef.current?.click()} className="nos-btn px-2 py-1 text-[11px]" title="Add audio">
            <Upload className="h-3.5 w-3.5" /> <span className="hidden @md:inline">Add</span>
          </button>
          <button type="button" onClick={() => void scanLibrary()} className="nos-btn px-2 py-1 text-[11px]" title="Rescan library">
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Progressive Panel Tabs */}
      <div className="border-b border-[var(--nos-border)] px-3 py-2">
        <OsSegmented
          options={[
            { id: 'library', label: 'Library' },
            { id: 'eq', label: 'Equalizer' },
            { id: 'lyrics', label: 'Lyrics' },
          ]}
          value={tab}
          onChange={setTab}
          size="sm"
        />
      </div>

      {/* Active Panel */}
      {tab === 'library' && (
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
          {tracks.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-[var(--nos-muted)]">
              <p>Your Music library is empty.</p>
              <div className="flex flex-wrap justify-center gap-2">
                <button type="button" onClick={() => uploadInputRef.current?.click()} className="nos-btn">
                  <Upload className="h-3.5 w-3.5" /> Upload Audio
                </button>
                <button type="button" onClick={() => openApp('synth')} className="nos-btn nos-btn-primary">
                  Create in Synth Studio
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-1">
              {tracks.map((t, i) => (
                <button
                  key={t.path}
                  type="button"
                  onClick={() => {
                    ensureAudioGraph();
                    setCurrentIdx(i);
                    setPlaying(true);
                  }}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left transition-colors ${
                    i === currentIdx
                      ? 'bg-[var(--nos-primary)]/20 text-[var(--nos-text)]'
                      : 'text-[var(--nos-muted)] hover:bg-white/10 hover:text-[var(--nos-text)]'
                  }`}
                >
                  <span className="truncate font-medium">{t.name}</span>
                  <span className="ml-2 shrink-0 font-mono-tabular text-[10px] opacity-70">{t.path.split('/')[0]}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'eq' && (
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="font-semibold">5-Band Graphic EQ</div>
              <div className="text-[10px] text-[var(--nos-muted)]">Real-time Web Audio filter curve ({eqPreset})</div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[10px] font-medium text-[var(--nos-muted)]">{eqEnabled ? 'On' : 'Bypass'}</span>
              <OsSwitch checked={eqEnabled} onChange={setEqEnabled} ariaLabel="Toggle 5-band equalizer" size="sm" />
            </div>
          </div>

          <div className="flex flex-wrap gap-1">
            {Object.keys(EQ_PRESETS).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => applyPreset(preset)}
                className={`nos-btn px-2 py-0.5 text-[10px] ${eqPreset === preset && eqEnabled ? 'nos-btn-primary' : ''}`}
              >
                {preset}
              </button>
            ))}
          </div>

          <div className="space-y-1.5 rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
            {EQ_BANDS.map((band, idx) => (
              <div key={band.freq} className="space-y-0.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[var(--nos-muted)]">{band.label} Hz</span>
                  <span className="font-mono-tabular text-[var(--nos-text)]">
                    {eqGains[idx] > 0 ? '+' : ''}
                    {eqGains[idx].toFixed(1)} dB
                  </span>
                </div>
                <OsSlider
                  ariaLabel={`${band.label} Hz band`}
                  min={-12}
                  max={12}
                  step={0.5}
                  value={eqGains[idx]}
                  disabled={!eqEnabled}
                  onChange={(val) => {
                    setEqPreset('Custom');
                    setEqGains((prev) => prev.map((g, i) => (i === idx ? val : g)));
                  }}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'lyrics' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-3 py-2">
            <span className="truncate text-[11px] text-[var(--nos-muted)]">
              {lyricsSource ? `Loaded: ${lyricsSource}` : 'Auto-detects sibling .lrc files'}
            </span>
            <div className="flex items-center gap-1.5">
              {lyrics && (
                <>
                  <button
                    type="button"
                    onClick={() => setLyricsOffset((v) => Math.round((v - 0.5) * 10) / 10)}
                    className="nos-btn px-1.5 py-0.5 font-mono-tabular text-[10px]"
                    title="Shift lyrics 0.5s earlier"
                  >
                    -0.5s
                  </button>
                  <span className="font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                    {lyricsOffset > 0 ? `+${lyricsOffset.toFixed(1)}` : lyricsOffset.toFixed(1)}s
                  </span>
                  <button
                    type="button"
                    onClick={() => setLyricsOffset((v) => Math.round((v + 0.5) * 10) / 10)}
                    className="nos-btn px-1.5 py-0.5 font-mono-tabular text-[10px]"
                    title="Shift lyrics 0.5s later"
                  >
                    +0.5s
                  </button>
                </>
              )}
              <button type="button" onClick={() => lrcInputRef.current?.click()} className="nos-btn px-2 py-1 text-[11px]">
                Load .LRC
              </button>
            </div>
          </div>

          <div ref={lyricsScrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
            {!lyrics || lyrics.lines.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-[var(--nos-muted)]">
                <p>No synced lyrics loaded for this track.</p>
                <p className="text-[11px] opacity-75">Place a matching <span className="font-mono-tabular">.lrc</span> file beside the audio or load one manually.</p>
                <button type="button" onClick={() => lrcInputRef.current?.click()} className="nos-btn nos-btn-primary mt-1">
                  Load .LRC File
                </button>
              </div>
            ) : (
              <div className="space-y-1.5 py-6">
                {(lyrics.title || lyrics.artist) && (
                  <div className="mb-4 text-center">
                    {lyrics.title && <div className="font-semibold text-[var(--nos-text)]">{lyrics.title}</div>}
                    {lyrics.artist && <div className="text-[11px] text-[var(--nos-muted)]">{lyrics.artist}</div>}
                  </div>
                )}
                {lyrics.lines.map((line, i) => {
                  const isActive = i === activeLyricIdx;
                  return (
                    <button
                      key={line.id}
                      data-lrc-idx={i}
                      type="button"
                      onClick={() => seekTo(line.timeSec)}
                      className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-all ${
                        isActive
                          ? 'bg-[var(--nos-primary)]/20 text-[var(--nos-text)] font-semibold scale-[1.01]'
                          : 'text-[var(--nos-muted)] hover:bg-white/5 hover:text-[var(--nos-text)]'
                      }`}
                    >
                      <span className="shrink-0 font-mono-tabular text-[10px] opacity-60">{fmtTime(line.timeSec)}</span>
                      <span className="leading-snug">{line.text}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      <audio
        ref={audioRef}
        src={audioUrl || undefined}
        crossOrigin="anonymous"
        autoPlay={playing}
        onPlay={() => {
          ensureAudioGraph();
          setPlaying(true);
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => skip(1, true)}
        onTimeUpdate={(e) => setCurTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
      />
    </div>
  );
};

export default MusicPlayerApp;
