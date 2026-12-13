import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from './api';
import { prefersReducedMotion } from './preferences';

export type AsyncState<T> = {
  data: T | null;
  loading: boolean;
  error: string | null;
  reload: () => void;
  setData: (updater: T | null | ((current: T | null) => T | null)) => void;
};

/** Fetch data with loading/error state, cancellation and a manual reload. */
export function useAsync<T>(
  loader: (signal: AbortSignal) => Promise<T>,
  deps: unknown[],
  options: { enabled?: boolean } = {},
): AsyncState<T> {
  const enabled = options.enabled ?? true;
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setError(null);
    loaderRef
      .current(controller.signal)
      .then((result) => {
        if (!active) return;
        setData(result);
        setLoading(false);
      })
      .catch((cause) => {
        if (!active || controller.signal.aborted) return;
        const message =
          cause instanceof ApiError ? cause.message : 'Something went wrong. Please try again.';
        setError(message);
        setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, enabled, nonce]);

  const reload = useCallback(() => setNonce((value) => value + 1), []);

  const updateData = useCallback((updater: T | null | ((current: T | null) => T | null)) => {
    setData((current) => (typeof updater === 'function' ? (updater as (value: T | null) => T | null)(current) : updater));
  }, []);

  return { data, loading, error, reload, setData: updateData };
}

export function useDebounced<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/** Ease a number from its current value to a new value, once data arrives. */
export function useCountUp(target: number, duration = 900): number {
  // A hidden tab pauses animation frames. Start at the real value there so a
  // stat card can never sit at a fake zero until the user returns.
  const skipAnimation = () =>
    prefersReducedMotion() ||
    !Number.isFinite(target) ||
    (typeof document !== 'undefined' && document.visibilityState === 'hidden');

  const [value, setValue] = useState(() => (skipAnimation() ? target : 0));
  const currentRef = useRef(value);

  useEffect(() => {
    if (skipAnimation()) {
      currentRef.current = target;
      setValue(target);
      return;
    }
    const from = currentRef.current;
    if (from === target) return;

    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = Math.round(from + (target - from) * eased);
      currentRef.current = next;
      setValue(next);
      if (progress < 1) {
        frame = requestAnimationFrame(tick);
      } else {
        currentRef.current = target;
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, duration]);

  return value;
}

