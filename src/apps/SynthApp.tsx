import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Play, Save, Square } from 'lucide-react';
import { vfsWriteBuffer } from '../lib/vfs';
import type { AppRuntimeProps } from '../types/os';

const PAD_NOTES = [
  { key: 'A', label: 'C4', freq: 261.63 },
  { key: 'S', label: 'D4', freq: 293.66 },
  { key: 'D', label: 'E4', freq: 329.63 },
  { key: 'F', label: 'G4', freq: 392.0 },
  { key: 'G', label: 'A4', freq: 440.0 },
  { key: 'H', label: 'C5', freq: 523.25 },
  { key: 'J', label: 'D5', freq: 587.33 },
  { key: 'K', label: 'E5', freq: 659.25 },
];

const TRACKS = ['Kick', 'Snare', 'Hat', 'Bass', 'Lead', 'Chord'];

const PRESETS: Record<string, boolean[][]> = {
  'Liquid Pulse': [
    [true, false, false, false, true, false, false, false, true, false, false, false, true, false, false, false],
    [false, false, false, false, true, false, false, false, false, false, false, false, true, false, false, false],
    [true, false, true, false, true, false, true, false, true, false, true, false, true, false, true, true],
    [true, false, false, true, false, false, true, false, true, false, false, false, false, true, false, false],
    [false, false, true, false, false, false, false, true, false, false, true, false, false, false, true, false],
    [true, false, false, false, false, false, false, false, true, false, false, false, false, false, false, false],
  ],
  'Neon Drive': [
    [true, false, false, true, false, false, true, false, true, false, false, false, true, false, false, false],
    [false, false, false, false, true, false, false, true, false, false, false, false, true, false, false, false],
    [true, true, true, false, true, true, true, false, true, true, true, false, true, true, true, true],
    [true, false, true, false, false, false, true, false, true, false, true, false, false, true, false, false],
    [false, true, false, false, true, false, false, true, false, false, true, false, false, true, false, false],
    [true, false, false, false, false, false, false, false, false, false, false, false, true, false, false, false],
  ],
  Clear: TRACKS.map(() => Array(16).fill(false)),
};

function scheduleTrackHit(ctx: BaseAudioContext, dest: AudioNode, trackIdx: number, time: number) {
  if (trackIdx === 0) {
    // Kick
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.frequency.setValueAtTime(145, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.14);
    g.gain.setValueAtTime(0.6, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.24);
    osc.connect(g).connect(dest);
    osc.start(time);
    osc.stop(time + 0.25);
  } else if (trackIdx === 1) {
    // Snare
    const bufferSize = Math.floor(ctx.sampleRate * 0.14);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1100;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.32, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.14);
    src.connect(filter).connect(g).connect(dest);
    src.start(time);
  } else if (trackIdx === 2) {
    // Hat
    const bufferSize = Math.floor(ctx.sampleRate * 0.05);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 6500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.18, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.05);
    src.connect(filter).connect(g).connect(dest);
    src.start(time);
  } else if (trackIdx === 3) {
    // Bass
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(98, time);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(620, time);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.24, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.22);
    osc.connect(filter).connect(g).connect(dest);
    osc.start(time);
    osc.stop(time + 0.23);
  } else if (trackIdx === 4) {
    // Lead
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(523.25, time);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.16, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.18);
    osc.connect(g).connect(dest);
    osc.start(time);
    osc.stop(time + 0.19);
  } else {
    // Pad Chord
    for (const freq of [261.63, 329.63, 392.0]) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, time);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.07, time);
      g.gain.exponentialRampToValueAtTime(0.001, time + 0.55);
      osc.connect(g).connect(dest);
      osc.start(time);
      osc.stop(time + 0.56);
    }
  }
}

function encodeWav16(audioBuffer: AudioBuffer): ArrayBuffer {
  const numCh = audioBuffer.numberOfChannels;
  const sampleRate = audioBuffer.sampleRate;
  const length = audioBuffer.length;
  const dataBytes = length * numCh * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numCh, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numCh * 2, true);
  view.setUint16(32, numCh * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < length; i += 1) {
    for (let c = 0; c < numCh; c += 1) {
      const sample = Math.max(-1, Math.min(1, audioBuffer.getChannelData(c)[i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return buf;
}

export const SynthApp: React.FC<AppRuntimeProps> = ({ isFocused, notify, playSound }) => {
  const [grid, setGrid] = useState<boolean[][]>(() => PRESETS['Liquid Pulse'].map((r) => [...r]));
  const [bpm, setBpm] = useState(118);
  const [swing, setSwing] = useState(0.1);
  const [playing, setPlaying] = useState(false);
  const [currentStep, setCurrentStep] = useState(-1);
  const [exporting, setExporting] = useState(false);
  const [waveform, setWaveform] = useState<OscillatorType>('sawtooth');

  const ctxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const scopeRef = useRef<HTMLCanvasElement | null>(null);
  const gridRef = useRef(grid);
  const bpmRef = useRef(bpm);
  const swingRef = useRef(swing);
  const nextNoteTime = useRef(0);
  const nextStepIdx = useRef(0);
  const timerRef = useRef<number | null>(null);
  const stepTimeoutsRef = useRef<Set<number>>(new Set());

  gridRef.current = grid;
  bpmRef.current = bpm;
  swingRef.current = swing;

  const clearStepTimeouts = useCallback(() => {
    for (const id of stepTimeoutsRef.current) {
      window.clearTimeout(id);
    }
    stepTimeoutsRef.current.clear();
  }, []);

  useEffect(() => {
    return () => {
      clearStepTimeouts();
      if (ctxRef.current) {
        ctxRef.current.close().catch(() => {});
        ctxRef.current = null;
      }
    };
  }, [clearStepTimeouts]);

  const ensureAudio = useCallback(() => {
    if (!ctxRef.current) {
      const Ctor = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new Ctor();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.connect(ctx.destination);
      ctxRef.current = ctx;
      analyserRef.current = analyser;
    }
    if (ctxRef.current.state === 'suspended') {
      ctxRef.current.resume().catch(() => {});
    }
    return { ctx: ctxRef.current, analyser: analyserRef.current! };
  }, []);

  // Oscilloscope loop
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const canvas = scopeRef.current;
      const analyser = analyserRef.current;
      if (canvas && analyser) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const data = new Uint8Array(analyser.frequencyBinCount);
          analyser.getByteTimeDomainData(data);
          ctx.fillStyle = '#070b14';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.strokeStyle = '#6da8ff';
          ctx.lineWidth = 2;
          ctx.beginPath();
          for (let i = 0; i < data.length; i += 1) {
            const x = (i / (data.length - 1)) * canvas.width;
            const y = (data[i] / 255) * canvas.height;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  // WebAudio lookahead scheduler (25ms tick, 100ms lookahead horizon)
  useEffect(() => {
    if (!playing) {
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = null;
      clearStepTimeouts();
      setCurrentStep(-1);
      return;
    }
    const { ctx, analyser } = ensureAudio();
    nextStepIdx.current = 0;
    nextNoteTime.current = ctx.currentTime + 0.04;

    const scheduler = () => {
      const horizon = ctx.currentTime + 0.1;
      while (nextNoteTime.current < horizon) {
        const step = nextStepIdx.current;
        const stepTime = nextNoteTime.current;
        const curGrid = gridRef.current;
        for (let t = 0; t < curGrid.length; t += 1) {
          if (curGrid[t][step]) {
            scheduleTrackHit(ctx, analyser, t, stepTime);
          }
        }
        const delayMs = Math.max(0, (stepTime - ctx.currentTime) * 1000);
        const tid = window.setTimeout(() => {
          stepTimeoutsRef.current.delete(tid);
          setCurrentStep(step);
        }, delayMs);
        stepTimeoutsRef.current.add(tid);

        const baseDur = 60 / bpmRef.current / 4;
        const swingOffset = step % 2 === 0 ? baseDur * swingRef.current : -baseDur * swingRef.current;
        nextNoteTime.current += Math.max(0.05, baseDur + swingOffset);
        nextStepIdx.current = (step + 1) % 16;
      }
    };

    timerRef.current = window.setInterval(scheduler, 25);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      clearStepTimeouts();
    };
  }, [playing, ensureAudio, clearStepTimeouts]);

  const playPad = useCallback(
    (freq: number) => {
      const { ctx, analyser } = ensureAudio();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = waveform;
      osc.frequency.setValueAtTime(freq, now);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1800, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.22, now + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      osc.connect(filter).connect(g).connect(analyser);
      osc.start(now);
      osc.stop(now + 0.44);
    },
    [ensureAudio, waveform]
  );

  useEffect(() => {
    if (!isFocused) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const pad = PAD_NOTES.find((p) => p.key.toLowerCase() === e.key.toLowerCase());
      if (pad) playPad(pad.freq);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFocused, playPad]);

  const renderLoopWav = async (saveToVfs: boolean) => {
    setExporting(true);
    try {
      const stepDur = 60 / bpm / 4;
      const totalSec = stepDur * 16 + 0.6;
      const sampleRate = 44100;
      const offline = new OfflineAudioContext(2, Math.ceil(totalSec * sampleRate), sampleRate);
      let tCursor = 0.02;
      for (let s = 0; s < 16; s += 1) {
        for (let t = 0; t < grid.length; t += 1) {
          if (grid[t][s]) scheduleTrackHit(offline, offline.destination, t, tCursor);
        }
        const swingOffset = s % 2 === 0 ? stepDur * swing : -stepDur * swing;
        tCursor += Math.max(0.05, stepDur + swingOffset);
      }
      const rendered = await offline.startRendering();
      const wav = encodeWav16(rendered);
      const filename = `nos-synth-${bpm}bpm-${Date.now()}.wav`;

      if (saveToVfs) {
        await vfsWriteBuffer(`home:/Music/${filename}`, wav);
        playSound('sync');
        notify(`Saved loop to home:/Music/${filename}`, 'success');
      } else {
        const url = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
        notify(`Downloaded ${filename}`, 'success');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'WAV export failed.', 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="flex h-full w-full flex-col gap-3 overflow-y-auto bg-[#070b14] p-4 text-xs">
      {/* Top Transport & Oscilloscope */}
      <div className="grid gap-3 md:grid-cols-[1fr_240px]">
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-3">
          <button
            type="button"
            onClick={() => setPlaying((v) => !v)}
            className="nos-btn nos-btn-primary"
          >
            {playing ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {playing ? 'Stop' : 'Play'}
          </button>

          <label className="flex items-center gap-2 px-2">
            <span className="text-[var(--nos-muted)]">BPM</span>
            <input type="range" min={70} max={180} value={bpm} onChange={(e) => setBpm(Number(e.target.value))} className="w-20" />
            <span className="font-mono-tabular w-8">{bpm}</span>
          </label>

          <label className="flex items-center gap-2 px-2">
            <span className="text-[var(--nos-muted)]">Swing</span>
            <input type="range" min={0} max={0.35} step={0.05} value={swing} onChange={(e) => setSwing(Number(e.target.value))} className="w-16" />
          </label>

          <select value={waveform} onChange={(e) => setWaveform(e.target.value as OscillatorType)} className="nos-input w-28 py-1 text-xs">
            <option value="sawtooth">Saw</option>
            <option value="triangle">Triangle</option>
            <option value="sine">Sine</option>
            <option value="square">Square</option>
          </select>

          <div className="ml-auto flex gap-1.5">
            <button type="button" disabled={exporting} onClick={() => renderLoopWav(true)} className="nos-btn text-[11px]">
              <Save className="h-3.5 w-3.5" /> Save Music/
            </button>
            <button type="button" disabled={exporting} onClick={() => renderLoopWav(false)} className="nos-btn text-[11px]">
              <Download className="h-3.5 w-3.5" /> WAV
            </button>
          </div>
        </div>

        <canvas
          ref={scopeRef}
          width={240}
          height={64}
          className="h-16 w-full rounded-2xl border border-[var(--nos-border)]"
        />
      </div>

      {/* Presets */}
      <div className="flex flex-wrap gap-1.5">
        {Object.keys(PRESETS).map((name) => (
          <button
            key={name}
            type="button"
            onClick={() => setGrid(PRESETS[name].map((r) => [...r]))}
            className="nos-btn py-1 text-[11px]"
          >
            {name}
          </button>
        ))}
      </div>

      {/* 6x16 Step Sequencer */}
      <div className="overflow-x-auto rounded-2xl border border-[var(--nos-border)] bg-white/[0.02] p-3">
        <div className="min-w-[540px] space-y-1.5">
          {TRACKS.map((track, ti) => (
            <div key={track} className="grid grid-cols-[56px_repeat(16,1fr)] items-center gap-1">
              <span className="text-[11px] font-medium text-[var(--nos-muted)]">{track}</span>
              {grid[ti].map((active, si) => {
                const isNow = playing && currentStep === si;
                return (
                  <button
                    key={si}
                    type="button"
                    onClick={() => {
                      setGrid((prev) =>
                        prev.map((row, r) => (r === ti ? row.map((v, c) => (c === si ? !v : v)) : row))
                      );
                    }}
                    className={`h-7 rounded-md border transition-colors ${
                      active
                        ? 'border-[var(--nos-primary)] bg-[var(--nos-primary)]/80'
                        : si % 4 === 0
                        ? 'border-white/15 bg-white/[0.06]'
                        : 'border-white/10 bg-white/[0.03]'
                    } ${isNow ? 'ring-2 ring-white/80' : ''}`}
                    aria-label={`${track} step ${si + 1}`}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {/* Playable Synth Pads */}
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
        {PAD_NOTES.map((pad) => (
          <button
            key={pad.key}
            type="button"
            onPointerDown={() => playPad(pad.freq)}
            className="nos-glass flex h-16 flex-col items-center justify-center rounded-2xl transition-transform active:scale-95 hover:bg-white/10"
          >
            <span className="text-xs font-semibold">{pad.label}</span>
            <span className="font-mono-tabular text-[10px] text-[var(--nos-muted)]">Key {pad.key}</span>
          </button>
        ))}
      </div>
    </div>
  );
};

export default SynthApp;
