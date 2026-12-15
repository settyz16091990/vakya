import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  FolderOpen,
  Loader2,
  RefreshCw,
  UploadCloud,
  XCircle,
} from 'lucide-react';
import { useAtsUpload, type BulkFileStatus } from '../../context/AtsUploadContext';
import { Modal } from '../Modal';

interface AtsBulkUploadModalProps {
  onViewUploadedCandidates?: (batchId: string) => void;
}

const STATUS_BADGE: Record<BulkFileStatus, { label: string; cls: string }> = {
  queued: { label: 'Queued', cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' },
  uploading: { label: 'Uploading', cls: 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300' },
  reading: { label: 'Reading', cls: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300' },
  done: { label: 'Done', cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300' },
  duplicate_skipped: { label: 'Duplicate skipped', cls: 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300' },
  updated_version: { label: 'Updated version', cls: 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300' },
  skipped_not_resume: { label: 'Skipped (not a resume)', cls: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400' },
  skipped_too_large: { label: 'Skipped (> 2 MB)', cls: 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300' },
  awaiting_duplicate_choice: { label: 'Needs confirmation', cls: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200' },
  failed: { label: 'Failed', cls: 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300' },
};

export const AtsBulkUploadModal: React.FC<AtsBulkUploadModalProps> = ({
  onViewUploadedCandidates,
}) => {
  const {
    isModalOpen,
    closeUploadModal,
    items,
    summary,
    isUploading,
    pendingDuplicate,
    startUpload,
    retryItem,
    retryAllFailed,
    resolvePendingDuplicate,
    clearSession,
  } = useAtsUpload();

  const [dragActive, setDragActive] = useState(false);
  const [batchLabel, setBatchLabel] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);

  // Support Ctrl+V paste of resume files while the upload modal is open
  useEffect(() => {
    if (!isModalOpen) return;
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files || []);
      if (files.length > 0) {
        e.preventDefault();
        void startUpload(files, { batchLabel: batchLabel.trim() || undefined });
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [isModalOpen, startUpload, batchLabel]);

  const handleFileSelection = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    void startUpload(files, { batchLabel: batchLabel.trim() || undefined });
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length > 0) {
      void startUpload(files, { batchLabel: batchLabel.trim() || undefined });
    }
  };

  const completedCount = items.filter((i) =>
    ['done', 'duplicate_skipped', 'updated_version', 'skipped_not_resume', 'skipped_too_large', 'failed'].includes(
      i.status
    )
  ).length;
  const pct = items.length > 0 ? Math.round((completedCount / items.length) * 100) : 0;

  return (
    <Modal open={isModalOpen} onClose={closeUploadModal} title="Upload Resumes" maxWidth="lg">
      <div className="space-y-4">
        {/* Optional batch name */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <label className="text-xs font-medium text-slate-600 dark:text-slate-300 shrink-0">
            Batch name (optional):
          </label>
          <input
            type="text"
            value={batchLabel}
            onChange={(e) => setBatchLabel(e.target.value)}
            placeholder="e.g. Bengaluru Java Drive - Oct 2026"
            className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
          />
        </div>

        {/* Large Drag-and-Drop Zone (uploads start immediately on drop or select) */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
          }}
          className={`cursor-pointer rounded-xl border-2 border-dashed p-7 text-center transition-colors ${
            dragActive
              ? 'border-[#0F294A] bg-blue-50/60 dark:border-sky-400 dark:bg-sky-950/30'
              : 'border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/40 hover:border-slate-400 dark:hover:border-slate-500'
          }`}
        >
          <UploadCloud className="mx-auto h-9 w-9 text-[#0F294A] dark:text-sky-400" />
          <p className="mt-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
            Drop resumes here or click to select
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            PDF, DOC, or DOCX up to 2 MB each · Up to 200 files per batch · Press Ctrl+V to paste files · Uploads start immediately
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            Original files are preserved untouched for viewing and downloading.
          </p>
        </div>

        {/* Hidden Inputs */}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,.doc,.docx"
          className="hidden"
          onChange={(e) => {
            handleFileSelection(e.target.files);
            e.target.value = '';
          }}
        />
        <input
          ref={folderInputRef}
          type="file"
          multiple
          webkitdirectory=""
          className="hidden"
          onChange={(e) => {
            handleFileSelection(e.target.files);
            e.target.value = '';
          }}
        />
        <input
          ref={zipInputRef}
          type="file"
          accept=".zip"
          className="hidden"
          onChange={(e) => {
            handleFileSelection(e.target.files);
            e.target.value = '';
          }}
        />

        {/* Quick Select Folder & Upload ZIP buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => folderInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Select Folder
          </button>
          <button
            type="button"
            onClick={() => zipInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Archive className="h-3.5 w-3.5" />
            Upload ZIP
          </button>
          {isUploading && (
            <span className="ml-auto text-xs text-slate-500">
              You can close this window and keep working — progress stays visible at the bottom right.
            </span>
          )}
        </div>

        {/* Possible Duplicate Confirmation Prompt (Single-File Upload) */}
        {pendingDuplicate && (
          <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 p-4 space-y-2.5">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-900 dark:text-amber-100">
                <p className="font-semibold">Possible duplicate detected</p>
                <p className="mt-0.5">
                  <strong>{pendingDuplicate.file.name}</strong> matches existing candidate{' '}
                  <strong>{pendingDuplicate.matchedCandidate.name}</strong> ({pendingDuplicate.matchReason}).
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void resolvePendingDuplicate('update_version')}
                className="rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
              >
                Add as updated version
              </button>
              <button
                type="button"
                onClick={() => void resolvePendingDuplicate('keep_both')}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                Keep both
              </button>
              <button
                type="button"
                onClick={() => void resolvePendingDuplicate('skip')}
                className="rounded-lg border border-amber-300 dark:border-amber-700 px-3 py-1.5 text-xs font-medium text-amber-900 dark:text-amber-200"
              >
                Skip
              </button>
            </div>
          </div>
        )}

        {/* Progress Bar & File Status List */}
        {items.length > 0 && (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-200">
                {isUploading
                  ? `Processing ${completedCount} of ${items.length} file(s)...`
                  : `Processed ${items.length} file(s)`}
              </span>
              <span className="tabular-nums text-slate-500">{pct}%</span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-[#0F294A] dark:bg-sky-500 transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>

            <div className="max-h-64 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
              {items.map((item) => {
                const badge = STATUS_BADGE[item.status];
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-3 py-2 text-xs bg-white dark:bg-slate-900/60"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
                        {item.fileName}
                      </p>
                      {item.message && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {item.message}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {(item.status === 'uploading' || item.status === 'reading') && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0F294A] dark:text-sky-400" />
                      )}
                      {item.status === 'done' && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />}
                      {item.status === 'failed' && <XCircle className="h-3.5 w-3.5 text-red-600" />}
                      <span className={`rounded px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}>
                        {badge.label}
                      </span>
                      {item.status === 'failed' && item.file && (
                        <button
                          type="button"
                          onClick={() => void retryItem(item.id)}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-2 py-0.5 text-[11px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <RefreshCw className="h-3 w-3" />
                          Retry
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Final Summary Bar */}
        {summary && !isUploading && (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-4 space-y-3">
            <p className="text-xs font-medium text-slate-800 dark:text-slate-100">
              {summary.uploaded} uploaded, {summary.duplicatesSkipped} duplicates skipped,{' '}
              {summary.updatedVersions} updated versions, {summary.incomplete} with missing details,{' '}
              {summary.failed} failed
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {onViewUploadedCandidates && (
                <button
                  type="button"
                  onClick={() => {
                    onViewUploadedCandidates(summary.batchId);
                    closeUploadModal();
                  }}
                  className="rounded-lg bg-[#0F294A] dark:bg-sky-600 px-3.5 py-1.5 text-xs font-medium text-white hover:opacity-90"
                >
                  View uploaded candidates
                </button>
              )}
              {summary.failed > 0 && (
                <button
                  type="button"
                  onClick={() => void retryAllFailed()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry failed
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  clearSession();
                  fileInputRef.current?.click();
                }}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                Upload more
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
