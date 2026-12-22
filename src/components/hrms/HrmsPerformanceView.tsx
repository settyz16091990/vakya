import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  CheckCircle2,
  ClipboardCheck,
  EyeOff,
  Lock,
  MessageSquare,
  Plus,
  Send,
  Target,
  Trash2,
  TrendingUp,
  UserCheck,
} from 'lucide-react';
import { db } from '../../lib/firebase';
import {
  canEmployeeSeeManagerRating,
  computeGoalProgressFromKeyResults,
  getCycleTypeLabel,
} from '../../lib/hrmsPhase3cEngine';
import { formatDateIndia } from '../../lib/indiaFormat';
import { hasPermission } from '../../lib/permissions';
import { writeAtsAuditLog } from '../../lib/atsAudit';
import {
  hrmsPaths,
  type HrmsCompetencyItem,
  type HrmsEmployeeRecord,
  type HrmsFeedbackRequestRecord,
  type HrmsGoalLevel,
  type HrmsGoalRecord,
  type HrmsGoalStatus,
  type HrmsOneOnOneNoteRecord,
  type HrmsPerformanceTemplateRecord,
  type HrmsPipRecord,
  type HrmsReviewCycleRecord,
  type HrmsReviewCycleType,
  type HrmsReviewManagerRatingRecord,
  type HrmsReviewRecord,
} from '../../types/hrms';
import type {
  AuthClaims,
  CompanyRecord,
  CompanyUserRecord,
  DepartmentRecord,
} from '../../types/vakya';

interface HrmsPerformanceViewProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  employees: HrmsEmployeeRecord[];
  departments: DepartmentRecord[];
  goals: HrmsGoalRecord[];
  templates: HrmsPerformanceTemplateRecord[];
  cycles: HrmsReviewCycleRecord[];
  reviews: HrmsReviewRecord[];
  oneOnOnes: HrmsOneOnOneNoteRecord[];
  feedbackRequests: HrmsFeedbackRequestRecord[];
  pips: HrmsPipRecord[];
}

type PerfSubTab = 'goals' | 'cycles' | 'calibration' | 'templates' | 'collab' | 'pips';

const uidGen = (prefix: string) => `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

export const HrmsPerformanceView: React.FC<HrmsPerformanceViewProps> = ({
  company,
  claims,
  currentUser,
  readOnly,
  employees,
  departments,
  goals,
  templates,
  cycles,
  reviews,
  oneOnOnes,
  feedbackRequests,
  pips,
}) => {
  const companyId = company.companyId;
  const paths = useMemo(() => hrmsPaths(companyId), [companyId]);
  const isAdmin = claims.role === 'company_admin';
  const isHr = isAdmin || hasPermission(claims, 'hrms.performance.manage') || hasPermission(claims, 'hrms.employees.create');

  const myEmp = useMemo(
    () => employees.find((e) => e.linkedUid === currentUser.uid) || null,
    [employees, currentUser.uid]
  );

  const [subTab, setSubTab] = useState<PerfSubTab>('goals');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Manager ratings loaded safely per permitted review (hidden from employee until published)
  const [managerRatingsMap, setManagerRatingsMap] = useState<Record<string, HrmsReviewManagerRatingRecord>>({});

  useEffect(() => {
    let cancelled = false;
    const loadRatings = async () => {
      const next: Record<string, HrmsReviewManagerRatingRecord> = {};
      for (const r of reviews.slice(0, 60)) {
        const canFetch = canEmployeeSeeManagerRating({
          isHrOrAdmin: isHr,
          isReportingManager: r.reportingManagerUid === currentUser.uid,
          isSubjectEmployee: r.linkedUid === currentUser.uid || r.ownerId === currentUser.uid,
          isCyclePublished: Boolean(r.isCyclePublished),
        });
        if (!canFetch) continue;
        try {
          const snap = await getDoc(doc(db, paths.reviewManagerRatingDoc(r.id)));
          if (snap.exists()) {
            next[r.id] = snap.data() as HrmsReviewManagerRatingRecord;
          }
        } catch {
          // Denied by Firestore rule when unpublished for employee
        }
      }
      if (!cancelled) setManagerRatingsMap(next);
    };
    loadRatings();
    return () => {
      cancelled = true;
    };
  }, [reviews, isHr, currentUser.uid, paths]);

  // --- Goal form state ---
  const [showGoalForm, setShowGoalForm] = useState(false);
  const [goalLevel, setGoalLevel] = useState<HrmsGoalLevel>('individual');
  const [goalTitle, setGoalTitle] = useState('');
  const [goalDesc, setGoalDesc] = useState('');
  const [goalQuarter, setGoalQuarter] = useState(`Q${Math.floor(new Date().getMonth() / 3) + 1} ${new Date().getFullYear()}`);
  const [goalParentId, setGoalParentId] = useState('');
  const [goalDeptId, setGoalDeptId] = useState('');
  const [goalKrTitle, setGoalKrTitle] = useState('');
  const [goalKrTarget, setGoalKrTarget] = useState('100');
  const [goalKrUnit, setGoalKrUnit] = useState('%');

  // --- Review cycle form state ---
  const [showCycleForm, setShowCycleForm] = useState(false);
  const [cycleName, setCycleName] = useState('');
  const [cycleType, setCycleType] = useState<HrmsReviewCycleType>('quarterly');
  const [cycleTemplateId, setCycleTemplateId] = useState('');
  const [cycleStart, setCycleStart] = useState(new Date().toISOString().slice(0, 10));
  const [cycleEnd, setCycleEnd] = useState(new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10));
  const [cycleInclude360, setCycleInclude360] = useState(false);

  // --- Selected review drawer/modal ---
  const [activeReview, setActiveReview] = useState<HrmsReviewRecord | null>(null);
  const [selfRating, setSelfRating] = useState('3');
  const [selfComments, setSelfComments] = useState('');
  const [devPlan, setDevPlan] = useState('');
  const [mgrRating, setMgrRating] = useState('3');
  const [mgrComments, setMgrComments] = useState('');
  const [mgrRec, setMgrRec] = useState<HrmsReviewManagerRatingRecord['recommendation']>('retain');
  const [peerFrom, setPeerFrom] = useState('');
  const [peerRel, setPeerRel] = useState('Peer');
  const [peerComments, setPeerComments] = useState('');

  // --- Template form ---
  const [showTplForm, setShowTplForm] = useState(false);
  const [tplName, setTplName] = useState('');
  const [tplCycleType, setTplCycleType] = useState<HrmsReviewCycleType>('annual');
  const [tplComps, setTplComps] = useState<HrmsCompetencyItem[]>([
    { id: 'c1', name: 'Execution & Quality', description: 'Delivers high-quality outcomes.', weightPct: 50 },
    { id: 'c2', name: 'Collaboration', description: 'Supports team goals effectively.', weightPct: 50 },
  ]);

  // --- 1:1 and Feedback state ---
  const [oooEmpId, setOooEmpId] = useState('');
  const [oooAgenda, setOooAgenda] = useState('');
  const [oooNotes, setOooNotes] = useState('');
  const [oooActions, setOooActions] = useState('');
  const [fbReviewerId, setFbReviewerId] = useState('');
  const [fbPrompt, setFbPrompt] = useState('');
  const [fbReplyMap, setFbReplyMap] = useState<Record<string, string>>({});

  // --- PIP form state ---
  const [pipEmpId, setPipEmpId] = useState('');
  const [pipReason, setPipReason] = useState('');
  const [pipEndDate, setPipEndDate] = useState(new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10));
  const [pipMilestone, setPipMilestone] = useState('');

  const flash = (msg: string, isErr = false) => {
    if (isErr) {
      setError(msg);
      setNotice('');
    } else {
      setNotice(msg);
      setError('');
    }
    setTimeout(() => {
      setNotice('');
      setError('');
    }, 4500);
  };

  const handleCreateGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !goalTitle.trim()) return;
    if (goalLevel === 'company' && !isHr) {
      flash('Only HR or Admin can create company-level goals.', true);
      return;
    }
    const id = uidGen('goal');
    const now = new Date().toISOString();
    const dept = departments.find((d) => d.id === goalDeptId);
    const krs = goalKrTitle.trim()
      ? [{ id: 'kr_1', title: goalKrTitle.trim(), target: Math.max(1, Number(goalKrTarget) || 100), current: 0, unit: goalKrUnit || '%' }]
      : [];
    const payload: HrmsGoalRecord = {
      id,
      companyId,
      level: goalLevel,
      title: goalTitle.trim(),
      description: goalDesc.trim() || undefined,
      keyResults: krs,
      progressPct: computeGoalProgressFromKeyResults(krs),
      parentGoalId: goalParentId || undefined,
      departmentId: goalLevel === 'department' ? goalDeptId || myEmp?.departmentId : myEmp?.departmentId,
      departmentName: dept?.name || myEmp?.departmentName,
      employeeId: goalLevel === 'individual' ? myEmp?.id : undefined,
      employeeName: goalLevel === 'individual' ? myEmp?.fullName || currentUser.name : undefined,
      linkedUid: goalLevel === 'individual' ? currentUser.uid : undefined,
      reportingManagerUid: myEmp?.reportingManagerUid,
      ownerId: currentUser.uid,
      quarterLabel: goalQuarter.trim() || 'Current',
      status: 'on_track',
      createdAt: now,
      updatedAt: now,
    };
    try {
      await setDoc(doc(db, paths.goalDoc(id)), payload);
      setGoalTitle('');
      setGoalDesc('');
      setGoalKrTitle('');
      setShowGoalForm(false);
      flash('Goal created.');
    } catch {
      flash('Could not save goal. Please check your permissions.', true);
    }
  };

  const handleUpdateKr = async (goal: HrmsGoalRecord, krId: string, newCurrent: number) => {
    if (readOnly) return;
    const nextKrs = goal.keyResults.map((kr) => (kr.id === krId ? { ...kr, current: Math.max(0, newCurrent) } : kr));
    const pct = computeGoalProgressFromKeyResults(nextKrs);
    const status: HrmsGoalStatus = pct >= 100 ? 'completed' : pct >= 60 ? 'on_track' : pct >= 30 ? 'at_risk' : 'behind';
    try {
      await updateDoc(doc(db, paths.goalDoc(goal.id)), {
        keyResults: nextKrs,
        progressPct: pct,
        status,
        updatedAt: new Date().toISOString(),
      });
      flash('Progress updated.');
    } catch {
      flash('Could not update goal progress.', true);
    }
  };

  const handleCreateCycle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !isHr || !cycleName.trim()) return;
    const tpl = templates.find((t) => t.id === cycleTemplateId) || templates[0];
    if (!tpl) {
      flash('Create a performance template first.', true);
      return;
    }
    const id = uidGen('cyc');
    const now = new Date().toISOString();
    const record: HrmsReviewCycleRecord = {
      id,
      companyId,
      name: cycleName.trim(),
      cycleType,
      templateId: tpl.id,
      templateName: tpl.name,
      periodStart: cycleStart,
      periodEnd: cycleEnd,
      selfReviewDueDate: cycleEnd,
      managerReviewDueDate: cycleEnd,
      include360: cycleInclude360,
      status: 'open',
      createdAt: now,
      updatedAt: now,
    };
    try {
      await setDoc(doc(db, paths.reviewCycleDoc(id)), record);
      setCycleName('');
      setShowCycleForm(false);
      flash('Review cycle created.');
    } catch {
      flash('Could not create review cycle.', true);
    }
  };

  const handleLaunchReviews = async (cycle: HrmsReviewCycleRecord) => {
    if (readOnly || !isHr) return;
    const targetEmps = cycle.cycleType === 'probation_confirmation'
      ? employees.filter((e) => e.status === 'Probation')
      : employees.filter((e) => e.status !== 'Exited');
    if (!targetEmps.length) {
      flash('No matching active employees found for this cycle.', true);
      return;
    }
    const existingKeys = new Set(reviews.filter((r) => r.cycleId === cycle.id).map((r) => r.employeeId));
    const batch = writeBatch(db);
    const now = new Date().toISOString();
    let added = 0;
    for (const emp of targetEmps) {
      if (existingKeys.has(emp.id)) continue;
      const revId = `rev_${cycle.id}_${emp.id}`.slice(0, 120);
      const rev: HrmsReviewRecord = {
        id: revId,
        companyId,
        cycleId: cycle.id,
        cycleName: cycle.name,
        cycleType: cycle.cycleType,
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        employeeName: emp.fullName,
        departmentId: emp.departmentId,
        departmentName: emp.departmentName,
        linkedUid: emp.linkedUid,
        reportingManagerUid: emp.reportingManagerUid,
        reportingManagerName: emp.reportingManagerName,
        ownerId: emp.linkedUid || emp.ownerId,
        peerFeedback: [],
        isCyclePublished: false,
        status: 'pending_self',
        createdAt: now,
        updatedAt: now,
      };
      const mr: HrmsReviewManagerRatingRecord = {
        id: 'current',
        companyId,
        reviewId: revId,
        employeeId: emp.id,
        linkedUid: emp.linkedUid,
        reportingManagerUid: emp.reportingManagerUid,
        ownerId: emp.linkedUid || emp.ownerId,
        isPublished: false,
        updatedAt: now,
      };
      batch.set(doc(db, paths.reviewDoc(revId)), rev);
      batch.set(doc(db, paths.reviewManagerRatingDoc(revId)), mr);
      added++;
    }
    if (added === 0) {
      flash('All eligible employees already have reviews in this cycle.');
      return;
    }
    try {
      await batch.commit();
      flash(`Launched ${added} review form${added === 1 ? '' : 's'}.`);
    } catch {
      flash('Failed to launch reviews.', true);
    }
  };

  const handlePublishCycle = async (cycle: HrmsReviewCycleRecord) => {
    if (readOnly || !isHr) return;
    const cycleReviews = reviews.filter((r) => r.cycleId === cycle.id);
    const now = new Date().toISOString();
    const batch = writeBatch(db);
    batch.update(doc(db, paths.reviewCycleDoc(cycle.id)), { status: 'published', publishedAt: now, updatedAt: now });
    for (const r of cycleReviews) {
      batch.update(doc(db, paths.reviewDoc(r.id)), { isCyclePublished: true, status: 'published', updatedAt: now });
      batch.set(
        doc(db, paths.reviewManagerRatingDoc(r.id)),
        { isPublished: true, updatedAt: now },
        { merge: true }
      );
    }
    try {
      await batch.commit();
      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: 'hrms.review_cycle.published',
        resourceType: 'review_cycle',
        resourceId: cycle.id,
        summary: `Published review cycle "${cycle.name}" (${cycleReviews.length} reviews).`,
      });
      flash('Cycle published. Manager ratings are now visible to employees.');
    } catch {
      flash('Could not publish review cycle.', true);
    }
  };

  const openReviewModal = (r: HrmsReviewRecord) => {
    setActiveReview(r);
    setSelfRating(String(r.selfRating ?? 3));
    setSelfComments(r.selfComments || '');
    setDevPlan(r.developmentPlan || '');
    const mr = managerRatingsMap[r.id];
    setMgrRating(String(mr?.managerRating ?? 3));
    setMgrComments(mr?.managerComments || '');
    setMgrRec(mr?.recommendation || 'retain');
    setPeerFrom('');
    setPeerComments('');
  };

  const handleSaveSelfReview = async () => {
    if (!activeReview || readOnly) return;
    const now = new Date().toISOString();
    try {
      await updateDoc(doc(db, paths.reviewDoc(activeReview.id)), {
        selfRating: Number(selfRating),
        selfComments: selfComments.trim(),
        developmentPlan: devPlan.trim(),
        selfSubmittedAt: now,
        status: activeReview.status === 'pending_self' ? 'pending_manager' : activeReview.status,
        updatedAt: now,
      });
      flash('Self-review submitted.');
      setActiveReview(null);
    } catch {
      flash('Could not submit self-review.', true);
    }
  };

  const handleSaveManagerRating = async () => {
    if (!activeReview || readOnly) return;
    const now = new Date().toISOString();
    try {
      await setDoc(
        doc(db, paths.reviewManagerRatingDoc(activeReview.id)),
        {
          id: 'current',
          companyId,
          reviewId: activeReview.id,
          employeeId: activeReview.employeeId,
          linkedUid: activeReview.linkedUid,
          reportingManagerUid: activeReview.reportingManagerUid,
          ownerId: activeReview.ownerId,
          managerRating: Number(mgrRating),
          managerComments: mgrComments.trim(),
          recommendation: mgrRec,
          isPublished: activeReview.isCyclePublished,
          submittedAt: now,
          updatedAt: now,
        },
        { merge: true }
      );
      await updateDoc(doc(db, paths.reviewDoc(activeReview.id)), {
        status: activeReview.isCyclePublished ? 'published' : 'submitted',
        updatedAt: now,
      });
      flash('Manager rating saved privately. Hidden from employee until HR publishes the cycle.');
      setActiveReview(null);
    } catch {
      flash('Could not save manager rating.', true);
    }
  };

  const handleAddPeerFeedback = async () => {
    if (!activeReview || readOnly || !peerComments.trim()) return;
    const nextPeer = [
      ...(activeReview.peerFeedback || []),
      {
        fromName: peerFrom.trim() || currentUser.name,
        relationship: peerRel,
        comments: peerComments.trim(),
        submittedAt: new Date().toISOString(),
      },
    ];
    try {
      await updateDoc(doc(db, paths.reviewDoc(activeReview.id)), {
        peerFeedback: nextPeer,
        updatedAt: new Date().toISOString(),
      });
      setPeerComments('');
      flash('360 feedback added.');
      setActiveReview({ ...activeReview, peerFeedback: nextPeer });
    } catch {
      flash('Could not add feedback.', true);
    }
  };

  const handleSaveCalibration = async (r: HrmsReviewRecord, score: number, note: string) => {
    if (!isHr || readOnly) return;
    const now = new Date().toISOString();
    try {
      await setDoc(
        doc(db, paths.reviewManagerRatingDoc(r.id)),
        {
          id: 'current',
          companyId,
          reviewId: r.id,
          employeeId: r.employeeId,
          linkedUid: r.linkedUid,
          reportingManagerUid: r.reportingManagerUid,
          ownerId: r.ownerId,
          calibratedRating: score,
          calibrationNote: note,
          isPublished: r.isCyclePublished,
          updatedAt: now,
        },
        { merge: true }
      );
      await updateDoc(doc(db, paths.reviewDoc(r.id)), { status: r.isCyclePublished ? 'published' : 'calibrated', updatedAt: now });
      flash(`Calibrated rating saved for ${r.employeeName}.`);
    } catch {
      flash('Could not save calibration.', true);
    }
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isHr || readOnly || !tplName.trim()) return;
    const id = uidGen('ptpl');
    const now = new Date().toISOString();
    const record: HrmsPerformanceTemplateRecord = {
      id,
      companyId,
      name: tplName.trim(),
      cycleType: tplCycleType,
      ratingScaleMax: 5,
      ratingLabels: { '1': 'Needs Improvement', '2': 'Below Expectations', '3': 'Meets Expectations', '4': 'Exceeds Expectations', '5': 'Outstanding' },
      competencies: tplComps.filter((c) => c.name.trim()),
      isDefault: false,
      createdAt: now,
      updatedAt: now,
    };
    try {
      await setDoc(doc(db, paths.performanceTemplateDoc(id)), record);
      setTplName('');
      setShowTplForm(false);
      flash('Template saved.');
    } catch {
      flash('Could not save template.', true);
    }
  };

  const handleAddOneOnOne = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !oooEmpId || !oooAgenda.trim()) return;
    const emp = employees.find((x) => x.id === oooEmpId);
    if (!emp) return;
    const id = uidGen('ooo');
    const now = new Date().toISOString();
    try {
      await setDoc(doc(db, paths.oneOnOneDoc(id)), {
        id,
        companyId,
        employeeId: emp.id,
        employeeName: emp.fullName,
        linkedUid: emp.linkedUid,
        reportingManagerUid: emp.reportingManagerUid,
        ownerId: emp.linkedUid || currentUser.uid,
        meetingDate: now.slice(0, 10),
        agenda: oooAgenda.trim(),
        notes: oooNotes.trim(),
        actionItems: oooActions.trim(),
        createdByUid: currentUser.uid,
        createdByName: currentUser.name,
        createdAt: now,
      } satisfies HrmsOneOnOneNoteRecord);
      setOooAgenda('');
      setOooNotes('');
      setOooActions('');
      flash('1:1 meeting note saved.');
    } catch {
      flash('Could not save 1:1 note.', true);
    }
  };

  const handleRequestFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !fbReviewerId || !fbPrompt.trim()) return;
    const revEmp = employees.find((x) => x.id === fbReviewerId);
    if (!revEmp) return;
    const id = uidGen('fb');
    const now = new Date().toISOString();
    try {
      await setDoc(doc(db, paths.feedbackRequestDoc(id)), {
        id,
        companyId,
        subjectEmployeeId: myEmp?.id || 'self',
        subjectEmployeeName: myEmp?.fullName || currentUser.name,
        subjectUid: currentUser.uid,
        requesterUid: currentUser.uid,
        requesterName: currentUser.name,
        reviewerUid: revEmp.linkedUid || revEmp.ownerId,
        reviewerName: revEmp.fullName,
        reportingManagerUid: myEmp?.reportingManagerUid,
        ownerId: currentUser.uid,
        prompt: fbPrompt.trim(),
        status: 'requested',
        createdAt: now,
        updatedAt: now,
      } satisfies HrmsFeedbackRequestRecord);
      setFbPrompt('');
      flash('Feedback request sent.');
    } catch {
      flash('Could not send feedback request.', true);
    }
  };

  const handleReplyFeedback = async (fb: HrmsFeedbackRequestRecord) => {
    const reply = (fbReplyMap[fb.id] || '').trim();
    if (!reply || readOnly) return;
    try {
      await updateDoc(doc(db, paths.feedbackRequestDoc(fb.id)), {
        response: reply,
        status: 'completed',
        updatedAt: new Date().toISOString(),
      });
      flash('Feedback submitted.');
    } catch {
      flash('Could not submit feedback.', true);
    }
  };

  const handleCreatePip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !pipEmpId || !pipReason.trim()) return;
    const emp = employees.find((x) => x.id === pipEmpId);
    if (!emp) return;
    const id = uidGen('pip');
    const now = new Date().toISOString();
    const record: HrmsPipRecord = {
      id,
      companyId,
      employeeId: emp.id,
      employeeName: emp.fullName,
      departmentId: emp.departmentId,
      linkedUid: emp.linkedUid,
      reportingManagerUid: emp.reportingManagerUid,
      ownerId: emp.linkedUid || emp.ownerId,
      reason: pipReason.trim(),
      milestones: pipMilestone.trim()
        ? [{ id: 'm1', title: pipMilestone.trim(), dueDate: pipEndDate, status: 'pending' }]
        : [],
      startDate: now.slice(0, 10),
      endDate: pipEndDate,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    try {
      await setDoc(doc(db, paths.pipDoc(id)), record);
      setPipReason('');
      setPipMilestone('');
      flash('PIP created.');
    } catch {
      flash('Could not create PIP.', true);
    }
  };

  const subTabs: { id: PerfSubTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'goals', label: 'Goals & OKRs', icon: Target },
    { id: 'cycles', label: 'Review Cycles', icon: ClipboardCheck },
    ...(isHr ? [{ id: 'calibration' as PerfSubTab, label: 'Calibration', icon: TrendingUp }] : []),
    ...(isHr ? [{ id: 'templates' as PerfSubTab, label: 'Templates', icon: CheckCircle2 }] : []),
    { id: 'collab', label: '1:1s & Feedback', icon: MessageSquare },
    { id: 'pips', label: 'PIPs', icon: UserCheck },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Performance Management</h2>
          <p className="text-xs text-slate-500">
            Goals, review cycles, probation confirmation, 1:1s, continuous feedback, and PIP tracking.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {subTabs.map((st) => {
            const Icon = st.icon;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => setSubTab(st.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  subTab === st.id
                    ? 'bg-[#0F294A] text-white dark:bg-sky-600'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {st.label}
              </button>
            );
          })}
        </div>
      </div>

      {notice && <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">{notice}</div>}
      {error && <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">{error}</div>}

      {/* GOALS & OKRS */}
      {subTab === 'goals' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-500">{goals.length} aligned goal{goals.length === 1 ? '' : 's'}</span>
            {!readOnly && (
              <button
                type="button"
                onClick={() => setShowGoalForm((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#173a66]"
              >
                <Plus className="h-3.5 w-3.5" /> New Goal / OKR
              </button>
            )}
          </div>

          {showGoalForm && (
            <form onSubmit={handleCreateGoal} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Level</label>
                <select value={goalLevel} onChange={(e) => setGoalLevel(e.target.value as HrmsGoalLevel)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs">
                  <option value="individual">Individual</option>
                  {isHr && <option value="department">Department</option>}
                  {isHr && <option value="company">Company</option>}
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Goal Objective</label>
                <input required value={goalTitle} onChange={(e) => setGoalTitle(e.target.value)} placeholder="e.g., Reduce hiring turnaround time" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs" />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Quarter / Period</label>
                <input value={goalQuarter} onChange={(e) => setGoalQuarter(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs" />
              </div>
              {goalLevel === 'department' && (
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Department</label>
                  <select value={goalDeptId} onChange={(e) => setGoalDeptId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs">
                    <option value="">Select department</option>
                    {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Align to Parent Goal</label>
                <select value={goalParentId} onChange={(e) => setGoalParentId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs">
                  <option value="">None (top-level)</option>
                  {goals.map((g) => <option key={g.id} value={g.id}>[{g.level}] {g.title}</option>)}
                </select>
              </div>
              <div className="md:col-span-3 grid grid-cols-1 md:grid-cols-3 gap-3 border-t border-slate-100 dark:border-slate-800 pt-3">
                <input value={goalKrTitle} onChange={(e) => setGoalKrTitle(e.target.value)} placeholder="Key Result (optional), e.g., Close 15 roles" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs md:col-span-1" />
                <input type="number" value={goalKrTarget} onChange={(e) => setGoalKrTarget(e.target.value)} placeholder="Target" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs" />
                <input value={goalKrUnit} onChange={(e) => setGoalKrUnit(e.target.value)} placeholder="Unit (%, ₹, deals)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs" />
              </div>
              <div className="md:col-span-3 flex justify-end gap-2">
                <button type="button" onClick={() => setShowGoalForm(false)} className="px-3 py-1.5 rounded-lg text-xs border border-slate-300">Cancel</button>
                <button type="submit" className="px-3 py-1.5 rounded-lg text-xs bg-[#0F294A] text-white">Save Goal</button>
              </div>
            </form>
          )}

          {goals.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500">
              No goals yet. Create your first company, department, or individual OKR.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {goals.map((g) => {
                const parent = g.parentGoalId ? goals.find((p) => p.id === g.parentGoalId) : null;
                return (
                  <div key={g.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-slate-500">
                          <span>{g.level}</span>
                          <span>•</span>
                          <span>{g.quarterLabel}</span>
                          {g.departmentName && <><span>•</span><span>{g.departmentName}</span></>}
                        </div>
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5">{g.title}</h3>
                        {parent && <p className="text-[11px] text-slate-500">Aligned to: {parent.title}</p>}
                      </div>
                      <span className="text-xs font-bold text-[#0F294A] dark:text-sky-400">{g.progressPct}%</span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div className="h-full bg-[#0F294A] dark:bg-sky-500 transition-all" style={{ width: `${Math.min(100, g.progressPct)}%` }} />
                    </div>
                    {g.keyResults.map((kr) => (
                      <div key={kr.id} className="flex items-center justify-between gap-2 text-xs pt-1 border-t border-slate-100 dark:border-slate-800">
                        <span className="text-slate-600 dark:text-slate-300 truncate">{kr.title}</span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <input
                            type="number"
                            defaultValue={kr.current}
                            disabled={readOnly}
                            onBlur={(e) => {
                              const v = Number(e.target.value);
                              if (v !== kr.current) handleUpdateKr(g, kr.id, v);
                            }}
                            className="w-16 rounded border border-slate-300 dark:border-slate-700 bg-transparent px-1.5 py-0.5 text-right text-xs"
                          />
                          <span className="text-slate-400">/ {kr.target} {kr.unit}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* REVIEW CYCLES */}
      {subTab === 'cycles' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-500">{cycles.length} review cycle{cycles.length === 1 ? '' : 's'}</span>
            {isHr && !readOnly && (
              <button type="button" onClick={() => setShowCycleForm((v) => !v)} className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-3 py-1.5 text-xs font-medium text-white">
                <Plus className="h-3.5 w-3.5" /> New Review Cycle
              </button>
            )}
          </div>

          {showCycleForm && (
            <form onSubmit={handleCreateCycle} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 md:grid-cols-3 gap-3">
              <input required value={cycleName} onChange={(e) => setCycleName(e.target.value)} placeholder="e.g., H2 2026 Performance Review" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs md:col-span-2" />
              <select value={cycleType} onChange={(e) => setCycleType(e.target.value as HrmsReviewCycleType)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs">
                <option value="annual">Annual</option>
                <option value="half_yearly">Half-Yearly</option>
                <option value="quarterly">Quarterly</option>
                <option value="probation_confirmation">Probation &amp; Confirmation</option>
              </select>
              <select value={cycleTemplateId} onChange={(e) => setCycleTemplateId(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs">
                <option value="">Default template</option>
                {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              <input type="date" value={cycleStart} onChange={(e) => setCycleStart(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs" />
              <input type="date" value={cycleEnd} onChange={(e) => setCycleEnd(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs" />
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 md:col-span-2">
                <input type="checkbox" checked={cycleInclude360} onChange={(e) => setCycleInclude360(e.target.checked)} />
                Include optional 360 peer feedback
              </label>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowCycleForm(false)} className="px-3 py-1.5 rounded-lg text-xs border border-slate-300">Cancel</button>
                <button type="submit" className="px-3 py-1.5 rounded-lg text-xs bg-[#0F294A] text-white">Create Cycle</button>
              </div>
            </form>
          )}

          {cycles.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500">
              No review cycles created yet. Launch an annual, quarterly, or probation confirmation cycle.
            </div>
          ) : (
            <div className="space-y-3">
              {cycles.map((c) => {
                const cycReviews = reviews.filter((r) => r.cycleId === c.id);
                return (
                  <div key={c.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{c.name}</h3>
                        <p className="text-[11px] text-slate-500">
                          {getCycleTypeLabel(c.cycleType)} • {formatDateIndia(c.periodStart)} to {formatDateIndia(c.periodEnd)} • Status: <strong className="capitalize">{c.status}</strong>
                        </p>
                      </div>
                      {isHr && !readOnly && (
                        <div className="flex gap-2">
                          {c.status !== 'published' && (
                            <>
                              <button type="button" onClick={() => handleLaunchReviews(c)} className="px-2.5 py-1.5 rounded-lg text-xs border border-slate-300 hover:bg-slate-50">
                                Launch Forms
                              </button>
                              <button type="button" onClick={() => handlePublishCycle(c)} className="px-2.5 py-1.5 rounded-lg text-xs bg-emerald-600 text-white hover:bg-emerald-700">
                                Publish Ratings
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>

                    {cycReviews.length > 0 && (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="text-left text-slate-500 border-b border-slate-100 dark:border-slate-800">
                              <th className="py-1.5 pr-3">Employee</th>
                              <th className="py-1.5 pr-3">Self Rating</th>
                              <th className="py-1.5 pr-3">Manager Rating</th>
                              <th className="py-1.5 pr-3">Status</th>
                              <th className="py-1.5 text-right">Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {cycReviews.map((r) => {
                              const mr = managerRatingsMap[r.id];
                              const canSee = canEmployeeSeeManagerRating({
                                isHrOrAdmin: isHr,
                                isReportingManager: r.reportingManagerUid === currentUser.uid,
                                isSubjectEmployee: r.linkedUid === currentUser.uid || r.ownerId === currentUser.uid,
                                isCyclePublished: r.isCyclePublished,
                              });
                              return (
                                <tr key={r.id} className="border-b border-slate-100 dark:border-slate-800/60">
                                  <td className="py-2 pr-3 font-medium">{r.employeeName} <span className="text-slate-400">({r.employeeCode})</span></td>
                                  <td className="py-2 pr-3">{r.selfRating ? `${r.selfRating}/5` : 'Pending'}</td>
                                  <td className="py-2 pr-3">
                                    {canSee ? (mr?.calibratedRating ?? mr?.managerRating ? `${mr.calibratedRating ?? mr.managerRating}/5` : 'Pending') : (
                                      <span className="inline-flex items-center gap-1 text-slate-400"><EyeOff className="h-3 w-3" /> Hidden until published</span>
                                    )}
                                  </td>
                                  <td className="py-2 pr-3 capitalize">{r.status.replace('_', ' ')}</td>
                                  <td className="py-2 text-right">
                                    <button type="button" onClick={() => openReviewModal(r)} className="text-[#0F294A] dark:text-sky-400 font-medium hover:underline">
                                      Open Review
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* CALIBRATION (HR ONLY) */}
      {subTab === 'calibration' && isHr && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <Lock className="h-3.5 w-3.5 text-slate-400" />
            Calibrated ratings stay strictly hidden from employees until you click &quot;Publish Ratings&quot; on the cycle.
          </div>
          {reviews.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">No reviews available to calibrate yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-slate-500 border-b border-slate-100 dark:border-slate-800">
                    <th className="py-2 pr-3">Employee</th>
                    <th className="py-2 pr-3">Cycle</th>
                    <th className="py-2 pr-3">Self</th>
                    <th className="py-2 pr-3">Manager</th>
                    <th className="py-2 pr-3">Calibrated Rating</th>
                  </tr>
                </thead>
                <tbody>
                  {reviews.map((r) => {
                    const mr = managerRatingsMap[r.id];
                    return (
                      <tr key={r.id} className="border-b border-slate-100 dark:border-slate-800/60">
                        <td className="py-2 pr-3 font-medium">{r.employeeName}</td>
                        <td className="py-2 pr-3 text-slate-500">{r.cycleName}</td>
                        <td className="py-2 pr-3">{r.selfRating ?? '—'}</td>
                        <td className="py-2 pr-3">{mr?.managerRating ?? '—'}</td>
                        <td className="py-2 pr-3">
                          <select
                            defaultValue={mr?.calibratedRating ?? mr?.managerRating ?? ''}
                            disabled={readOnly}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              if (v >= 1 && v <= 5) handleSaveCalibration(r, v, 'HR calibrated');
                            }}
                            className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 text-xs"
                          >
                            <option value="">Set...</option>
                            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} / 5</option>)}
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TEMPLATES (HR ONLY) */}
      {subTab === 'templates' && isHr && (
        <div className="space-y-3">
          <div className="flex justify-end">
            {!readOnly && (
              <button type="button" onClick={() => setShowTplForm((v) => !v)} className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-3 py-1.5 text-xs text-white">
                <Plus className="h-3.5 w-3.5" /> Add Template
              </button>
            )}
          </div>
          {showTplForm && (
            <form onSubmit={handleSaveTemplate} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input required value={tplName} onChange={(e) => setTplName(e.target.value)} placeholder="Template name" className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
                <select value={tplCycleType} onChange={(e) => setTplCycleType(e.target.value as HrmsReviewCycleType)} className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs">
                  <option value="annual">Annual</option>
                  <option value="half_yearly">Half-Yearly</option>
                  <option value="quarterly">Quarterly</option>
                  <option value="probation_confirmation">Probation &amp; Confirmation</option>
                </select>
              </div>
              {tplComps.map((c, i) => (
                <div key={c.id} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                  <input value={c.name} onChange={(e) => setTplComps((prev) => prev.map((x, idx) => idx === i ? { ...x, name: e.target.value } : x))} placeholder="Competency" className="md:col-span-4 rounded border border-slate-300 bg-transparent px-2 py-1 text-xs" />
                  <input value={c.description} onChange={(e) => setTplComps((prev) => prev.map((x, idx) => idx === i ? { ...x, description: e.target.value } : x))} placeholder="Description" className="md:col-span-5 rounded border border-slate-300 bg-transparent px-2 py-1 text-xs" />
                  <input type="number" value={c.weightPct} onChange={(e) => setTplComps((prev) => prev.map((x, idx) => idx === i ? { ...x, weightPct: Number(e.target.value) } : x))} className="md:col-span-2 rounded border border-slate-300 bg-transparent px-2 py-1 text-xs" />
                  <button type="button" onClick={() => setTplComps((prev) => prev.filter((_, idx) => idx !== i))} className="text-rose-500 justify-self-end"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              ))}
              <div className="flex justify-between">
                <button type="button" onClick={() => setTplComps((p) => [...p, { id: uidGen('c'), name: '', description: '', weightPct: 20 }])} className="text-xs text-[#0F294A] hover:underline">+ Add competency</button>
                <button type="submit" className="px-3 py-1.5 rounded-lg text-xs bg-[#0F294A] text-white">Save Template</button>
              </div>
            </form>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {templates.map((t) => (
              <div key={t.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
                <div className="flex justify-between items-center">
                  <h3 className="text-sm font-semibold">{t.name}</h3>
                  <span className="text-[11px] text-slate-500">{getCycleTypeLabel(t.cycleType)}</span>
                </div>
                <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
                  {t.competencies.map((c) => (
                    <li key={c.id} className="flex justify-between"><span>{c.name}</span><span className="text-slate-400">{c.weightPct}%</span></li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 1:1S & CONTINUOUS FEEDBACK */}
      {subTab === 'collab' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <h3 className="text-sm font-semibold">1:1 Meeting Notes</h3>
            {!readOnly && (
              <form onSubmit={handleAddOneOnOne} className="space-y-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                <select required value={oooEmpId} onChange={(e) => setOooEmpId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs">
                  <option value="">Select employee</option>
                  {employees.map((e) => <option key={e.id} value={e.id}>{e.fullName}</option>)}
                </select>
                <input required value={oooAgenda} onChange={(e) => setOooAgenda(e.target.value)} placeholder="Agenda" className="w-full rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
                <textarea value={oooNotes} onChange={(e) => setOooNotes(e.target.value)} placeholder="Discussion notes" rows={2} className="w-full rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
                <input value={oooActions} onChange={(e) => setOooActions(e.target.value)} placeholder="Action items" className="w-full rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
                <button type="submit" className="px-3 py-1.5 rounded-lg text-xs bg-[#0F294A] text-white">Save Note</button>
              </form>
            )}
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {oneOnOnes.length === 0 ? <p className="text-xs text-slate-500">No 1:1 notes recorded yet.</p> : oneOnOnes.map((n) => (
                <div key={n.id} className="rounded-lg bg-slate-50 dark:bg-slate-800/50 p-2.5 text-xs space-y-1">
                  <div className="flex justify-between font-medium"><span>{n.employeeName} — {n.agenda}</span><span className="text-slate-400">{formatDateIndia(n.meetingDate)}</span></div>
                  {n.notes && <p className="text-slate-600 dark:text-slate-300">{n.notes}</p>}
                  {n.actionItems && <p className="text-[11px] text-slate-500">Next steps: {n.actionItems}</p>}
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <h3 className="text-sm font-semibold">Continuous Feedback Requests</h3>
            {!readOnly && (
              <form onSubmit={handleRequestFeedback} className="space-y-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                <select required value={fbReviewerId} onChange={(e) => setFbReviewerId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs">
                  <option value="">Ask colleague for feedback...</option>
                  {employees.map((e) => <option key={e.id} value={e.id}>{e.fullName}</option>)}
                </select>
                <input required value={fbPrompt} onChange={(e) => setFbPrompt(e.target.value)} placeholder="What would you like feedback on?" className="w-full rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
                <button type="submit" className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs bg-[#0F294A] text-white"><Send className="h-3 w-3" /> Send Request</button>
              </form>
            )}
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {feedbackRequests.length === 0 ? <p className="text-xs text-slate-500">No feedback requests yet.</p> : feedbackRequests.map((fb) => (
                <div key={fb.id} className="rounded-lg bg-slate-50 dark:bg-slate-800/50 p-2.5 text-xs space-y-1.5">
                  <div className="flex justify-between font-medium"><span>{fb.requesterName} → {fb.reviewerName}</span><span className="capitalize text-slate-400">{fb.status}</span></div>
                  <p className="text-slate-600 dark:text-slate-300">{fb.prompt}</p>
                  {fb.response ? (
                    <p className="text-emerald-700 dark:text-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/40 rounded px-2 py-1">{fb.response}</p>
                  ) : fb.reviewerUid === currentUser.uid && !readOnly ? (
                    <div className="flex gap-1.5">
                      <input value={fbReplyMap[fb.id] || ''} onChange={(e) => setFbReplyMap((p) => ({ ...p, [fb.id]: e.target.value }))} placeholder="Write feedback..." className="flex-1 rounded border border-slate-300 bg-transparent px-2 py-1 text-xs" />
                      <button type="button" onClick={() => handleReplyFeedback(fb)} className="px-2 py-1 rounded bg-[#0F294A] text-white text-xs">Send</button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* PIPS */}
      {subTab === 'pips' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
          {isHr && !readOnly && (
            <form onSubmit={handleCreatePip} className="grid grid-cols-1 md:grid-cols-4 gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <select required value={pipEmpId} onChange={(e) => setPipEmpId(e.target.value)} className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs">
                <option value="">Employee</option>
                {employees.map((e) => <option key={e.id} value={e.id}>{e.fullName}</option>)}
              </select>
              <input required value={pipReason} onChange={(e) => setPipReason(e.target.value)} placeholder="Improvement focus" className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
              <input value={pipMilestone} onChange={(e) => setPipMilestone(e.target.value)} placeholder="Key milestone" className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
              <div className="flex gap-2">
                <input type="date" value={pipEndDate} onChange={(e) => setPipEndDate(e.target.value)} className="flex-1 rounded-lg border border-slate-300 bg-transparent px-2 py-1.5 text-xs" />
                <button type="submit" className="px-3 py-1.5 rounded-lg text-xs bg-[#0F294A] text-white shrink-0">Add PIP</button>
              </div>
            </form>
          )}
          {pips.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-6">No active Performance Improvement Plans.</p>
          ) : (
            <div className="space-y-2">
              {pips.map((pip) => (
                <div key={pip.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-1">
                  <div className="flex justify-between font-semibold"><span>{pip.employeeName}</span><span className="capitalize text-amber-600">{pip.status.replace('_', ' ')}</span></div>
                  <p className="text-slate-600 dark:text-slate-300">{pip.reason}</p>
                  <p className="text-[11px] text-slate-400">{formatDateIndia(pip.startDate)} to {formatDateIndia(pip.endDate)}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* REVIEW MODAL */}
      {activeReview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-semibold">{activeReview.employeeName} — {activeReview.cycleName}</h3>
                <p className="text-xs text-slate-500">{getCycleTypeLabel(activeReview.cycleType)} • {activeReview.departmentName || 'General'}</p>
              </div>
              <button type="button" onClick={() => setActiveReview(null)} className="text-xs text-slate-500 hover:text-slate-900">Close</button>
            </div>

            {/* Self review section */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
              <h4 className="text-xs font-semibold">Self Review &amp; Development Plan</h4>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                <select value={selfRating} onChange={(e) => setSelfRating(e.target.value)} disabled={readOnly} className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs">
                  {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} / 5</option>)}
                </select>
                <input value={devPlan} onChange={(e) => setDevPlan(e.target.value)} disabled={readOnly} placeholder="Development plan / next skills" className="md:col-span-2 rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
              </div>
              <textarea value={selfComments} onChange={(e) => setSelfComments(e.target.value)} disabled={readOnly} rows={3} placeholder="Key achievements and reflections..." className="w-full rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
              {!readOnly && (activeReview.linkedUid === currentUser.uid || activeReview.ownerId === currentUser.uid || isHr) && (
                <button type="button" onClick={handleSaveSelfReview} className="px-3 py-1.5 rounded-lg text-xs bg-[#0F294A] text-white">Submit Self Review</button>
              )}
            </div>

            {/* Manager Rating section (strictly hidden from employee until published) */}
            {(isHr || activeReview.reportingManagerUid === currentUser.uid || activeReview.isCyclePublished) ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold">Manager Review</h4>
                  {!activeReview.isCyclePublished && <span className="text-[11px] text-amber-600 inline-flex items-center gap-1"><EyeOff className="h-3 w-3" /> Private until cycle published</span>}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  <select value={mgrRating} onChange={(e) => setMgrRating(e.target.value)} disabled={readOnly || (!isHr && activeReview.reportingManagerUid !== currentUser.uid)} className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs">
                    {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} / 5</option>)}
                  </select>
                  <select value={mgrRec} onChange={(e) => setMgrRec(e.target.value as HrmsReviewManagerRatingRecord['recommendation'])} disabled={readOnly || (!isHr && activeReview.reportingManagerUid !== currentUser.uid)} className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs">
                    <option value="retain">Retain / On Track</option>
                    <option value="confirm">Confirm Probation</option>
                    <option value="extend_probation">Extend Probation</option>
                    <option value="promote">Recommend Promotion</option>
                    <option value="pip">Place on PIP</option>
                  </select>
                </div>
                <textarea value={mgrComments} onChange={(e) => setMgrComments(e.target.value)} disabled={readOnly || (!isHr && activeReview.reportingManagerUid !== currentUser.uid)} rows={2} placeholder="Manager evaluation..." className="w-full rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 text-xs" />
                {!readOnly && (isHr || activeReview.reportingManagerUid === currentUser.uid) && (
                  <button type="button" onClick={handleSaveManagerRating} className="px-3 py-1.5 rounded-lg text-xs bg-emerald-600 text-white">Save Manager Rating</button>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-300 p-3 text-xs text-slate-500 flex items-center gap-2">
                <EyeOff className="h-4 w-4 shrink-0" /> Manager ratings are hidden until HR publishes this review cycle.
              </div>
            )}

            {/* 360 Feedback */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
              <h4 className="text-xs font-semibold">360 Peer Feedback</h4>
              {(activeReview.peerFeedback || []).map((pf, idx) => (
                <div key={idx} className="rounded bg-slate-50 dark:bg-slate-800/50 p-2 text-xs">
                  <strong>{pf.fromName}</strong> ({pf.relationship}): {pf.comments}
                </div>
              ))}
              {!readOnly && (
                <div className="flex flex-wrap gap-2">
                  <input value={peerFrom} onChange={(e) => setPeerFrom(e.target.value)} placeholder="Reviewer name" className="rounded border border-slate-300 bg-transparent px-2 py-1 text-xs" />
                  <select value={peerRel} onChange={(e) => setPeerRel(e.target.value)} className="rounded border border-slate-300 bg-transparent px-2 py-1 text-xs">
                    <option value="Peer">Peer</option>
                    <option value="Cross-team">Cross-team</option>
                    <option value="Reportee">Reportee</option>
                  </select>
                  <input value={peerComments} onChange={(e) => setPeerComments(e.target.value)} placeholder="Feedback comment" className="flex-1 rounded border border-slate-300 bg-transparent px-2 py-1 text-xs" />
                  <button type="button" onClick={handleAddPeerFeedback} className="px-2.5 py-1 rounded bg-[#0F294A] text-white text-xs">Add</button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
