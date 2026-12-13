import { useEffect, useState, useSyncExternalStore } from 'react';

/**
 * Interface preferences that belong to this device, not the account:
 * sound effects and the manual reduce-motion switch.
 */
export type Preferences = {
  sound: boolean;
  motion: 'full' | 'reduced';
};

const STORAGE_KEY = 'spendly.preferences';
const listeners = new Set<() => void>();

function read(): Preferences {
  if (typeof window === 'undefined') return { sound: true, motion: 'full' };
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}');
    return {
      sound: parsed.sound !== false,
      motion: parsed.motion === 'reduced' ? 'reduced' : 'full',
    };
  } catch {
    return { sound: true, motion: 'full' };
  }
}

let preferences = read();

function applyMotion(): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.motion = preferences.motion;
}

function persist(): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // A browser that blocks storage must not break the interface.
  }
}

function emit(): void {
  for (const listener of listeners) listener();
}

function update(patch: Partial<Preferences>): void {
  preferences = { ...preferences, ...patch };
  persist();
  applyMotion();
  emit();
}

applyMotion();

export function getPreferences(): Preferences {
  return preferences;
}

export function setSoundEnabled(sound: boolean): void {
  if (sound !== preferences.sound) update({ sound });
}

export function setReduceMotion(reduced: boolean): void {
  update({ motion: reduced ? 'reduced' : 'full' });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePreferences() {
  const snapshot = useSyncExternalStore(subscribe, getPreferences, () => preferences);
  return {
    ...snapshot,
    setSound: setSoundEnabled,
    setReducedMotion: setReduceMotion,
  };
}

/** The manual switch, or the operating system setting, whichever asks for less motion. */
export function prefersReducedMotion(): boolean {
  if (preferences.motion === 'reduced') return true;
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Live version for components that draw their own motion, such as charts. */
export function useReducedMotion(): boolean {
  const { motion } = usePreferences();
  const [system, setSystem] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setSystem(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  return motion === 'reduced' || system;
}
