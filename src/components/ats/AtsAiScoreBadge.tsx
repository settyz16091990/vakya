import React from 'react';
import { AlertCircle, Clock, Sparkles } from 'lucide-react';
import { getAiScoreBand, getAiStatusDisplayLabel } from '../../lib/aiScreeningEngine';
import type { AtsAiRecommendation, AtsAiScreeningStatus } from '../../types/ats';

interface AtsAiScoreBadgeProps {
  score?: number | null;
  recommendation?: AtsAiRecommendation | null;
  status?: AtsAiScreeningStatus | null;
  compact?: boolean;
  onClick?: (e: React.MouseEvent) => void;
}

export const AtsAiScoreBadge: React.FC<AtsAiScoreBadgeProps> = ({
  score,
  recommendation,
  status,
  compact = false,
  onClick,
}) => {
  const effectiveStatus = status || (score !== null && score !== undefined ? 'completed' : 'not_screened');

  if (effectiveStatus === 'completed' && score !== null && score !== undefined) {
    const band = getAiScoreBand(score);
    const content = (
      <span
        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold tabular-nums whitespace-nowrap ${band.bgClass} ${band.colorClass} ${band.borderClass}`}
      >
        <Sparkles className="h-3 w-3 shrink-0" />
        <span>{band.label}</span>
        {!compact && recommendation && (
          <span className="border-l border-current/25 pl-1 font-medium opacity-90">
            {recommendation}
          </span>
        )}
      </span>
    );
    return onClick ? (
      <button type="button" onClick={onClick} className="hover:opacity-85 transition-opacity">
        {content}
      </button>
    ) : (
      content
    );
  }

  const label = getAiStatusDisplayLabel(effectiveStatus);
  const isWaiting = effectiveStatus === 'waiting_for_resume_text' || effectiveStatus === 'queued' || effectiveStatus === 'screening';
  const isProblem = effectiveStatus === 'failed' || effectiveStatus === 'quota_reached';

  const classes = isProblem
    ? 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800'
    : isWaiting
      ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700';

  const inner = (
    <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${classes}`}>
      {isProblem ? (
        <AlertCircle className="h-3 w-3 shrink-0" />
      ) : isWaiting ? (
        <Clock className="h-3 w-3 shrink-0" />
      ) : null}
      <span>{label}</span>
    </span>
  );

  return onClick ? (
    <button type="button" onClick={onClick} className="hover:opacity-85 transition-opacity">
      {inner}
    </button>
  ) : (
    inner
  );
};
