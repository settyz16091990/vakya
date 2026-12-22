import React, { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import {
  Activity,
  BookOpen,
  CheckCircle2,
  CheckSquare,
  Compass,
  PlayCircle,
  Search,
  Sparkles,
  Square,
} from 'lucide-react';
import { BRAND } from '../../config/brand';
import { DEFAULT_HELP_ARTICLES } from '../../lib/billingEngine';
import { db } from '../../lib/firebase';
import {
  DEFAULT_SYSTEM_STATUS,
  MODULE_SAMPLE_GUIDES,
  ONBOARDING_CHECKLIST_STEPS,
  RELEASE_NOTES,
} from '../../lib/legalDefaults';
import { BILLING_PATHS, type HelpArticleRecord } from '../../types/billing';
import { Modal } from '../Modal';

type HelpTab = 'articles' | 'onboarding' | 'guides' | 'status' | 'releases';

const ONBOARDING_STORAGE_KEY = 'vakya_onboarding_checks_v1';

export const HelpCentreView: React.FC = () => {
  const [tab, setTab] = useState<HelpTab>('articles');
  const [articles, setArticles] = useState<HelpArticleRecord[]>(DEFAULT_HELP_ARTICLES);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [selected, setSelected] = useState<HelpArticleRecord | null>(null);
  const [checkedSteps, setCheckedSteps] = useState<Record<string, boolean>>(() => {
    try {
      const raw = window.localStorage.getItem(ONBOARDING_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, BILLING_PATHS.helpArticlesCol),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as HelpArticleRecord), id: d.id }))
          .filter((a) => a.isPublished)
          .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
        if (list.length > 0) setArticles(list);
      },
      () => {}
    );
    return unsub;
  }, []);

  const toggleStep = (id: string) => {
    setCheckedSteps((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try {
        window.localStorage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const categories = useMemo(() => {
    const s = new Set<string>(['All']);
    articles.forEach((a) => s.add(a.category));
    return Array.from(s);
  }, [articles]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return articles.filter((a) => {
      if (category !== 'All' && a.category !== category) return false;
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.summary.toLowerCase().includes(q) ||
        a.body.toLowerCase().includes(q)
      );
    });
  }, [articles, search, category]);

  const completedOnboarding = ONBOARDING_CHECKLIST_STEPS.filter((s) => checkedSteps[s.id]).length;

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="text-xl font-display font-bold">Help Centre, Status &amp; Release Notes</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Plain-language guides, onboarding checklist, module walkthroughs, service status, and latest updates for {BRAND.PRODUCT_NAME}.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3 text-xs">
        {[
          { id: 'articles' as const, label: 'Help Articles', icon: BookOpen },
          { id: 'onboarding' as const, label: `Onboarding (${completedOnboarding}/${ONBOARDING_CHECKLIST_STEPS.length})`, icon: CheckSquare },
          { id: 'guides' as const, label: 'Module Guides', icon: Compass },
          { id: 'status' as const, label: 'Service Status', icon: Activity },
          { id: 'releases' as const, label: 'Release Notes', icon: Sparkles },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 font-medium ${
                tab === item.id
                  ? 'border-[#0F294A] bg-[#0F294A] text-white dark:border-sky-600 dark:bg-sky-600'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === 'articles' && (
        <>
          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search guides, GST billing, privacy..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3 py-2 text-xs"
              />
            </div>
            <div className="flex flex-wrap gap-1.5 text-xs">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`rounded-lg px-3 py-1.5 border ${
                    category === cat
                      ? 'border-[#0F294A] bg-[#0F294A] text-white dark:border-sky-600 dark:bg-sky-600'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {filtered.length === 0 ? (
            <p className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-xs text-slate-500">
              No help articles match your search.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filtered.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setSelected(a)}
                  className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 hover:border-slate-300 dark:hover:border-slate-700 space-y-2.5"
                >
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <BookOpen className="h-3.5 w-3.5" /> {a.category}
                    </span>
                    {a.videoDuration && (
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <PlayCircle className="h-3.5 w-3.5" /> {a.videoDuration}
                      </span>
                    )}
                  </div>
                  <h2 className="text-sm font-display font-semibold">{a.title}</h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{a.summary}</p>
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {tab === 'onboarding' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-display font-bold">Company Onboarding Checklist</h2>
            <span className="text-xs text-slate-500 tabular-nums">{completedOnboarding} of {ONBOARDING_CHECKLIST_STEPS.length} done</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-[#0F294A] dark:bg-sky-500 transition-all"
              style={{ width: `${Math.round((completedOnboarding / ONBOARDING_CHECKLIST_STEPS.length) * 100)}%` }}
            />
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {ONBOARDING_CHECKLIST_STEPS.map((step) => {
              const checked = Boolean(checkedSteps[step.id]);
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => toggleStep(step.id)}
                  className="w-full py-3 flex items-center gap-3 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded px-2"
                >
                  {checked ? <CheckSquare className="h-4 w-4 text-emerald-600 shrink-0" /> : <Square className="h-4 w-4 text-slate-400 shrink-0" />}
                  <span className={checked ? 'line-through text-slate-400' : 'text-slate-800 dark:text-slate-200'}>{step.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'guides' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {MODULE_SAMPLE_GUIDES.map((g) => (
            <div key={g.module} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2">
              <h2 className="text-sm font-display font-semibold">{g.module}</h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{g.summary}</p>
            </div>
          ))}
        </div>
      )}

      {tab === 'status' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
          <div className="p-4 flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4" />
            All {BRAND.PRODUCT_NAME} platform components operational
          </div>
          {DEFAULT_SYSTEM_STATUS.map((svc) => (
            <div key={svc.id} className="p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <p className="font-semibold">{svc.name}</p>
                <p className="text-[11px] text-slate-500">{svc.region} · {svc.note}</p>
              </div>
              <span className="font-medium text-emerald-700 dark:text-emerald-400 capitalize">{svc.status}</span>
            </div>
          ))}
        </div>
      )}

      {tab === 'releases' && (
        <div className="space-y-4">
          {RELEASE_NOTES.map((rel) => (
            <article key={rel.version} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-display font-bold">{rel.version} — {rel.title}</h2>
                <span className="text-[11px] text-slate-500 tabular-nums">{rel.date}</span>
              </div>
              <ul className="list-disc list-inside space-y-1 text-xs text-slate-600 dark:text-slate-400">
                {rel.highlights.map((h) => (
                  <li key={h}>{h}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.title || ''}
        subtitle={selected?.category}
        maxWidth="lg"
      >
        {selected && (
          <div className="space-y-4 text-xs">
            <p className="whitespace-pre-wrap leading-relaxed text-slate-700 dark:text-slate-300">
              {selected.body}
            </p>
            {selected.videoTitle && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <PlayCircle className="h-5 w-5 text-[#0F294A] dark:text-sky-400 shrink-0" />
                  <div>
                    <p className="font-semibold">{selected.videoTitle}</p>
                    <p className="text-slate-500">
                      {selected.videoUrl ? 'Onboarding walkthrough video' : 'Walkthrough video link can be configured in Super Admin → Help Centre'}
                    </p>
                  </div>
                </div>
                {selected.videoUrl && (
                  <a
                    href={selected.videoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-lg bg-[#0F294A] px-3 py-1.5 text-white font-medium whitespace-nowrap"
                  >
                    Watch
                  </a>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
