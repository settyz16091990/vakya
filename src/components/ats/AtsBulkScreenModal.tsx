import React, { useMemo, useState } from 'react';
import { Loader2, Send, Sparkles } from 'lucide-react';
import { getAiScoreBand } from '../../lib/aiScreeningEngine';
import { triggerBulkAiScreening } from '../../lib/atsPhase2cActions';
import type { AtsCandidateRecord, AtsRequirementRecord } from '../../types/ats';
import { Modal } from '../Modal';

interface AtsBulkScreenModalProps {
  open: boolean;
  onClose: () => void;
  companyId: string;
  selectedCandidates: AtsCandidateRecord[];
  openRequirements: AtsRequirementRecord[];
  onQuickSubmitCandidate: (candidate: AtsCandidateRecord, req: AtsRequirementRecord) => Promise<void>;
}

export const AtsBulkScreenModal: React.FC<AtsBulkScreenModalProps> = ({
  open,
  onClose,
  companyId,
  selectedCandidates,
  openRequirements,
  onQuickSubmitCandidate,
}) => {
  const [reqId, setReqId] = useState(openRequirements[0]?.id || '');
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [results, setResults] = useState<
    {
      candidateId: string;
      status: string;
      score: number | null;
      recommendation: string | null;
      summary: string;
    }[]
  >([]);

  const candMap = useMemo(
    () => new Map(selectedCandidates.map((c) => [c.id, c])),
    [selectedCandidates]
  );
  const selectedReq = openRequirements.find((r) => r.id === reqId) || openRequirements[0] || null;

  const handleRunBulk = async () => {
    if (!selectedReq || selectedCandidates.length === 0) return;
    setRunning(true);
    setMessage(null);
    const res = await triggerBulkAiScreening({
      companyId,
      requirementId: selectedReq.id,
      candidateIds: selectedCandidates.slice(0, 15).map((c) => c.id),
    });
    setMessage(res.message);
    setResults(res.results);
    setRunning(false);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Bulk AI Screen Against Requirement"
      maxWidth="xl"
    >
      <div className="space-y-4 text-xs">
        <p className="text-slate-600 dark:text-slate-400">
          Screen up to 15 selected candidates ({selectedCandidates.length} selected) against an Open requirement. Personal identifiers (name, email, phone, PAN, Aadhaar, DOB, address) are removed server-side before AI evaluation.
        </p>

        <div className="flex flex-col sm:flex-row gap-2">
          <select
            value={reqId || selectedReq?.id || ''}
            onChange={(e) => setReqId(e.target.value)}
            aria-label="Target open requirement"
            className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
          >
            {openRequirements.length === 0 ? (
              <option value="">No open requirements available</option>
            ) : (
              openRequirements.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.jobId} — {r.title} ({r.clientCode})
                </option>
              ))
            )}
          </select>
          <button
            type="button"
            disabled={running || !selectedReq || selectedCandidates.length === 0}
            onClick={() => void handleRunBulk()}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 font-semibold text-white disabled:opacity-50"
          >
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            Run Ranked Screening
          </button>
        </div>

        {message && (
          <div role="status" className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-slate-700 dark:text-slate-300">
            {message}
          </div>
        )}

        {results.length > 0 && (
          <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
            {results.map((r) => {
              const cand = candMap.get(r.candidateId);
              const band = getAiScoreBand(r.score);
              return (
                <div key={r.candidateId} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={`rounded border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${band.bgClass} ${band.colorClass} ${band.borderClass}`}>
                        {band.label}
                      </span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {cand?.name || 'Candidate'}
                      </span>
                      {r.recommendation && (
                        <span className="text-[11px] font-medium text-slate-500">
                          {r.recommendation}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">{r.summary}</p>
                  </div>
                  {cand && selectedReq && (
                    <button
                      type="button"
                      disabled={submittingId === cand.id}
                      onClick={async () => {
                        setSubmittingId(cand.id);
                        await onQuickSubmitCandidate(cand, selectedReq);
                        setSubmittingId(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#0F294A] px-3 py-1.5 text-[11px] font-semibold text-white shrink-0 disabled:opacity-50"
                    >
                      <Send className="h-3 w-3" />
                      Submit
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
};
