import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { getBlob, ref as storageRef, uploadBytes } from 'firebase/storage';
import {
  AlertTriangle,
  Ban,
  Check,
  Download,
  Eye,
  FileText,
  History,
  Loader2,
  Lock,
  Plus,
  Save,
  Sparkles,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { db, storage } from '../../lib/firebase';
import { writeAtsAuditLog } from '../../lib/atsAudit';
import {
  computeCandidateIncomplete,
  computeDedupeKeyHash,
  computeSha256Hex,
  isAllowedCandidateDocFileName,
  isResumeFileName,
  MAX_ATS_FILE_BYTES,
  normalizeIndianPhoneDigits,
  normalizeResumeFilename,
  parseExperienceYears,
  parseIndianSalary,
  parseNoticePeriod,
  splitMultiValueList,
} from '../../lib/atsParser';
import { resumeWorkerPool } from '../../lib/atsResumeExtractor';
import { buildResumeSearchIndex, MAX_RESUME_TEXT_CHARS } from '../../lib/atsSearchEngine';
import { formatDateIndia, formatINR } from '../../lib/indiaFormat';
import { hasPermission } from '../../lib/permissions';
import {
  atsPaths,
  type AtsCandidateDocType,
  type AtsCandidateDocumentRecord,
  type AtsCandidateRecord,
  type AtsCandidateSalaryRecord,
  type AtsRequirementRecord,
  type AtsResumeTextRecord,
  type AtsResumeVersion,
} from '../../types/ats';
import type { AuthClaims, CompanyUserRecord } from '../../types/vakya';

interface AtsCandidateSidebarProps {
  companyId: string;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  candidate: AtsCandidateRecord;
  requirements: AtsRequirementRecord[];
  highlightTerms?: string[];
  onClose: () => void;
  onFindSimilar?: (candidate: AtsCandidateRecord) => void;
  onHireAsEmployee?: (candidate: AtsCandidateRecord) => void;
}

function renderHighlightedParagraphs(text: string, terms: string[]): React.ReactNode {
  const cleanTerms = Array.from(
    new Set(terms.map((t) => t.trim()).filter((t) => t.length >= 2))
  );
  const paragraphs = text
    .split(/\n{2,}|\r\n\r\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (paragraphs.length === 0) return null;

  if (cleanTerms.length === 0) {
    return paragraphs.map((p, idx) => (
      <p key={idx} className="whitespace-pre-wrap text-xs leading-relaxed text-slate-700 dark:text-slate-300">
        {p}
      </p>
    ));
  }

  const escaped = cleanTerms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(${escaped.join('|')})`, 'gi');

  return paragraphs.map((p, pIdx) => {
    const parts = p.split(re);
    return (
      <p key={pIdx} className="whitespace-pre-wrap text-xs leading-relaxed text-slate-700 dark:text-slate-300">
        {parts.map((part, idx) =>
          idx % 2 === 1 ? (
            <mark
              key={idx}
              className="rounded bg-amber-200/90 dark:bg-amber-500/40 px-0.5 text-slate-900 dark:text-amber-100 font-medium"
            >
              {part}
            </mark>
          ) : (
            <React.Fragment key={idx}>{part}</React.Fragment>
          )
        )}
      </p>
    );
  });
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const AtsCandidateSidebar: React.FC<AtsCandidateSidebarProps> = ({
  companyId,
  claims,
  currentUser,
  readOnly,
  candidate,
  requirements,
  highlightTerms = [],
  onClose,
  onFindSimilar,
  onHireAsEmployee,
}) => {
  const paths = useMemo(() => atsPaths(companyId), [companyId]);
  const canEdit = !readOnly && hasPermission(claims, 'ats.candidates.edit');
  const canUpload = !readOnly && (hasPermission(claims, 'ats.candidates.upload') || canEdit);
  const canViewSalary = hasPermission(claims, 'ats.salary.view');
  const canViewSensitiveDocs = hasPermission(claims, 'ats.documents.view_sensitive');

  const [activeTab, setActiveTab] = useState<'resume' | 'details' | 'documents' | 'versions'>('resume');
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [showHighlightedTextMode, setShowHighlightedTextMode] = useState(highlightTerms.length > 0);
  const [resumeTextDoc, setResumeTextDoc] = useState<AtsResumeTextRecord | null>(null);

  // Split salary state (ONLY fetched when canViewSalary is true)
  const [salaryRecord, setSalaryRecord] = useState<AtsCandidateSalaryRecord | null>(null);
  const [currentSalaryInput, setCurrentSalaryInput] = useState('');
  const [expectedSalaryInput, setExpectedSalaryInput] = useState('');

  // Candidate Documents state
  const [docsList, setDocsList] = useState<AtsCandidateDocumentRecord[]>([]);
  const [docType, setDocType] = useState<AtsCandidateDocType | ''>('');
  const [customDocTypeName, setCustomDocTypeName] = useState('');
  const [docUploading, setDocUploading] = useState(false);
  const [docMessage, setDocMessage] = useState('');
  const [previewDocModal, setPreviewDocModal] = useState<{ title: string; url: string; mime: string } | null>(null);

  // Single resume attach state (for Excel-imported candidates or new version)
  const [attachingResume, setAttachingResume] = useState(false);
  const attachResumeInputRef = useRef<HTMLInputElement>(null);

  // Inline editable fields
  const [name, setName] = useState(candidate.name);
  const [primaryEmail, setPrimaryEmail] = useState(candidate.primaryEmail || '');
  const [alternateEmails, setAlternateEmails] = useState<string[]>(candidate.alternateEmails || []);
  const [newAltEmail, setNewAltEmail] = useState('');
  const [primaryPhone, setPrimaryPhone] = useState(candidate.primaryPhone || '');
  const [alternatePhones, setAlternatePhones] = useState<string[]>(candidate.alternatePhones || []);
  const [newAltPhone, setNewAltPhone] = useState('');
  const [currentLocation, setCurrentLocation] = useState(candidate.currentLocation || '');
  const [preferredLocationsText, setPreferredLocationsText] = useState((candidate.preferredLocations || []).join(', '));
  const [experienceText, setExperienceText] = useState(
    candidate.totalExperienceText || (candidate.totalExperienceYears != null ? `${candidate.totalExperienceYears} years` : '')
  );
  const [currentCompany, setCurrentCompany] = useState(candidate.currentCompany || '');
  const [currentDesignation, setCurrentDesignation] = useState(candidate.currentDesignation || '');
  const [industry, setIndustry] = useState(candidate.industry || '');
  const [skillsText, setSkillsText] = useState((candidate.keySkills || []).join(', '));
  const [noticePeriodText, setNoticePeriodText] = useState(candidate.noticePeriodText || '');
  const [appliedJobTitle, setAppliedJobTitle] = useState(candidate.appliedJobTitle || '');
  const [doNotContact, setDoNotContact] = useState(Boolean(candidate.doNotContact));
  const [notes, setNotes] = useState(candidate.notes || '');
  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState('');

  // Sync form state whenever selected candidate changes
  useEffect(() => {
    setName(candidate.name);
    setPrimaryEmail(candidate.primaryEmail || '');
    setAlternateEmails(candidate.alternateEmails || []);
    setPrimaryPhone(candidate.primaryPhone || '');
    setAlternatePhones(candidate.alternatePhones || []);
    setCurrentLocation(candidate.currentLocation || '');
    setPreferredLocationsText((candidate.preferredLocations || []).join(', '));
    setExperienceText(
      candidate.totalExperienceText || (candidate.totalExperienceYears != null ? `${candidate.totalExperienceYears} years` : '')
    );
    setCurrentCompany(candidate.currentCompany || '');
    setCurrentDesignation(candidate.currentDesignation || '');
    setIndustry(candidate.industry || '');
    setSkillsText((candidate.keySkills || []).join(', '));
    setNoticePeriodText(candidate.noticePeriodText || '');
    setAppliedJobTitle(candidate.appliedJobTitle || '');
    setDoNotContact(Boolean(candidate.doNotContact));
    setNotes(candidate.notes || '');
    setSaveNotice('');
    setDocMessage('');
  }, [candidate]);

  // Load extracted resume text for current version
  useEffect(() => {
    const version = candidate.currentResume?.version;
    if (!version) {
      setResumeTextDoc(null);
      return;
    }
    let cancelled = false;
    void getDoc(doc(db, `${paths.candidateResumeTexts(candidate.id)}/v${version}`))
      .then((snap) => {
        if (!cancelled && snap.exists()) {
          setResumeTextDoc({ ...(snap.data() as AtsResumeTextRecord), id: snap.id });
        } else if (!cancelled) {
          setResumeTextDoc(null);
        }
      })
      .catch(() => {
        if (!cancelled) setResumeTextDoc(null);
      });
    return () => {
      cancelled = true;
    };
  }, [candidate.id, candidate.currentResume?.version, paths]);

  // Load untouched original PDF blob for embedded preview
  useEffect(() => {
    const cur = candidate.currentResume;
    if (!cur || !cur.storagePath) {
      setPdfPreviewUrl(null);
      return;
    }
    const isPdf = cur.mimeType === 'application/pdf' || cur.fileName.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setPdfPreviewUrl(null);
      return;
    }

    let revoked = false;
    let objectUrl: string | null = null;
    setPdfLoading(true);

    void getBlob(storageRef(storage, cur.storagePath))
      .then((blob) => {
        if (revoked) return;
        objectUrl = URL.createObjectURL(blob);
        setPdfPreviewUrl(objectUrl);
      })
      .catch(() => {
        if (!revoked) setPdfPreviewUrl(null);
      })
      .finally(() => {
        if (!revoked) setPdfLoading(false);
      });

    return () => {
      revoked = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [candidate.currentResume]);

  // Load split salary ONLY if user has ats.salary.view
  useEffect(() => {
    if (!canViewSalary) {
      setSalaryRecord(null);
      setCurrentSalaryInput('');
      setExpectedSalaryInput('');
      return;
    }
    let cancelled = false;
    void getDoc(doc(db, paths.candidateSalaryDoc(candidate.id)))
      .then((snap) => {
        if (cancelled) return;
        if (snap.exists()) {
          const data = snap.data() as AtsCandidateSalaryRecord;
          setSalaryRecord(data);
          setCurrentSalaryInput(data.currentSalaryText || '');
          setExpectedSalaryInput(data.expectedSalaryText || '');
        } else {
          setSalaryRecord(null);
          setCurrentSalaryInput('');
          setExpectedSalaryInput('');
        }
      })
      .catch(() => {
        if (!cancelled) setSalaryRecord(null);
      });
    return () => {
      cancelled = true;
    };
  }, [candidate.id, canViewSalary, paths]);

  // Live listener for Candidate Documents (strictly respects ats.documents.view_sensitive in query & rules)
  useEffect(() => {
    const base = collection(db, paths.candidateDocuments(candidate.id));
    const q = canViewSensitiveDocs ? query(base) : query(base, where('isSensitive', '==', false));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as AtsCandidateDocumentRecord), id: d.id }))
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        setDocsList(list);
      },
      () => {
        setDocsList([]);
      }
    );
    return () => unsub();
  }, [candidate.id, canViewSensitiveDocs, paths]);

  const handleDownloadResumeVersion = async (ver: AtsResumeVersion) => {
    try {
      const blob = await getBlob(storageRef(storage, ver.storagePath));
      triggerBlobDownload(blob, ver.fileName);
      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: 'ats.resume.downloaded',
        resourceType: 'ats_candidate',
        resourceId: candidate.id,
        summary: `Downloaded original resume v${ver.version} (${ver.fileName}) for ${candidate.name}.`,
      });
    } catch {
      setSaveNotice('Unable to download this file right now. Please try again.');
    }
  };

  const handleAttachSingleResume = async (file: File | undefined) => {
    if (!file || !canUpload) return;
    if (!isResumeFileName(file.name)) {
      setSaveNotice('Please select a PDF, DOC, or DOCX resume file.');
      return;
    }
    if (file.size > MAX_ATS_FILE_BYTES) {
      const mb = (file.size / (1024 * 1024)).toFixed(1);
      setSaveNotice(`${file.name} is ${mb} MB, the maximum is 2 MB.`);
      return;
    }

    setAttachingResume(true);
    setSaveNotice('');
    try {
      const buffer = await file.arrayBuffer();
      const sha256 = await computeSha256Hex(buffer);
      const nextVersion = (candidate.currentResume?.version || 0) + 1;
      const safeName = file.name.replace(/[\\/#?%*:|"<>]/g, '_').trim();
      const storagePath = paths.storageResume(candidate.id, nextVersion, safeName);
      const nowIso = new Date().toISOString();

      await uploadBytes(storageRef(storage, storagePath), file, {
        contentType: file.type || 'application/octet-stream',
        customMetadata: {
          ownerId: candidate.ownerId,
          teamId: candidate.teamId || '',
          departmentId: candidate.departmentId || '',
        },
      });

      const extracted = await resumeWorkerPool.extract(file.name, file.type || '', buffer);
      const safeText = (extracted.text || '').slice(0, MAX_RESUME_TEXT_CHARS);

      const newVer: AtsResumeVersion = {
        version: nextVersion,
        fileName: file.name,
        mimeType: file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream'),
        sizeBytes: file.size,
        sha256,
        storagePath,
        uploadedBy: currentUser.uid,
        uploadedByName: currentUser.name,
        uploadedAt: nowIso,
      };
      const prevList = candidate.currentResume
        ? [candidate.currentResume, ...(candidate.previousResumes || [])]
        : [...(candidate.previousResumes || [])];

      const idxBuilt = buildResumeSearchIndex(safeText, {
        name: candidate.name,
        skills: candidate.keySkills,
        currentCompany: candidate.currentCompany,
        currentDesignation: candidate.currentDesignation,
        currentLocation: candidate.currentLocation,
        industry: candidate.industry,
      });

      const wb = writeBatch(db);
      wb.set(
        doc(db, paths.candidateDoc(candidate.id)),
        {
          currentResume: newVer,
          previousResumes: prevList,
          normalizedFileName: normalizeResumeFilename(file.name),
          fileSha256: sha256,
          resumeStatus: extracted.status,
          updatedAt: nowIso,
        },
        { merge: true }
      );
      wb.set(doc(db, `${paths.candidateResumeTexts(candidate.id)}/v${nextVersion}`), {
        companyId,
        candidateId: candidate.id,
        ownerId: candidate.ownerId,
        ...(candidate.teamId ? { teamId: candidate.teamId } : {}),
        ...(candidate.departmentId ? { departmentId: candidate.departmentId } : {}),
        version: nextVersion,
        rawText: safeText,
        lowercaseText: safeText.toLowerCase(),
        extractionStatus: extracted.status,
        pageCount: extracted.pageCount,
        updatedAt: nowIso,
      });
      wb.set(doc(db, paths.searchIndexDoc(candidate.id)), {
        companyId,
        candidateId: candidate.id,
        ownerId: candidate.ownerId,
        ...(candidate.teamId ? { teamId: candidate.teamId } : {}),
        ...(candidate.departmentId ? { departmentId: candidate.departmentId } : {}),
        ...idxBuilt,
        updatedAt: nowIso,
      });
      const fileKey = await computeDedupeKeyHash('file_sha256', sha256);
      wb.set(doc(db, paths.dedupeDoc(fileKey)), {
        companyId,
        keyHash: fileKey,
        kind: 'file_sha256',
        createdAt: nowIso,
      });
      await wb.commit();

      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: 'ats.resume.attached',
        resourceType: 'ats_candidate',
        resourceId: candidate.id,
        summary: `Attached resume v${nextVersion} (${file.name}) to ${candidate.name}.`,
      });
      setSaveNotice('Resume uploaded and indexed.');
    } catch (err) {
      console.error('[Vakya Attach Resume]', err);
      setSaveNotice('Unable to upload resume right now. Please try again.');
    } finally {
      setAttachingResume(false);
    }
  };

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !name.trim()) return;
    setSaving(true);
    setSaveNotice('');

    try {
      const nowIso = new Date().toISOString();
      const exp = parseExperienceYears(experienceText);
      const np = parseNoticePeriod(noticePeriodText);
      const skills = splitMultiValueList(skillsText);
      const prefLocs = splitMultiValueList(preferredLocationsText);
      const cleanEmail = primaryEmail.trim().toLowerCase();
      const cleanPhone = primaryPhone.trim();

      const isIncomplete = computeCandidateIncomplete({
        name: name.trim(),
        primaryEmail: cleanEmail || undefined,
        primaryPhone: cleanPhone || undefined,
      });

      const wb = writeBatch(db);
      wb.set(
        doc(db, paths.candidateDoc(candidate.id)),
        {
          name: name.trim(),
          ...(cleanEmail ? { primaryEmail: cleanEmail } : { primaryEmail: '' }),
          alternateEmails: alternateEmails.filter((em) => em && em !== cleanEmail),
          ...(cleanPhone ? { primaryPhone: cleanPhone } : { primaryPhone: '' }),
          alternatePhones: alternatePhones.filter((ph) => ph && ph !== cleanPhone),
          currentLocation: currentLocation.trim(),
          preferredLocations: prefLocs,
          totalExperienceYears: exp.years,
          totalExperienceText: exp.originalText,
          currentCompany: currentCompany.trim(),
          currentDesignation: currentDesignation.trim(),
          industry: industry.trim(),
          keySkills: skills,
          noticePeriodText: np.originalText,
          noticePeriodDays: np.days,
          appliedJobTitle: appliedJobTitle.trim(),
          doNotContact,
          notes: notes.trim(),
          isIncomplete,
          ...(canViewSalary && (currentSalaryInput.trim() || expectedSalaryInput.trim())
            ? { hasSalaryOnFile: true }
            : {}),
          updatedAt: nowIso,
        },
        { merge: true }
      );

      // Update split salary doc ONLY if user has ats.salary.view
      if (canViewSalary && (currentSalaryInput.trim() || expectedSalaryInput.trim() || salaryRecord)) {
        const curSal = parseIndianSalary(currentSalaryInput);
        const expSal = parseIndianSalary(expectedSalaryInput);
        wb.set(
          doc(db, paths.candidateSalaryDoc(candidate.id)),
          {
            companyId,
            candidateId: candidate.id,
            ownerId: candidate.ownerId,
            ...(candidate.teamId ? { teamId: candidate.teamId } : {}),
            ...(candidate.departmentId ? { departmentId: candidate.departmentId } : {}),
            currentSalaryText: curSal.originalText,
            currentSalaryAnnualInr: curSal.annualInr,
            expectedSalaryText: expSal.originalText,
            expectedSalaryAnnualInr: expSal.annualInr,
            updatedAt: nowIso,
          },
          { merge: true }
        );
      }

      // Refresh inverted search index with updated skills & metadata
      const idxBuilt = buildResumeSearchIndex(resumeTextDoc?.rawText || '', {
        name: name.trim(),
        skills,
        currentCompany: currentCompany.trim(),
        currentDesignation: currentDesignation.trim(),
        currentLocation: currentLocation.trim(),
        industry: industry.trim(),
      });
      wb.set(
        doc(db, paths.searchIndexDoc(candidate.id)),
        {
          companyId,
          candidateId: candidate.id,
          ownerId: candidate.ownerId,
          ...(candidate.teamId ? { teamId: candidate.teamId } : {}),
          ...(candidate.departmentId ? { departmentId: candidate.departmentId } : {}),
          ...idxBuilt,
          updatedAt: nowIso,
        },
        { merge: true }
      );

      if (cleanEmail) {
        const emKey = await computeDedupeKeyHash('email_hash', cleanEmail);
        wb.set(doc(db, paths.dedupeDoc(emKey)), {
          companyId,
          keyHash: emKey,
          kind: 'email_hash',
          createdAt: nowIso,
        });
      }
      if (cleanPhone) {
        const phDigits = normalizeIndianPhoneDigits(cleanPhone);
        if (phDigits) {
          const phKey = await computeDedupeKeyHash('phone_hash', phDigits);
          wb.set(doc(db, paths.dedupeDoc(phKey)), {
            companyId,
            keyHash: phKey,
            kind: 'phone_hash',
            createdAt: nowIso,
          });
        }
      }

      await wb.commit();
      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: 'ats.candidate.updated',
        resourceType: 'ats_candidate',
        resourceId: candidate.id,
        summary: `Updated candidate profile for ${name.trim()}.`,
      });
      setSaveNotice('Changes saved.');
    } catch (err) {
      console.error('[Vakya Save Candidate]', err);
      setSaveNotice('Could not save changes. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadCandidateDocuments = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || !canUpload) return;
    if (!docType) {
      setDocMessage('Please choose a Document Type before selecting files.');
      return;
    }
    if (docType === 'Other' && !customDocTypeName.trim()) {
      setDocMessage('Please enter a name for this document type.');
      return;
    }

    setDocUploading(true);
    setDocMessage('');
    const isSensitive = docType === 'PAN Card' || docType === 'Aadhaar Card';
    let uploadedCount = 0;

    try {
      for (const file of Array.from(fileList)) {
        if (!isAllowedCandidateDocFileName(file.name)) {
          setDocMessage(`${file.name} is not an allowed document type (PDF, JPG, PNG, DOC, DOCX).`);
          continue;
        }
        if (file.size > MAX_ATS_FILE_BYTES) {
          const mb = (file.size / (1024 * 1024)).toFixed(1);
          setDocMessage(`${file.name} is ${mb} MB, the maximum is 2 MB.`);
          continue;
        }

        const docRef = doc(collection(db, paths.candidateDocuments(candidate.id)));
        const existingSameType = docsList.filter((d) => d.documentType === docType).length;
        const version = existingSameType + 1;
        const safeName = file.name.replace(/[\\/#?%*:|"<>]/g, '_').trim();
        const storagePath = paths.storageCandidateDoc(candidate.id, docRef.id, version, safeName);
        const nowIso = new Date().toISOString();

        await uploadBytes(storageRef(storage, storagePath), file, {
          contentType: file.type || 'application/octet-stream',
          customMetadata: {
            ownerId: candidate.ownerId,
            teamId: candidate.teamId || '',
            departmentId: candidate.departmentId || '',
            isSensitive: isSensitive ? 'true' : 'false',
          },
        });

        await setDoc(docRef, {
          companyId,
          candidateId: candidate.id,
          ownerId: candidate.ownerId,
          ...(candidate.teamId ? { teamId: candidate.teamId } : {}),
          ...(candidate.departmentId ? { departmentId: candidate.departmentId } : {}),
          documentType: docType,
          ...(docType === 'Other' ? { customTypeName: customDocTypeName.trim() } : {}),
          isSensitive,
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          sizeBytes: file.size,
          version,
          storagePath,
          uploadedBy: currentUser.uid,
          uploadedByName: currentUser.name,
          createdAt: nowIso,
        });

        // Update non-PII restrictedDocTypes marker so unauthorized viewers still see 'Restricted' rows
        if (isSensitive) {
          const nextRestricted = Array.from(new Set([...(candidate.restrictedDocTypes || []), docType]));
          await setDoc(
            doc(db, paths.candidateDoc(candidate.id)),
            { restrictedDocTypes: nextRestricted, updatedAt: nowIso },
            { merge: true }
          );
        }

        await writeAtsAuditLog({
          companyId,
          actorUid: currentUser.uid,
          actorEmail: currentUser.email,
          action: 'ats.document.uploaded',
          resourceType: 'ats_candidate_document',
          resourceId: docRef.id,
          summary: `Uploaded ${docType}${docType === 'Other' ? ` (${customDocTypeName.trim()})` : ''} for ${candidate.name}.`,
        });
        uploadedCount++;
      }

      if (uploadedCount > 0) {
        setDocMessage(`Uploaded ${uploadedCount} document(s).`);
        setDocType('');
        setCustomDocTypeName('');
      }
    } catch (err) {
      console.error('[Vakya Candidate Doc Upload]', err);
      setDocMessage('Unable to upload document right now. Please try again.');
    } finally {
      setDocUploading(false);
    }
  };

  const handleViewOrDownloadDoc = async (docItem: AtsCandidateDocumentRecord, mode: 'view' | 'download') => {
    try {
      const blob = await getBlob(storageRef(storage, docItem.storagePath));
      if (mode === 'download') {
        triggerBlobDownload(blob, docItem.fileName);
      } else {
        const url = URL.createObjectURL(blob);
        setPreviewDocModal({
          title: `${docItem.documentType === 'Other' ? docItem.customTypeName || 'Document' : docItem.documentType} — ${docItem.fileName}`,
          url,
          mime: docItem.mimeType,
        });
      }

      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: mode === 'view' ? 'ats.document.viewed' : 'ats.document.downloaded',
        resourceType: 'ats_candidate_document',
        resourceId: docItem.id,
        summary: `${mode === 'view' ? 'Viewed' : 'Downloaded'} ${docItem.isSensitive ? 'sensitive ' : ''}${docItem.documentType} (${docItem.fileName}) for ${candidate.name}.`,
      });
    } catch {
      setDocMessage('You do not have permission to open this document or it is temporarily unavailable.');
    }
  };

  const suggestedReq = useMemo(
    () => requirements.find((r) => r.id === candidate.suggestedRequirementId),
    [requirements, candidate.suggestedRequirementId]
  );

  const allVersions = useMemo(() => {
    const list: AtsResumeVersion[] = [];
    if (candidate.currentResume) list.push(candidate.currentResume);
    if (candidate.previousResumes?.length) list.push(...candidate.previousResumes);
    return list;
  }, [candidate.currentResume, candidate.previousResumes]);

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-950/35 backdrop-blur-[1px]">
      <div
        role="dialog"
        aria-label={`${candidate.name} resume and details`}
        className="w-full max-w-2xl h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col"
      >
        {/* Top Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                {candidate.name}
              </h2>
              {candidate.isIncomplete && (
                <span className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Incomplete
                </span>
              )}
              {candidate.doNotContact && (
                <span className="inline-flex items-center gap-1 rounded bg-red-50 dark:bg-red-950/60 px-2 py-0.5 text-[11px] font-medium text-red-700 dark:text-red-300">
                  <Ban className="h-3 w-3" />
                  Do Not Contact
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
              {[candidate.currentDesignation, candidate.currentCompany, candidate.currentLocation]
                .filter(Boolean)
                .join(' · ') || 'Details can be edited inline below'}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onHireAsEmployee && !readOnly && (
              <button
                type="button"
                onClick={() => onHireAsEmployee(candidate)}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 px-2.5 py-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Hire as employee
              </button>
            )}
            {onFindSimilar && (
              <button
                type="button"
                onClick={() => onFindSimilar(candidate)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#0F294A] dark:text-sky-400" />
                Find similar
              </button>
            )}
            {candidate.currentResume && (
              <button
                type="button"
                onClick={() => void handleDownloadResumeVersion(candidate.currentResume!)}
                className="inline-flex items-center gap-1 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
              >
                <Download className="h-3.5 w-3.5" />
                Download Original
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close candidate panel"
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Section Tabs */}
        <div className="px-5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-5 text-xs font-medium">
          {[
            { id: 'resume', label: 'Resume Preview' },
            { id: 'details', label: 'Details & Notes' },
            { id: 'documents', label: `Documents (${docsList.length + (!canViewSensitiveDocs ? (candidate.restrictedDocTypes?.length || 0) : 0)})` },
            { id: 'versions', label: `Versions (${allVersions.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id as typeof activeTab)}
              className={`py-2.5 border-b-2 transition-colors ${
                activeTab === t.id
                  ? 'border-[#0F294A] dark:border-sky-400 text-[#0F294A] dark:text-sky-400 font-semibold'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {saveNotice && (
          <div className="mx-5 mt-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-3 py-2 text-xs text-slate-700 dark:text-slate-200 flex items-center justify-between">
            <span>{saveNotice}</span>
            <button type="button" onClick={() => setSaveNotice('')} className="text-slate-400 hover:text-slate-600">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Hidden input for attaching single resume */}
        <input
          ref={attachResumeInputRef}
          type="file"
          accept=".pdf,.doc,.docx"
          className="hidden"
          onChange={(e) => {
            void handleAttachSingleResume(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {/* TAB 1: RESUME PREVIEW */}
          {activeTab === 'resume' && (
            <div className="space-y-4">
              {!candidate.currentResume || candidate.resumeStatus === 'no_resume' ? (
                <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center space-y-3">
                  <FileText className="mx-auto h-8 w-8 text-slate-400" />
                  <div>
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                      No resume attached
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Upload a PDF, DOC, or DOCX file (up to 2 MB) to preview and search inside this candidate&apos;s resume.
                    </p>
                  </div>
                  {canUpload && (
                    <button
                      type="button"
                      disabled={attachingResume}
                      onClick={() => attachResumeInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 text-xs font-medium text-white"
                    >
                      {attachingResume ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                      {attachingResume ? 'Uploading...' : 'Upload Resume'}
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="text-slate-600 dark:text-slate-300 truncate">
                      <span className="font-semibold">{candidate.currentResume.fileName}</span>{' '}
                      <span className="text-slate-400">
                        (v{candidate.currentResume.version} · {formatDateIndia(candidate.currentResume.uploadedAt)})
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {pdfPreviewUrl && resumeTextDoc?.rawText && (
                        <button
                          type="button"
                          onClick={() => setShowHighlightedTextMode((v) => !v)}
                          className="rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          {showHighlightedTextMode ? 'Show Original PDF' : 'Show Highlighted Text'}
                        </button>
                      )}
                      {canUpload && (
                        <button
                          type="button"
                          disabled={attachingResume}
                          onClick={() => attachResumeInputRef.current?.click()}
                          className="rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          {attachingResume ? 'Uploading...' : 'Upload New Version'}
                        </button>
                      )}
                    </div>
                  </div>

                  {candidate.resumeStatus === 'scanned_no_text' && (
                    <div className="flex items-center gap-2 rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span>
                        Scanned PDF (image only) — searchable text could not be extracted, original file is preserved below.
                      </span>
                    </div>
                  )}

                  {candidate.resumeStatus === 'unreadable_doc' && (
                    <div className="flex items-center gap-2 rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span>
                        Unreadable legacy .doc file — use &ldquo;Download Original&rdquo; above to open the untouched file in Word.
                      </span>
                    </div>
                  )}

                  {/* Embedded Original PDF OR Faithful Structured Text Preview with Highlighted Keywords */}
                  {pdfLoading ? (
                    <div className="h-96 flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                      <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
                    </div>
                  ) : pdfPreviewUrl && !showHighlightedTextMode ? (
                    <iframe
                      src={pdfPreviewUrl}
                      title={`${candidate.name} Original Resume`}
                      className="w-full h-[540px] rounded-lg border border-slate-200 dark:border-slate-800 bg-white"
                    />
                  ) : resumeTextDoc?.rawText ? (
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 p-5 space-y-3">
                      {highlightTerms.length > 0 && (
                        <div className="pb-2 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
                          Highlighting matched keywords: <strong>{highlightTerms.join(', ')}</strong>
                        </div>
                      )}
                      {renderHighlightedParagraphs(resumeTextDoc.rawText, highlightTerms)}
                    </div>
                  ) : (
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-6 text-center text-xs text-slate-500">
                      {candidate.resumeStatus === 'reading'
                        ? 'Reading resume text in the background...'
                        : 'Click "Download Original" to view the untouched resume file.'}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* TAB 2: INLINE EDITABLE DETAILS & NOTES */}
          {activeTab === 'details' && (
            <form onSubmit={(e) => void handleSaveDetails(e)} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">Full Name *</label>
                  <input
                    type="text"
                    required
                    disabled={!canEdit}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">Primary Email</label>
                  <input
                    type="email"
                    disabled={!canEdit}
                    value={primaryEmail}
                    onChange={(e) => setPrimaryEmail(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">Primary Phone</label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={primaryPhone}
                    onChange={(e) => setPrimaryPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">Current Location</label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={currentLocation}
                    onChange={(e) => setCurrentLocation(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">Preferred Locations</label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={preferredLocationsText}
                    onChange={(e) => setPreferredLocationsText(e.target.value)}
                    placeholder="Bengaluru, Hyderabad, Remote"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">Total Experience</label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={experienceText}
                    onChange={(e) => setExperienceText(e.target.value)}
                    placeholder="5.5 years"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">Current Company</label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={currentCompany}
                    onChange={(e) => setCurrentCompany(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">Current Designation</label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={currentDesignation}
                    onChange={(e) => setCurrentDesignation(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">Industry</label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={industry}
                    onChange={(e) => setIndustry(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">Notice Period</label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={noticePeriodText}
                    onChange={(e) => setNoticePeriodText(e.target.value)}
                    placeholder="Immediate, 30 days, 2 months"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                </div>
              </div>

              {/* Alternate Emails & Alternate Phones */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <div className="space-y-2">
                  <span className="font-medium text-slate-600 dark:text-slate-300 block">Alternate Emails</span>
                  <div className="flex flex-wrap gap-1.5">
                    {alternateEmails.length === 0 && <span className="text-slate-400">None</span>}
                    {alternateEmails.map((em) => (
                      <span
                        key={em}
                        className="inline-flex items-center gap-1 rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5"
                      >
                        {em}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => setAlternateEmails((p) => p.filter((x) => x !== em))}
                            aria-label={`Remove ${em}`}
                          >
                            <X className="h-3 w-3 text-slate-400 hover:text-red-500" />
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                  {canEdit && (
                    <div className="flex gap-1.5">
                      <input
                        type="email"
                        value={newAltEmail}
                        onChange={(e) => setNewAltEmail(e.target.value)}
                        placeholder="Add alternate email"
                        className="flex-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const v = newAltEmail.trim().toLowerCase();
                          if (v && !alternateEmails.includes(v)) {
                            setAlternateEmails((p) => [...p, v]);
                            setNewAltEmail('');
                          }
                        }}
                        className="rounded border border-slate-300 dark:border-slate-700 px-2 py-1 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <span className="font-medium text-slate-600 dark:text-slate-300 block">Alternate Phones</span>
                  <div className="flex flex-wrap gap-1.5">
                    {alternatePhones.length === 0 && <span className="text-slate-400">None</span>}
                    {alternatePhones.map((ph) => (
                      <span
                        key={ph}
                        className="inline-flex items-center gap-1 rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5"
                      >
                        {ph}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => setAlternatePhones((p) => p.filter((x) => x !== ph))}
                            aria-label={`Remove ${ph}`}
                          >
                            <X className="h-3 w-3 text-slate-400 hover:text-red-500" />
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                  {canEdit && (
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={newAltPhone}
                        onChange={(e) => setNewAltPhone(e.target.value)}
                        placeholder="Add alternate phone"
                        className="flex-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const v = newAltPhone.trim();
                          if (v && !alternatePhones.includes(v)) {
                            setAlternatePhones((p) => [...p, v]);
                            setNewAltPhone('');
                          }
                        }}
                        className="rounded border border-slate-300 dark:border-slate-700 px-2 py-1 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Key Skills (comma separated)
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={skillsText}
                  onChange={(e) => setSkillsText(e.target.value)}
                  placeholder="Java, Spring Boot, React, SQL"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                />
              </div>

              {/* Split Salary Section (ONLY rendered when user has ats.salary.view) */}
              {canViewSalary ? (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800 dark:text-slate-100">
                      Compensation (Restricted — INR)
                    </span>
                    {salaryRecord?.currentSalaryAnnualInr != null && (
                      <span className="text-[11px] text-slate-500">
                        Normalized: {formatINR(salaryRecord.currentSalaryAnnualInr)} / yr
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Current Salary
                      </label>
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={currentSalaryInput}
                        onChange={(e) => setCurrentSalaryInput(e.target.value)}
                        placeholder="e.g. 12 LPA or 12,00,000"
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Expected Salary
                      </label>
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={expectedSalaryInput}
                        onChange={(e) => setExpectedSalaryInput(e.target.value)}
                        placeholder="e.g. 16 LPA"
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 px-3 py-2 text-slate-500">
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                  <span>Salary fields are restricted to authorized roles.</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Applied Job Title
                  </label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={appliedJobTitle}
                    onChange={(e) => setAppliedJobTitle(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                  {suggestedReq && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      Suggested requirement match: <strong>{suggestedReq.jobId} — {suggestedReq.title}</strong>
                    </p>
                  )}
                </div>
                <div className="flex items-center pt-5">
                  <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-200">
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={doNotContact}
                      onChange={(e) => setDoNotContact(e.target.checked)}
                    />
                    <span className="font-medium">Mark as &ldquo;Do Not Contact&rdquo;</span>
                  </label>
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">Recruiter Notes</label>
                <textarea
                  rows={4}
                  disabled={!canEdit}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Add screening notes, availability, or location preferences..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                />
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-400">
                <span>
                  Uploaded by {candidate.uploadedByName || 'Team Member'} on {formatDateIndia(candidate.createdAt)}
                  {candidate.uploadBatchName ? ` · ${candidate.uploadBatchName}` : ''}
                </span>
                {canEdit && (
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
                  >
                    {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                    {saving ? 'Saving...' : 'Save Changes'}
                  </button>
                )}
              </div>
            </form>
          )}

          {/* TAB 3: CANDIDATE DOCUMENTS */}
          {activeTab === 'documents' && (
            <div className="space-y-4 text-xs">
              {canUpload && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-3">
                  <p className="font-semibold text-slate-800 dark:text-slate-100">Upload Candidate Document</p>
                  <p className="text-[11px] text-slate-500">
                    Choose the Document Type first, then select one or more files (PDF, JPG, PNG, DOC, DOCX up to 2 MB each). PAN Card and Aadhaar Card are restricted to authorized roles only and are never indexed for search.
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                        1. Document Type *
                      </label>
                      <select
                        value={docType}
                        onChange={(e) => setDocType(e.target.value as AtsCandidateDocType | '')}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                      >
                        <option value="">-- Select Document Type --</option>
                        <option value="Resume">Resume</option>
                        <option value="PAN Card">PAN Card (Restricted)</option>
                        <option value="Aadhaar Card">Aadhaar Card (Restricted)</option>
                        <option value="RTR">RTR (Right to Represent)</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>
                    {docType === 'Other' && (
                      <div>
                        <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Custom Document Name *
                        </label>
                        <input
                          type="text"
                          value={customDocTypeName}
                          onChange={(e) => setCustomDocTypeName(e.target.value)}
                          placeholder="e.g. Relieving Letter, Payslip"
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                        />
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-3">
                    <label
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium ${
                        docType && (docType !== 'Other' || customDocTypeName.trim())
                          ? 'cursor-pointer bg-[#0F294A] dark:bg-sky-600 text-white hover:opacity-90'
                          : 'cursor-not-allowed bg-slate-200 dark:bg-slate-800 text-slate-400'
                      }`}
                    >
                      {docUploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                      {docUploading ? 'Uploading...' : '2. Select File(s) to Upload'}
                      <input
                        type="file"
                        multiple
                        disabled={!docType || (docType === 'Other' && !customDocTypeName.trim()) || docUploading}
                        accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
                        className="hidden"
                        onChange={(e) => {
                          void handleUploadCandidateDocuments(e.target.files);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    {docMessage && <span className="text-slate-600 dark:text-slate-300">{docMessage}</span>}
                  </div>
                </div>
              )}

              {/* Documents List */}
              <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
                {/* Restricted placeholders for users without ats.documents.view_sensitive */}
                {!canViewSensitiveDocs &&
                  (candidate.restrictedDocTypes || []).map((label) => (
                    <div
                      key={`restricted-${label}`}
                      className="flex items-center justify-between gap-3 px-3.5 py-3 bg-slate-50/60 dark:bg-slate-900/40"
                    >
                      <div className="flex items-center gap-2.5">
                        <Lock className="h-4 w-4 text-slate-400 shrink-0" />
                        <div>
                          <p className="font-medium text-slate-700 dark:text-slate-300">{label}</p>
                          <p className="text-[11px] text-slate-400">Protected identity document</p>
                        </div>
                      </div>
                      <span className="rounded bg-slate-200 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        Restricted
                      </span>
                    </div>
                  ))}

                {docsList.map((d) => (
                  <div key={d.id} className="flex items-center justify-between gap-3 px-3.5 py-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {d.documentType === 'Other' ? d.customTypeName || 'Other Document' : d.documentType}
                        </span>
                        {d.isSensitive && (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-50 dark:bg-amber-950/60 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300">
                            <Lock className="h-2.5 w-2.5" />
                            Sensitive
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 truncate">
                        {d.fileName} · v{d.version} · {formatDateIndia(d.createdAt)} · {d.uploadedByName || 'Member'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleViewOrDownloadDoc(d, 'view')}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <Eye className="h-3 w-3" />
                        View
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleViewOrDownloadDoc(d, 'download')}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <Download className="h-3 w-3" />
                        Download
                      </button>
                    </div>
                  </div>
                ))}

                {docsList.length === 0 &&
                  (canViewSensitiveDocs || !(candidate.restrictedDocTypes?.length)) && (
                    <p className="py-8 text-center text-slate-500">
                      No additional documents uploaded for this candidate yet.
                    </p>
                  )}
              </div>
            </div>
          )}

          {/* TAB 4: RESUME VERSION HISTORY */}
          {activeTab === 'versions' && (
            <div className="space-y-3 text-xs">
              {allVersions.length === 0 ? (
                <p className="py-8 text-center text-slate-500">No resume versions on file yet.</p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
                  {allVersions.map((ver, idx) => (
                    <div key={`${ver.version}-${ver.sha256}`} className="flex items-center justify-between gap-3 px-3.5 py-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <History className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            v{ver.version} — {ver.fileName}
                          </span>
                          {idx === 0 && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                              <Check className="h-2.5 w-2.5" />
                              Current
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          Uploaded {formatDateIndia(ver.uploadedAt)} by {ver.uploadedByName || 'Team Member'} ·{' '}
                          {(ver.sizeBytes / 1024).toFixed(0)} KB
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDownloadResumeVersion(ver)}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
                      >
                        <Download className="h-3 w-3" />
                        Download
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Inline Document Lightbox Preview */}
      {previewDocModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-3xl rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold truncate">{previewDocModal.title}</span>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(previewDocModal.url);
                  setPreviewDocModal(null);
                }}
                className="rounded p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto p-4 bg-slate-50 dark:bg-slate-950 flex items-center justify-center">
              {previewDocModal.mime.startsWith('image/') ? (
                <img src={previewDocModal.url} alt={previewDocModal.title} className="max-h-[75vh] object-contain" />
              ) : (
                <iframe src={previewDocModal.url} title={previewDocModal.title} className="w-full h-[75vh] bg-white rounded" />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
