import React, { useEffect, useState } from 'react';
import { Cookie, Download, X } from 'lucide-react';
import { BRAND } from '../config/brand';
import { usePWAInstall } from '../hooks/usePWAInstall';

const COOKIE_PREF_KEY = 'vakya_cookie_pref_v1';

export const CookieNoticeBanner: React.FC = () => {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(COOKIE_PREF_KEY);
      if (!saved) setVisible(true);
    } catch {
      // Ignore storage access restrictions
    }
  }, []);

  if (!visible) return null;

  const saveChoice = (choice: 'essential' | 'accepted') => {
    try {
      window.localStorage.setItem(COOKIE_PREF_KEY, JSON.stringify({ choice, at: new Date().toISOString() }));
    } catch {
      // Ignore
    }
    setVisible(false);
  };

  return (
    <aside
      role="region"
      aria-label="Cookie and storage notice"
      className="fixed bottom-4 right-4 left-4 sm:left-auto sm:max-w-md z-40 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 shadow-sm"
    >
      <div className="flex items-start gap-3">
        <Cookie className="h-4 w-4 text-[#0F294A] dark:text-sky-400 shrink-0 mt-0.5" />
        <div className="flex-1 text-xs space-y-2">
          <p className="font-semibold text-slate-900 dark:text-slate-100">
            Essential cookies &amp; local storage
          </p>
          <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
            {BRAND.PRODUCT_NAME} uses strictly necessary browser storage for sign-in sessions, theme preference, and offline app support. We do not use advertising trackers.
          </p>
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => saveChoice('accepted')}
              className="rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3 py-1.5 font-medium text-white hover:bg-[#173B6B] dark:hover:bg-sky-500"
            >
              Accept
            </button>
            <button
              type="button"
              onClick={() => saveChoice('essential')}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Essential only
            </button>
          </div>
        </div>
        <button
          type="button"
          onClick={() => saveChoice('essential')}
          aria-label="Dismiss cookie notice"
          className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </aside>
  );
};

export const PWAInstallBanner: React.FC = () => {
  const { isInstallable, isInstalled, install } = usePWAInstall();
  const [dismissed, setDismissed] = useState(false);

  if (isInstalled || !isInstallable || dismissed) return null;

  return (
    <div
      role="region"
      aria-label="Install app prompt"
      className="fixed bottom-4 left-4 z-40 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3 flex items-center gap-3 shadow-sm max-w-xs"
    >
      <Download className="h-4 w-4 text-[#0F294A] dark:text-sky-400 shrink-0" />
      <div className="text-xs flex-1 min-w-0">
        <p className="font-semibold text-slate-900 dark:text-slate-100">Install {BRAND.PRODUCT_NAME}</p>
        <p className="text-slate-500 truncate">Quick launch on desktop &amp; mobile</p>
      </div>
      <button
        type="button"
        onClick={install}
        className="rounded-lg bg-[#0F294A] px-2.5 py-1 text-xs font-medium text-white shrink-0"
      >
        Install
      </button>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Dismiss install prompt"
        className="text-slate-400 hover:text-slate-600"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};
