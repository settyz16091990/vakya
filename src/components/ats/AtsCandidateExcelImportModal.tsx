import React, { useMemo, useState } from 'react';
import { collection, doc, getDoc, writeBatch } from 'firebase/firestore';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Upload,
} from 'lucide-react';
import { db } from '../../lib/firebase';
import { writeAtsAuditLog } from '../../lib/atsAudit';
import {
  autoMapCandidateExcelHeaders,
  CANDIDATE_EXCEL_TEMPLATE_HEADERS,
  computeCandidateIncomplete,
  computeDedupeKeyHash,
  extractEmails,
  extractPhones,
  normalizeIndianPhoneDigits,
  parseExperienceYears,
  parseIndiaExcelDate,
  parseIndianSalary,
  parseNoticePeriod,
  splitMultiValueList,
  type CandidateImportFieldKey,
} from '../../lib/atsParser';
import {
  downloadCandidateImportTemplate,
  downloadExcelWorkbook,
  readSpreadsheetFile,
} from '../../lib/atsResumeExtractor';
import { buildResumeSearchIndex } from '../../lib/atsSearchEngine';
import {
  atsPaths,
  type AtsCandidateRecord,
  type AtsRequirementRecord,
  type AtsUploadBatchRecord,
} from '../../types/ats';
import type { AuthClaims, CompanyUserRecord } from '../../types/vakya';
import { Modal } from '../Modal';

interface AtsCandidateExcelImportModalProps {
  open: boolean;
  onClose: () => void;
  companyId: string;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  existingCandidates: AtsCandidateRecord[];
  requirements: AtsRequirementRecord[];
  onImportComplete?: (batchId: string) => void;
}

interface EditableImportRow {
  rowIndex: number;
  appliedJobTitle: string;
  applicationDate: string;
  name: string;
  emailRaw: string;
  phoneRaw: string;
  currentLocation: string;
  preferredLocationsRaw: string;
  totalExperienceRaw: string;
  currentCompany: string;
  currentDesignation: string;
  industry: string;
  keySkillsRaw: string;
  currentSalaryRaw: string;
  noticePeriodRaw: string;
}

const FIELD_META: { key: CandidateImportFieldKey; label: string; required?: boolean }[] = [
  { key: 'appliedJobTitle', label: 'Job Title' },
  { key: 'applicationDate', label: 'Date of application' },
  { key: 'name', label: 'Name', required: true },
  { key: 'email', label: 'Email ID' },
  { key: 'phone', label: 'Phone Number' },
  { key: 'currentLocation', label: 'Current Location' },
  { key: 'preferredLocations', label: 'Preferred Locations' },
  { key: 'totalExperience', label: 'Total Experience' },
  { key: 'currentCompany', label: 'Current Company' },
  { key: 'currentDesignation', label: 'Current Designation' },
  { key: 'industry', label: 'Industry' },
  { key: 'keySkills', label: 'Key Skills' },
  { key: 'currentSalary', label: 'Current Salary' },
  { key: 'noticePeriod', label: 'Notice Period' },
];

type DuplicateStrategy = 'skip' | 'update' | 'import_anyway';

export const AtsCandidateExcelImportModal: React.FC<AtsCandidateExcelImportModalProps> = ({
  open,
  onClose,
  companyId,
  claims,
  currentUser,
  existingCandidates,
  requirements,
  onImportComplete,
}) => {
  const [step, setStep] = useState<'upload' | 'map' | 'preview' | 'done'>('upload');
  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([]);
  const [mapping, setMapping] = useState<Partial<Record<CandidateImportFieldKey, string>>>({});
  const [editableRows, setEditableRows] = useState<EditableImportRow[]>([]);
  const [duplicateStrategy, setDuplicateStrategy] = useState<DuplicateStrategy>('skip');
  const [fillMissingOnly, setFillMissingOnly] = useState(true);
  const [importing, setImporting] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [resultSummary, setResultSummary] = useState<{
    batchId: string;
    imported: number;
    updated: number;
    skipped: number;
    incomplete: number;
    errors: number;
  } | null>(null);

  const resetAll = () => {
    setStep('upload');
    setFileName('');
    setHeaders([]);
    setRawRows([]);
    setMapping({});
    setEditableRows([]);
    setErrorMsg('');
    setImporting(false);
    setProgressText('');
    setResultSummary(null);
  };

  const handleFilePick = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg('');
    try {
      const parsed = await readSpreadsheetFile(file);
      if (parsed.headers.length === 0 || parsed.rows.length === 0) {
        setErrorMsg('This file has no data rows. Please download the template and add candidate rows.');
        return;
      }
      setFileName(file.name);
      setHeaders(parsed.headers);
      setRawRows(parsed.rows);
      setMapping(autoMapCandidateExcelHeaders(parsed.headers));
      setStep('map');
    } catch {
      setErrorMsg('Unable to read this file. Please upload a valid .xlsx, .xls, or .csv spreadsheet.');
    }
  };

  const buildEditableRowsFromMapping = () => {
    const getCell = (row: Record<string, unknown>, key: CandidateImportFieldKey): string => {
      const col = mapping[key];
      if (!col) return '';
      const val = row[col];
      if (val === null || val === undefined) return '';
      return String(val).trim();
    };

    const built: EditableImportRow[] = rawRows.map((row, idx) => ({
      rowIndex: idx + 2, // 1-based Excel row (header is row 1)
      appliedJobTitle: getCell(row, 'appliedJobTitle'),
      applicationDate: mapping.applicationDate ? String(row[mapping.applicationDate] ?? '') : '',
      name: getCell(row, 'name'),
      emailRaw: getCell(row, 'email'),
      phoneRaw: getCell(row, 'phone'),
      currentLocation: getCell(row, 'currentLocation'),
      preferredLocationsRaw: getCell(row, 'preferredLocations'),
      totalExperienceRaw: getCell(row, 'totalExperience'),
      currentCompany: getCell(row, 'currentCompany'),
      currentDesignation: getCell(row, 'currentDesignation'),
      industry: getCell(row, 'industry'),
      keySkillsRaw: getCell(row, 'keySkills'),
      currentSalaryRaw: getCell(row, 'currentSalary'),
      noticePeriodRaw: getCell(row, 'noticePeriod'),
    }));

    setEditableRows(built);
    setStep('preview');
  };

  const validatedRows = useMemo(() => {
    return editableRows.map((r) => {
      const errors: string[] = [];
      const warnings: string[] = [];

      if (!r.name.trim()) {
        errors.push('Name is required');
      }

      const emails = extractEmails(r.emailRaw);
      const phones = extractPhones(r.phoneRaw);

      if (r.emailRaw.trim() && !emails.primary) {
        warnings.push('Email format looks unusual');
      }
      if (!emails.primary && !phones.primary) {
        warnings.push('No email or phone (marked Incomplete)');
      }

      // Check visible existing duplicate by email or phone
      const phoneDigits = phones.primary ? normalizeIndianPhoneDigits(phones.primary) : '';
      const matchedExisting = existingCandidates.find((c) => {
        if (c.isSoftDeleted) return false;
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

      // Match Job Title against existing requirements (saved as suggestedRequirementId)
      const normTitle = r.appliedJobTitle.trim().toLowerCase();
      const matchedReq = normTitle
        ? requirements.find((req) => req.title.trim().toLowerCase() === normTitle) ||
          requirements.find((req) => req.title.trim().toLowerCase().includes(normTitle))
        : undefined;

      return {
        row: r,
        errors,
        warnings,
        emails,
        phones,
        matchedExisting,
        matchedReq,
      };
    });
  }, [editableRows, existingCandidates, requirements]);

  const errorCount = validatedRows.filter((v) => v.errors.length > 0).length;

  const handleDownloadErrors = () => {
    const failed = validatedRows.filter((v) => v.errors.length > 0);
    if (failed.length === 0) return;
    downloadExcelWorkbook(
      'Vakya_Candidate_Import_Errors.xlsx',
      'Errors',
      [...CANDIDATE_EXCEL_TEMPLATE_HEADERS, 'Error Reason'],
      failed.map(({ row, errors }) => [
        row.appliedJobTitle,
        row.applicationDate,
        row.name,
        row.emailRaw,
        row.phoneRaw,
        row.currentLocation,
        row.preferredLocationsRaw,
        row.totalExperienceRaw,
        row.currentCompany,
        row.currentDesignation,
        row.industry,
        row.keySkillsRaw,
        row.currentSalaryRaw,
        row.noticePeriodRaw,
        errors.join('; '),
      ])
    );
  };

  const handleConfirmImport = async () => {
    setImporting(true);
    setErrorMsg('');
    const paths = atsPaths(companyId);
    const batchRef = doc(collection(db, paths.uploadBatches));
    const batchId = batchRef.id;
    const nowIso = new Date().toISOString();
    const batchName = `Excel Import: ${fileName}`;

    let imported = 0;
    let updated = 0;
    let skipped = 0;
    let incomplete = 0;
    let errors = 0;

    // Process in chunks of 60 rows per Firestore writeBatch (<= 300 ops per commit, safely under 500 limit)
    const CHUNK_SIZE = 60;
    try {
      for (let start = 0; start < validatedRows.length; start += CHUNK_SIZE) {
        const slice = validatedRows.slice(start, start + CHUNK_SIZE);
        setProgressText(`Importing rows ${start + 1}–${Math.min(validatedRows.length, start + CHUNK_SIZE)} of ${validatedRows.length}...`);

        const wb = writeBatch(db);
        let opsInBatch = 0;

        for (const item of slice) {
          if (item.errors.length > 0) {
            errors++;
            continue;
          }

          const { row, emails, phones, matchedExisting, matchedReq } = item;
          const phoneDigits = phones.primary ? normalizeIndianPhoneDigits(phones.primary) : '';
          const emailKey = emails.primary ? await computeDedupeKeyHash('email_hash', emails.primary) : null;
          const phoneKey = phoneDigits ? await computeDedupeKeyHash('phone_hash', phoneDigits) : null;

          // Company-wide blind check if not matched in visible scope
          if (!matchedExisting && duplicateStrategy === 'skip') {
            let existsElsewhere = false;
            if (emailKey) {
              const snap = await getDoc(doc(db, paths.dedupeDoc(emailKey))).catch(() => null);
              if (snap?.exists()) existsElsewhere = true;
            }
            if (!existsElsewhere && phoneKey) {
              const snap = await getDoc(doc(db, paths.dedupeDoc(phoneKey))).catch(() => null);
              if (snap?.exists()) existsElsewhere = true;
            }
            if (existsElsewhere) {
              skipped++;
              continue;
            }
          }

          const exp = parseExperienceYears(row.totalExperienceRaw);
          const salary = parseIndianSalary(row.currentSalaryRaw);
          const np = parseNoticePeriod(row.noticePeriodRaw);
          const skills = splitMultiValueList(row.keySkillsRaw);
          const prefLocs = splitMultiValueList(row.preferredLocationsRaw);
          const parsedAppDate = parseIndiaExcelDate(
            Number.isFinite(Number(row.applicationDate)) && row.applicationDate.trim() !== ''
              ? Number(row.applicationDate)
              : row.applicationDate
          );

          if (matchedExisting && duplicateStrategy === 'skip') {
            skipped++;
            continue;
          }

          if (matchedExisting && duplicateStrategy === 'update') {
            const pick = <T,>(existingVal: T | undefined, incomingVal: T | undefined): T | undefined => {
              if (!fillMissingOnly) return incomingVal || existingVal;
              if (Array.isArray(existingVal)) {
                return (existingVal.length > 0 ? existingVal : incomingVal) as T;
              }
              return existingVal ? existingVal : incomingVal;
            };

            const mergedEmail = pick(matchedExisting.primaryEmail, emails.primary);
            const mergedPhone = pick(matchedExisting.primaryPhone, phones.primary);
            const mergedSkills = fillMissingOnly
              ? Array.from(new Set([...(matchedExisting.keySkills || []), ...skills]))
              : skills.length > 0
                ? skills
                : matchedExisting.keySkills || [];

            const isInc = computeCandidateIncomplete({
              name: matchedExisting.name,
              primaryEmail: mergedEmail,
              primaryPhone: mergedPhone,
            });
            if (isInc) incomplete++;

            wb.set(
              doc(db, paths.candidateDoc(matchedExisting.id)),
              {
                ...(mergedEmail ? { primaryEmail: mergedEmail } : {}),
                alternateEmails: Array.from(
                  new Set([...(matchedExisting.alternateEmails || []), ...emails.alternates].filter((e) => e !== mergedEmail))
                ),
                ...(mergedPhone ? { primaryPhone: mergedPhone } : {}),
                alternatePhones: Array.from(
                  new Set([...(matchedExisting.alternatePhones || []), ...phones.alternates].filter((p) => p !== mergedPhone))
                ),
                ...(pick(matchedExisting.currentLocation, row.currentLocation)
                  ? { currentLocation: pick(matchedExisting.currentLocation, row.currentLocation) }
                  : {}),
                preferredLocations:
                  (matchedExisting.preferredLocations?.length || 0) > 0 && fillMissingOnly
                    ? matchedExisting.preferredLocations
                    : prefLocs,
                ...(exp.years !== null && (!fillMissingOnly || matchedExisting.totalExperienceYears == null)
                  ? { totalExperienceYears: exp.years, totalExperienceText: exp.originalText }
                  : {}),
                ...(pick(matchedExisting.currentCompany, row.currentCompany)
                  ? { currentCompany: pick(matchedExisting.currentCompany, row.currentCompany) }
                  : {}),
                ...(pick(matchedExisting.currentDesignation, row.currentDesignation)
                  ? { currentDesignation: pick(matchedExisting.currentDesignation, row.currentDesignation) }
                  : {}),
                ...(pick(matchedExisting.industry, row.industry)
                  ? { industry: pick(matchedExisting.industry, row.industry) }
                  : {}),
                keySkills: mergedSkills,
                ...(np.originalText && (!fillMissingOnly || !matchedExisting.noticePeriodText)
                  ? { noticePeriodText: np.originalText, noticePeriodDays: np.days }
                  : {}),
                ...(matchedReq && !matchedExisting.suggestedRequirementId
                  ? { suggestedRequirementId: matchedReq.id }
                  : {}),
                hasSalaryOnFile: Boolean(matchedExisting.hasSalaryOnFile || salary.originalText),
                isIncomplete: isInc,
                updatedAt: nowIso,
              },
              { merge: true }
            );
            opsInBatch++;

            if (salary.originalText) {
              wb.set(
                doc(db, paths.candidateSalaryDoc(matchedExisting.id)),
                {
                  companyId,
                  candidateId: matchedExisting.id,
                  ownerId: matchedExisting.ownerId,
                  ...(matchedExisting.teamId ? { teamId: matchedExisting.teamId } : {}),
                  ...(matchedExisting.departmentId ? { departmentId: matchedExisting.departmentId } : {}),
                  currentSalaryText: salary.originalText,
                  currentSalaryAnnualInr: salary.annualInr,
                  updatedAt: nowIso,
                },
                { merge: true }
              );
              opsInBatch++;
            }

            updated++;
            continue;
          }

          // Create brand new candidate (without resume)
          const candRef = doc(collection(db, paths.candidates));
          const isInc = computeCandidateIncomplete({
            name: row.name,
            primaryEmail: emails.primary,
            primaryPhone: phones.primary,
          });
          if (isInc) incomplete++;

          const newCand: Omit<AtsCandidateRecord, 'id'> = {
            companyId,
            name: row.name.trim(),
            ...(emails.primary ? { primaryEmail: emails.primary } : {}),
            alternateEmails: emails.alternates,
            ...(phones.primary ? { primaryPhone: phones.primary } : {}),
            alternatePhones: phones.alternates,
            ...(row.currentLocation ? { currentLocation: row.currentLocation } : {}),
            preferredLocations: prefLocs,
            ...(exp.years !== null ? { totalExperienceYears: exp.years, totalExperienceText: exp.originalText } : {}),
            ...(row.currentCompany ? { currentCompany: row.currentCompany } : {}),
            ...(row.currentDesignation ? { currentDesignation: row.currentDesignation } : {}),
            ...(row.industry ? { industry: row.industry } : {}),
            keySkills: skills,
            hasSalaryOnFile: Boolean(salary.originalText),
            ...(np.originalText ? { noticePeriodText: np.originalText, noticePeriodDays: np.days } : {}),
            source: 'excel_import',
            ...(row.appliedJobTitle ? { appliedJobTitle: row.appliedJobTitle } : {}),
            ...(matchedReq ? { suggestedRequirementId: matchedReq.id } : {}),
            uploadedBy: currentUser.uid,
            uploadedByName: currentUser.name,
            ownerId: currentUser.uid,
            ...(claims.teamId ? { teamId: claims.teamId } : {}),
            ...(claims.departmentId ? { departmentId: claims.departmentId } : {}),
            uploadBatchId: batchId,
            uploadBatchName: batchName,
            isIncomplete: isInc,
            doNotContact: false,
            isSoftDeleted: false,
            resumeStatus: 'no_resume',
            previousResumes: [],
            createdAt: parsedAppDate || nowIso,
            updatedAt: nowIso,
          };

          wb.set(candRef, newCand);
          opsInBatch++;

          // Split salary record (guarded by ats.salary.view)
          if (salary.originalText) {
            wb.set(doc(db, paths.candidateSalaryDoc(candRef.id)), {
              companyId,
              candidateId: candRef.id,
              ownerId: currentUser.uid,
              ...(claims.teamId ? { teamId: claims.teamId } : {}),
              ...(claims.departmentId ? { departmentId: claims.departmentId } : {}),
              currentSalaryText: salary.originalText,
              currentSalaryAnnualInr: salary.annualInr,
              updatedAt: nowIso,
            });
            opsInBatch++;
          }

          // Index metadata + skills so Excel-imported candidates are immediately searchable
          const idxBuilt = buildResumeSearchIndex(
            [row.appliedJobTitle, row.currentDesignation, row.currentCompany, row.industry, row.keySkillsRaw].join(' '),
            {
              name: row.name,
              skills,
              currentCompany: row.currentCompany,
              currentDesignation: row.currentDesignation,
              currentLocation: row.currentLocation,
              industry: row.industry,
            }
          );
          wb.set(doc(db, paths.searchIndexDoc(candRef.id)), {
            companyId,
            candidateId: candRef.id,
            ownerId: currentUser.uid,
            ...(claims.teamId ? { teamId: claims.teamId } : {}),
            ...(claims.departmentId ? { departmentId: claims.departmentId } : {}),
            ...idxBuilt,
            updatedAt: nowIso,
          });
          opsInBatch++;

          if (emailKey) {
            wb.set(doc(db, paths.dedupeDoc(emailKey)), {
              companyId,
              keyHash: emailKey,
              kind: 'email_hash',
              createdAt: nowIso,
            });
            opsInBatch++;
          }
          if (phoneKey) {
            wb.set(doc(db, paths.dedupeDoc(phoneKey)), {
              companyId,
              keyHash: phoneKey,
              kind: 'phone_hash',
              createdAt: nowIso,
            });
            opsInBatch++;
          }

          imported++;
        }

        if (opsInBatch > 0) {
          await wb.commit();
        }
      }

      // Save batch summary & audit entry
      const batchRecord: Omit<AtsUploadBatchRecord, 'id'> = {
        companyId,
        name: batchName,
        source: 'excel_import',
        uploadedBy: currentUser.uid,
        uploadedByName: currentUser.name,
        totalFiles: validatedRows.length,
        uploadedCount: imported,
        duplicateSkippedCount: skipped,
        updatedVersionCount: updated,
        incompleteCount: incomplete,
        failedCount: errors,
        createdAt: nowIso,
      };
      const finalBatch = writeBatch(db);
      finalBatch.set(batchRef, batchRecord);
      await finalBatch.commit();

      await writeAtsAuditLog({
        companyId,
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: 'ats.candidate.excel_import',
        resourceType: 'ats_upload_batch',
        resourceId: batchId,
        summary: `Imported ${imported} candidates, updated ${updated}, skipped ${skipped} duplicates from ${fileName}.`,
      });

      setResultSummary({ batchId, imported, updated, skipped, incomplete, errors });
      setStep('done');
    } catch (err) {
      console.error('[Vakya ATS Excel Import]', err);
      setErrorMsg('Some rows could not be saved. Please check your permissions and try again.');
    } finally {
      setImporting(false);
      setProgressText('');
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!importing) {
          resetAll();
          onClose();
        }
      }}
      title="Import Candidates from Excel / CSV"
      maxWidth="xl"
    >
      <div className="space-y-4">
        {errorMsg && (
          <div className="flex items-center gap-2 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* STEP 1: Upload or Download Template */}
        {step === 'upload' && (
          <div className="space-y-4">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Use the Vakya Candidate Import Template (14 columns)
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  Job Title, Date of application, Name, Email ID, Phone Number, Current Location, Preferred Locations, Total Experience, Current Company, Current Designation, Industry, Key Skills, Current Salary, Notice Period.
                </p>
              </div>
              <button
                type="button"
                onClick={downloadCandidateImportTemplate}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                Download Template (.xlsx)
              </button>
            </div>

            <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950/50 p-10 text-center cursor-pointer hover:border-[#0F294A] dark:hover:border-sky-400 transition-colors">
              <FileSpreadsheet className="h-9 w-9 text-[#0F294A] dark:text-sky-400" />
              <span className="mt-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                Choose an Excel (.xlsx, .xls) or CSV file
              </span>
              <span className="mt-1 text-xs text-slate-500">
                Supports 500+ rows, Indian salary & notice formats, DD/MM/YYYY dates, and blank emails/phones
              </span>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  void handleFilePick(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        )}

        {/* STEP 2: Column Mapping */}
        {step === 'map' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-xs text-slate-600 dark:text-slate-300">
                File: <strong>{fileName}</strong> ({rawRows.length} rows detected). Verify column mapping below.
              </p>
              <button
                type="button"
                onClick={resetAll}
                className="text-xs text-[#1D4ED8] dark:text-sky-400 hover:underline"
              >
                Choose another file
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-80 overflow-y-auto pr-1">
              {FIELD_META.map((field) => (
                <div
                  key={field.key}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs"
                >
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    {field.label}
                    {field.required && <span className="text-red-500 ml-0.5">*</span>}
                  </span>
                  <select
                    value={mapping[field.key] || ''}
                    onChange={(e) =>
                      setMapping((prev) => ({
                        ...prev,
                        [field.key]: e.target.value || undefined,
                      }))
                    }
                    className="w-48 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                  >
                    <option value="">-- Skip column --</option>
                    {headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={resetAll}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-medium"
              >
                Back
              </button>
              <button
                type="button"
                disabled={!mapping.name}
                onClick={buildEditableRowsFromMapping}
                className="rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
              >
                Preview & Validate ({rawRows.length} rows)
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: Editable Preview, Duplicate Rules & Error Download */}
        {step === 'preview' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-3 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-semibold text-slate-700 dark:text-slate-200">Duplicate handling:</span>
                <select
                  value={duplicateStrategy}
                  onChange={(e) => setDuplicateStrategy(e.target.value as DuplicateStrategy)}
                  className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-xs"
                >
                  <option value="skip">Skip duplicates (default)</option>
                  <option value="update">Update existing</option>
                  <option value="import_anyway">Import anyway</option>
                </select>
                {duplicateStrategy === 'update' && (
                  <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={fillMissingOnly}
                      onChange={(e) => setFillMissingOnly(e.target.checked)}
                    />
                    Fill missing details only
                  </label>
                )}
              </div>

              {errorCount > 0 && (
                <button
                  type="button"
                  onClick={handleDownloadErrors}
                  className="inline-flex items-center gap-1.5 rounded border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-2.5 py-1 text-xs font-medium text-red-700 dark:text-red-300"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download error file ({errorCount})
                </button>
              )}
            </div>

            <div className="max-h-72 overflow-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="sticky top-0 bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-2.5 py-2 font-semibold">Row</th>
                    <th className="px-2.5 py-2 font-semibold">Name *</th>
                    <th className="px-2.5 py-2 font-semibold">Email ID</th>
                    <th className="px-2.5 py-2 font-semibold">Phone</th>
                    <th className="px-2.5 py-2 font-semibold">Location</th>
                    <th className="px-2.5 py-2 font-semibold">Key Skills</th>
                    <th className="px-2.5 py-2 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {validatedRows.slice(0, 150).map((item, idx) => (
                    <tr
                      key={item.row.rowIndex}
                      className={item.errors.length > 0 ? 'bg-red-50/50 dark:bg-red-950/20' : ''}
                    >
                      <td className="px-2.5 py-1.5 text-slate-400 tabular-nums">{item.row.rowIndex}</td>
                      <td className="px-2.5 py-1.5">
                        <input
                          type="text"
                          value={item.row.name}
                          onChange={(e) => {
                            const val = e.target.value;
                            setEditableRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, name: val } : r))
                            );
                          }}
                          className="w-36 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                        />
                      </td>
                      <td className="px-2.5 py-1.5">
                        <input
                          type="text"
                          value={item.row.emailRaw}
                          onChange={(e) => {
                            const val = e.target.value;
                            setEditableRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, emailRaw: val } : r))
                            );
                          }}
                          className="w-40 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                        />
                      </td>
                      <td className="px-2.5 py-1.5">
                        <input
                          type="text"
                          value={item.row.phoneRaw}
                          onChange={(e) => {
                            const val = e.target.value;
                            setEditableRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, phoneRaw: val } : r))
                            );
                          }}
                          className="w-32 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                        />
                      </td>
                      <td className="px-2.5 py-1.5 text-slate-600 dark:text-slate-300">
                        {item.row.currentLocation || '—'}
                      </td>
                      <td className="px-2.5 py-1.5 text-slate-600 dark:text-slate-300 max-w-[160px] truncate">
                        {item.row.keySkillsRaw || '—'}
                      </td>
                      <td className="px-2.5 py-1.5">
                        {item.errors.length > 0 ? (
                          <span className="text-red-600 dark:text-red-400 font-medium">
                            {item.errors.join(', ')}
                          </span>
                        ) : item.matchedExisting ? (
                          <span className="text-amber-700 dark:text-amber-400">
                            Duplicate ({duplicateStrategy === 'skip' ? 'will skip' : duplicateStrategy === 'update' ? 'will update' : 'will import'})
                          </span>
                        ) : item.warnings.length > 0 ? (
                          <span className="text-slate-500">{item.warnings[0]}</span>
                        ) : (
                          <span className="text-emerald-600 dark:text-emerald-400">Ready</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {validatedRows.length > 150 && (
                <p className="px-3 py-2 text-[11px] text-slate-500 bg-slate-50 dark:bg-slate-900">
                  Showing first 150 rows in preview. All {validatedRows.length} rows will be processed on import.
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <span className="text-xs text-slate-500">
                {importing ? progressText : `${validatedRows.length - errorCount} valid row(s), ${errorCount} error(s)`}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => setStep('map')}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-medium"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={importing || validatedRows.length === errorCount}
                  onClick={() => void handleConfirmImport()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
                >
                  {importing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                  {importing ? 'Importing...' : `Import ${validatedRows.length - errorCount} Candidate(s)`}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 4: Summary */}
        {step === 'done' && resultSummary && (
          <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 p-5 space-y-3">
            <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="h-5 w-5" />
              <h3 className="text-sm font-semibold">Import complete</h3>
            </div>
            <p className="text-xs text-slate-700 dark:text-slate-200">
              <strong>{resultSummary.imported}</strong> imported,{' '}
              <strong>{resultSummary.updated}</strong> updated,{' '}
              <strong>{resultSummary.skipped}</strong> duplicates skipped,{' '}
              <strong>{resultSummary.incomplete}</strong> with missing details,{' '}
              <strong>{resultSummary.errors}</strong> skipped due to validation errors.
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Imported candidates are marked &ldquo;No resume attached&rdquo; — you can upload a resume from any candidate&apos;s side panel anytime.
            </p>
            <div className="flex items-center gap-2 pt-1">
              {onImportComplete && (
                <button
                  type="button"
                  onClick={() => {
                    onImportComplete(resultSummary.batchId);
                    resetAll();
                    onClose();
                  }}
                  className="rounded-lg bg-[#0F294A] dark:bg-sky-600 px-4 py-2 text-xs font-medium text-white"
                >
                  View imported candidates
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  resetAll();
                  onClose();
                }}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
