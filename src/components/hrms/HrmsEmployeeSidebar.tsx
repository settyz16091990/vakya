import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { getBlob, ref as storageRef, uploadBytes } from 'firebase/storage';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  History,
  Lock,
  Save,
  ShieldAlert,
  Trash2,
  Upload,
  UserCheck,
  UserMinus,
  X,
} from 'lucide-react';
import { writeAtsAuditLog } from '../../lib/atsAudit';
import { db, storage } from '../../lib/firebase';
import {
  addDaysToYmd,
  HRMS_DOCUMENT_TYPES,
  maskHrmsSensitiveFields,
  VALID_EMPLOYEE_STATUSES,
  VALID_EMPLOYMENT_TYPES,
  VALID_WORK_MODES,
} from '../../lib/hrmsEngine';
import { formatDateIndia } from '../../lib/indiaFormat';
import { hasPermission } from '../../lib/permissions';
import {
  hrmsPaths,
  type HrmsBranchRecord,
  type HrmsChecklistTemplateRecord,
  type HrmsCostCentreRecord,
  type HrmsDocumentType,
  type HrmsEmployeeDocumentRecord,
  type HrmsEmployeeHistoryRecord,
  type HrmsEmployeeRecord,
  type HrmsEmployeeSensitiveRecord,
  type HrmsEmployeeStatus,
  type HrmsEmploymentType,
  type HrmsHistoryEventType,
  type HrmsOnboardingTaskRecord,
  type HrmsWorkMode,
} from '../../types/hrms';
import type {
  AuthClaims,
  CompanyUserRecord,
  CustomFieldRecord,
  DepartmentRecord,
  DesignationRecord,
} from '../../types/vakya';

interface HrmsEmployeeSidebarProps {
  companyId: string;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  employee: HrmsEmployeeRecord;
  allEmployees: HrmsEmployeeRecord[];
  departments: DepartmentRecord[];
  designations: DesignationRecord[];
  branches: HrmsBranchRecord[];
  costCentres: HrmsCostCentreRecord[];
  companyUsers: CompanyUserRecord[];
  customFields: CustomFieldRecord[];
  offboardingTemplate?: HrmsChecklistTemplateRecord | null;
  onClose: () => void;
  onInviteUser?: (prefill: { name: string; email: string }) => void;
}

const MAX_DOC_BYTES = 5 * 1024 * 1024;

function triggerDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const HrmsEmployeeSidebar: React.FC<HrmsEmployeeSidebarProps> = ({
  companyId,
  claims,
  currentUser,
  readOnly,
  employee,
  allEmployees,
  departments,
  designations,
  branches,
  costCentres,
  companyUsers,
  customFields,
  offboardingTemplate,
  onClose,
}) => {
  const paths = useMemo(() => hrmsPaths(companyId), [companyId]);
  const isAdmin = claims.role === 'company_admin';
  const canEdit = !readOnly && (isAdmin || hasPermission(claims, 'hrms.employees.edit'));
  const canDelete = !readOnly && (isAdmin || hasPermission(claims, 'hrms.employees.delete'));
  const canViewSensitive = isAdmin || hasPermission(claims, 'hrms.sensitive.view');
  const canManageDocs = !readOnly && (isAdmin || hasPermission(claims, 'hrms.documents.manage'));
  const canManageOnboarding = !readOnly && (isAdmin || hasPermission(claims, 'hrms.onboarding.manage'));
  const isSelf = employee.linkedUid === currentUser.uid || employee.ownerId === currentUser.uid;
  const isManager = employee.reportingManagerUid === currentUser.uid;

  const [tab, setTab] = useState<'overview' | 'sensitive' | 'documents' | 'history' | 'onboarding' | 'change_request'>('overview');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);

  // Overview editable form
  const [fullName, setFullName] = useState(employee.fullName);
  const [workEmail, setWorkEmail] = useState(employee.workEmail);
  const [personalEmail, setPersonalEmail] = useState(employee.personalEmail || '');
  const [phone, setPhone] = useState(employee.phone || '');
  const [gender, setGender] = useState(employee.gender || '');
  const [address, setAddress] = useState(employee.address || '');
  const [emergencyContactName, setEmergencyContactName] = useState(employee.emergencyContactName || '');
  const [emergencyContactPhone, setEmergencyContactPhone] = useState(employee.emergencyContactPhone || '');
  const [emergencyContactRelation, setEmergencyContactRelation] = useState(employee.emergencyContactRelation || '');
  const [departmentId, setDepartmentId] = useState(employee.departmentId);
  const [designationId, setDesignationId] = useState(employee.designationId || '');
  const [designationName, setDesignationName] = useState(employee.designationName);
  const [reportingManagerEmployeeId, setReportingManagerEmployeeId] = useState(employee.reportingManagerEmployeeId || '');
  const [branchId, setBranchId] = useState(employee.branchId || '');
  const [costCentreId, setCostCentreId] = useState(employee.costCentreId || '');
  const [employmentType, setEmploymentType] = useState<HrmsEmploymentType>(employee.employmentType);
  const [workMode, setWorkMode] = useState<HrmsWorkMode>(employee.workMode);
  const [status, setStatus] = useState<HrmsEmployeeStatus>(employee.status);
  const [dateOfJoining, setDateOfJoining] = useState(employee.dateOfJoining);
  const [probationEndDate, setProbationEndDate] = useState(employee.probationEndDate || '');
  const [lastWorkingDay, setLastWorkingDay] = useState(employee.lastWorkingDay || '');
  const [linkedUid, setLinkedUid] = useState(employee.linkedUid || '');
  const [customValues, setCustomValues] = useState<Record<string, unknown>>(employee.customFields || {});

  // Sensitive subdoc state
  const [sensitiveLoaded, setSensitiveLoaded] = useState(false);
  const [sensitiveData, setSensitiveData] = useState<HrmsEmployeeSensitiveRecord | null>(null);
  const [dob, setDob] = useState('');
  const [panNumber, setPanNumber] = useState('');
  const [aadhaarNumber, setAadhaarNumber] = useState('');
  const [uanNumber, setUanNumber] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankIfsc, setBankIfsc] = useState('');
  const [bankName, setBankName] = useState('');

  // Subcollections
  const [docsList, setDocsList] = useState<HrmsEmployeeDocumentRecord[]>([]);
  const [historyList, setHistoryList] = useState<HrmsEmployeeHistoryRecord[]>([]);
  const [onboardingTasks, setOnboardingTasks] = useState<HrmsOnboardingTaskRecord[]>([]);

  // Doc upload state
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [newDocType, setNewDocType] = useState<HrmsDocumentType>('ID Proof');
  const [newDocTitle, setNewDocTitle] = useState('');
  const [newDocExpiry, setNewDocExpiry] = useState('');
  const [newDocSensitive, setNewDocSensitive] = useState(false);
  const [uploadingDoc, setUploadingDoc] = useState(false);

  // Career history add
  const [histType, setHistType] = useState<HrmsHistoryEventType>('Promotion');
  const [histDate, setHistDate] = useState(new Date().toISOString().slice(0, 10));
  const [histSummary, setHistSummary] = useState('');
  const [histPrev, setHistPrev] = useState('');
  const [histNext, setHistNext] = useState('');

  // Self-service change request
  const [crPhone, setCrPhone] = useState(employee.phone || '');
  const [crPersonalEmail, setCrPersonalEmail] = useState(employee.personalEmail || '');
  const [crAddress, setCrAddress] = useState(employee.address || '');
  const [crEmName, setCrEmName] = useState(employee.emergencyContactName || '');
  const [crEmPhone, setCrEmPhone] = useState(employee.emergencyContactPhone || '');
  const [crEmRel, setCrEmRel] = useState(employee.emergencyContactRelation || '');
  const [crNote, setCrNote] = useState('');

  // Offboarding quick trigger
  const [showExitForm, setShowExitForm] = useState(false);
  const [exitResigDate, setExitResigDate] = useState(new Date().toISOString().slice(0, 10));
  const [exitLwd, setExitLwd] = useState(addDaysToYmd(new Date().toISOString().slice(0, 10), 30));
  const [exitReason, setExitReason] = useState('');

  useEffect(() => {
    setFullName(employee.fullName);
    setWorkEmail(employee.workEmail);
    setPersonalEmail(employee.personalEmail || '');
    setPhone(employee.phone || '');
    setGender(employee.gender || '');
    setAddress(employee.address || '');
    setEmergencyContactName(employee.emergencyContactName || '');
    setEmergencyContactPhone(employee.emergencyContactPhone || '');
    setEmergencyContactRelation(employee.emergencyContactRelation || '');
    setDepartmentId(employee.departmentId);
    setDesignationId(employee.designationId || '');
    setDesignationName(employee.designationName);
    setReportingManagerEmployeeId(employee.reportingManagerEmployeeId || '');
    setBranchId(employee.branchId || '');
    setCostCentreId(employee.costCentreId || '');
    setEmploymentType(employee.employmentType);
    setWorkMode(employee.workMode);
    setStatus(employee.status);
    setDateOfJoining(employee.dateOfJoining);
    setProbationEndDate(employee.probationEndDate || '');
    setLastWorkingDay(employee.lastWorkingDay || '');
    setLinkedUid(employee.linkedUid || '');
    setCustomValues(employee.customFields || {});
    setCrPhone(employee.phone || '');
    setCrPersonalEmail(employee.personalEmail || '');
    setCrAddress(employee.address || '');
    setCrEmName(employee.emergencyContactName || '');
    setCrEmPhone(employee.emergencyContactPhone || '');
    setCrEmRel(employee.emergencyContactRelation || '');
    setNotice('');
    setShowExitForm(false);
  }, [employee]);

  useEffect(() => {
    let active = true;
    const unsubs: (() => void)[] = [];

    // Documents
    unsubs.push(
      onSnapshot(
        query(collection(db, paths.employeeDocuments(employee.id))),
        (snap) => {
          const items = snap.docs.map((d) => ({ ...(d.data() as HrmsEmployeeDocumentRecord), id: d.id }));
          items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
          setDocsList(items);
        },
        () => setDocsList([])
      )
    );

    // History
    unsubs.push(
      onSnapshot(
        query(collection(db, paths.employeeHistory(employee.id))),
        (snap) => {
          const items = snap.docs.map((d) => ({ ...(d.data() as HrmsEmployeeHistoryRecord), id: d.id }));
          items.sort((a, b) => (b.effectiveDate || '').localeCompare(a.effectiveDate || ''));
          setHistoryList(items);
        },
        () => setHistoryList([])
      )
    );

    // Onboarding
    unsubs.push(
      onSnapshot(
        query(collection(db, paths.employeeOnboarding(employee.id))),
        (snap) => {
          const items = snap.docs.map((d) => ({ ...(d.data() as HrmsOnboardingTaskRecord), id: d.id }));
          items.sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
          setOnboardingTasks(items);
        },
        () => setOnboardingTasks([])
      )
    );

    // Sensitive doc ONLY fetched when caller has hrms.sensitive.view
    if (canViewSensitive) {
      getDoc(doc(db, paths.employeeSensitiveDoc(employee.id)))
        .then((snap) => {
          if (!active) return;
          if (snap.exists()) {
            const d = snap.data() as HrmsEmployeeSensitiveRecord;
            setSensitiveData(d);
            setDob(d.dateOfBirth || '');
            setPanNumber(d.panNumber || '');
            setAadhaarNumber(d.aadhaarNumber || '');
            setUanNumber(d.uanNumber || '');
            setBankAccountNumber(d.bankAccountNumber || '');
            setBankIfsc(d.bankIfsc || '');
            setBankName(d.bankName || '');
          } else {
            setSensitiveData(null);
            setDob('');
            setPanNumber('');
            setAadhaarNumber('');
            setUanNumber('');
            setBankAccountNumber('');
            setBankIfsc('');
            setBankName('');
          }
          setSensitiveLoaded(true);
        })
        .catch(() => {
          if (active) setSensitiveLoaded(true);
        });
    } else {
      setSensitiveData(null);
      setSensitiveLoaded(true);
    }

    return () => {
      active = false;
      unsubs.forEach((u) => u());
    };
  }, [paths, employee.id, canViewSensitive]);

  const maskedSummary = useMemo(
    () => maskHrmsSensitiveFields(sensitiveData, canViewSensitive),
    [sensitiveData, canViewSensitive]
  );

  const handleSaveProfile = async () => {
    if (!canEdit) return;
    if (!fullName.trim() || !workEmail.trim()) {
      setNotice('Full Name and Work Email are required.');
      return;
    }
    setSaving(true);
    setNotice('');
    try {
      const now = new Date().toISOString();
      const dept = departments.find((d) => d.id === departmentId);
      const desig = designations.find((d) => d.id === designationId);
      const mgr = allEmployees.find((e) => e.id === reportingManagerEmployeeId);
      const branch = branches.find((b) => b.id === branchId);
      const cc = costCentres.find((c) => c.id === costCentreId);

      const payload: Record<string, unknown> = {
        companyId,
        employeeCode: employee.employeeCode,
        fullName: fullName.trim(),
        workEmail: workEmail.trim().toLowerCase(),
        personalEmail: personalEmail.trim().toLowerCase(),
        phone: phone.trim(),
        gender: gender.trim(),
        address: address.trim(),
        emergencyContactName: emergencyContactName.trim(),
        emergencyContactPhone: emergencyContactPhone.trim(),
        emergencyContactRelation: emergencyContactRelation.trim(),
        departmentId: departmentId || 'general',
        departmentName: dept?.name || employee.departmentName || 'General',
        designationName: desig?.name || designationName.trim() || 'Team Member',
        employmentType,
        dateOfJoining,
        status,
        workMode,
        ownerId: employee.ownerId,
        createdAt: employee.createdAt,
        updatedAt: now,
        customFields: customValues,
      };
      if (designationId) payload.designationId = designationId;
      if (mgr) {
        payload.reportingManagerEmployeeId = mgr.id;
        payload.reportingManagerName = mgr.fullName;
        if (mgr.linkedUid) payload.reportingManagerUid = mgr.linkedUid;
      }
      if (branch) {
        payload.branchId = branch.id;
        payload.branchName = branch.name;
      }
      if (cc) {
        payload.costCentreId = cc.id;
        payload.costCentreName = cc.name;
      }
      if (probationEndDate) payload.probationEndDate = probationEndDate;
      if (lastWorkingDay) payload.lastWorkingDay = lastWorkingDay;
      if (linkedUid) payload.linkedUid = linkedUid;
      if (employee.sourceCandidateId) payload.sourceCandidateId = employee.sourceCandidateId;
      if (employee.teamId) payload.teamId = employee.teamId;
      if (employee.photoUrl) payload.photoUrl = employee.photoUrl;

      await setDoc(doc(db, paths.employeeDoc(employee.id)), payload);

      // Track automatic career history on key changes
      const todayYmd = now.slice(0, 10);
      if (employee.status !== status) {
        await addDoc(collection(db, paths.employeeHistory(employee.id)), {
          companyId,
          employeeId: employee.id,
          eventType: status === 'Confirmed' ? 'Confirmation' : status === 'Exited' ? 'Exit' : 'Status Change',
          effectiveDate: todayYmd,
          summary: `Status updated from ${employee.status} to ${status}.`,
          previousValue: employee.status,
          newValue: status,
          recordedByUid: currentUser.uid,
          recordedByName: currentUser.name,
          createdAt: now,
        });
      }
      if (employee.designationName !== (desig?.name || designationName.trim())) {
        await addDoc(collection(db, paths.employeeHistory(employee.id)), {
          companyId,
          employeeId: employee.id,
          eventType: 'Designation Change',
          effectiveDate: todayYmd,
          summary: `Designation changed to ${desig?.name || designationName.trim()}.`,
          previousValue: employee.designationName,
          newValue: desig?.name || designationName.trim(),
          recordedByUid: currentUser.uid,
          recordedByName: currentUser.name,
          createdAt: now,
        });
      }

      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: 'hrms.employee.updated',
        resourceType: 'hrms_employee',
        resourceId: employee.id,
        summary: `Updated employee ${employee.employeeCode} (${fullName.trim()}).`,
      });
      setNotice('Employee profile saved.');
    } catch (err) {
      console.error('[Vakya HRMS Save Employee]', err);
      setNotice('Unable to save employee changes. Please check required fields and permissions.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSensitive = async () => {
    if (!canViewSensitive || readOnly) return;
    setSaving(true);
    setNotice('');
    try {
      const now = new Date().toISOString();
      await setDoc(doc(db, paths.employeeSensitiveDoc(employee.id)), {
        id: 'current',
        companyId,
        employeeId: employee.id,
        dateOfBirth: dob.trim(),
        panNumber: panNumber.trim().toUpperCase(),
        aadhaarNumber: aadhaarNumber.replace(/\s+/g, ''),
        uanNumber: uanNumber.trim(),
        bankAccountNumber: bankAccountNumber.trim(),
        bankIfsc: bankIfsc.trim().toUpperCase(),
        bankName: bankName.trim(),
        ownerId: employee.ownerId,
        departmentId: employee.departmentId,
        ...(employee.reportingManagerUid ? { reportingManagerUid: employee.reportingManagerUid } : {}),
        ...(employee.linkedUid ? { linkedUid: employee.linkedUid } : {}),
        updatedAt: now,
      });
      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: 'hrms.sensitive.updated',
        resourceType: 'hrms_employee_sensitive',
        resourceId: employee.id,
        summary: `Updated statutory/bank details for ${employee.employeeCode}.`,
      });
      setNotice('Statutory and bank details saved securely.');
    } catch (err) {
      console.error('[Vakya HRMS Sensitive]', err);
      setNotice('Could not save statutory details.');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadDoc = async (file: File | undefined) => {
    if (!file || (!canManageDocs && !isSelf) || readOnly) return;
    if (file.size > MAX_DOC_BYTES) {
      setNotice('Document must be 5 MB or smaller.');
      return;
    }
    setUploadingDoc(true);
    setNotice('');
    try {
      const docId = `edoc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const path = paths.storageEmployeeDoc(employee.id, docId, cleanName);
      await uploadBytes(storageRef(storage, path), file, {
        contentType: file.type || 'application/octet-stream',
      });
      const now = new Date().toISOString();
      await setDoc(doc(db, paths.employeeDocumentDoc(employee.id, docId)), {
        companyId,
        employeeId: employee.id,
        documentType: newDocType,
        title: newDocTitle.trim() || file.name,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        storagePath: path,
        ...(newDocExpiry ? { expiryDate: newDocExpiry } : {}),
        isSensitive: newDocSensitive || newDocType === 'ID Proof',
        ownerId: employee.ownerId,
        ...(employee.linkedUid ? { linkedUid: employee.linkedUid } : {}),
        ...(employee.reportingManagerUid ? { reportingManagerUid: employee.reportingManagerUid } : {}),
        departmentId: employee.departmentId,
        uploadedByUid: currentUser.uid,
        uploadedByName: currentUser.name,
        createdAt: now,
      });
      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: 'hrms.document.uploaded',
        resourceType: 'hrms_document',
        resourceId: docId,
        summary: `Uploaded ${newDocType} for ${employee.employeeCode}.`,
      });
      setNewDocTitle('');
      setNewDocExpiry('');
      setNewDocSensitive(false);
      setNotice('Document uploaded.');
    } catch (err) {
      console.error('[Vakya HRMS Doc Upload]', err);
      setNotice('Could not upload document. Please check file type and size.');
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleDownloadDoc = async (docRec: HrmsEmployeeDocumentRecord) => {
    try {
      const blob = await getBlob(storageRef(storage, docRec.storagePath));
      triggerDownload(blob, docRec.fileName);
      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: 'hrms.document.downloaded',
        resourceType: 'hrms_document',
        resourceId: docRec.id,
        summary: `Downloaded ${docRec.documentType} (${docRec.fileName}) for ${employee.employeeCode}.`,
      });
    } catch (err) {
      console.error('[Vakya HRMS Doc Download]', err);
      setNotice('You do not have access to download this document.');
    }
  };

  const handleDeleteDoc = async (docRec: HrmsEmployeeDocumentRecord) => {
    if (!canManageDocs) return;
    try {
      await deleteDoc(doc(db, paths.employeeDocumentDoc(employee.id, docRec.id)));
      setNotice('Document removed.');
    } catch {
      setNotice('Could not delete document.');
    }
  };

  const handleAddHistory = async () => {
    if ((!canEdit && !canManageOnboarding) || !histSummary.trim()) return;
    setSaving(true);
    try {
      await addDoc(collection(db, paths.employeeHistory(employee.id)), {
        companyId,
        employeeId: employee.id,
        eventType: histType,
        effectiveDate: histDate,
        summary: histSummary.trim(),
        ...(histPrev.trim() ? { previousValue: histPrev.trim() } : {}),
        ...(histNext.trim() ? { newValue: histNext.trim() } : {}),
        recordedByUid: currentUser.uid,
        recordedByName: currentUser.name,
        createdAt: new Date().toISOString(),
      });
      setHistSummary('');
      setHistPrev('');
      setHistNext('');
      setNotice('Career history entry added.');
    } catch {
      setNotice('Could not add history entry.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleOnboardingTask = async (task: HrmsOnboardingTaskRecord) => {
    if (readOnly || (!canManageOnboarding && !isSelf && !isManager)) return;
    const nextStatus = task.status === 'done' ? 'pending' : 'done';
    try {
      const now = new Date().toISOString();
      await updateDoc(doc(db, paths.employeeOnboardingDoc(employee.id, task.id)), {
        status: nextStatus,
        updatedAt: now,
        ...(nextStatus === 'done' ? { completedAt: now, completedByUid: currentUser.uid } : {}),
      });
    } catch {
      setNotice('Could not update task status.');
    }
  };

  const handleSubmitChangeRequest = async () => {
    if (readOnly) return;
    setSaving(true);
    setNotice('');
    try {
      const now = new Date().toISOString();
      const changes = {
        phone: crPhone.trim(),
        personalEmail: crPersonalEmail.trim().toLowerCase(),
        address: crAddress.trim(),
        emergencyContactName: crEmName.trim(),
        emergencyContactPhone: crEmPhone.trim(),
        emergencyContactRelation: crEmRel.trim(),
      };
      const crRef = await addDoc(collection(db, paths.changeRequests), {
        companyId,
        employeeId: employee.id,
        employeeCode: employee.employeeCode,
        employeeName: employee.fullName,
        requesterUid: currentUser.uid,
        requestedChanges: changes,
        note: crNote.trim(),
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      });
      // Mirror into shared approvals engine
      await addDoc(collection(db, `companies/${companyId}/approvals`), {
        companyId,
        requestType: 'employee_profile_change',
        title: `Profile update request: ${employee.fullName} (${employee.employeeCode})`,
        summary: crNote.trim() || 'Requested update to personal contact or emergency details.',
        requesterUid: currentUser.uid,
        requesterName: currentUser.name,
        targetId: crRef.id,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      });
      setCrNote('');
      setNotice('Profile change request submitted for HR approval.');
    } catch (err) {
      console.error('[Vakya HRMS Change Request]', err);
      setNotice('Could not submit profile change request.');
    } finally {
      setSaving(false);
    }
  };

  const handleInitiateOffboarding = async () => {
    if (!canManageOnboarding || readOnly) return;
    setSaving(true);
    setNotice('');
    try {
      const now = new Date().toISOString();
      const resigMs = new Date(`${exitResigDate}T00:00:00.000Z`).getTime();
      const lwdMs = new Date(`${exitLwd}T00:00:00.000Z`).getTime();
      const noticeDays = Math.max(0, Math.round((lwdMs - resigMs) / (1000 * 60 * 60 * 24)));
      const checklist = (offboardingTemplate?.tasks || [
        { id: 'c1', title: 'Knowledge transfer and task handover', ownerRole: 'Manager' as const, dueOffsetDays: -3 },
        { id: 'c2', title: 'Revoke email and system access', ownerRole: 'IT' as const, dueOffsetDays: 0 },
        { id: 'c3', title: 'Collect laptop and access card', ownerRole: 'Admin' as const, dueOffsetDays: 0 },
        { id: 'c4', title: 'Exit interview feedback', ownerRole: 'Employee' as const, dueOffsetDays: -1 },
        { id: 'c5', title: 'Final settlement & relieving letter', ownerRole: 'HR' as const, dueOffsetDays: 7 },
      ]).map((t, i) => ({
        id: t.id || `clr_${i}`,
        title: t.title,
        ownerRole: t.ownerRole,
        status: 'pending',
      }));

      await setDoc(doc(db, paths.offboardingDoc(employee.id)), {
        id: employee.id,
        companyId,
        employeeId: employee.id,
        employeeCode: employee.employeeCode,
        employeeName: employee.fullName,
        resignationDate: exitResigDate,
        lastWorkingDay: exitLwd,
        noticePeriodDays: noticeDays,
        reason: exitReason.trim(),
        clearanceChecklist: checklist,
        exitStatus: 'in_notice',
        ...(employee.linkedUid ? { linkedUid: employee.linkedUid } : {}),
        ownerId: employee.ownerId,
        departmentId: employee.departmentId,
        createdAt: now,
        updatedAt: now,
      });

      await updateDoc(doc(db, paths.employeeDoc(employee.id)), {
        status: 'On Notice',
        lastWorkingDay: exitLwd,
        updatedAt: now,
      });

      await addDoc(collection(db, paths.employeeHistory(employee.id)), {
        companyId,
        employeeId: employee.id,
        eventType: 'Resignation',
        effectiveDate: exitResigDate,
        summary: `Offboarding initiated. Last working day: ${formatDateIndia(exitLwd)}.`,
        previousValue: employee.status,
        newValue: 'On Notice',
        recordedByUid: currentUser.uid,
        recordedByName: currentUser.name,
        createdAt: now,
      });

      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: 'hrms.offboarding.initiated',
        resourceType: 'hrms_offboarding',
        resourceId: employee.id,
        summary: `Initiated offboarding for ${employee.employeeCode} (LWD ${exitLwd}).`,
      });
      setShowExitForm(false);
      setNotice('Offboarding initiated. Employee moved to On Notice.');
    } catch (err) {
      console.error('[Vakya HRMS Offboarding]', err);
      setNotice('Could not initiate offboarding.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEmployee = async () => {
    if (!canDelete) return;
    setSaving(true);
    try {
      await deleteDoc(doc(db, paths.employeeDoc(employee.id)));
      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: 'hrms.employee.deleted',
        resourceType: 'hrms_employee',
        resourceId: employee.id,
        summary: `Deleted employee record ${employee.employeeCode} (${employee.fullName}).`,
      });
      onClose();
    } catch {
      setNotice('Could not delete employee record.');
    } finally {
      setSaving(false);
    }
  };

  const employeeCustomFields = customFields.filter((f) => f.moduleKey === 'hrms' || f.moduleKey === 'shared');

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]">
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 h-full shadow-2xl border-l border-slate-200 dark:border-slate-800 flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-11 w-11 rounded-full bg-[#0F294A] dark:bg-sky-600 text-white flex items-center justify-center text-sm font-bold shrink-0">
              {employee.fullName.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                  {employee.fullName}
                </h2>
                <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                  {employee.employeeCode}
                </span>
                <span
                  className={`text-[11px] font-medium px-2 py-0.5 rounded ${
                    employee.status === 'Confirmed'
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : employee.status === 'Probation'
                        ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                        : employee.status === 'On Notice'
                          ? 'bg-orange-50 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300'
                          : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                >
                  {employee.status}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {employee.designationName} · {employee.departmentName}
                {employee.branchName ? ` · ${employee.branchName}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close employee panel"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-4 overflow-x-auto text-xs font-medium">
          {[
            { id: 'overview', label: 'Profile' },
            { id: 'sensitive', label: 'Statutory & Bank' },
            { id: 'documents', label: `Documents (${docsList.length})` },
            { id: 'history', label: `History (${historyList.length})` },
            { id: 'onboarding', label: `Onboarding (${onboardingTasks.length})` },
            ...(isSelf && !canEdit ? [{ id: 'change_request', label: 'Request Edit' }] : []),
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`py-2.5 border-b-2 whitespace-nowrap transition-colors ${
                tab === t.id
                  ? 'border-[#0F294A] dark:border-sky-400 text-[#0F294A] dark:text-sky-400 font-semibold'
                  : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {notice && (
          <div className="mx-5 mt-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-3 py-2 text-xs text-slate-700 dark:text-slate-200 flex items-center justify-between">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice('')} className="text-slate-400 hover:text-slate-600">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {tab === 'overview' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="font-medium text-slate-600 dark:text-slate-400">Full Name</span>
                  <input disabled={!canEdit} value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 disabled:opacity-70" />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-600 dark:text-slate-400">Work Email</span>
                  <input disabled={!canEdit} type="email" value={workEmail} onChange={(e) => setWorkEmail(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 disabled:opacity-70" />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-600 dark:text-slate-400">Personal Email</span>
                  <input disabled={!canEdit} type="email" value={personalEmail} onChange={(e) => setPersonalEmail(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 disabled:opacity-70" />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-600 dark:text-slate-400">Phone</span>
                  <input disabled={!canEdit} value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 disabled:opacity-70" />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-600 dark:text-slate-400">Department</span>
                  <select disabled={!canEdit} value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 disabled:opacity-70">
                    {departments.length === 0 && <option value={departmentId}>{employee.departmentName}</option>}
                    {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-600 dark:text-slate-400">Designation</span>
                  {designations.length > 0 ? (
                    <select
                      disabled={!canEdit}
                      value={designationId}
                      onChange={(e) => {
                        setDesignationId(e.target.value);
                        const d = designations.find((x) => x.id === e.target.value);
                        if (d) setDesignationName(d.name);
                      }}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 disabled:opacity-70"
                    >
                      <option value="">Custom ({designationName})</option>
                      {designations.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                    </select>
                  ) : (
                    <input disabled={!canEdit} value={designationName} onChange={(e) => setDesignationName(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 disabled:opacity-70" />
                  )}
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-600 dark:text-slate-400">Reporting Manager</span>
                  <select disabled={!canEdit} value={reportingManagerEmployeeId} onChange={(e) => setReportingManagerEmployeeId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 disabled:opacity-70">
                    <option value="">None (Top level)</option>
                    {allEmployees.filter((e) => e.id !== employee.id && e.status !== 'Exited').map((e) => (
                      <option key={e.id} value={e.id}>{e.fullName} ({e.employeeCode})</option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-600 dark:text-slate-400">Branch / Location</span>
                  <select disabled={!canEdit} value={branchId} onChange={(e) => setBranchId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 disabled:opacity-70">
                    <option value="">Unassigned</option>
                    {branches.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.city})</option>)}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-600 dark:text-slate-400">Cost Centre</span>
                  <select disabled={!canEdit} value={costCentreId} onChange={(e) => setCostCentreId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 disabled:opacity-70">
                    <option value="">Unassigned</option>
                    {costCentres.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-600 dark:text-slate-400">Employment Type</span>
                  <select disabled={!canEdit} value={employmentType} onChange={(e) => setEmploymentType(e.target.value as HrmsEmploymentType)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 disabled:opacity-70">
                    {VALID_EMPLOYMENT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-600 dark:text-slate-400">Work Mode</span>
                  <select disabled={!canEdit} value={workMode} onChange={(e) => setWorkMode(e.target.value as HrmsWorkMode)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 disabled:opacity-70">
                    {VALID_WORK_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-600 dark:text-slate-400">Status</span>
                  <select disabled={!canEdit} value={status} onChange={(e) => setStatus(e.target.value as HrmsEmployeeStatus)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 disabled:opacity-70">
                    {VALID_EMPLOYEE_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-600 dark:text-slate-400">Date of Joining</span>
                  <input disabled={!canEdit} type="date" value={dateOfJoining} onChange={(e) => setDateOfJoining(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 disabled:opacity-70" />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-600 dark:text-slate-400">Probation End Date</span>
                  <input disabled={!canEdit} type="date" value={probationEndDate} onChange={(e) => setProbationEndDate(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 disabled:opacity-70" />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-600 dark:text-slate-400">Gender (Optional)</span>
                  <input disabled={!canEdit} value={gender} onChange={(e) => setGender(e.target.value)} placeholder="Prefer not to say" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 disabled:opacity-70" />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-600 dark:text-slate-400">Linked Login Account</span>
                  <select disabled={!canEdit} value={linkedUid} onChange={(e) => setLinkedUid(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 disabled:opacity-70">
                    <option value="">Not linked</option>
                    {companyUsers.map((u) => <option key={u.uid} value={u.uid}>{u.name} ({u.email})</option>)}
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="font-medium text-slate-600 dark:text-slate-400">Address</span>
                <textarea disabled={!canEdit} rows={2} value={address} onChange={(e) => setAddress(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 disabled:opacity-70" />
              </label>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
                <h3 className="font-semibold text-slate-800 dark:text-slate-200">Emergency Contact</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input disabled={!canEdit} placeholder="Contact Name" value={emergencyContactName} onChange={(e) => setEmergencyContactName(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 disabled:opacity-70" />
                  <input disabled={!canEdit} placeholder="Phone" value={emergencyContactPhone} onChange={(e) => setEmergencyContactPhone(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 disabled:opacity-70" />
                  <input disabled={!canEdit} placeholder="Relation" value={emergencyContactRelation} onChange={(e) => setEmergencyContactRelation(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 disabled:opacity-70" />
                </div>
              </div>

              {employeeCustomFields.length > 0 && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
                  <h3 className="font-semibold text-slate-800 dark:text-slate-200">Custom Fields</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {employeeCustomFields.map((cf) => (
                      <label key={cf.id} className="space-y-1">
                        <span className="font-medium text-slate-600 dark:text-slate-400">{cf.label}</span>
                        <input
                          disabled={!canEdit}
                          value={String(customValues[cf.fieldKey] ?? '')}
                          onChange={(e) => setCustomValues((p) => ({ ...p, [cf.fieldKey]: e.target.value }))}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 disabled:opacity-70"
                        />
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {canManageOnboarding && employee.status !== 'Exited' && employee.status !== 'On Notice' && (
                <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-semibold">
                      <UserMinus className="h-4 w-4" />
                      Offboarding & Resignation
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowExitForm((v) => !v)}
                      className="text-xs font-medium text-amber-800 dark:text-amber-300 hover:underline"
                    >
                      {showExitForm ? 'Cancel' : 'Initiate Offboarding'}
                    </button>
                  </div>
                  {showExitForm && (
                    <div className="space-y-2.5 pt-1">
                      <div className="grid grid-cols-2 gap-2.5">
                        <label className="space-y-1">
                          <span className="text-slate-600 dark:text-slate-400">Resignation Date</span>
                          <input type="date" value={exitResigDate} onChange={(e) => setExitResigDate(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5" />
                        </label>
                        <label className="space-y-1">
                          <span className="text-slate-600 dark:text-slate-400">Last Working Day</span>
                          <input type="date" value={exitLwd} onChange={(e) => setExitLwd(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5" />
                        </label>
                      </div>
                      <input value={exitReason} onChange={(e) => setExitReason(e.target.value)} placeholder="Exit reason (optional)" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5" />
                      <button type="button" disabled={saving} onClick={() => void handleInitiateOffboarding()} className="rounded-lg bg-amber-600 text-white px-3 py-1.5 font-medium hover:bg-amber-700">
                        Start Notice Period & Clearance
                      </button>
                    </div>
                  )}
                </div>
              )}

              {(canEdit || canDelete) && (
                <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800">
                  {canDelete ? (
                    <button type="button" onClick={() => void handleDeleteEmployee()} className="inline-flex items-center gap-1.5 text-red-600 hover:text-red-700 font-medium">
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete Employee
                    </button>
                  ) : <span />}
                  {canEdit && (
                    <button type="button" disabled={saving} onClick={() => void handleSaveProfile()} className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 text-white font-medium hover:opacity-90 disabled:opacity-50">
                      <Save className="h-3.5 w-3.5" />
                      {saving ? 'Saving...' : 'Save Changes'}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {tab === 'sensitive' && (
            <div className="space-y-4">
              {!canViewSensitive ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-5 space-y-3">
                  <div className="flex items-center gap-2 text-slate-800 dark:text-slate-200 font-semibold">
                    <Lock className="h-4 w-4 text-amber-600" />
                    Restricted Statutory & Bank Information
                  </div>
                  <p className="text-slate-500">
                    Date of birth, PAN, Aadhaar, UAN, and bank details are protected by security rules. You need the <span className="font-mono">hrms.sensitive.view</span> permission to view or update these fields.
                  </p>
                  <div className="grid grid-cols-2 gap-3 pt-2">
                    {[
                      ['Date of Birth', maskedSummary.dateOfBirth],
                      ['PAN Number', maskedSummary.panNumber],
                      ['Aadhaar Number', maskedSummary.aadhaarNumber],
                      ['UAN', maskedSummary.uanNumber],
                      ['Bank Account', maskedSummary.bankAccountNumber],
                      ['IFSC Code', maskedSummary.bankIfsc],
                    ].map(([label, val]) => (
                      <div key={label} className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2.5">
                        <p className="text-[11px] text-slate-400">{label}</p>
                        <p className="font-mono text-slate-700 dark:text-slate-300 mt-0.5">{val}</p>
                      </div>
                    ))}
                  </div>
                </div>
              ) : !sensitiveLoaded ? (
                <p className="text-slate-500 py-8 text-center">Loading restricted fields...</p>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 px-3.5 py-2.5 flex items-center gap-2 text-amber-900 dark:text-amber-200">
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    Protected under DPDP compliance rules. All edits are recorded in the company audit log.
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="space-y-1">
                      <span className="font-medium text-slate-600 dark:text-slate-400">Date of Birth</span>
                      <input type="date" value={dob} onChange={(e) => setDob(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
                    </label>
                    <label className="space-y-1">
                      <span className="font-medium text-slate-600 dark:text-slate-400">PAN Number</span>
                      <input value={panNumber} onChange={(e) => setPanNumber(e.target.value.toUpperCase())} placeholder="ABCDE1234F" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono" />
                    </label>
                    <label className="space-y-1">
                      <span className="font-medium text-slate-600 dark:text-slate-400">Aadhaar Number</span>
                      <input value={aadhaarNumber} onChange={(e) => setAadhaarNumber(e.target.value)} placeholder="12-digit Aadhaar" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono" />
                    </label>
                    <label className="space-y-1">
                      <span className="font-medium text-slate-600 dark:text-slate-400">UAN (PF)</span>
                      <input value={uanNumber} onChange={(e) => setUanNumber(e.target.value)} placeholder="12-digit UAN" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono" />
                    </label>
                    <label className="space-y-1">
                      <span className="font-medium text-slate-600 dark:text-slate-400">Bank Account Number</span>
                      <input value={bankAccountNumber} onChange={(e) => setBankAccountNumber(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono" />
                    </label>
                    <label className="space-y-1">
                      <span className="font-medium text-slate-600 dark:text-slate-400">Bank IFSC</span>
                      <input value={bankIfsc} onChange={(e) => setBankIfsc(e.target.value.toUpperCase())} placeholder="HDFC0001234" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono" />
                    </label>
                    <label className="space-y-1 sm:col-span-2">
                      <span className="font-medium text-slate-600 dark:text-slate-400">Bank Name & Branch</span>
                      <input value={bankName} onChange={(e) => setBankName(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
                    </label>
                  </div>
                  {!readOnly && (
                    <div className="flex justify-end">
                      <button type="button" disabled={saving} onClick={() => void handleSaveSensitive()} className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 text-white font-medium hover:opacity-90 disabled:opacity-50">
                        <Save className="h-3.5 w-3.5" />
                        Save Statutory Details
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {tab === 'documents' && (
            <div className="space-y-4">
              {(canManageDocs || isSelf) && !readOnly && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50/50 dark:bg-slate-800/30">
                  <h3 className="font-semibold text-slate-800 dark:text-slate-200">Upload Employee Document</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <select value={newDocType} onChange={(e) => setNewDocType(e.target.value as HrmsDocumentType)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2">
                      {HRMS_DOCUMENT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                    <input value={newDocTitle} onChange={(e) => setNewDocTitle(e.target.value)} placeholder="Title (optional)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2" />
                    <input type="date" value={newDocExpiry} onChange={(e) => setNewDocExpiry(e.target.value)} title="Expiry date (optional)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2" />
                  </div>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-400">
                      <input type="checkbox" checked={newDocSensitive || newDocType === 'ID Proof'} onChange={(e) => setNewDocSensitive(e.target.checked)} disabled={newDocType === 'ID Proof'} />
                      Restrict access (sensitive document)
                    </label>
                    <input
                      ref={fileRef}
                      type="file"
                      className="hidden"
                      accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
                      onChange={(e) => {
                        void handleUploadDoc(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      disabled={uploadingDoc}
                      onClick={() => fileRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3.5 py-1.5 text-white font-medium hover:opacity-90"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {uploadingDoc ? 'Uploading...' : 'Select File (max 5 MB)'}
                    </button>
                  </div>
                </div>
              )}

              {docsList.length === 0 ? (
                <p className="py-8 text-center text-slate-500">No documents uploaded for this employee yet.</p>
              ) : (
                <div className="space-y-2">
                  {docsList.map((d) => {
                    const isExpiring = d.expiryDate && (new Date(`${d.expiryDate}T00:00:00.000Z`).getTime() - Date.now()) / 86400000 <= 30;
                    return (
                      <div key={d.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <FileText className="h-4 w-4 text-slate-400 mt-0.5 shrink-0" />
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-800 dark:text-slate-200 truncate">{d.title}</p>
                            <p className="text-[11px] text-slate-500">
                              {d.documentType} · {formatDateIndia(d.createdAt)}
                              {d.expiryDate && (
                                <span className={isExpiring ? 'text-amber-600 font-medium' : ''}>
                                  {' '}· Expires {formatDateIndia(d.expiryDate)}
                                </span>
                              )}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {d.isSensitive && <Lock className="h-3.5 w-3.5 text-amber-600" aria-label="Sensitive" />}
                          <button type="button" onClick={() => void handleDownloadDoc(d)} className="rounded border border-slate-200 dark:border-slate-700 px-2 py-1 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1">
                            <Download className="h-3 w-3" />
                            Original
                          </button>
                          {canManageDocs && (
                            <button type="button" onClick={() => void handleDeleteDoc(d)} className="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 rounded">
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === 'history' && (
            <div className="space-y-4">
              {(canEdit || canManageOnboarding) && !readOnly && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5 bg-slate-50/50 dark:bg-slate-800/30">
                  <h3 className="font-semibold text-slate-800 dark:text-slate-200">Add Career Event</h3>
                  <div className="grid grid-cols-2 gap-2.5">
                    <select value={histType} onChange={(e) => setHistType(e.target.value as HrmsHistoryEventType)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2">
                      {['Promotion', 'Transfer', 'Designation Change', 'Confirmation', 'Status Change'].map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                    <input type="date" value={histDate} onChange={(e) => setHistDate(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2" />
                    <input placeholder="Previous value (optional)" value={histPrev} onChange={(e) => setHistPrev(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2" />
                    <input placeholder="New value (optional)" value={histNext} onChange={(e) => setHistNext(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2" />
                  </div>
                  <input placeholder="Summary of promotion, transfer, or revision" value={histSummary} onChange={(e) => setHistSummary(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2" />
                  <button type="button" disabled={saving || !histSummary.trim()} onClick={() => void handleAddHistory()} className="rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3.5 py-1.5 text-white font-medium disabled:opacity-50">
                    Record Event
                  </button>
                </div>
              )}

              {historyList.length === 0 ? (
                <p className="py-8 text-center text-slate-500">No career history events recorded yet.</p>
              ) : (
                <div className="space-y-3 border-l-2 border-slate-200 dark:border-slate-800 pl-4 ml-2">
                  {historyList.map((h) => (
                    <div key={h.id} className="relative">
                      <span className="absolute -left-[22px] top-1 h-2.5 w-2.5 rounded-full bg-[#0F294A] dark:bg-sky-400" />
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                          <History className="h-3.5 w-3.5 text-slate-400" />
                          {h.eventType}
                        </span>
                        <span className="text-[11px] text-slate-500 tabular-nums">{formatDateIndia(h.effectiveDate)}</span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 mt-0.5">{h.summary}</p>
                      {(h.previousValue || h.newValue) && (
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          {h.previousValue || '—'} → {h.newValue || '—'}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'onboarding' && (
            <div className="space-y-3">
              {onboardingTasks.length === 0 ? (
                <p className="py-8 text-center text-slate-500">No onboarding checklist tasks assigned yet.</p>
              ) : (
                <>
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>
                      Completed {onboardingTasks.filter((t) => t.status === 'done').length} of {onboardingTasks.length} tasks
                    </span>
                    <span className="font-semibold tabular-nums">
                      {Math.round((onboardingTasks.filter((t) => t.status === 'done').length / onboardingTasks.length) * 100)}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-emerald-600 transition-all"
                      style={{
                        width: `${Math.round((onboardingTasks.filter((t) => t.status === 'done').length / onboardingTasks.length) * 100)}%`,
                      }}
                    />
                  </div>
                  <div className="space-y-2 pt-1">
                    {onboardingTasks.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => void handleToggleOnboardingTask(t)}
                        className="w-full text-left rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {t.status === 'done' ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                          ) : (
                            <Clock className="h-4 w-4 text-slate-400 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <p className={`font-medium truncate ${t.status === 'done' ? 'line-through text-slate-400' : 'text-slate-800 dark:text-slate-100'}`}>
                              {t.title}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              Owner: {t.ownerRole} · Due {formatDateIndia(t.dueDate)}
                            </p>
                          </div>
                        </div>
                        <span className={`text-[11px] px-2 py-0.5 rounded shrink-0 ${t.status === 'done' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>
                          {t.status === 'done' ? 'Done' : 'Pending'}
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'change_request' && (
            <div className="space-y-3">
              <div className="rounded-lg border border-sky-200 dark:border-sky-900 bg-sky-50/60 dark:bg-sky-950/30 p-3 flex items-start gap-2 text-sky-900 dark:text-sky-200">
                <UserCheck className="h-4 w-4 mt-0.5 shrink-0" />
                <span>Updates to your contact or emergency details go through HR approval before taking effect.</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="font-medium text-slate-600 dark:text-slate-400">Phone</span>
                  <input value={crPhone} onChange={(e) => setCrPhone(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-600 dark:text-slate-400">Personal Email</span>
                  <input type="email" value={crPersonalEmail} onChange={(e) => setCrPersonalEmail(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
                </label>
                <label className="space-y-1 sm:col-span-2">
                  <span className="font-medium text-slate-600 dark:text-slate-400">Address</span>
                  <textarea rows={2} value={crAddress} onChange={(e) => setCrAddress(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
                </label>
                <input placeholder="Emergency Contact Name" value={crEmName} onChange={(e) => setCrEmName(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
                <input placeholder="Emergency Contact Phone" value={crEmPhone} onChange={(e) => setCrEmPhone(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
                <input placeholder="Relation" value={crEmRel} onChange={(e) => setCrEmRel(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 sm:col-span-2" />
              </div>
              <textarea rows={2} placeholder="Reason / note for HR (optional)" value={crNote} onChange={(e) => setCrNote(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
              <div className="flex justify-end">
                <button type="button" disabled={saving} onClick={() => void handleSubmitChangeRequest()} className="rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 text-white font-medium disabled:opacity-50">
                  Submit for Approval
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer quick metadata */}
        <div className="px-5 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-[11px] text-slate-500 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1">
            <Calendar className="h-3 w-3" />
            Joined {formatDateIndia(employee.dateOfJoining)}
          </span>
          {employee.lastWorkingDay && (
            <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
              <AlertTriangle className="h-3 w-3" />
              LWD {formatDateIndia(employee.lastWorkingDay)}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
