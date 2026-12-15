import { isValidEmail, normalizeEmail } from './indiaFormat';

export interface ParsedSheet {
  headers: string[];
  rows: string[][];
}

export interface ImportValidationRow {
  rowIndex: number;
  mapped: Record<string, string>;
  status: 'valid' | 'duplicate' | 'error';
  errors: string[];
}

export interface ImportPreviewSummary {
  batchId: string;
  totalRows: number;
  validCount: number;
  duplicateCount: number;
  errorCount: number;
  rows: ImportValidationRow[];
}

/**
 * RFC-4180 compliant CSV / TSV parser supporting quoted fields and commas inside quotes.
 */
export function parseCsvText(rawText: string): ParsedSheet {
  const text = rawText.replace(/^\uFEFF/, '').trim();
  if (!text) return { headers: [], rows: [] };

  const firstLine = text.split(/\r?\n/)[0] || '';
  const delimiter = firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : ',';

  const matrix: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      matrix.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      matrix.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((v) => v.length > 0)) {
    matrix.push(row);
  }

  if (matrix.length === 0) return { headers: [], rows: [] };
  const [headers, ...rows] = matrix;
  return { headers, rows };
}

export function generateBatchId(prefix = 'IMP'): string {
  const ts = Date.now().toString(36).toUpperCase();
  const rnd = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}-${ts}-${rnd}`;
}

export interface TargetColumnSpec {
  key: string;
  label: string;
  required: boolean;
  type?: 'text' | 'email' | 'date';
}

export function validateMappedImport(
  sheet: ParsedSheet,
  columnMapping: Record<string, string>, // targetKey -> sourceHeader
  targetSpecs: TargetColumnSpec[],
  existingUniqueKeys: Set<string>,
  uniqueKeyField: string
): ImportPreviewSummary {
  const headerIdx = new Map<string, number>();
  sheet.headers.forEach((h, i) => headerIdx.set(h, i));

  const seenInBatch = new Set<string>();
  const validated: ImportValidationRow[] = [];
  let validCount = 0;
  let duplicateCount = 0;
  let errorCount = 0;

  sheet.rows.forEach((rawRow, idx) => {
    const mapped: Record<string, string> = {};
    const errors: string[] = [];

    for (const spec of targetSpecs) {
      const sourceHeader = columnMapping[spec.key];
      const colPos = sourceHeader ? headerIdx.get(sourceHeader) : undefined;
      let val = colPos !== undefined ? (rawRow[colPos] || '').trim() : '';

      if (spec.type === 'email' && val) {
        val = normalizeEmail(val);
      }
      mapped[spec.key] = val;

      if (spec.required && !val) {
        errors.push(`Missing required field "${spec.label}".`);
      } else if (spec.type === 'email' && val && !isValidEmail(val)) {
        errors.push(`Invalid email address "${val}".`);
      }
    }

    const uniqueVal = (mapped[uniqueKeyField] || '').toLowerCase();
    let status: ImportValidationRow['status'] = 'valid';

    if (errors.length > 0) {
      status = 'error';
      errorCount++;
    } else if (uniqueVal && (existingUniqueKeys.has(uniqueVal) || seenInBatch.has(uniqueVal))) {
      status = 'duplicate';
      errors.push(`Duplicate ${uniqueKeyField} "${uniqueVal}".`);
      duplicateCount++;
    } else {
      if (uniqueVal) seenInBatch.add(uniqueVal);
      validCount++;
    }

    validated.push({
      rowIndex: idx + 2, // 1-based + header row
      mapped,
      status,
      errors,
    });
  });

  return {
    batchId: generateBatchId(),
    totalRows: sheet.rows.length,
    validCount,
    duplicateCount,
    errorCount,
    rows: validated,
  };
}

export function buildCsvString(headers: string[], rows: (string | number | boolean | null | undefined)[][]): string {
  const escapeCell = (val: unknown) => {
    const str = val === null || val === undefined ? '' : String(val);
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  return [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
}
