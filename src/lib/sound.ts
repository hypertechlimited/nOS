import type { SoundPack, UserSettings } from '../types/os';

export type SoundKind = 'click' | 'open' | 'close' | 'notify' | 'error' | 'trash' | 'sync' | 'login';

let sharedCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || (window as any).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) {
    sharedCtx = new Ctor();
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

export function playOsSound(
  kind: SoundKind,
  settings: Pick<UserSettings, 'soundEnabled' | 'soundVolume' | 'soundPack'>
): void {
  if (!settings.soundEnabled || settings.soundVolume <= 0.01) return;
  const ctx = getCtx();
  if (!ctx) return;

  const pack: SoundPack = settings.soundPack || 'crystal';
  const now = ctx.currentTime;
  const vol = Math.min(1, Math.max(0, settings.soundVolume)) * 0.14;

  const tone = (freq: number, endFreq: number, dur: number, offset = 0, type: OscillatorType = 'sine') => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = pack === 'retro' ? 'triangle' : type;
    osc.frequency.setValueAtTime(freq, now + offset);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + offset + dur);
    }
    gain.gain.setValueAtTime(0.0001, now + offset);
    gain.gain.linearRampToValueAtTime(vol, now + offset + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + offset);
    osc.stop(now + offset + dur + 0.02);
  };

  const scale = pack === 'minimal' ? 0.88 : pack === 'retro' ? 1.12 : 1.0;

  switch (kind) {
    case 'click':
      tone(540 * scale, 390 * scale, 0.055);
      break;
    case 'open':
      tone(380 * scale, 580 * scale, 0.12, 0);
      tone(640 * scale, 780 * scale, 0.16, 0.05);
      break;
    case 'close':
      tone(520 * scale, 310 * scale, 0.11);
      break;
    case 'notify':
      tone(523.25 * scale, 523.25 * scale, 0.11, 0);
      tone(659.25 * scale, 659.25 * scale, 0.18, 0.08);
      break;
    case 'sync':
      tone(440 * scale, 554.37 * scale, 0.09, 0);
      tone(659.25 * scale, 880 * scale, 0.18, 0.07);
      break;
    case 'login':
      tone(329.63 * scale, 329.63 * scale, 0.14, 0);
      tone(440 * scale, 440 * scale, 0.14, 0.08);
      tone(659.25 * scale, 659.25 * scale, 0.28, 0.16);
      break;
    case 'trash':
      tone(280 * scale, 130 * scale, 0.14, 0, 'triangle');
      break;
    case 'error':
      tone(220 * scale, 180 * scale, 0.12, 0, 'sawtooth');
      tone(190 * scale, 145 * scale, 0.15, 0.1, 'sawtooth');
      break;
  }
}
