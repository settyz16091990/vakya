import React, { useState } from 'react';
import { Download, WifiOff, X } from 'lucide-react';
import { BRAND } from '../config/brand';
import { getCompanyInitials } from '../lib/indiaFormat';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export const VakyaLogo: React.FC<{ size?: 'sm' | 'md' | 'lg'; showByline?: boolean }> = ({
  size = 'md',
  showByline = false,
}) => {
  const boxSize = size === 'sm' ? 'h-7 w-7' : size === 'lg' ? 'h-10 w-10' : 'h-8 w-8';
  const textSize = size === 'sm' ? 'text-base' : size === 'lg' ? 'text-2xl' : 'text-lg';

  return (
    <div className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
      <div
        className={`${boxSize} rounded-lg bg-[#0F294A] dark:bg-sky-500/20 dark:border dark:border-sky-400/30 flex items-center justify-center shrink-0`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 32 32" className="h-5 w-5" fill="none">
          <path d="M7 9L14.5 24H17.5L25 9H21.2L16 19.6L10.8 9H7Z" fill="#FFFFFF" />
          <path d="M14.4 9L16 12.6L17.6 9H14.4Z" fill="#38BDF8" />
        </svg>
      </div>
      <div className="flex flex-col leading-none">
        <span className={`${textSize} font-display font-bold tracking-tight text-slate-900 dark:text-slate-100`}>
          {BRAND.PRODUCT_NAME}
        </span>
        {showByline && (
          <span className="mt-0.5 text-xs font-medium text-slate-500 dark:text-slate-400">
            {BRAND.DEVELOPER_BYLINE}
          </span>
        )}
      </div>
    </div>
  );
};

export const CompanyBadge: React.FC<{
  name: string;
  logoUrl?: string;
  size?: 'sm' | 'md';
}> = ({ name, logoUrl, size = 'md' }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const dim = size === 'sm' ? 'h-7 w-7 text-xs' : 'h-8 w-8 text-xs';

  return (
    <div className="inline-flex items-center gap-2.5 min-w-0">
      {logoUrl && !imgFailed ? (
        <img
          src={logoUrl}
          alt={`${name} logo`}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className={`${dim} rounded-full object-cover border border-slate-200 dark:border-slate-700 bg-white shrink-0`}
        />
      ) : (
        <div
          className={`${dim} rounded-full bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-display font-semibold flex items-center justify-center shrink-0 border border-slate-300/60 dark:border-slate-700`}
          aria-hidden="true"
        >
          {getCompanyInitials(name)}
        </div>
      )}
      <span className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100 truncate max-w-[180px] sm:max-w-[240px]">
        {name}
      </span>
    </div>
  );
};

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
      >
        <Download className="h-3.5 w-3.5" />
        Install App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="h-3.5 w-3.5" />
          Install App
        </button>
        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-label="Install Vakya on iOS">
            <div className="w-full max-w-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Install {BRAND.PRODUCT_NAME}
                </h2>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install instructions"
                  className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-3 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                1. Tap the <strong>Share</strong> icon in your Safari toolbar.
                <br />
                2. Scroll down and select <strong>Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-lg bg-[#0F294A] py-2 text-sm font-medium text-white hover:bg-[#173B6B] transition-colors"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-50 inline-flex items-center gap-2 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950 px-3.5 py-2 text-xs font-medium text-amber-900 dark:text-amber-100"
    >
      <WifiOff className="h-3.5 w-3.5 text-amber-700 dark:text-amber-300" />
      Offline mode — changes will resume when reconnected.
    </div>
  );
};
