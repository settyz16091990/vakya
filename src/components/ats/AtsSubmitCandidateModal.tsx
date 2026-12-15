import React, { useEffect, useMemo, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { AlertCircle, CheckCircle2, FileText, Paperclip, Search, Trash2, Upload } from 'lucide-react';
import { useAtsUpload } from '../../context/AtsUploadContext';
import { submitCandidateToRequirement } from '../../lib/atsPhase2bActions';
import { MAX_ATS_FILE_BYTES, splitMultiValueList } from '../../lib/atsParser';
import { db } from '../../lib/firebase';
import { hasPermission } from '../../lib/permissions';
import {
  atsPaths,
  type AtsCandidateDocType,
  type AtsCandidateRecord,
  type AtsCandidateSalaryRecord,
  type AtsRequirementRecord,
  type AtsSettingsRecord,
} from '../../types/ats';
import type { AuthClaims, CompanyUserRecord } from '../../types/vakya';
import { Modal } from '../Modal';

interface AtsSubmitCandidateModalProps {
  open: boolean;
  onClose: () => void;
  companyId: string;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  requirements: AtsRequirementRecord[];
  candidates: AtsCandidateRecord[];
  settings?: AtsSettingsRecord | null;
  initialRequirement?: AtsRequirementRecord | null;
  initialCandidates?: AtsCandidateRecord[];
  onSubmitted?: (summaryMsg: string) => void;
}

const DOC_TYPES: AtsCandidateDocType[] = ['Resume', 'PAN Card', 'Aadhaar Card', 'RTR', 'Other'];

export const AtsSubmitCandidateModal: React.FC<AtsSubmitCandidateModalProps> = ({
  open,
  onClose,
  companyId,
  claims,
  currentUser,
  requirements,
  candidates,
  settings,
  initialRequirement,
  initialCandidates,
  onSubmitted,
}) => {
  const paths = useMemo(() => atsPaths(companyId), [companyId]);
  const { openUploadModal } = useAtsUpload();
  const canViewSalary = hasPermission(claims, 'ats.salary.view');
  const canUploadResume = hasPermission(claims, 'ats.candidates.upload');

  const isBulk = Boolean(initialCandidates && initialCandidates.length > 1);
  const activeCandidates = useMemo(
    () => candidates.filter((c) => !c.isSoftDeleted),
    [candidates]
  );
  const openRequirements = useMemo(
    () => requirements.filter((r) => r.status === 'Open'),
    [requirements]
  );

  const [reqQuery, setReqQuery] = useState('');
  const [selectedReqId, setSelectedReqId] = useState('');
  const [candQuery, setCandQuery] = useState('');
  const [selectedCandId, setSelectedCandId] = useState('');

  // Auto-filled optional fields
  const [currentCtc, setCurrentCtc] = useState('');
  const [expectedCtc, setExpectedCtc] = useState('');
  const [noticePeriod, setNoticePeriod] = useState('');
  const [currentLocation, setCurrentLocation] = useState('');
  const [totalExp, setTotalExp] = useState('');
  const [relevantExp, setRelevantExp] = useState('');
  const [skillsText, setSkillsText] = useState('');
  const [recruiterNotes, setRecruiterNotes] = useState('');

  // Inline document uploader (choose document type FIRST)
  const [docType, setDocType] = useState<AtsCandidateDocType>('Resume');
  const [customDocTypeName, setCustomDocTypeName] = useState('');
  const [attachedFiles, setAttachedFiles] = useState<
    { docType: AtsCandidateDocType; customTypeName?: string; file: File }[]
  >([]);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [blockedReqWarning, setBlockedReqWarning] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setBlockedReqWarning(null);
    setAttachedFiles([]);
    setReqQuery('');
    setCandQuery('');

    if (initialRequirement) {
      if (initialRequirement.status !== 'Open') {
        setBlockedReqWarning(
          `${initialRequirement.jobId} (${initialRequirement.title}) is ${initialRequirement.status}. New submissions are blocked on Closed and On Hold requirements.`
        );
        setSelectedReqId('');
      } else {
        setSelectedReqId(initialRequirement.id);
      }
    } else {
      setSelectedReqId(openRequirements[0]?.id || '');
    }

    if (initialCandidates && initialCandidates.length === 1) {
      setSelectedCandId(initialCandidates[0].id);
    } else if (!initialCandidates || initialCandidates.length === 0) {
      setSelectedCandId('');
    }
  }, [open, initialRequirement, initialCandidates, openRequirements]);

  const selectedCandidate = useMemo(
    () => activeCandidates.find((c) => c.id === selectedCandId) || null,
    [activeCandidates, selectedCandId]
  );

  // Auto-fill form fields whenever a single candidate is chosen
  useEffect(() => {
    if (!open || isBulk || !selectedCandidate) return;
    setNoticePeriod(selectedCandidate.noticePeriodText || '');
    setCurrentLocation(selectedCandidate.currentLocation || '');
    setTotalExp(
      selectedCandidate.totalExperienceText ||
        (selectedCandidate.totalExperienceYears != null
          ? `${selectedCandidate.totalExperienceYears} yrs`
          : '')
    );
    setRelevantExp('');
    setSkillsText((selectedCandidate.keySkills || []).join(', '));
    setRecruiterNotes(selectedCandidate.notes || '');
    setCurrentCtc('');
    setExpectedCtc('');

    if (canViewSalary && selectedCandidate.hasSalaryOnFile) {
      void getDoc(doc(db, paths.candidateSalaryDoc(selectedCandidate.id)))
        .then((snap) => {
          if (snap.exists()) {
            const sal = snap.data() as AtsCandidateSalaryRecord;
            setCurrentCtc(sal.currentSalaryText || '');
            setExpectedCtc(sal.expectedSalaryText || '');
          }
        })
        .catch(() => {});
    }
  }, [open, isBulk, selectedCandidate, canViewSalary, paths]);

  const filteredReqs = useMemo(() => {
    const q = reqQuery.trim().toLowerCase();
    if (!q) return openRequirements;
    return openRequirements.filter(
      (r) =>
        r.jobId.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        r.clientName.toLowerCase().includes(q) ||
        r.clientCode.toLowerCase().includes(q)
    );
  }, [openRequirements, reqQuery]);

  const filteredCands = useMemo(() => {
    const q = candQuery.trim().toLowerCase();
    if (!q) return activeCandidates.slice(0, 150);
    return activeCandidates
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          (c.primaryEmail || '').toLowerCase().includes(q) ||
          (c.primaryPhone || '').toLowerCase().includes(q) ||
          (c.keySkills || []).some((s) => s.toLowerCase().includes(q))
      )
      .slice(0, 150);
  }, [activeCandidates, candQuery]);

  const handleAddFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setErrorMsg(null);
    const additions: { docType: AtsCandidateDocType; customTypeName?: string; file: File }[] = [];
    for (const f of Array.from(files)) {
      if (f.size > MAX_ATS_FILE_BYTES) {
        setErrorMsg(`"${f.name}" is larger than 2 MB. Please upload files up to 2 MB.`);
        continue;
      }
      additions.push({
        docType,
        customTypeName: docType === 'Other' ? customDocTypeName.trim() || 'Other' : undefined,
        file: f,
      });
    }
    setAttachedFiles((prev) => [...prev, ...additions]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const req = requirements.find((r) => r.id === selectedReqId);
    if (!req) {
      setErrorMsg('Please select an Open requirement.');
      return;
    }
    if (req.status !== 'Open') {
      setErrorMsg(
        `Cannot submit candidates because ${req.jobId} is ${req.status}. Only Open requirements accept submissions.`
      );
      return;
    }

    const targets = isBulk
      ? initialCandidates || []
      : selectedCandidate
        ? [selectedCandidate]
        : [];
    if (targets.length === 0) {
      setErrorMsg('Please select a candidate to submit.');
      return;
    }

    setSubmitting(true);
    try {
      if (!isBulk) {
        const res = await submitCandidateToRequirement({
          companyId,
          currentUser,
          claims,
          requirement: req,
          candidate: targets[0],
          settings,
          currentCtcText: currentCtc,
          expectedCtcText: expectedCtc,
          noticePeriodText: noticePeriod,
          currentLocation,
          totalExperienceText: totalExp,
          relevantExperienceText: relevantExp,
          skills: splitMultiValueList(skillsText),
          recruiterNotes,
          attachedFiles,
        });
        if (!res.ok) {
          setErrorMsg(res.error || 'Could not submit candidate.');
          return;
        }
        onSubmitted?.(`Submitted ${targets[0].name} to ${req.jobId} (${req.title}).`);
        onClose();
      } else {
        let okCount = 0;
        let dupCount = 0;
        let failCount = 0;
        for (const cand of targets) {
          const res = await submitCandidateToRequirement({
            companyId,
            currentUser,
            claims,
            requirement: req,
            candidate: cand,
            settings,
          });
          if (res.ok) okCount++;
          else if (res.isDuplicate) dupCount++;
          else failCount++;
        }
        if (okCount === 0 && dupCount > 0) {
          setErrorMsg('This candidate has already been submitted for this requirement');
          return;
        }
        const parts: string[] = [];
        if (okCount > 0) parts.push(`Submitted ${okCount} candidate(s) to ${req.jobId}`);
        if (dupCount > 0) parts.push(`${dupCount} skipped (already submitted for this requirement)`);
        if (failCount > 0) parts.push(`${failCount} could not be submitted`);
        onSubmitted?.(parts.join(' · '));
        onClose();
      }
    } catch {
      setErrorMsg('Could not complete submission right now. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        isBulk
          ? `Submit ${initialCandidates?.length || 0} Candidates to Requirement`
          : 'Submit Candidate'
      }
      maxWidth="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs max-h-[76vh] overflow-y-auto pr-1">
        {blockedReqWarning && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-2.5 text-amber-800 dark:text-amber-200">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{blockedReqWarning}</span>
          </div>
        )}

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-3 py-2.5 text-red-700 dark:text-red-300">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* 1. Requirement Picker (Open Requirements Only) */}
        <div className="space-y-1.5">
          <label className="block font-semibold text-slate-800 dark:text-slate-200">
            Open Requirement *
          </label>
          {openRequirements.length === 0 ? (
            <p className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-slate-500">
              No Open requirements are currently available for submission. Only Open requirements can receive submissions.
            </p>
          ) : (
            <>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="search"
                  value={reqQuery}
                  onChange={(e) => setReqQuery(e.target.value)}
                  placeholder="Filter Open requirements by Job ID, title, or client..."
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 pl-8 pr-3 py-1.5 text-[11px]"
                />
              </div>
              <select
                required
                value={selectedReqId}
                onChange={(e) => setSelectedReqId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              >
                <option value="">Select an Open requirement...</option>
                {filteredReqs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.jobId} — {r.title} ({r.clientCode} - {r.clientName}
                    {r.endClientName ? ` → ${r.endClientName}` : ''})
                  </option>
                ))}
              </select>
            </>
          )}
        </div>

        {/* 2. Candidate Picker (Single) OR Bulk Summary */}
        {isBulk ? (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-1.5">
            <p className="font-semibold text-slate-800 dark:text-slate-200">
              Selected Candidates ({initialCandidates?.length || 0})
            </p>
            <p className="text-[11px] text-slate-500">
              Candidate profile fields (Notice Period, Experience, Location, Skills, Notes) will be auto-filled for each candidate. Any candidate already submitted to the selected requirement will be skipped automatically.
            </p>
            <div className="flex flex-wrap gap-1.5 pt-1 max-h-24 overflow-y-auto">
              {(initialCandidates || []).map((c) => (
                <span
                  key={c.id}
                  className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-0.5 text-[11px] font-medium"
                >
                  {c.name}
                </span>
              ))}
            </div>
          </div>
        ) : (
          <>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="font-semibold text-slate-800 dark:text-slate-200">
                  Candidate *
                </label>
                {canUploadResume && (
                  <button
                    type="button"
                    onClick={() => openUploadModal()}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1D4ED8] dark:text-sky-400 hover:underline"
                  >
                    <Upload className="h-3 w-3" />
                    Upload New Resume
                  </button>
                )}
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="search"
                  value={candQuery}
                  onChange={(e) => setCandQuery(e.target.value)}
                  placeholder="Search candidates by name, email, phone, or skill..."
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 pl-8 pr-3 py-1.5 text-[11px]"
                />
              </div>
              <select
                required
                value={selectedCandId}
                onChange={(e) => setSelectedCandId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              >
                <option value="">Select candidate from database...</option>
                {filteredCands.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.primaryEmail ? ` · ${c.primaryEmail}` : ''}
                    {c.currentLocation ? ` · ${c.currentLocation}` : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* Optional Auto-Filled Details */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block font-medium mb-1">Current CTC</label>
                <input
                  type="text"
                  value={currentCtc}
                  onChange={(e) => setCurrentCtc(e.target.value)}
                  placeholder="e.g., 14 LPA"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Expected CTC</label>
                <input
                  type="text"
                  value={expectedCtc}
                  onChange={(e) => setExpectedCtc(e.target.value)}
                  placeholder="e.g., 18 LPA"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Notice Period</label>
                <input
                  type="text"
                  value={noticePeriod}
                  onChange={(e) => setNoticePeriod(e.target.value)}
                  placeholder="e.g., Immediate, 30 days"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Current Location</label>
                <input
                  type="text"
                  value={currentLocation}
                  onChange={(e) => setCurrentLocation(e.target.value)}
                  placeholder="e.g., Bengaluru"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Total Experience</label>
                <input
                  type="text"
                  value={totalExp}
                  onChange={(e) => setTotalExp(e.target.value)}
                  placeholder="e.g., 6.5 yrs"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Relevant Experience</label>
                <input
                  type="text"
                  value={relevantExp}
                  onChange={(e) => setRelevantExp(e.target.value)}
                  placeholder="e.g., 4 yrs"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5"
                />
              </div>
            </div>

            <div>
              <label className="block font-medium mb-1">Skills (comma-separated)</label>
              <input
                type="text"
                value={skillsText}
                onChange={(e) => setSkillsText(e.target.value)}
                placeholder="React, TypeScript, Node.js"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5"
              />
            </div>

            <div>
              <label className="block font-medium mb-1">Recruiter Notes</label>
              <textarea
                rows={2}
                value={recruiterNotes}
                onChange={(e) => setRecruiterNotes(e.target.value)}
                placeholder="Key highlights, availability, or client fit notes..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5"
              />
            </div>

            {/* Documents Uploader: Choose Document Type FIRST */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3 space-y-2">
              <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                <Paperclip className="h-3.5 w-3.5" />
                <span>Attach Documents (Optional · Choose Document Type First)</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={docType}
                  onChange={(e) => setDocType(e.target.value as AtsCandidateDocType)}
                  aria-label="Document type"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                >
                  {DOC_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
                {docType === 'Other' && (
                  <input
                    type="text"
                    value={customDocTypeName}
                    onChange={(e) => setCustomDocTypeName(e.target.value)}
                    placeholder="Document label"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs w-36"
                  />
                )}
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-medium cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                  <Upload className="h-3.5 w-3.5" />
                  <span>Choose File</span>
                  <input
                    type="file"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      handleAddFiles(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              {attachedFiles.length > 0 && (
                <ul className="divide-y divide-slate-200 dark:divide-slate-800 pt-1">
                  {attachedFiles.map((af, idx) => (
                    <li key={`${af.file.name}-${idx}`} className="flex items-center justify-between py-1 text-[11px]">
                      <span className="inline-flex items-center gap-1.5 truncate">
                        <FileText className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        <span className="font-semibold text-slate-700 dark:text-slate-300">
                          [{af.docType === 'Other' && af.customTypeName ? af.customTypeName : af.docType}]
                        </span>
                        <span className="truncate">{af.file.name}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setAttachedFiles((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-slate-400 hover:text-red-600 ml-2"
                        aria-label="Remove attachment"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
          <span>
            Recruiter: <strong className="text-slate-700 dark:text-slate-300">{currentUser.name}</strong> · Timestamp automatic (IST)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || openRequirements.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {submitting ? 'Submitting...' : isBulk ? `Submit ${initialCandidates?.length}` : 'Submit Candidate'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
};
