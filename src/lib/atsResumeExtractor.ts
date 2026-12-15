import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import type { ExtractWorkerRequest, ExtractWorkerResponse } from '../workers/resumeTextWorker';
import {
  CANDIDATE_EXCEL_TEMPLATE_HEADERS,
  CLIENT_EXCEL_TEMPLATE_HEADERS,
  isResumeFileName,
} from './atsParser';

/**
 * 4-Worker non-blocking background pool for resume text extraction.
 */
class ResumeTextWorkerPool {
  private workers: Worker[] = [];
  private busy = new Set<Worker>();
  private queue: {
    req: ExtractWorkerRequest;
    resolve: (res: ExtractWorkerResponse) => void;
  }[] = [];
  private readonly poolSize = 4;

  private ensureWorkers() {
    if (this.workers.length > 0 || typeof Worker === 'undefined') return;
    for (let i = 0; i < this.poolSize; i++) {
      const w = new Worker(new URL('../workers/resumeTextWorker.ts', import.meta.url), {
        type: 'module',
      });
      this.workers.push(w);
    }
  }

  public extract(fileName: string, mimeType: string, buffer: ArrayBuffer): Promise<ExtractWorkerResponse> {
    const id = `ext_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    // Copy buffer so original file bytes remain untouched
    const copy = buffer.slice(0);
    this.ensureWorkers();

    if (this.workers.length === 0) {
      return Promise.resolve({ id, text: '', status: 'unreadable_doc', pageCount: 0 });
    }

    return new Promise((resolve) => {
      this.queue.push({ req: { id, fileName, mimeType, buffer: copy }, resolve });
      this.pump();
    });
  }

  private pump() {
    if (this.queue.length === 0) return;
    const idleWorker = this.workers.find((w) => !this.busy.has(w));
    if (!idleWorker) return;

    const job = this.queue.shift();
    if (!job) return;

    this.busy.add(idleWorker);
    const cleanup = () => {
      idleWorker.onmessage = null;
      idleWorker.onerror = null;
      this.busy.delete(idleWorker);
      this.pump();
    };

    idleWorker.onmessage = (ev: MessageEvent<ExtractWorkerResponse>) => {
      cleanup();
      job.resolve(ev.data);
    };
    idleWorker.onerror = () => {
      cleanup();
      job.resolve({
        id: job.req.id,
        text: '',
        status: job.req.fileName.toLowerCase().endsWith('.doc') ? 'unreadable_doc' : 'scanned_no_text',
        pageCount: 0,
      });
    };

    idleWorker.postMessage(job.req, [job.req.buffer]);
  }
}

export const resumeWorkerPool = new ResumeTextWorkerPool();

/**
 * Unpack a ZIP archive of resumes in the browser.
 * Silently ignores non-resume files and lists them in `skippedNonResumes`.
 */
export async function unpackResumeZip(zipFile: File): Promise<{
  resumes: File[];
  skippedNonResumes: string[];
}> {
  const zip = await JSZip.loadAsync(zipFile);
  const resumes: File[] = [];
  const skippedNonResumes: string[] = [];

  const entries = Object.values(zip.files);
  for (const entry of entries) {
    if (entry.dir) continue;
    const baseName = entry.name.split('/').pop() || entry.name;
    // Skip macOS hidden metadata entries
    if (baseName.startsWith('._') || entry.name.startsWith('__MACOSX/')) continue;

    if (!isResumeFileName(baseName)) {
      skippedNonResumes.push(baseName);
      continue;
    }

    const blob = await entry.async('blob');
    const lower = baseName.toLowerCase();
    const mime = lower.endsWith('.pdf')
      ? 'application/pdf'
      : lower.endsWith('.docx')
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : 'application/msword';
    resumes.push(new File([blob], baseName, { type: mime }));
  }

  return { resumes, skippedNonResumes };
}

/**
 * Parse an uploaded Excel (.xlsx, .xls) or CSV file into headers + rows.
 */
export async function readSpreadsheetFile(file: File): Promise<{
  headers: string[];
  rows: Record<string, unknown>[];
}> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array', raw: true });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) return { headers: [], rows: [] };
  const sheet = wb.Sheets[firstSheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
  if (matrix.length === 0) return { headers: [], rows: [] };

  const headers = (matrix[0] || []).map((h) => String(h ?? '').trim()).filter(Boolean);
  const rows: Record<string, unknown>[] = [];
  for (let i = 1; i < matrix.length; i++) {
    const rawRow = matrix[i] || [];
    const hasAnyValue = rawRow.some((cell) => String(cell ?? '').trim() !== '');
    if (!hasAnyValue) continue;
    const rec: Record<string, unknown> = {};
    headers.forEach((h, idx) => {
      rec[h] = rawRow[idx] ?? '';
    });
    rows.push(rec);
  }
  return { headers, rows };
}

/**
 * Download an Excel (.xlsx) workbook in the browser.
 */
export function downloadExcelWorkbook(
  fileName: string,
  sheetName: string,
  headers: readonly string[],
  rows: (string | number)[][]
): void {
  const ws = XLSX.utils.aoa_to_sheet([[...headers], ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
}

/**
 * Download Candidate Import Template with the EXACT 14 headings in the required order
 * plus a clearly marked example row.
 */
export function downloadCandidateImportTemplate(): void {
  downloadExcelWorkbook(
    'Vakya_Candidate_Import_Template.xlsx',
    'Candidates',
    CANDIDATE_EXCEL_TEMPLATE_HEADERS,
    [
      [
        'Senior Java Developer (Example Row - Delete or Replace)',
        '25-Oct-2026',
        'Aarav Kulkarni (Example)',
        'aarav.example@domain.in',
        '+91 98765 43210',
        'Bengaluru',
        'Bengaluru, Hyderabad, Remote',
        '5.5 years',
        'Example Tech Services Pvt Ltd',
        'Senior Software Engineer',
        'IT Services',
        'Java, Spring Boot, Microservices, SQL',
        '14 LPA',
        '30 days',
      ],
    ]
  );
}

/**
 * Download Client & End Client Import Template.
 */
export function downloadClientImportTemplate(): void {
  downloadExcelWorkbook(
    'Vakya_Clients_Import_Template.xlsx',
    'Clients',
    CLIENT_EXCEL_TEMPLATE_HEADERS,
    [
      [
        '',
        'Example Staffing Partner (Delete or Replace)',
        'Has End Clients',
        'Example End Client Corp',
        'Bengaluru',
        'Meera Nair',
        'meera@example.in',
        '+91 98450 11223',
      ],
    ]
  );
}
