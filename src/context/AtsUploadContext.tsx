import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { ref as storageRef, uploadBytesResumable } from 'firebase/storage';
import { CheckCircle2, FileUp, Loader2, X } from 'lucide-react';
import { db, storage } from '../lib/firebase';
import { writeAtsAuditLog } from '../lib/atsAudit';
import {
  computeCandidateIncomplete,
  computeDedupeKeyHash,
  computeSha256Hex,
  deriveCandidateNameFromFilename,
  extractEmails,
  extractPhones,
  isResumeFileName,
  MAX_ATS_FILE_BYTES,
  normalizeIndianPhoneDigits,
  normalizeResumeFilename,
} from '../lib/atsParser';
import { resumeWorkerPool, unpackResumeZip } from '../lib/atsResumeExtractor';
import { buildResumeSearchIndex, MAX_RESUME_TEXT_CHARS } from '../lib/atsSearchEngine';
import {
  atsPaths,
  type AtsCandidateRecord,
  type AtsResumeVersion,
  type AtsUploadBatchRecord,
  type ResumeExtractionStatus,
} from '../types/ats';
import type { AuthClaims, CompanyUserRecord } from '../types/vakya';

export type BulkFileStatus =
  | 'queued'
  | 'uploading'
  | 'reading'
  | 'done'
  | 'duplicate_skipped'
  | 'updated_version'
  | 'skipped_not_resume'
  | 'skipped_too_large'
  | 'awaiting_duplicate_choice'
  | 'failed';

export interface BulkUploadFileItem {
  id: string;
  file?: File;
  fileName: string;
  sizeBytes: number;
  progress: number;
  status: BulkFileStatus;
  message?: string;
  candidateId?: string;
  isIncomplete?: boolean;
}

export interface BulkUploadSummary {
  batchId: string;
  batchName: string;
  uploaded: number;
  duplicatesSkipped: number;
  updatedVersions: number;
  incomplete: number;
  failed: number;
  skippedInvalid: number;
  createdCandidateIds: string[];
}

export interface PendingDuplicateChoice {
  itemId: string;
  file: File;
  fileSha256: string;
  extractedText: string;
  extractionStatus: ResumeExtractionStatus;
  pageCount: number;
  matchedCandidate: AtsCandidateRecord;
  matchReason: string;
}

interface AtsUploadContextValue {
  isModalOpen: boolean;
  openUploadModal: () => void;
  closeUploadModal: () => void;
  items: BulkUploadFileItem[];
  summary: BulkUploadSummary | null;
  isUploading: boolean;
  pendingDuplicate: PendingDuplicateChoice | null;
  startUpload: (inputFiles: File[], opts?: { batchLabel?: string }) => Promise<void>;
  retryItem: (itemId: string) => Promise<void>;
  retryAllFailed: () => Promise<void>;
  resolvePendingDuplicate: (action: 'update_version' | 'keep_both' | 'skip') => Promise<void>;
  clearSession: () => void;
  registerCandidatesSnapshot: (candidates: AtsCandidateRecord[]) => void;
  onViewUploadedCandidatesRef: React.MutableRefObject<((batchId: string) => void) | null>;
}

const AtsUploadContext = createContext<AtsUploadContextValue | null>(null);

const MAX_FILES_PER_BATCH = 200;
const PARALLEL_UPLOAD_LIMIT = 8;
const MAX_UPLOAD_RETRIES = 3;

function sanitizeStorageFileName(fileName: string): string {
  return fileName.replace(/[\\/#?%*:|"<>]/g, '_').trim() || 'resume.pdf';
}

function uploadWithRetry(
  path: string,
  file: File,
  metadata: Record<string, string>,
  onProgress: (pct: number) => void
): Promise<void> {
  const attemptUpload = (attempt: number): Promise<void> =>
    new Promise((resolve, reject) => {
      const task = uploadBytesResumable(storageRef(storage, path), file, {
        contentType: file.type || 'application/octet-stream',
        customMetadata: metadata,
      });
      task.on(
        'state_changed',
        (snap) => {
          if (snap.totalBytes > 0) {
            onProgress(Math.round((snap.bytesTransferred / snap.totalBytes) * 100));
          }
        },
        (err) => {
          if (attempt < MAX_UPLOAD_RETRIES) {
            const delayMs = 600 * Math.pow(2, attempt - 1);
            window.setTimeout(() => {
              void attemptUpload(attempt + 1).then(resolve, reject);
            }, delayMs);
          } else {
            reject(err);
          }
        },
        () => {
          onProgress(100);
          resolve();
        }
      );
    });

  return attemptUpload(1);
}

interface AtsUploadProviderProps {
  companyId: string;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  children: React.ReactNode;
}

export const AtsUploadProvider: React.FC<AtsUploadProviderProps> = ({
  companyId,
  claims,
  currentUser,
  readOnly,
  children,
}) => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [items, setItems] = useState<BulkUploadFileItem[]>([]);
  const [summary, setSummary] = useState<BulkUploadSummary | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [pendingDuplicate, setPendingDuplicate] = useState<PendingDuplicateChoice | null>(null);
  const [showFloatingBar, setShowFloatingBar] = useState(false);

  const candidatesRef = useRef<AtsCandidateRecord[]>([]);
  const onViewUploadedCandidatesRef = useRef<((batchId: string) => void) | null>(null);
  const pendingResolverRef = useRef<((action: 'update_version' | 'keep_both' | 'skip') => void) | null>(null);

  const registerCandidatesSnapshot = useCallback((cands: AtsCandidateRecord[]) => {
    candidatesRef.current = cands;
  }, []);

  // Warn before closing tab if uploads are actively running
  useEffect(() => {
    if (!isUploading) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = 'Resumes are still uploading. Leaving now may cancel unfinished uploads.';
      return e.returnValue;
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isUploading]);

  const updateItem = useCallback((id: string, patch: Partial<BulkUploadFileItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  }, []);

  const resolvePendingDuplicate = useCallback(async (action: 'update_version' | 'keep_both' | 'skip') => {
    const fn = pendingResolverRef.current;
    pendingResolverRef.current = null;
    setPendingDuplicate(null);
    if (fn) fn(action);
  }, []);

  const runBatchUpload = useCallback(
    async (rawInputFiles: File[], opts?: { batchLabel?: string; existingItemsToRetry?: BulkUploadFileItem[] }) => {
      if (!companyId || readOnly) return;

      // 1. Expand ZIP files automatically and collect valid/invalid entries
      const expandedFiles: File[] = [];
      const nonResumeSkipped: BulkUploadFileItem[] = [];

      for (const f of rawInputFiles) {
        if (f.name.toLowerCase().endsWith('.zip')) {
          try {
            const unpacked = await unpackResumeZip(f);
            expandedFiles.push(...unpacked.resumes);
            for (const skippedName of unpacked.skippedNonResumes) {
              nonResumeSkipped.push({
                id: `skip_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                fileName: skippedName,
                sizeBytes: 0,
                progress: 100,
                status: 'skipped_not_resume',
                message: 'Skipped (not a resume)',
              });
            }
          } catch {
            nonResumeSkipped.push({
              id: `skip_zip_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
              fileName: f.name,
              sizeBytes: f.size,
              progress: 100,
              status: 'failed',
              message: 'Could not open this ZIP archive.',
            });
          }
        } else if (!isResumeFileName(f.name)) {
          nonResumeSkipped.push({
            id: `skip_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            fileName: f.name,
            sizeBytes: f.size,
            progress: 100,
            status: 'skipped_not_resume',
            message: 'Skipped (not a resume)',
          });
        } else {
          expandedFiles.push(f);
        }
      }

      // Enforce 200 files max per batch
      const acceptedFiles = expandedFiles.slice(0, MAX_FILES_PER_BATCH);
      const overflowSkipped: BulkUploadFileItem[] = expandedFiles.slice(MAX_FILES_PER_BATCH).map((f) => ({
        id: `over_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        fileName: f.name,
        sizeBytes: f.size,
        progress: 0,
        status: 'failed',
        message: `Maximum ${MAX_FILES_PER_BATCH} resumes per batch. Upload remaining files in a second batch.`,
      }));

      // Validate 2 MB size cap
      const validQueueItems: BulkUploadFileItem[] = [];
      const oversizedItems: BulkUploadFileItem[] = [];

      for (const f of acceptedFiles) {
        if (f.size > MAX_ATS_FILE_BYTES) {
          const mb = (f.size / (1024 * 1024)).toFixed(1);
          oversizedItems.push({
            id: `big_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            fileName: f.name,
            sizeBytes: f.size,
            progress: 0,
            status: 'skipped_too_large',
            message: `${f.name} is ${mb} MB, the maximum is 2 MB`,
          });
        } else if (f.size === 0) {
          oversizedItems.push({
            id: `empty_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            fileName: f.name,
            sizeBytes: 0,
            progress: 0,
            status: 'failed',
            message: `${f.name} is empty and cannot be uploaded.`,
          });
        } else {
          validQueueItems.push({
            id: `up_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            file: f,
            fileName: f.name,
            sizeBytes: f.size,
            progress: 0,
            status: 'queued',
          });
        }
      }

      const allInitialItems = [...validQueueItems, ...oversizedItems, ...nonResumeSkipped, ...overflowSkipped];
      if (!opts?.existingItemsToRetry) {
        setItems(allInitialItems);
        setSummary(null);
      }
      setShowFloatingBar(true);

      if (validQueueItems.length === 0) {
        return;
      }

      setIsUploading(true);
      const paths = atsPaths(companyId);
      const batchRef = doc(collection(db, paths.uploadBatches));
      const batchId = batchRef.id;
      const nowLabel = new Date().toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
      const batchName = opts?.batchLabel || `Resume Batch (${nowLabel})`;
      const isSingleFileMode = validQueueItems.length === 1;

      const createdCandidateIds: string[] = [];
      let uploadedCount = 0;
      let duplicateSkippedCount = 0;
      let updatedVersionCount = 0;
      let incompleteCount = 0;
      let failedCount = overflowSkipped.length;

      // Track hashes & normalized names processed inside this same batch to catch intra-batch duplicates
      const seenHashesInBatch = new Set<string>();
      const visibleCandidates = [...candidatesRef.current];

      // Background extraction promise queue (4 worker threads run concurrently without stalling upload slots)
      const postExtractionTasks: Promise<void>[] = [];

      const processSingleItem = async (item: BulkUploadFileItem) => {
        const file = item.file;
        if (!file) return;

        try {
          updateItem(item.id, { status: 'uploading', progress: 5, message: 'Checking for duplicates...' });
          const buffer = await file.arrayBuffer();
          const sha256 = await computeSha256Hex(buffer);

          if (seenHashesInBatch.has(sha256)) {
            duplicateSkippedCount++;
            updateItem(item.id, {
              status: 'duplicate_skipped',
              progress: 100,
              message: 'Duplicate skipped (identical file already in this batch)',
            });
            return;
          }
          seenHashesInBatch.add(sha256);

          const fileDedupeKey = await computeDedupeKeyHash('file_sha256', sha256);
          const ownSameHash = visibleCandidates.find((c) => !c.isSoftDeleted && c.fileSha256 === sha256);

          if (ownSameHash) {
            duplicateSkippedCount++;
            updateItem(item.id, {
              status: 'duplicate_skipped',
              progress: 100,
              candidateId: ownSameHash.id,
              message: 'Duplicate skipped',
            });
            return;
          }

          // Blind company-wide check via dedupeIndex (reveals ZERO owner info, notes, salary, or docs)
          try {
            const dedupeSnap = await getDoc(doc(db, paths.dedupeDoc(fileDedupeKey)));
            if (dedupeSnap.exists()) {
              duplicateSkippedCount++;
              updateItem(item.id, {
                status: 'duplicate_skipped',
                progress: 100,
                message: 'This candidate already exists in your company database',
              });
              return;
            }
          } catch {
            // If dedupe lookup fails due to transient error, continue safely
          }

          const normFileName = normalizeResumeFilename(file.name);
          const ownSameFilename = visibleCandidates.find(
            (c) => !c.isSoftDeleted && c.normalizedFileName && c.normalizedFileName === normFileName
          );

          const safeFileName = sanitizeStorageFileName(file.name);
          const nowIso = new Date().toISOString();
          const scopeMeta = {
            ownerId: currentUser.uid,
            teamId: claims.teamId || '',
            departmentId: claims.departmentId || '',
          };

          let targetCandId: string;
          let targetVersion: number;
          let isVersionUpdate = false;
          let existingPrevResumes: AtsResumeVersion[] = [];

          if (ownSameFilename) {
            isVersionUpdate = true;
            targetCandId = ownSameFilename.id;
            const prevCurrent = ownSameFilename.currentResume;
            existingPrevResumes = prevCurrent
              ? [prevCurrent, ...(ownSameFilename.previousResumes || [])]
              : [...(ownSameFilename.previousResumes || [])];
            targetVersion = (prevCurrent?.version || 0) + 1;
          } else {
            const newRef = doc(collection(db, paths.candidates));
            targetCandId = newRef.id;
            targetVersion = 1;
          }

          const storagePath = paths.storageResume(targetCandId, targetVersion, safeFileName);
          updateItem(item.id, { status: 'uploading', progress: 12, message: 'Uploading original file...' });

          await uploadWithRetry(storagePath, file, scopeMeta, (pct) => {
            updateItem(item.id, { progress: Math.max(12, Math.min(85, Math.round(pct * 0.85))) });
          });

          const resumeVersion: AtsResumeVersion = {
            version: targetVersion,
            fileName: file.name,
            mimeType: file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream'),
            sizeBytes: file.size,
            sha256,
            storagePath,
            uploadedBy: currentUser.uid,
            uploadedByName: currentUser.name,
            uploadedAt: nowIso,
          };

          // Write immediate candidate record (with status 'reading') + blind dedupe key
          const wb = writeBatch(db);
          if (isVersionUpdate && ownSameFilename) {
            wb.set(
              doc(db, paths.candidateDoc(targetCandId)),
              {
                ...ownSameFilename,
                currentResume: resumeVersion,
                previousResumes: existingPrevResumes,
                fileSha256: sha256,
                resumeStatus: 'reading' as ResumeExtractionStatus,
                updatedAt: nowIso,
              },
              { merge: true }
            );
          } else {
            const newCand: Omit<AtsCandidateRecord, 'id'> = {
              companyId,
              name: deriveCandidateNameFromFilename(file.name),
              alternateEmails: [],
              alternatePhones: [],
              preferredLocations: [],
              keySkills: [],
              source: 'resume_upload',
              uploadedBy: currentUser.uid,
              uploadedByName: currentUser.name,
              ownerId: currentUser.uid,
              ...(claims.teamId ? { teamId: claims.teamId } : {}),
              ...(claims.departmentId ? { departmentId: claims.departmentId } : {}),
              uploadBatchId: batchId,
              uploadBatchName: batchName,
              isIncomplete: true,
              doNotContact: false,
              isSoftDeleted: false,
              resumeStatus: 'reading',
              currentResume: resumeVersion,
              previousResumes: [],
              normalizedFileName: normFileName,
              fileSha256: sha256,
              createdAt: nowIso,
              updatedAt: nowIso,
            };
            wb.set(doc(db, paths.candidateDoc(targetCandId)), newCand);
            visibleCandidates.push({ id: targetCandId, ...newCand });
          }

          wb.set(doc(db, paths.dedupeDoc(fileDedupeKey)), {
            companyId,
            keyHash: fileDedupeKey,
            kind: 'file_sha256',
            createdAt: nowIso,
          });
          await wb.commit();

          updateItem(item.id, {
            status: 'reading',
            progress: 90,
            candidateId: targetCandId,
            message: 'Reading & indexing resume...',
          });

          // Queue background worker extraction & indexing (4 workers in pool)
          const extractPromise = (async () => {
            try {
              const extracted = await resumeWorkerPool.extract(file.name, resumeVersion.mimeType, buffer);
              const safeText = (extracted.text || '').slice(0, MAX_RESUME_TEXT_CHARS);
              const emails = extractEmails(safeText);
              const phones = extractPhones(safeText);

              // Email / phone duplicate check across company & own scope (only for new candidates)
              if (!isVersionUpdate && (emails.primary || phones.primary)) {
                const emailKey = emails.primary
                  ? await computeDedupeKeyHash('email_hash', emails.primary)
                  : null;
                const phoneDigits = phones.primary ? normalizeIndianPhoneDigits(phones.primary) : '';
                const phoneKey = phoneDigits
                  ? await computeDedupeKeyHash('phone_hash', phoneDigits)
                  : null;

                // Check visible own-scope email/phone match
                const matchedVisible = visibleCandidates.find((c) => {
                  if (c.id === targetCandId || c.isSoftDeleted) return false;
                  const emailHit =
                    emails.primary &&
                    (c.primaryEmail?.toLowerCase() === emails.primary ||
                      c.alternateEmails?.some((ae) => ae.toLowerCase() === emails.primary));
                  const phoneHit =
                    phoneDigits &&
                    (normalizeIndianPhoneDigits(c.primaryPhone || '') === phoneDigits ||
                      c.alternatePhones?.some((ap) => normalizeIndianPhoneDigits(ap) === phoneDigits));
                  return Boolean(emailHit || phoneHit);
                });

                if (matchedVisible) {
                  let choice: 'update_version' | 'keep_both' | 'skip' = 'skip'; // Default Skip in bulk mode
                  if (isSingleFileMode) {
                    updateItem(item.id, {
                      status: 'awaiting_duplicate_choice',
                      message: `Possible duplicate of ${matchedVisible.name}`,
                    });
                    choice = await new Promise<'update_version' | 'keep_both' | 'skip'>((resolve) => {
                      pendingResolverRef.current = resolve;
                      setPendingDuplicate({
                        itemId: item.id,
                        file,
                        fileSha256: sha256,
                        extractedText: safeText,
                        extractionStatus: extracted.status,
                        pageCount: extracted.pageCount,
                        matchedCandidate: matchedVisible,
                        matchReason: emails.primary ? `Matching email (${emails.primary})` : `Matching phone (${phones.primary})`,
                      });
                    });
                  }

                  if (choice === 'skip') {
                    // Soft-remove the draft created for this skipped duplicate
                    try {
                      await setDoc(
                        doc(db, paths.candidateDoc(targetCandId)),
                        { isSoftDeleted: true, softDeletedAt: nowIso, updatedAt: new Date().toISOString() },
                        { merge: true }
                      );
                    } catch {
                      // Ignore
                    }
                    duplicateSkippedCount++;
                    updateItem(item.id, {
                      status: 'duplicate_skipped',
                      progress: 100,
                      message: 'Duplicate skipped (matching email/phone)',
                    });
                    return;
                  }

                  if (choice === 'update_version') {
                    // Attach uploaded resume version to matchedVisible and soft-delete draft
                    const nextV = (matchedVisible.currentResume?.version || 0) + 1;
                    const updatedPrev = matchedVisible.currentResume
                      ? [matchedVisible.currentResume, ...(matchedVisible.previousResumes || [])]
                      : [...(matchedVisible.previousResumes || [])];
                    const b2 = writeBatch(db);
                    b2.set(
                      doc(db, paths.candidateDoc(matchedVisible.id)),
                      {
                        currentResume: { ...resumeVersion, version: nextV },
                        previousResumes: updatedPrev,
                        fileSha256: sha256,
                        resumeStatus: extracted.status,
                        updatedAt: new Date().toISOString(),
                      },
                      { merge: true }
                    );
                    b2.set(
                      doc(db, paths.candidateDoc(targetCandId)),
                      { isSoftDeleted: true, softDeletedAt: nowIso, updatedAt: new Date().toISOString() },
                      { merge: true }
                    );
                    const idxBuilt = buildResumeSearchIndex(safeText, {
                      name: matchedVisible.name,
                      skills: matchedVisible.keySkills,
                      currentCompany: matchedVisible.currentCompany,
                      currentDesignation: matchedVisible.currentDesignation,
                      currentLocation: matchedVisible.currentLocation,
                    });
                    b2.set(doc(db, `${paths.candidateResumeTexts(matchedVisible.id)}/v${nextV}`), {
                      companyId,
                      candidateId: matchedVisible.id,
                      ownerId: matchedVisible.ownerId,
                      ...(matchedVisible.teamId ? { teamId: matchedVisible.teamId } : {}),
                      ...(matchedVisible.departmentId ? { departmentId: matchedVisible.departmentId } : {}),
                      version: nextV,
                      rawText: safeText,
                      lowercaseText: safeText.toLowerCase(),
                      extractionStatus: extracted.status,
                      pageCount: extracted.pageCount,
                      updatedAt: new Date().toISOString(),
                    });
                    b2.set(doc(db, paths.searchIndexDoc(matchedVisible.id)), {
                      companyId,
                      candidateId: matchedVisible.id,
                      ownerId: matchedVisible.ownerId,
                      ...(matchedVisible.teamId ? { teamId: matchedVisible.teamId } : {}),
                      ...(matchedVisible.departmentId ? { departmentId: matchedVisible.departmentId } : {}),
                      ...idxBuilt,
                      updatedAt: new Date().toISOString(),
                    });
                    await b2.commit();
                    updatedVersionCount++;
                    createdCandidateIds.push(matchedVisible.id);
                    updateItem(item.id, {
                      status: 'updated_version',
                      progress: 100,
                      candidateId: matchedVisible.id,
                      message: 'Updated version',
                    });
                    return;
                  }
                } else {
                  // Blind company-wide email/phone check against other recruiters' candidates
                  let existsElsewhere = false;
                  if (emailKey) {
                    const s = await getDoc(doc(db, paths.dedupeDoc(emailKey))).catch(() => null);
                    if (s?.exists()) existsElsewhere = true;
                  }
                  if (!existsElsewhere && phoneKey) {
                    const s = await getDoc(doc(db, paths.dedupeDoc(phoneKey))).catch(() => null);
                    if (s?.exists()) existsElsewhere = true;
                  }
                  if (existsElsewhere) {
                    // Clean up draft so zero duplicate exists, and show exact blind message
                    await deleteDoc(doc(db, paths.candidateDoc(targetCandId))).catch(async () => {
                      await setDoc(
                        doc(db, paths.candidateDoc(targetCandId)),
                        { isSoftDeleted: true, softDeletedAt: nowIso, updatedAt: new Date().toISOString() },
                        { merge: true }
                      ).catch(() => {});
                    });
                    duplicateSkippedCount++;
                    updateItem(item.id, {
                      status: 'duplicate_skipped',
                      progress: 100,
                      message: 'This candidate already exists in your company database',
                    });
                    return;
                  }
                }
              }

              // Persist extracted text, inverted search index, contact info, and blind email/phone keys
              const finishIso = new Date().toISOString();
              const existingRecord = isVersionUpdate ? ownSameFilename : undefined;
              const finalName = existingRecord?.name || deriveCandidateNameFromFilename(file.name);
              const finalPrimaryEmail = existingRecord?.primaryEmail || emails.primary;
              const finalAltEmails = Array.from(
                new Set([...(existingRecord?.alternateEmails || []), ...emails.alternates].filter((e) => e !== finalPrimaryEmail))
              );
              const finalPrimaryPhone = existingRecord?.primaryPhone || phones.primary;
              const finalAltPhones = Array.from(
                new Set([...(existingRecord?.alternatePhones || []), ...phones.alternates].filter((p) => p !== finalPrimaryPhone))
              );
              const isIncomplete = computeCandidateIncomplete({
                name: finalName,
                primaryEmail: finalPrimaryEmail,
                primaryPhone: finalPrimaryPhone,
              });

              const indexData = buildResumeSearchIndex(safeText, {
                name: finalName,
                skills: existingRecord?.keySkills || [],
                currentCompany: existingRecord?.currentCompany,
                currentDesignation: existingRecord?.currentDesignation,
                currentLocation: existingRecord?.currentLocation,
                industry: existingRecord?.industry,
              });

              const finalBatch = writeBatch(db);
              finalBatch.set(
                doc(db, paths.candidateDoc(targetCandId)),
                {
                  ...(finalPrimaryEmail ? { primaryEmail: finalPrimaryEmail } : {}),
                  alternateEmails: finalAltEmails,
                  ...(finalPrimaryPhone ? { primaryPhone: finalPrimaryPhone } : {}),
                  alternatePhones: finalAltPhones,
                  isIncomplete,
                  resumeStatus: extracted.status,
                  updatedAt: finishIso,
                },
                { merge: true }
              );

              finalBatch.set(doc(db, `${paths.candidateResumeTexts(targetCandId)}/v${targetVersion}`), {
                companyId,
                candidateId: targetCandId,
                ownerId: existingRecord?.ownerId || currentUser.uid,
                ...(claims.teamId ? { teamId: claims.teamId } : {}),
                ...(claims.departmentId ? { departmentId: claims.departmentId } : {}),
                version: targetVersion,
                rawText: safeText,
                lowercaseText: safeText.toLowerCase(),
                extractionStatus: extracted.status,
                pageCount: extracted.pageCount,
                updatedAt: finishIso,
              });

              finalBatch.set(doc(db, paths.searchIndexDoc(targetCandId)), {
                companyId,
                candidateId: targetCandId,
                ownerId: existingRecord?.ownerId || currentUser.uid,
                ...(claims.teamId ? { teamId: claims.teamId } : {}),
                ...(claims.departmentId ? { departmentId: claims.departmentId } : {}),
                ...indexData,
                updatedAt: finishIso,
              });

              if (finalPrimaryEmail) {
                const emKey = await computeDedupeKeyHash('email_hash', finalPrimaryEmail);
                finalBatch.set(doc(db, paths.dedupeDoc(emKey)), {
                  companyId,
                  keyHash: emKey,
                  kind: 'email_hash',
                  createdAt: finishIso,
                });
              }
              if (finalPrimaryPhone) {
                const phDigits = normalizeIndianPhoneDigits(finalPrimaryPhone);
                if (phDigits) {
                  const phKey = await computeDedupeKeyHash('phone_hash', phDigits);
                  finalBatch.set(doc(db, paths.dedupeDoc(phKey)), {
                    companyId,
                    keyHash: phKey,
                    kind: 'phone_hash',
                    createdAt: finishIso,
                  });
                }
              }

              await finalBatch.commit();

              if (isVersionUpdate) {
                updatedVersionCount++;
              } else {
                uploadedCount++;
              }
              if (isIncomplete) incompleteCount++;
              createdCandidateIds.push(targetCandId);

              const statusNote =
                extracted.status === 'scanned_no_text'
                  ? 'Scanned PDF (image only) — original preserved'
                  : extracted.status === 'unreadable_doc'
                    ? 'Unreadable .doc — original preserved'
                    : isVersionUpdate
                      ? 'Updated version'
                      : 'Done';

              updateItem(item.id, {
                status: isVersionUpdate ? 'updated_version' : 'done',
                progress: 100,
                candidateId: targetCandId,
                isIncomplete,
                message: statusNote,
              });
            } catch (err) {
              console.error('[Vakya ATS Extraction]', err);
              uploadedCount++;
              createdCandidateIds.push(targetCandId);
              updateItem(item.id, {
                status: isVersionUpdate ? 'updated_version' : 'done',
                progress: 100,
                candidateId: targetCandId,
                message: 'Uploaded (text indexing pending)',
              });
            }
          })();

          postExtractionTasks.push(extractPromise);
        } catch (err) {
          console.error('[Vakya ATS Upload]', err);
          failedCount++;
          updateItem(item.id, {
            status: 'failed',
            progress: 0,
            message: 'Upload could not be completed. Click Retry.',
          });
        }
      };

      // Execute up to 8 parallel file uploads at a time
      let cursor = 0;
      const runWorkerSlot = async () => {
        while (cursor < validQueueItems.length) {
          const idx = cursor++;
          await processSingleItem(validQueueItems[idx]);
        }
      };
      const slotCount = Math.min(PARALLEL_UPLOAD_LIMIT, validQueueItems.length);
      await Promise.all(Array.from({ length: slotCount }, () => runWorkerSlot()));
      await Promise.all(postExtractionTasks);

      // Save Upload Batch record + Audit Log
      const batchRecord: Omit<AtsUploadBatchRecord, 'id'> = {
        companyId,
        name: batchName,
        source: 'resume_upload',
        uploadedBy: currentUser.uid,
        uploadedByName: currentUser.name,
        totalFiles: allInitialItems.length,
        uploadedCount,
        duplicateSkippedCount,
        updatedVersionCount,
        incompleteCount,
        failedCount,
        createdAt: new Date().toISOString(),
      };

      try {
        await setDoc(batchRef, batchRecord);
        await writeAtsAuditLog({
          companyId,
          actorUid: currentUser.uid,
          actorEmail: currentUser.email,
          action: 'ats.resume.bulk_upload',
          resourceType: 'ats_upload_batch',
          resourceId: batchId,
          summary: `${batchName}: ${uploadedCount} uploaded, ${duplicateSkippedCount} duplicates skipped, ${updatedVersionCount} updated versions, ${failedCount} failed.`,
        });
      } catch (err) {
        console.error('[Vakya ATS Batch Record]', err);
      }

      setSummary({
        batchId,
        batchName,
        uploaded: uploadedCount,
        duplicatesSkipped: duplicateSkippedCount,
        updatedVersions: updatedVersionCount,
        incomplete: incompleteCount,
        failed: failedCount,
        skippedInvalid: oversizedItems.length + nonResumeSkipped.length,
        createdCandidateIds,
      });
      setIsUploading(false);
    },
    [companyId, claims, currentUser, readOnly, updateItem]
  );

  const startUpload = useCallback(
    async (inputFiles: File[], opts?: { batchLabel?: string }) => {
      await runBatchUpload(inputFiles, opts);
    },
    [runBatchUpload]
  );

  const retryItem = useCallback(
    async (itemId: string) => {
      const target = items.find((i) => i.id === itemId && i.file);
      if (!target?.file) return;
      await runBatchUpload([target.file], { batchLabel: `Retry (${target.fileName})` });
    },
    [items, runBatchUpload]
  );

  const retryAllFailed = useCallback(async () => {
    const failedFiles = items.filter((i) => i.status === 'failed' && i.file).map((i) => i.file as File);
    if (failedFiles.length === 0) return;
    await runBatchUpload(failedFiles, { batchLabel: 'Retry Failed Resumes' });
  }, [items, runBatchUpload]);

  const clearSession = useCallback(() => {
    if (isUploading) return;
    setItems([]);
    setSummary(null);
    setShowFloatingBar(false);
  }, [isUploading]);

  const totalCount = items.length;
  const completedCount = items.filter((i) =>
    ['done', 'duplicate_skipped', 'updated_version', 'skipped_not_resume', 'skipped_too_large', 'failed'].includes(
      i.status
    )
  ).length;
  const overallPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return (
    <AtsUploadContext.Provider
      value={{
        isModalOpen,
        openUploadModal: () => setIsModalOpen(true),
        closeUploadModal: () => setIsModalOpen(false),
        items,
        summary,
        isUploading,
        pendingDuplicate,
        startUpload,
        retryItem,
        retryAllFailed,
        resolvePendingDuplicate,
        clearSession,
        registerCandidatesSnapshot,
        onViewUploadedCandidatesRef,
      }}
    >
      {children}

      {/* Floating progress bar visible across EVERY page in Vakya while uploading or when finished */}
      {showFloatingBar && !isModalOpen && totalCount > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 w-80 sm:w-96 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {isUploading ? (
                <Loader2 className="h-4 w-4 text-[#0F294A] dark:text-sky-400 animate-spin shrink-0" />
              ) : (
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              )}
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                {isUploading
                  ? `Uploading resumes (${completedCount}/${totalCount})`
                  : `Upload complete (${completedCount}/${totalCount})`}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setIsModalOpen(true)}
                className="rounded px-2 py-1 text-[11px] font-medium text-[#1D4ED8] dark:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Details
              </button>
              {!isUploading && (
                <button
                  type="button"
                  onClick={() => setShowFloatingBar(false)}
                  aria-label="Dismiss upload bar"
                  className="rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="mt-2 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-[#0F294A] dark:bg-sky-500 transition-all duration-300"
              style={{ width: `${overallPct}%` }}
            />
          </div>

          {summary && !isUploading && (
            <div className="mt-2 flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
              <span>
                {summary.uploaded} uploaded · {summary.duplicatesSkipped} skipped · {summary.updatedVersions} updated
              </span>
              {summary.batchId && onViewUploadedCandidatesRef.current && (
                <button
                  type="button"
                  onClick={() => {
                    onViewUploadedCandidatesRef.current?.(summary.batchId);
                    setShowFloatingBar(false);
                  }}
                  className="font-medium text-[#1D4ED8] dark:text-sky-400 hover:underline inline-flex items-center gap-1"
                >
                  <FileUp className="h-3 w-3" />
                  View
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </AtsUploadContext.Provider>
  );
};

export function useAtsUpload(): AtsUploadContextValue {
  const ctx = useContext(AtsUploadContext);
  if (!ctx) {
    throw new Error('useAtsUpload must be used within AtsUploadProvider');
  }
  return ctx;
}
