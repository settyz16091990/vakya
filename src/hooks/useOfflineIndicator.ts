import { useEffect, useState } from 'react';

/**
 * Quiet offline connection indicator:
 * Returns true ONLY after the browser has been offline continuously for 30 seconds.
 */
export function useOfflineIndicator(delayMs = 30_000): boolean {
  const [showOfflineDot, setShowOfflineDot] = useState(false);

  useEffect(() => {
    let timer: number | null = null;

    const handleOffline = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!navigator.onLine) setShowOfflineDot(true);
      }, delayMs);
    };

    const handleOnline = () => {
      if (timer) window.clearTimeout(timer);
      timer = null;
      setShowOfflineDot(false);
    };

    if (!navigator.onLine) {
      handleOffline();
    }

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);

    return () => {
      if (timer) window.clearTimeout(timer);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [delayMs]);

  return showOfflineDot;
}
