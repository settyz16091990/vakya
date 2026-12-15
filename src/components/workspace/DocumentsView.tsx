import React, { useRef, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, serverTimestamp } from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { Download, FileText, Trash2, Upload } from 'lucide-react';
import { BRAND } from '../../config/brand';
import { db, handleFirestoreError, OperationType, storage } from '../../lib/firebase';
import { formatDateIndia, formatFileSize } from '../../lib/indiaFormat';
import type { AuthClaims, CompanyRecord, CompanyUserRecord, DocumentRecord, VendorRecord } from '../../types/vakya';

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

interface DocumentsViewProps {
  company: CompanyRecord;
  claims: AuthClaims;
  currentUser: CompanyUserRecord;
  readOnly: boolean;
  maxSizeMb: number;
  documents: DocumentRecord[];
  vendors: VendorRecord[];
}

export const DocumentsView: React.FC<DocumentsViewProps> = ({
  company,
  claims,
  currentUser,
  readOnly,
  maxSizeMb,
  documents,
  vendors,
}) => {
  const companyId = company.companyId;
  const isAdmin = claims.role === 'company_admin';
  const isVendor = claims.role === 'vendor_admin' || claims.role === 'vendor_user';

  const [title, setTitle] = useState('');
  const [documentType, setDocumentType] = useState('Policy');
  const [sharedVendorId, setSharedVendorId] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const effectiveLimitBytes = (maxSizeMb || BRAND.SECURITY.DEFAULT_DOC_SIZE_MB) * 1024 * 1024;

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    if (!selectedFile || !title.trim() || readOnly || isVendor) return;

    if (!ALLOWED_MIME_TYPES.has(selectedFile.type)) {
      setMessage({ type: 'err', text: 'Only PDF, PNG, JPG, DOC, and DOCX files are permitted.' });
      return;
    }
    if (selectedFile.size > effectiveLimitBytes) {
      setMessage({ type: 'err', text: `File exceeds your company's ${maxSizeMb} MB upload limit.` });
      return;
    }

    setUploading(true);
    const docId = `doc_${Date.now().toString(36)}`;
    const existingSameTitle = documents.filter((d) => d.title.toLowerCase() === title.trim().toLowerCase());
    const version = existingSameTitle.length + 1;
    const safeFileName = selectedFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `companies/${companyId}/documents/${docId}/v${version}/${safeFileName}`;
    const firestorePath = `companies/${companyId}/documents`;

    try {
      // Upload untouched original file bytes to tenant-isolated Storage path
      const storageRef = ref(storage, storagePath);
      await uploadBytes(storageRef, selectedFile, {
        contentType: selectedFile.type,
        customMetadata: sharedVendorId ? { sharedWithVendorId: sharedVendorId } : undefined,
      });

      await addDoc(collection(db, firestorePath), {
        companyId,
        title: title.trim(),
        documentType,
        moduleKey: 'shared',
        fileName: selectedFile.name,
        mimeType: selectedFile.type,
        sizeBytes: selectedFile.size,
        version,
        storagePath,
        ownerId: currentUser.uid,
        teamId: claims.teamId || '',
        departmentId: claims.departmentId || '',
        sharedWithVendorId: sharedVendorId || '',
        createdAt: serverTimestamp(),
      });

      setTitle('');
      setSelectedFile(null);
      if (fileRef.current) fileRef.current.value = '';
      setMessage({ type: 'ok', text: `Uploaded "${selectedFile.name}" (v${version}) untouched.` });
    } catch (err) {
      setMessage({
        type: 'err',
        text: 'Upload requires Cloud Storage enabled on your Firebase project with Vakya storage rules.',
      });
      if (err instanceof Error && err.message.includes('permission')) {
        handleFirestoreError(err, OperationType.CREATE, firestorePath);
      }
    } finally {
      setUploading(false);
    }
  };

  const handleDownloadOriginal = async (item: DocumentRecord) => {
    setMessage(null);
    try {
      const url = await getDownloadURL(ref(storage, item.storagePath));
      const a = document.createElement('a');
      a.href = url;
      a.download = item.fileName;
      a.rel = 'noopener noreferrer';
      a.click();
    } catch {
      setMessage({ type: 'err', text: 'Could not generate a short-lived download link for this file.' });
    }
  };

  const handleDelete = async (docId: string) => {
    if (!isAdmin || readOnly) return;
    const path = `companies/${companyId}/documents/${docId}`;
    try {
      await deleteDoc(doc(db, path));
      setMessage({ type: 'ok', text: 'Document metadata removed.' });
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-display font-bold">Document Vault</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Original files are stored untouched under your company&apos;s isolated storage path. Max size: {maxSizeMb} MB (PDF, PNG, JPG, DOC, DOCX).
        </p>
      </div>

      {message && (
        <div
          role="status"
          className={`rounded-lg border px-4 py-3 text-sm ${
            message.type === 'ok'
              ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200'
              : 'border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200'
          }`}
        >
          {message.text}
        </div>
      )}

      {!isVendor && (
        <form
          onSubmit={handleUpload}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
        >
          <h2 className="text-base font-display font-semibold flex items-center gap-2">
            <Upload className="h-4 w-4 text-slate-500" />
            Upload Untouched Original Document
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Document title (same title increments version)"
              className="md:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
            <select
              value={documentType}
              onChange={(e) => setDocumentType(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="Policy">Policy</option>
              <option value="Contract">Contract / MSA</option>
              <option value="Resume">Resume / CV</option>
              <option value="Invoice">GST Invoice</option>
              <option value="Compliance">Compliance</option>
            </select>
            <select
              value={sharedVendorId}
              onChange={(e) => setSharedVendorId(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="">Internal only</option>
              {vendors.filter((v) => v.status === 'active').map((v) => (
                <option key={v.id} value={v.id}>Share with {v.vendorName}</option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              ref={fileRef}
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.doc,.docx"
              onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
              className="text-xs text-slate-600 dark:text-slate-400"
            />
            <button
              type="submit"
              disabled={uploading || !selectedFile || !title.trim() || readOnly}
              className="rounded-lg bg-[#0F294A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#173B6B] disabled:opacity-50"
            >
              {uploading ? 'Uploading...' : 'Upload Document'}
            </button>
          </div>
        </form>
      )}

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        {documents.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <FileText className="h-8 w-8 text-slate-300 dark:text-slate-600 mx-auto" />
            <p className="text-sm font-medium">No documents uploaded yet</p>
            <p className="text-xs text-slate-500">
              Upload policies, MSAs, or templates above. Every original file stays untouched and versioned.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="px-6 py-3 font-medium">Document</th>
                  <th className="px-4 py-3 font-medium">Type</th>
                  <th className="px-4 py-3 font-medium">Version</th>
                  <th className="px-4 py-3 font-medium text-right">Size</th>
                  <th className="px-4 py-3 font-medium">Uploaded</th>
                  <th className="px-6 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {documents.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-6 py-3.5">
                      <p className="font-medium text-slate-900 dark:text-slate-100">{d.title}</p>
                      <p className="text-slate-500 font-mono text-[11px]">{d.fileName}</p>
                    </td>
                    <td className="px-4 py-3.5">{d.documentType}</td>
                    <td className="px-4 py-3.5 font-mono tabular-nums">v{d.version}</td>
                    <td className="px-4 py-3.5 text-right tabular-nums">{formatFileSize(d.sizeBytes)}</td>
                    <td className="px-4 py-3.5 tabular-nums text-slate-500">{formatDateIndia(d.createdAt)}</td>
                    <td className="px-6 py-3.5 text-right space-x-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void handleDownloadOriginal(d)}
                        className="inline-flex items-center gap-1 text-[#1D4ED8] dark:text-sky-400 font-medium hover:underline"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Original
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => void handleDelete(d.id)}
                          aria-label={`Delete ${d.title}`}
                          className="text-red-600 hover:text-red-800"
                        >
                          <Trash2 className="h-3.5 w-3.5 inline" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
