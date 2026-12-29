import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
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
import { vfsList, vfsMediaUrl, vfsWriteBuffer } from '../lib/vfs';
import type { AppRuntimeProps, VfsEntry } from '../types/os';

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
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const currentIdxRef = useRef(currentIdx);
  currentIdxRef.current = currentIdx;

  const scanLibrary = useCallback(async () => {
    const found: VfsEntry[] = [];
    for (const dir of ['home:/Music', 'opfs:/']) {
      try {
        const list = await vfsList(dir);
        for (const entry of list) {
          if (!entry.isDirectory && /\.(wav|mp3|ogg|m4a)$/i.test(entry.name)) {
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
    scanLibrary();
    const onChanged = () => {
      scanLibrary();
    };
    window.addEventListener('nos:vfs-changed', onChanged);
    return () => window.removeEventListener('nos:vfs-changed', onChanged);
  }, [scanLibrary]);

  useEffect(() => {
    const track = tracks[currentIdx];
    onTitleChange?.(track ? `Music — ${track.name}` : 'Music Player');
    if (!track) {
      setAudioUrl(null);
      return;
    }
    let revoke: string | null = null;
    vfsMediaUrl(track.path).then((res) => {
      setAudioUrl(res.url);
      if (res.revoke) revoke = res.url;
    });
    return () => {
      if (revoke) URL.revokeObjectURL(revoke);
    };
  }, [tracks, currentIdx, onTitleChange]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = muted ? 0 : volume;
    }
  }, [volume, muted, audioUrl]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el || !audioUrl) return;
    if (playing) el.pause();
    else el.play().catch(() => {});
  };

  const skip = (dir: 1 | -1, fromEnd = false) => {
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
    if (shuffle) {
      setCurrentIdx(Math.floor(Math.random() * tracks.length));
    } else {
      setCurrentIdx((currentIdx + dir + tracks.length) % tracks.length);
    }
    setPlaying(true);
  };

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

  const active = tracks[currentIdx] || null;

  return (
    <div className="flex h-full w-full flex-col bg-black/15 text-xs text-[var(--nos-text)]">
      <div className="flex items-center gap-4 border-b border-[var(--nos-border)] bg-white/[0.03] p-5">
        <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-[var(--nos-primary)]/20 text-[var(--nos-primary)]">
          <Disc3 className={`h-8 w-8 ${playing ? 'animate-spin' : ''}`} style={{ animationDuration: '5s' }} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{active ? active.name : 'No audio selected'}</div>
          <div className="truncate font-mono-tabular text-[11px] text-[var(--nos-muted)]">
            {active ? active.path : 'Export loops from Synth Studio or upload audio to home:/Music/'}
          </div>
          <div className="mt-2.5 flex items-center gap-2">
            <span className="font-mono-tabular text-[10px] text-[var(--nos-muted)]">{fmtTime(curTime)}</span>
            <input
              type="range"
              min={0}
              max={duration || 1}
              step={0.1}
              value={curTime}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (audioRef.current) audioRef.current.currentTime = v;
                setCurTime(v);
              }}
              className="flex-1"
            />
            <span className="font-mono-tabular text-[10px] text-[var(--nos-muted)]">{fmtTime(duration)}</span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--nos-border)] px-4 py-2.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShuffle((v) => !v)}
            className={`nos-btn p-2 ${shuffle ? 'nos-btn-primary' : ''}`}
            title="Shuffle"
          >
            <Shuffle className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={() => skip(-1)} className="nos-btn p-2" title="Previous">
            <SkipBack className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={togglePlay} className="nos-btn nos-btn-primary px-4 py-2" title={playing ? 'Pause' : 'Play'}>
            {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </button>
          <button type="button" onClick={() => skip(1)} className="nos-btn p-2" title="Next">
            <SkipForward className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setRepeat((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'))}
            className={`nos-btn p-2 ${repeat !== 'off' ? 'nos-btn-primary' : ''}`}
            title={`Repeat: ${repeat}`}
          >
            {repeat === 'one' ? <Repeat1 className="h-3.5 w-3.5" /> : <Repeat className="h-3.5 w-3.5" />}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5">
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
              className="w-16"
            />
          </div>
          <input ref={uploadInputRef} type="file" accept="audio/*" multiple className="hidden" onChange={handleUpload} />
          <button type="button" onClick={() => uploadInputRef.current?.click()} className="nos-btn py-1.5 text-[11px]">
            <Upload className="h-3.5 w-3.5" /> Add
          </button>
          <button type="button" onClick={scanLibrary} className="nos-btn py-1.5 text-[11px]">
            <RefreshCw className="h-3.5 w-3.5" /> Rescan
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
        {tracks.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-[var(--nos-muted)]">
            <p>Your Music library is empty.</p>
            <div className="flex gap-2">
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
                <span className="font-mono-tabular text-[10px] opacity-70">{t.path.split('/')[0]}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <audio
        ref={audioRef}
        src={audioUrl || undefined}
        autoPlay={playing}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => skip(1, true)}
        onTimeUpdate={(e) => setCurTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
      />
    </div>
  );
};

export default MusicPlayerApp;
