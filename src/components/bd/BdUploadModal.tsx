import React, { useMemo, useState } from 'react';
import { addDoc, collection, doc, writeBatch } from 'firebase/firestore';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import { db } from '../../lib/firebase';
import { downloadExcelWorkbook, readSpreadsheetFile } from '../../lib/atsResumeExtractor';
import {
  assignImportedLead,
  autoMapBdHeaders,
  BD_IMPORT_FIELDS,
  validateBdImportRows,
  type BdImportCanonicalField,
} from '../../lib/bdEngine';
import {
  BD_EXCEL_TEMPLATE_HEADERS,
  bdPaths,
  type BdAssignmentMode,
  type BdBatchRecord,
  type BdLeadRecord,
} from '../../types/bd';
import type { CompanyUserRecord } from '../../types/vakya';

interface BdUploadModalProps {
  companyId: string;
  currentUser: CompanyUserRecord;
  existingLeads: BdLeadRecord[];
  teamMembers: CompanyUserRecord[];
  onClose: () => void;
  onComplete: (batch: BdBatchRecord) => void;
}

export function downloadBdSampleTemplate(): void {
  downloadExcelWorkbook(
    'Vakya_BD_Leads_Template.xlsx',
    'BD Leads',
    BD_EXCEL_TEMPLATE_HEADERS,
    [
      [
        'Example Tech Pvt Ltd (Delete or Replace)',
        'IT Services',
        '51-200',
        'https://example.in',
        'Bengaluru',
        'Karnataka',
        'Priya Sharma',
        'HR Manager',
        '+91 98765 43210',
        '9876501234',
        'priya.sharma@example.in',
        'LinkedIn',
        '5 Java Developers, 2 QA Engineers',
        '',
        'Reach out after 11 AM IST',
      ],
    ]
  );
}

export const BdUploadModal: React.FC<BdUploadModalProps> = ({
  companyId,
  currentUser,
  existingLeads,
  teamMembers,
  onClose,
  onComplete,
}) => {
  const paths = useMemo(() => bdPaths(companyId), [companyId]);
  const [step, setStep] = useState<'file' | 'map' | 'preview' | 'importing'>('file');
  const [fileName, setFileName] = useState('');
  const [batchName, setBatchName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([]);
  const [mapping, setMapping] = useState<Record<string, BdImportCanonicalField['key'] | ''>>({});
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [assignmentMode, setAssignmentMode] = useState<BdAssignmentMode>('from_column');
  const [selectedRrUids, setSelectedRrUids] = useState<string[]>(() => teamMembers.map((m) => m.uid));
  const [locationRulesText, setLocationRulesText] = useState(''); // format: "Karnataka=email@co.in"
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [errorMsg, setErrorMsg] = useState('');

  const existingMobiles = useMemo(
    () => new Set(existingLeads.map((l) => l.normalizedMobile).filter(Boolean)),
    [existingLeads]
  );
  const existingEmails = useMemo(
    () => new Set(existingLeads.map((l) => (l.normalizedEmail || '').toLowerCase()).filter(Boolean)),
    [existingLeads]
  );

  const validation = useMemo(() => {
    if (rawRows.length === 0) return { valid: [], duplicates: [], errors: [] };
    return validateBdImportRows(rawRows, mapping, existingMobiles, existingEmails);
  }, [rawRows, mapping, existingMobiles, existingEmails]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    try {
      const parsed = await readSpreadsheetFile(file);
      if (parsed.headers.length === 0 || parsed.rows.length === 0) {
        setErrorMsg('The uploaded file appears empty. Please download the sample template and try again.');
        return;
      }
      setFileName(file.name);
      setBatchName(file.name.replace(/\.(xlsx|xls|csv)$/i, '') + ` — ${new Date().toISOString().slice(0, 10)}`);
      setHeaders(parsed.headers);
      setRawRows(parsed.rows);
      setMapping(autoMapBdHeaders(parsed.headers));
      setStep('map');
    } catch {
      setErrorMsg('Could not read the spreadsheet. Please upload a valid .xlsx, .xls, or .csv file.');
    }
  };

  const handleDownloadErrors = () => {
    downloadExcelWorkbook(
      `BD_Import_Errors_${new Date().toISOString().slice(0, 10)}.xlsx`,
      'Errors',
      ['Row #', 'Company Name', 'Contact Name', 'Mobile', 'Email', 'Errors'],
      validation.errors.map((r) => [
        r.rowNumber,
        r.data.companyName,
        r.data.contactName,
        r.data.mobileNumber,
        r.data.email || '',
        r.errors.join(' | '),
      ])
    );
  };

  const parseLocationMap = (): Record<string, string> => {
    const map: Record<string, string> = {};
    locationRulesText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .forEach((line) => {
        const [loc, email] = line.split('=').map((s) => s.trim());
        if (!loc || !email) return;
        const member = teamMembers.find((m) => m.email.toLowerCase() === email.toLowerCase());
        if (member) map[loc.toLowerCase()] = member.uid;
      });
    return map;
  };

  const handleImport = async () => {
    const rowsToImport = skipDuplicates ? validation.valid : [...validation.valid, ...validation.duplicates];
    if (rowsToImport.length === 0) {
      setErrorMsg('No valid rows to import.');
      return;
    }
    setStep('importing');
    setProgress({ done: 0, total: rowsToImport.length });
    const now = new Date().toISOString();
    const batchId = `batch_${Date.now()}`;
    const membersForRr = teamMembers
      .filter((m) => selectedRrUids.includes(m.uid))
      .map((m) => ({ uid: m.uid, name: m.name, email: m.email, teamId: m.teamId, departmentId: m.departmentId }));
    const allMembers = teamMembers.map((m) => ({
      uid: m.uid,
      name: m.name,
      email: m.email,
      teamId: m.teamId,
      departmentId: m.departmentId,
    }));
    const locMap = parseLocationMap();

    try {
      // Chunked Firestore batch writes (400 docs per batch handles 1,000+ rows cleanly)
      const CHUNK = 400;
      for (let i = 0; i < rowsToImport.length; i += CHUNK) {
        const wb = writeBatch(db);
        const slice = rowsToImport.slice(i, i + CHUNK);
        slice.forEach((item, offset) => {
          const idx = i + offset;
          const assigned = assignImportedLead({
            index: idx,
            mode: assignmentMode,
            assignedToEmail: item.data.assignedTo,
            state: item.data.state,
            city: item.data.city,
            members: assignmentMode === 'round_robin' ? membersForRr : allMembers,
            locationMap: locMap,
          });
          const leadId = `lead_${Date.now()}_${idx}`;
          const leadDoc: BdLeadRecord = {
            id: leadId,
            companyId,
            batchId,
            batchName: batchName.trim() || fileName,
            companyName: item.data.companyName,
            industry: item.data.industry,
            companySize: item.data.companySize,
            website: item.data.website,
            city: item.data.city,
            state: item.data.state,
            contactName: item.data.contactName,
            designation: item.data.designation,
            mobileNumber: item.data.mobileNumber,
            normalizedMobile: item.data.normalizedMobile,
            alternateMobileNumber: item.data.alternateMobileNumber,
            normalizedAltMobile: item.data.normalizedAltMobile,
            email: item.data.email,
            normalizedEmail: item.data.normalizedEmail,
            leadSource: item.data.leadSource,
            hiringNeeds: item.data.hiringNeeds,
            remarks: item.data.remarks,
            stage: 'New',
            isDoNotCall: false,
            numberMarkedBad: false,
            attemptCount: 0,
            duplicateWarning: item.isDuplicate ? item.duplicateReason : undefined,
            assigneeId: assigned.uid,
            assigneeName: assigned.name,
            assigneeEmail: assigned.email,
            ownerId: assigned.uid || currentUser.uid,
            teamId: assigned.teamId || currentUser.teamId,
            departmentId: assigned.departmentId || currentUser.departmentId,
            createdAt: now,
            updatedAt: now,
          };
          wb.set(doc(db, paths.leadDoc(leadId)), leadDoc);
        });
        await wb.commit();
        setProgress({ done: Math.min(i + CHUNK, rowsToImport.length), total: rowsToImport.length });
      }

      const batchRecord: BdBatchRecord = {
        id: batchId,
        companyId,
        name: batchName.trim() || fileName,
        fileName,
        totalRows: rawRows.length,
        importedCount: rowsToImport.length,
        skippedDuplicateCount: skipDuplicates ? validation.duplicates.length : 0,
        errorCount: validation.errors.length,
        assignmentMode,
        uploadedByUid: currentUser.uid,
        uploadedByName: currentUser.name,
        createdAt: now,
      };
      await writeBatch(db).set(doc(db, paths.batchDoc(batchId)), batchRecord).commit();
      await addDoc(collection(db, paths.auditLogs), {
        companyId,
        action: 'BD_BATCH_UPLOADED',
        resourceId: batchId,
        actorUid: currentUser.uid,
        actorName: currentUser.name,
        summary: `Uploaded "${batchRecord.name}": ${batchRecord.importedCount} leads imported, ${batchRecord.skippedDuplicateCount} duplicates skipped, ${batchRecord.errorCount} errors.`,
        createdAt: now,
      }).catch(() => {});

      onComplete(batchRecord);
    } catch {
      setErrorMsg('Upload stopped before completion. Please verify your permissions and try again.');
      setStep('preview');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92vh] overflow-hidden flex flex-col border border-slate-200 dark:border-slate-800">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-[#0F294A] dark:text-sky-400" />
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Upload Leads (Excel / CSV)</h2>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-500 hover:text-slate-900">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
          {errorMsg && (
            <div className="rounded-lg border border-red-200 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-red-700 dark:text-red-300 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {errorMsg}
            </div>
          )}

          {step === 'file' && (
            <div className="space-y-4">
              <div className="rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 p-8 text-center space-y-3">
                <Upload className="h-9 w-9 mx-auto text-slate-400" />
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Select your Excel (.xlsx / .xls) or CSV file</p>
                  <p className="text-xs text-slate-500 mt-1">Supports 1,000+ rows with automatic duplicate checks and progress tracking.</p>
                </div>
                <label className="inline-flex items-center gap-2 rounded-lg bg-[#0F294A] text-white px-4 py-2.5 text-xs font-semibold cursor-pointer hover:opacity-95">
                  <FileSpreadsheet className="h-4 w-4" /> Choose File
                  <input type="file" accept=".xlsx,.xls,.csv" onChange={handleFileChange} className="hidden" />
                </label>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3.5">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100">Need the exact column format?</p>
                  <p className="text-slate-500">Includes all 15 columns with an example row.</p>
                </div>
                <button
                  type="button"
                  onClick={downloadBdSampleTemplate}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 font-medium hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" /> Download Sample Template
                </button>
              </div>
            </div>
          )}

          {step === 'map' && (
            <div className="space-y-4">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Batch Name</label>
                <input value={batchName} onChange={(e) => setBatchName(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
              </div>
              <div className="space-y-2">
                <p className="font-semibold text-slate-900 dark:text-slate-100">Map Columns ({rawRows.length} rows detected)</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-64 overflow-y-auto pr-1">
                  {headers.map((h) => (
                    <div key={h} className="flex items-center gap-2 border border-slate-200 dark:border-slate-800 rounded-lg p-2">
                      <span className="truncate w-1/2 font-medium text-slate-700 dark:text-slate-300" title={h}>{h}</span>
                      <select
                        value={mapping[h] || ''}
                        onChange={(e) => setMapping({ ...mapping, [h]: e.target.value as BdImportCanonicalField['key'] | '' })}
                        className="w-1/2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px]"
                      >
                        <option value="">Ignore</option>
                        {BD_IMPORT_FIELDS.map((f) => (
                          <option key={f.key} value={f.key}>{f.label}{f.required ? ' *' : ''}</option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
              <div className="flex justify-between pt-2">
                <button type="button" onClick={() => setStep('file')} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700">Back</button>
                <button type="button" onClick={() => setStep('preview')} className="px-4 py-2 rounded-lg bg-[#0F294A] text-white font-semibold">Validate & Preview</button>
              </div>
            </div>
          )}

          {step === 'preview' && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/30 p-3">
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-300">Valid New Leads</p>
                  <p className="text-xl font-bold text-emerald-800 dark:text-emerald-200">{validation.valid.length}</p>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-950/30 p-3">
                  <p className="text-[11px] text-amber-700 dark:text-amber-300">Duplicates Found</p>
                  <p className="text-xl font-bold text-amber-800 dark:text-amber-200">{validation.duplicates.length}</p>
                </div>
                <div className="rounded-xl border border-red-200 bg-red-50 dark:bg-red-950/30 p-3">
                  <p className="text-[11px] text-red-700 dark:text-red-300">Invalid Rows</p>
                  <p className="text-xl font-bold text-red-800 dark:text-red-200">{validation.errors.length}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2">
                  <input type="checkbox" checked={skipDuplicates} onChange={(e) => setSkipDuplicates(e.target.checked)} />
                  <span>Skip duplicate mobile / email rows (recommended)</span>
                </label>
                {validation.errors.length > 0 && (
                  <button type="button" onClick={handleDownloadErrors} className="inline-flex items-center gap-1.5 text-red-700 hover:underline font-medium">
                    <Download className="h-3.5 w-3.5" /> Download Error File ({validation.errors.length})
                  </button>
                )}
              </div>

              {/* Assignment Strategy */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
                <p className="font-semibold text-slate-900 dark:text-slate-100">Lead Assignment Option</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { id: 'from_column' as const, label: 'Assigned To Column' },
                    { id: 'round_robin' as const, label: 'Equal Round-Robin' },
                    { id: 'by_location' as const, label: 'By State / City' },
                    { id: 'unassigned' as const, label: 'Leave Unassigned' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setAssignmentMode(opt.id)}
                      className={`px-2.5 py-2 rounded-lg border text-[11px] font-medium ${
                        assignmentMode === opt.id
                          ? 'bg-[#0F294A] text-white border-[#0F294A]'
                          : 'border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {assignmentMode === 'round_robin' && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {teamMembers.map((m) => (
                      <label key={m.uid} className="inline-flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg">
                        <input
                          type="checkbox"
                          checked={selectedRrUids.includes(m.uid)}
                          onChange={(e) =>
                            setSelectedRrUids((prev) =>
                              e.target.checked ? [...prev, m.uid] : prev.filter((id) => id !== m.uid)
                            )
                          }
                        />
                        {m.name}
                      </label>
                    ))}
                  </div>
                )}
                {assignmentMode === 'by_location' && (
                  <textarea
                    rows={3}
                    value={locationRulesText}
                    onChange={(e) => setLocationRulesText(e.target.value)}
                    placeholder={'One rule per line, e.g.\nKarnataka=ravi@company.in\nMumbai=priya@company.in'}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 font-mono text-[11px]"
                  />
                )}
              </div>

              <div className="flex justify-between pt-2">
                <button type="button" onClick={() => setStep('map')} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700">Back</button>
                <button
                  type="button"
                  onClick={handleImport}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F294A] text-white font-semibold"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Import {skipDuplicates ? validation.valid.length : validation.valid.length + validation.duplicates.length} Leads
                </button>
              </div>
            </div>
          )}

          {step === 'importing' && (
            <div className="py-10 text-center space-y-3">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Importing leads… {progress.done} / {progress.total}
              </p>
              <div className="w-full max-w-md mx-auto h-3 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-[#0F294A] dark:bg-sky-500 transition-all"
                  style={{ width: `${progress.total ? Math.round((progress.done / progress.total) * 100) : 0}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500">Please keep this window open until all rows finish saving.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
