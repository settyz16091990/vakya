import { useEffect, useRef } from 'react';

export function useInactivityTimeout(
  enabled: boolean,
  timeoutMinutes: number,
  onTimeout: () => void
) {
  const timerRef = useRef<number | null>(null);
  const callbackRef = useRef(onTimeout);
  callbackRef.current = onTimeout;

  useEffect(() => {
    if (!enabled || timeoutMinutes <= 0) return;

    const ms = Math.max(5, timeoutMinutes) * 60 * 1000;
    const reset = () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        callbackRef.current();
      }, ms);
    };

    const events = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'] as const;
    events.forEach((evt) => window.addEventListener(evt, reset, { passive: true }));
    reset();

    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      events.forEach((evt) => window.removeEventListener(evt, reset));
    };
  }, [enabled, timeoutMinutes]);
}
