import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import mammoth from 'mammoth';

// Configure pdf.js worker source cleanly for Vite bundling
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ExtractWorkerRequest {
  id: string;
  fileName: string;
  mimeType: string;
  buffer: ArrayBuffer;
}

export interface ExtractWorkerResponse {
  id: string;
  text: string;
  status: 'indexed' | 'scanned_no_text' | 'unreadable_doc';
  pageCount: number;
}

const MAX_PDF_PAGES = 15;
const MAX_TEXT_CHARS = 200_000;

function extractLegacyDocFallback(buffer: ArrayBuffer): string {
  // Best-effort printable ASCII/UTF-8 extraction for binary .doc files
  const bytes = new Uint8Array(buffer);
  let out = '';
  let run = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if ((b >= 32 && b <= 126) || b === 9 || b === 10 || b === 13) {
      run += String.fromCharCode(b);
    } else {
      if (run.trim().length >= 5) {
        out += run + '\n';
      }
      run = '';
      if (out.length >= MAX_TEXT_CHARS) break;
    }
  }
  if (run.trim().length >= 5) out += run;
  // Filter noisy binary metadata fragments
  return out
    .replace(/[^\x20-\x7E\n\r\t]/g, ' ')
    .replace(/\s{3,}/g, '\n')
    .trim()
    .slice(0, MAX_TEXT_CHARS);
}

async function extractResumeText(req: ExtractWorkerRequest): Promise<ExtractWorkerResponse> {
  const lower = req.fileName.toLowerCase();

  try {
    // 1. PDF via pdf.js (first 15 pages max)
    if (lower.endsWith('.pdf') || req.mimeType === 'application/pdf') {
      const loadingTask = pdfjsLib.getDocument({
        data: new Uint8Array(req.buffer),
        useSystemFonts: true,
      });
      const pdf = await loadingTask.promise;
      const pagesToRead = Math.min(pdf.numPages, MAX_PDF_PAGES);
      const chunks: string[] = [];

      for (let pageNum = 1; pageNum <= pagesToRead; pageNum++) {
        const page = await pdf.getPage(pageNum);
        const content = await page.getTextContent();
        const pageText = content.items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ');
        chunks.push(pageText);
        if (chunks.join('\n').length >= MAX_TEXT_CHARS) break;
      }

      const combined = chunks.join('\n').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT_CHARS);
      if (combined.length < 20) {
        return {
          id: req.id,
          text: '',
          status: 'scanned_no_text',
          pageCount: pdf.numPages,
        };
      }
      return {
        id: req.id,
        text: combined,
        status: 'indexed',
        pageCount: pdf.numPages,
      };
    }

    // 2. DOCX via mammoth (raw text only — safe, zero raw HTML injection)
    if (
      lower.endsWith('.docx') ||
      req.mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ) {
      const result = await mammoth.extractRawText({ arrayBuffer: req.buffer });
      const text = (result.value || '').trim().slice(0, MAX_TEXT_CHARS);
      return {
        id: req.id,
        text,
        status: text.length >= 15 ? 'indexed' : 'scanned_no_text',
        pageCount: 1,
      };
    }

    // 3. Legacy .doc fallback
    if (lower.endsWith('.doc') || req.mimeType === 'application/msword') {
      const text = extractLegacyDocFallback(req.buffer);
      const wordCount = text.split(/\s+/).filter((w) => /^[a-zA-Z]{2,}$/.test(w)).length;
      if (wordCount < 12) {
        return {
          id: req.id,
          text: '',
          status: 'unreadable_doc',
          pageCount: 1,
        };
      }
      return {
        id: req.id,
        text,
        status: 'indexed',
        pageCount: 1,
      };
    }

    return { id: req.id, text: '', status: 'unreadable_doc', pageCount: 0 };
  } catch {
    return {
      id: req.id,
      text: '',
      status: lower.endsWith('.doc') ? 'unreadable_doc' : 'scanned_no_text',
      pageCount: 0,
    };
  }
}

self.onmessage = async (event: MessageEvent<ExtractWorkerRequest>) => {
  const response = await extractResumeText(event.data);
  self.postMessage(response);
};
