import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { ref as storageRef, uploadBytes } from 'firebase/storage';
import {
  Briefcase,
  Building2,
  LayoutDashboard,
  LogOut,
  Moon,
  Send,
  Sun,
  Upload,
  UserCheck,
  Users,
} from 'lucide-react';
import { BRAND } from '../../config/brand';
import {
  callInviteVendorRecruiter,
  callSubmitVendorCandidate,
} from '../../lib/atsPhase2cActions';
import { computeSha256Hex, MAX_ATS_FILE_BYTES, splitMultiValueList } from '../../lib/atsParser';
import { formatDateTimeIst } from '../../lib/atsPhase2bEngine';
import { resumeWorkerPool } from '../../lib/atsResumeExtractor';
import { checkVendorSubmissionLimit } from '../../lib/atsVendorEngine';
import { db, storage } from '../../lib/firebase';
import { formatDateIndia } from '../../lib/indiaFormat';
import {
  atsPaths,
  type AtsVendorRequirementProjection,
  type AtsVendorSubmissionRecord,
} from '../../types/ats';
import type {
  AuthClaims,
  CompanyRecord,
  CompanyUserRecord,
  VendorRecord,
} from '../../types/vakya';

export type VendorPortalTab =
  | 'dashboard'
  | 'requirements'
  | 'submit'
  | 'my_submissions'
  | 'my_team'
  | 'profile';

interface VendorPortalShellProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly?: boolean;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  onLogout?: () => void;
}

export const VendorPortalShell: React.FC<VendorPortalShellProps> = ({
  company,
  claims,
  currentUser,
  onLogout,
  onToggleTheme,
  theme,
}) => {
  const companyId = company.companyId;
  const vendorId = claims.vendorId || '';
  const isVendorAdmin = claims.role === 'vendor_admin';
  const paths = useMemo(() => atsPaths(companyId), [companyId]);

  const [tab, setTab] = useState<VendorPortalTab>('dashboard');
  const [vendorDoc, setVendorDoc] = useState<VendorRecord | null>(null);
  const [requirements, setRequirements] = useState<AtsVendorRequirementProjection[]>([]);
  const [mySubmissions, setMySubmissions] = useState<AtsVendorSubmissionRecord[]>([]);

  // Submit Candidate state
  const [reqId, setReqId] = useState('');
  const [candName, setCandName] = useState('');
  const [candEmail, setCandEmail] = useState('');
  const [candPhone, setCandPhone] = useState('');
  const [currentCtc, setCurrentCtc] = useState('');
  const [expectedCtc, setExpectedCtc] = useState('');
  const [noticePeriod, setNoticePeriod] = useState('');
  const [location, setLocation] = useState('');
  const [totalExp, setTotalExp] = useState('');
  const [relExp, setRelExp] = useState('');
  const [skillsText, setSkillsText] = useState('');
  const [vendorNotes, setVendorNotes] = useState('');
  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // My Team invite (Vendor Admin only)
  const [teamName, setTeamName] = useState('');
  const [teamEmail, setTeamEmail] = useState('');
  const [teamBusy, setTeamBusy] = useState(false);

  useEffect(() => {
    if (!companyId || !vendorId) return;
    const unsubs: (() => void)[] = [];

    unsubs.push(
      onSnapshot(
        doc(db, `companies/${companyId}/vendors/${vendorId}`),
        (snap) => {
          if (snap.exists()) setVendorDoc({ ...(snap.data() as VendorRecord), id: snap.id });
        },
        () => {}
      )
    );

    // Strictly projected shared requirements (Open only, no clientProfileNotes, hidden client name unless revealed)
    unsubs.push(
      onSnapshot(
        query(collection(db, paths.vendorRequirements), limit(300)),
        (snap) => {
          const all = snap.docs
            .map((d) => ({ ...(d.data() as AtsVendorRequirementProjection), id: d.id }))
            .filter(
              (r) =>
                r.status === 'Open' &&
                (r.vendorShareMode === 'all_approved' ||
                  (r.vendorShareMode === 'selected' && (r.sharedVendorIds || []).includes(vendorId)))
            )
            .sort((a, b) => (b.postedAt || '').localeCompare(a.postedAt || ''));
          setRequirements(all);
        },
        () => {}
      )
    );

    // Vendor Admin sees ALL submissions of their vendor company; Vendor Recruiter sees ONLY their own
    const subQuery = isVendorAdmin
      ? query(collection(db, paths.vendorSubmissions), where('vendorId', '==', vendorId), limit(500))
      : query(
          collection(db, paths.vendorSubmissions),
          where('vendorId', '==', vendorId),
          where('submittedByUid', '==', currentUser.uid),
          limit(500)
        );
    unsubs.push(
      onSnapshot(
        subQuery,
        (snap) => {
          const list = snap.docs
            .map((d) => ({ ...(d.data() as AtsVendorSubmissionRecord), id: d.id }))
            .sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || ''));
          setMySubmissions(list);
        },
        () => {}
      )
    );

    return () => unsubs.forEach((u) => u());
  }, [companyId, vendorId, isVendorAdmin, currentUser.uid, paths]);

  const handleVendorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const targetReq = requirements.find((r) => r.id === reqId);
    if (!targetReq) {
      setFeedback('Please choose an open shared requirement.');
      return;
    }
    if (!candName.trim()) {
      setFeedback('Candidate name is required.');
      return;
    }
    if (!resumeFile) {
      setFeedback('Please upload the candidate resume (PDF, DOC, or DOCX, max 2 MB).');
      return;
    }
    if (resumeFile.size > MAX_ATS_FILE_BYTES) {
      setFeedback('Resume file exceeds the 2 MB limit.');
      return;
    }

    const existingForReq = mySubmissions.filter((s) => s.requirementId === targetReq.id).length;
    const limitCheck = checkVendorSubmissionLimit(targetReq.maxSubmissionsPerVendor, existingForReq);
    if (!limitCheck.allowed) {
      setFeedback(limitCheck.message || 'Submission limit reached for this requirement.');
      return;
    }

    setSubmitting(true);
    try {
      const subIdTemp = `vsub_${Date.now()}`;
      const safeName = resumeFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const sPath = paths.storageVendorResume(vendorId, subIdTemp, safeName);
      const buffer = await resumeFile.arrayBuffer();
      const fileSha256 = await computeSha256Hex(buffer);

      // Extract resume text with Phase 2A worker pool (original file kept untouched)
      let extractedText = '';
      let resumeStatus: 'indexed' | 'scanned_no_text' | 'unreadable_doc' = 'indexed';
      try {
        const extracted = await resumeWorkerPool.extract(
          resumeFile.name,
          resumeFile.type || 'application/pdf',
          buffer
        );
        extractedText = extracted.text || '';
        resumeStatus =
          extracted.status === 'scanned_no_text'
            ? 'scanned_no_text'
            : extracted.status === 'unreadable_doc'
              ? 'unreadable_doc'
              : 'indexed';
      } catch {
        resumeStatus = 'unreadable_doc';
      }

      await uploadBytes(storageRef(storage, sPath), resumeFile, {
        contentType: resumeFile.type || 'application/pdf',
        customMetadata: {
          vendorId,
          submittedByUid: currentUser.uid,
          originalName: resumeFile.name,
        },
      });

      const res = await callSubmitVendorCandidate({
        companyId,
        requirementId: targetReq.id,
        candidateName: candName.trim(),
        candidateEmail: candEmail.trim(),
        candidatePhone: candPhone.trim(),
        currentCtcText: currentCtc.trim(),
        expectedCtcText: expectedCtc.trim(),
        noticePeriodText: noticePeriod.trim(),
        currentLocation: location.trim(),
        totalExperienceText: totalExp.trim(),
        relevantExperienceText: relExp.trim(),
        skills: splitMultiValueList(skillsText),
        vendorNotes: vendorNotes.trim(),
        resumeFileName: resumeFile.name,
        resumeMimeType: resumeFile.type || 'application/pdf',
        resumeSizeBytes: resumeFile.size,
        resumeStoragePath: sPath,
        fileSha256,
        resumeText: extractedText,
        resumeStatus,
      });

      setFeedback(res.message);
      if (res.ok) {
        setCandName('');
        setCandEmail('');
        setCandPhone('');
        setCurrentCtc('');
        setExpectedCtc('');
        setNoticePeriod('');
        setLocation('');
        setTotalExp('');
        setRelExp('');
        setSkillsText('');
        setVendorNotes('');
        setResumeFile(null);
        setTab('my_submissions');
      }
    } catch {
      setFeedback('Could not upload resume right now. Please check file format (PDF/DOC/DOCX under 2 MB).');
    } finally {
      setSubmitting(false);
    }
  };

  const handleInviteRecruiter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teamName.trim() || !teamEmail.trim()) return;
    setTeamBusy(true);
    setFeedback(null);
    const res = await callInviteVendorRecruiter({ name: teamName.trim(), email: teamEmail.trim() });
    setFeedback(res.message);
    if (res.ok) {
      setTeamName('');
      setTeamEmail('');
    }
    setTeamBusy(false);
  };

  const tabs: { id: VendorPortalTab; label: string; icon: React.ComponentType<{ className?: string }>; show: boolean }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, show: true },
    { id: 'requirements', label: 'Requirements', icon: Briefcase, show: true },
    { id: 'submit', label: 'Submit Candidate', icon: Send, show: true },
    { id: 'my_submissions', label: 'My Submissions', icon: UserCheck, show: true },
    { id: 'my_team', label: 'My Team', icon: Users, show: isVendorAdmin },
    { id: 'profile', label: 'Profile', icon: Building2, show: true },
  ];

  const shortlistedCount = mySubmissions.filter((s) =>
    ['Shortlisted', 'Interview Scheduled', 'Selected', 'Offered', 'Joined'].includes(s.stageDisplay)
  ).length;
  const joinedCount = mySubmissions.filter((s) => s.stageDisplay === 'Joined').length;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-base font-display font-bold tracking-tight text-[#0F294A] dark:text-white">
              {BRAND.PRODUCT_NAME}
            </span>
            <span className="h-5 w-px bg-slate-300 dark:bg-slate-700" aria-hidden="true" />
            <span className="text-sm font-semibold truncate">{company.name}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label="Toggle theme"
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
            )}
            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </button>
            )}
          </div>
        </div>
      </header>
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-5">
      <div className="border-b border-slate-200 dark:border-slate-800 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-display font-bold">
            Vendor Portal — {vendorDoc?.vendorName || 'Partner Workspace'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Partner workspace exclusively for <strong>{company.name}</strong> ·{' '}
            {isVendorAdmin ? 'Vendor Admin (all vendor submissions)' : 'Vendor Recruiter (own submissions only)'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setTab('submit')}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white"
        >
          <Send className="h-3.5 w-3.5" />
          Submit Candidate
        </button>
      </div>

      {feedback && (
        <div role="status" className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs">
          {feedback}
        </div>
      )}

      {/* Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800">
        {tabs.filter((t) => t.show).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium border-b-2 whitespace-nowrap ${
                active
                  ? 'border-[#0F294A] dark:border-sky-400 text-[#0F294A] dark:text-sky-400 font-semibold'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'dashboard' && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <p className="text-xs text-slate-500">Shared Open Requirements</p>
            <p className="mt-1 text-2xl font-bold tabular-nums">{requirements.length}</p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <p className="text-xs text-slate-500">My Submissions</p>
            <p className="mt-1 text-2xl font-bold tabular-nums">{mySubmissions.length}</p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <p className="text-xs text-slate-500">Shortlisted / Active</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-[#0F294A] dark:text-sky-400">
              {shortlistedCount}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <p className="text-xs text-slate-500">Joined</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
              {joinedCount}
            </p>
          </div>
        </div>
      )}

      {tab === 'requirements' && (
        <section className="space-y-3">
          {requirements.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-xs text-slate-500">
              No open requirements are currently shared with your vendor organization by {company.name}.
            </div>
          ) : (
            requirements.map((r) => (
              <article
                key={r.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2.5 text-xs"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-mono text-slate-500">
                      {r.jobId} · Client: {r.clientDisplay}
                      {r.endClientDisplay ? ` · End Client: ${r.endClientDisplay}` : ''}
                    </p>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{r.title}</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setReqId(r.id);
                      setTab('submit');
                    }}
                    className="rounded-lg bg-[#0F294A] px-3 py-1.5 text-[11px] font-semibold text-white shrink-0"
                  >
                    Submit Candidate
                  </button>
                </div>
                <div className="flex flex-wrap gap-3 text-[11px] text-slate-600 dark:text-slate-400">
                  <span>{r.experienceRangeText}</span>
                  <span>{r.locations.join(', ') || 'Location TBD'}</span>
                  <span>{r.workMode}</span>
                  <span>{r.openings} opening(s)</span>
                  <span>Posted {formatDateIndia(r.postedAt)}</span>
                  {r.budgetDisplay && <span className="font-semibold text-emerald-700 dark:text-emerald-400">Budget: {r.budgetDisplay}</span>}
                  {r.maxSubmissionsPerVendor ? <span>Max {r.maxSubmissionsPerVendor}/vendor</span> : null}
                </div>
                {r.skills.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {r.skills.map((sk) => (
                      <span key={sk} className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px]">
                        {sk}
                      </span>
                    ))}
                  </div>
                )}
                {r.jobDescriptionText && (
                  <p className="text-slate-600 dark:text-slate-300 whitespace-pre-wrap pt-1 border-t border-slate-100 dark:border-slate-800">
                    {r.jobDescriptionText}
                  </p>
                )}
              </article>
            ))
          )}
        </section>
      )}

      {tab === 'submit' && (
        <form
          onSubmit={handleVendorSubmit}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 text-xs"
        >
          <h2 className="text-sm font-display font-bold">Submit Candidate to Shared Requirement</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <select
              required
              value={reqId}
              onChange={(e) => setReqId(e.target.value)}
              aria-label="Select requirement"
              className="md:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            >
              <option value="">Select open shared requirement *</option>
              {requirements.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.jobId} — {r.title} ({r.clientDisplay})
                </option>
              ))}
            </select>
            <input required value={candName} onChange={(e) => setCandName(e.target.value)} placeholder="Candidate full name *" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            <input type="email" value={candEmail} onChange={(e) => setCandEmail(e.target.value)} placeholder="Candidate email" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            <input value={candPhone} onChange={(e) => setCandPhone(e.target.value)} placeholder="Phone number" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Current location" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            <input value={currentCtc} onChange={(e) => setCurrentCtc(e.target.value)} placeholder="Current CTC (e.g. 12 LPA)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            <input value={expectedCtc} onChange={(e) => setExpectedCtc(e.target.value)} placeholder="Expected CTC (e.g. 16 LPA)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            <input value={noticePeriod} onChange={(e) => setNoticePeriod(e.target.value)} placeholder="Notice period (e.g. 30 days)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            <input value={totalExp} onChange={(e) => setTotalExp(e.target.value)} placeholder="Total experience" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            <input value={relExp} onChange={(e) => setRelExp(e.target.value)} placeholder="Relevant experience" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            <input value={skillsText} onChange={(e) => setSkillsText(e.target.value)} placeholder="Key skills (comma separated)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
          </div>
          <textarea
            rows={2}
            value={vendorNotes}
            onChange={(e) => setVendorNotes(e.target.value)}
            placeholder="Vendor summary notes..."
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-3"
          />
          <label className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-4 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40">
            <Upload className="h-4 w-4 text-slate-500" />
            <span>
              {resumeFile
                ? `${resumeFile.name} (${(resumeFile.size / 1024).toFixed(0)} KB)`
                : 'Upload Original Resume (PDF, DOC, DOCX — max 2 MB) *'}
            </span>
            <input
              type="file"
              accept=".pdf,.doc,.docx"
              className="sr-only"
              onChange={(e) => setResumeFile(e.target.files?.[0] || null)}
            />
          </label>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-[#0F294A] dark:bg-sky-600 px-5 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
          >
            {submitting ? 'Uploading & Submitting...' : 'Submit Candidate'}
          </button>
        </form>
      )}

      {tab === 'my_submissions' && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          {mySubmissions.length === 0 ? (
            <p className="p-10 text-center text-xs text-slate-500">No submissions yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Candidate</th>
                    <th className="px-3 py-3">Requirement</th>
                    <th className="px-3 py-3">Stage</th>
                    <th className="px-3 py-3">Shared Feedback</th>
                    <th className="px-5 py-3">Submitted (IST)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {mySubmissions.map((s) => (
                    <tr key={s.id}>
                      <td className="px-5 py-3">
                        <p className="font-semibold">{s.candidateName}</p>
                        <p className="text-[11px] text-slate-500">{s.submittedByName}</p>
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-medium">{s.requirementTitle}</p>
                        <p className="text-[11px] text-slate-500">{s.requirementJobId} · {s.clientDisplay}</p>
                      </td>
                      <td className="px-3 py-3 font-medium">{s.stageDisplay}</td>
                      <td className="px-3 py-3 text-slate-600 dark:text-slate-400">
                        {s.sharedFeedback || '—'}
                      </td>
                      <td className="px-5 py-3 text-[11px] text-slate-500 whitespace-nowrap tabular-nums">
                        {formatDateTimeIst(s.submittedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === 'my_team' && isVendorAdmin && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 text-xs">
          <div>
            <h2 className="text-sm font-display font-bold">My Vendor Recruiting Team</h2>
            <p className="text-slate-500">
              Seats used: {vendorDoc?.activeUserCount || 1} of {vendorDoc?.userLimit || 5}. Vendor recruiters see only their own submissions.
            </p>
          </div>
          <form onSubmit={handleInviteRecruiter} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input required value={teamName} onChange={(e) => setTeamName(e.target.value)} placeholder="Recruiter name" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            <input required type="email" value={teamEmail} onChange={(e) => setTeamEmail(e.target.value)} placeholder="recruiter@vendor.in" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            <button type="submit" disabled={teamBusy} className="rounded-lg bg-[#0F294A] px-4 py-2 font-semibold text-white disabled:opacity-50">
              Invite Recruiter
            </button>
          </form>
        </section>
      )}

      {tab === 'profile' && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-2 text-xs">
          <h2 className="text-sm font-display font-bold">Vendor Organization Profile</h2>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            <div><dt className="text-slate-500">Organization</dt><dd className="font-semibold">{vendorDoc?.vendorName || '—'}</dd></div>
            <div><dt className="text-slate-500">Primary Contact</dt><dd className="font-semibold">{vendorDoc?.contactName || currentUser.name}</dd></div>
            <div><dt className="text-slate-500">Email</dt><dd className="font-semibold">{vendorDoc?.contactEmail || currentUser.email}</dd></div>
            <div><dt className="text-slate-500">Status</dt><dd className="capitalize font-semibold">{vendorDoc?.status?.replace('_', ' ') || 'Active'}</dd></div>
            <div><dt className="text-slate-500">GSTIN</dt><dd className="font-mono">{vendorDoc?.gstNumber || 'Not provided'}</dd></div>
            <div><dt className="text-slate-500">PAN</dt><dd className="font-mono">{vendorDoc?.panNumber || 'Not provided'}</dd></div>
          </dl>
        </section>
      )}
      </main>
      <footer className="border-t border-slate-200 dark:border-slate-800 py-3 text-center text-[11px] text-slate-500">
        {BRAND.PRODUCT_NAME} · {BRAND.COPYRIGHT}
      </footer>
    </div>
  );
};
