export type SoundEffectType = 'confirm' | 'action' | 'alert' | 'error' | 'tick';

let soundEnabled = true;
let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new AudioCtx();
    } catch {
      return null;
    }
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function isSoundEnabled(): boolean {
  return soundEnabled;
}

export function setSoundEnabled(enabled: boolean): void {
  soundEnabled = enabled;
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  type: OscillatorType = 'sine',
  gainPeak = 0.08,
): void {
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

/**
 * Reproduce retroalimentación auditiva sintetizada con Web Audio API.
 * Seguro en entornos sin AudioContext (por ejemplo, tests en jsdom).
 */
export function playSound(effect: SoundEffectType): void {
  if (!soundEnabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    switch (effect) {
      case 'confirm':
        playTone(ctx, 523.25, 0, 0.12, 'triangle', 0.08);
        playTone(ctx, 659.25, 0.07, 0.16, 'triangle', 0.08);
        break;
      case 'action':
        playTone(ctx, 440, 0, 0.09, 'sine', 0.06);
        break;
      case 'alert':
        playTone(ctx, 587.33, 0, 0.14, 'sine', 0.07);
        playTone(ctx, 783.99, 0.1, 0.18, 'sine', 0.07);
        break;
      case 'error':
        playTone(ctx, 220, 0, 0.16, 'sawtooth', 0.05);
        playTone(ctx, 185, 0.1, 0.18, 'sawtooth', 0.04);
        break;
      case 'tick':
        playTone(ctx, 880, 0, 0.04, 'sine', 0.03);
        break;
    }
  } catch {
    // Ignorar errores de reproducción si el navegador bloquea autoplay
  }
}
