import { getPreferences } from './preferences';

export type SoundName = 'tap' | 'success' | 'error' | 'coin' | 'celebrate' | 'delete';

type Note = {
  frequency: number;
  glideTo?: number;
  /** Seconds from the start of the sound. */
  at: number;
  duration: number;
  type?: OscillatorType;
  gain?: number;
};

/**
 * Short, quiet sounds made with the Web Audio API, so the app ships no audio
 * files and every sound stays consistent with the gold palette: soft triangles
 * and clean sines, never a beep.
 */
const RECIPES: Record<SoundName, Note[]> = {
  tap: [{ frequency: 540, glideTo: 400, at: 0, duration: 0.06, type: 'triangle', gain: 0.022 }],
  success: [
    { frequency: 659.25, at: 0, duration: 0.16, type: 'triangle', gain: 0.045 },
    { frequency: 987.77, at: 0.08, duration: 0.24, type: 'triangle', gain: 0.04 },
    { frequency: 1975.53, at: 0.16, duration: 0.16, type: 'sine', gain: 0.01 },
  ],
  error: [
    { frequency: 220, glideTo: 196, at: 0, duration: 0.16, type: 'sine', gain: 0.045 },
    { frequency: 174.61, glideTo: 155.56, at: 0.12, duration: 0.24, type: 'sine', gain: 0.04 },
  ],
  coin: [
    { frequency: 1046.5, at: 0, duration: 0.09, type: 'sine', gain: 0.045 },
    { frequency: 1567.98, at: 0.055, duration: 0.16, type: 'sine', gain: 0.03 },
  ],
  celebrate: [
    { frequency: 523.25, at: 0, duration: 0.34, type: 'triangle', gain: 0.038 },
    { frequency: 659.25, at: 0.09, duration: 0.34, type: 'triangle', gain: 0.038 },
    { frequency: 783.99, at: 0.18, duration: 0.36, type: 'triangle', gain: 0.038 },
    { frequency: 1046.5, at: 0.27, duration: 0.5, type: 'triangle', gain: 0.04 },
    { frequency: 1567.98, at: 0.34, duration: 0.42, type: 'sine', gain: 0.012 },
  ],
  delete: [{ frequency: 330, glideTo: 140, at: 0, duration: 0.2, type: 'sine', gain: 0.038 }],
};

let context: AudioContext | null = null;
let lastKind: SoundName | null = null;
let lastTime = 0;
let tapInstalled = false;

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtor =
    window.AudioContext ??
    (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtor) return null;
  if (!context) context = new AudioCtor();
  if (context.state === 'suspended') void context.resume();
  return context;
}

export function playSound(name: SoundName): void {
  if (!getPreferences().sound) return;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

  // Rapid repeat clicks get one sound, not a machine-gun.
  const now = performance.now();
  if (lastKind === name && now - lastTime < 45) return;
  lastKind = name;
  lastTime = now;

  try {
    const audio = getContext();
    if (!audio) return;
    const start = audio.currentTime + 0.005;

    for (const note of RECIPES[name]) {
      const oscillator = audio.createOscillator();
      const gainNode = audio.createGain();
      const noteStart = start + note.at;
      const noteEnd = noteStart + note.duration;

      oscillator.type = note.type ?? 'sine';
      oscillator.frequency.setValueAtTime(note.frequency, noteStart);
      if (note.glideTo) {
        oscillator.frequency.exponentialRampToValueAtTime(note.glideTo, noteEnd);
      }

      const peak = note.gain ?? 0.04;
      gainNode.gain.setValueAtTime(0.0001, noteStart);
      gainNode.gain.exponentialRampToValueAtTime(peak, noteStart + 0.012);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, noteEnd);

      oscillator.connect(gainNode);
      gainNode.connect(audio.destination);
      oscillator.start(noteStart);
      oscillator.stop(noteEnd + 0.03);
    }
  } catch {
    // Sound is a finishing touch; a blocked AudioContext must never break an action.
  }
}

/**
 * One delegated listener gives every button, switch and tab the same soft tap,
 * including plain buttons that never use the shared Button component.
 */
export function installTapSounds(): void {
  if (tapInstalled || typeof document === 'undefined') return;
  tapInstalled = true;
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const control = target.closest('button, [role="switch"], [role="tab"]');
      if (!control) return;
      if (control.hasAttribute('disabled') || control.getAttribute('aria-disabled') === 'true') return;
      playSound('tap');
    },
    true,
  );
}
