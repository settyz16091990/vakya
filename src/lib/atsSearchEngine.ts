/**
 * ATS Resume Search Engine & Inverted Indexer.
 *
 * Scalability architecture (5,000+ resumes per company in <2s):
 * - Each resume stores an inverted index document at:
 *   `companies/{companyId}/ats/{companyId}_ats/searchIndex/{candidateId}`
 * - Normalized single tokens + canonical tech/business aliases + 2-word key phrases
 *   (capped at 1,000 deduplicated tokens per resume) are stored in `tokens: string[]`
 *   alongside term frequencies (`tokenFreq`) and a clean `snippetSource`.
 * - Firestore executes a scoped `array-contains-any` query (up to 30 query tokens)
 *   filtered strictly by the user's visibility scope (`ownerId` / `teamId` / `departmentId`)
 *   so full resume files/texts are NEVER downloaded to the browser to search.
 * - Client-side ranking scores the returned index hits by keyword coverage, frequency,
 *   and produces highlighted context snippets.
 */

export const MAX_RESUME_TEXT_CHARS = 200_000;
export const MAX_INDEX_TOKENS = 1_000;
export const MAX_SNIPPET_SOURCE_CHARS = 25_000;

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'have', 'has', 'had', 'are', 'was',
  'were', 'will', 'would', 'could', 'should', 'into', 'onto', 'upon', 'over', 'under',
  'about', 'above', 'below', 'between', 'through', 'during', 'before', 'after', 'using',
  'used', 'work', 'worked', 'working', 'experience', 'years', 'year', 'month', 'months',
  'resume', 'curriculum', 'vitae', 'summary', 'profile', 'objective', 'education', 'skills',
  'projects', 'project', 'responsibilities', 'company', 'india', 'present', 'current',
  'role', 'team', 'based', 'including', 'also', 'well', 'such', 'their', 'your', 'our',
]);

/**
 * Canonical synonym normalization map for Indian IT & Non-IT recruiting search.
 * Handles variants such as: node js = nodejs = node.js, reactjs = react, c sharp = c#, etc.
 */
const CANONICAL_PHRASE_MAP: readonly [RegExp, string][] = [
  [/\bnode[\s.\-_]*js\b/gi, 'nodejs'],
  [/\breact[\s.\-_]*js\b/gi, 'react'],
  [/\bnext[\s.\-_]*js\b/gi, 'nextjs'],
  [/\bvue[\s.\-_]*js\b/gi, 'vuejs'],
  [/\bangular[\s.\-_]*js\b/gi, 'angular'],
  [/\bexpress[\s.\-_]*js\b/gi, 'expressjs'],
  [/\bc\s*sharp\b|c#/gi, 'csharp'],
  [/\bc\+\+|\bcpp\b/gi, 'cpp'],
  [/\bdot\s*net\b|\.net\b/gi, 'dotnet'],
  [/\bspring[\s.\-_]*boot\b/gi, 'springboot'],
  [/\btype[\s.\-_]*script\b/gi, 'typescript'],
  [/\bjava[\s.\-_]*script\b/gi, 'javascript'],
  [/\bpostgre[\s.\-_]*sql\b|\bpostgres\b/gi, 'postgresql'],
  [/\bms[\s.\-_]*sql\b|\bsql[\s.\-_]*server\b/gi, 'mssql'],
  [/\bmy[\s.\-_]*sql\b/gi, 'mysql'],
  [/\bmongo[\s.\-_]*db\b/gi, 'mongodb'],
  [/\bpower[\s.\-_]*bi\b/gi, 'powerbi'],
  [/\baccounts[\s.\-_]*payable\b/gi, 'accounts_payable'],
  [/\baccounts[\s.\-_]*receivable\b/gi, 'accounts_receivable'],
  [/\bhuman[\s.\-_]*resources\b/gi, 'hr'],
  [/\btalent[\s.\-_]*acquisition\b/gi, 'talent_acquisition'],
  [/\bsap[\s.\-_]*fico\b/gi, 'sap_fico'],
  [/\bsap[\s.\-_]*abap\b/gi, 'sap_abap'],
  [/\bsap[\s.\-_]*mm\b/gi, 'sap_mm'],
  [/\bsap[\s.\-_]*sd\b/gi, 'sap_sd'],
  [/\bdata[\s.\-_]*science\b/gi, 'data_science'],
  [/\bmachine[\s.\-_]*learning\b/gi, 'machine_learning'],
  [/\bci[\s/\-_]*cd\b/gi, 'cicd'],
  [/\bk8s\b/gi, 'kubernetes'],
  [/\baws\b/gi, 'aws'],
  [/\bgcp\b/gi, 'gcp'],
  [/\bgoogle[\s.\-_]*cloud\b/gi, 'gcp'],
  [/\bui[\s/\-_]*ux\b/gi, 'uiux'],
];

const SINGLE_TOKEN_ALIASES: Record<string, string> = {
  reactjs: 'react',
  nodejs: 'nodejs',
  node: 'nodejs',
  js: 'javascript',
  ts: 'typescript',
  py: 'python',
  golang: 'go',
  postgres: 'postgresql',
  mongo: 'mongodb',
  k8s: 'kubernetes',
  'c#': 'csharp',
  'c++': 'cpp',
  '.net': 'dotnet',
  springboot: 'springboot',
};

export function normalizeTextForSearch(raw: string): string {
  let text = String(raw || '').toLowerCase();
  for (const [pattern, canonical] of CANONICAL_PHRASE_MAP) {
    text = text.replace(pattern, ` ${canonical} `);
  }
  return text.replace(/[^a-z0-9_+#.\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function normalizeSingleToken(token: string): string {
  const cleaned = token.toLowerCase().replace(/^[.\-_]+|[.\-_]+$/g, '');
  if (!cleaned) return '';
  if (SINGLE_TOKEN_ALIASES[cleaned]) return SINGLE_TOKEN_ALIASES[cleaned];
  return cleaned.replace(/[^a-z0-9_]/g, '');
}

/**
 * Parse a user search query like "Java, React JS, Node.js, Accounts Payable"
 * into display labels and canonical normalized tokens.
 */
export interface ParsedSearchTerm {
  display: string;
  canonical: string;
}

export function parseSearchQuery(rawQuery: string): ParsedSearchTerm[] {
  const trimmed = rawQuery.trim();
  if (!trimmed) return [];

  // Split by comma/semicolon first if present, otherwise detect known multi-word phrases & split spaces
  const hasDelimiters = /[,;]/.test(trimmed);
  const rawParts = hasDelimiters
    ? trimmed.split(/[,;]+/).map((p) => p.trim()).filter(Boolean)
    : (() => {
        // Replace known 2-word phrases with canonical forms before splitting whitespace
        const pre = normalizeTextForSearch(trimmed);
        return pre.split(/\s+/).filter(Boolean);
      })();

  const seen = new Set<string>();
  const terms: ParsedSearchTerm[] = [];

  for (const part of rawParts) {
    const normalizedPhrase = normalizeTextForSearch(part);
    const words = normalizedPhrase.split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;

    // If multi-word phrase after normalization (e.g. "spring boot" already became "springboot",
    // whereas "sales manager" stays 2 words -> join with underscore AND also allow individual tokens)
    if (words.length === 1) {
      const canon = normalizeSingleToken(words[0]);
      if (canon && !seen.has(canon)) {
        seen.add(canon);
        terms.push({ display: part.trim(), canonical: canon });
      }
    } else {
      const bigram = words.map(normalizeSingleToken).filter(Boolean).join('_');
      if (bigram && !seen.has(bigram)) {
        seen.add(bigram);
        terms.push({ display: part.trim(), canonical: bigram });
      }
    }
  }

  return terms.slice(0, 25);
}

/**
 * Build an inverted index payload for a resume + candidate metadata.
 */
export function buildResumeSearchIndex(
  rawResumeText: string,
  extraMeta: {
    name?: string;
    skills?: string[];
    currentCompany?: string;
    currentDesignation?: string;
    currentLocation?: string;
    industry?: string;
  } = {}
): {
  tokens: string[];
  tokenFreq: Record<string, number>;
  snippetSource: string;
  skillsLower: string[];
} {
  const safeText = String(rawResumeText || '').slice(0, MAX_RESUME_TEXT_CHARS);
  const metaJoined = [
    extraMeta.name || '',
    extraMeta.currentCompany || '',
    extraMeta.currentDesignation || '',
    extraMeta.currentLocation || '',
    extraMeta.industry || '',
    ...(extraMeta.skills || []),
  ].join(' ');

  const combined = `${metaJoined}\n${safeText}`;
  const normalized = normalizeTextForSearch(combined);
  const rawWords = normalized.split(/\s+/).filter(Boolean);

  const freqMap: Record<string, number> = {};
  const addToken = (tok: string, weight = 1) => {
    if (!tok || tok.length < 2 || tok.length > 48) return;
    if (STOP_WORDS.has(tok)) return;
    freqMap[tok] = (freqMap[tok] || 0) + weight;
  };

  for (let i = 0; i < rawWords.length; i++) {
    const w = normalizeSingleToken(rawWords[i]);
    if (!w) continue;
    addToken(w, 1);

    // Also index 2-word key phrases for multi-word queries like "accounts payable", "sap fico", "project manager"
    if (i + 1 < rawWords.length) {
      const next = normalizeSingleToken(rawWords[i + 1]);
      if (next && !STOP_WORDS.has(w) && !STOP_WORDS.has(next)) {
        addToken(`${w}_${next}`, 1);
      }
    }
  }

  // Boost explicit skills so skill matches rank higher
  const skillsLower = (extraMeta.skills || [])
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  for (const sk of skillsLower) {
    const normSk = normalizeTextForSearch(sk).split(/\s+/).map(normalizeSingleToken).filter(Boolean);
    if (normSk.length === 1) addToken(normSk[0], 3);
    else if (normSk.length >= 2) {
      addToken(normSk.slice(0, 2).join('_'), 3);
      normSk.forEach((t) => addToken(t, 2));
    }
  }

  // Keep top MAX_INDEX_TOKENS tokens by frequency
  const sortedEntries = Object.entries(freqMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_INDEX_TOKENS);

  const tokens = sortedEntries.map(([t]) => t);
  const tokenFreq: Record<string, number> = {};
  for (const [t, count] of sortedEntries) {
    tokenFreq[t] = count;
  }

  const cleanSnippetSource = safeText.replace(/\s+/g, ' ').trim().slice(0, MAX_SNIPPET_SOURCE_CHARS);

  return {
    tokens,
    tokenFreq,
    snippetSource: cleanSnippetSource,
    skillsLower: Array.from(new Set(skillsLower)).slice(0, 60),
  };
}

export interface SearchHitResult {
  candidateId: string;
  score: number; // 0 - 100
  matchedKeywords: string[];
  totalOccurrences: number;
  snippet: string;
  highlightTerms: string[];
}

/**
 * Extract a readable snippet around the first matched keyword in the resume text.
 */
export function buildHighlightedSnippet(sourceText: string, matchedDisplays: string[], maxLen = 220): string {
  const clean = String(sourceText || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';

  const lower = clean.toLowerCase();
  let bestIdx = -1;

  for (const term of matchedDisplays) {
    const variants = [term.toLowerCase(), term.toLowerCase().replace(/_/g, ' ')];
    for (const v of variants) {
      const idx = lower.indexOf(v);
      if (idx !== -1 && (bestIdx === -1 || idx < bestIdx)) {
        bestIdx = idx;
      }
    }
  }

  if (bestIdx === -1) {
    return clean.slice(0, maxLen) + (clean.length > maxLen ? '...' : '');
  }

  const start = Math.max(0, bestIdx - 70);
  const end = Math.min(clean.length, start + maxLen);
  const prefix = start > 0 ? '...' : '';
  const suffix = end < clean.length ? '...' : '';
  return `${prefix}${clean.slice(start, end).trim()}${suffix}`;
}

/**
 * Rank indexed resumes against a search query with Match ANY / Match ALL semantics.
 */
export function searchIndexedResumes(
  indexes: {
    candidateId: string;
    tokens: string[];
    tokenFreq: Record<string, number>;
    snippetSource: string;
  }[],
  rawQuery: string,
  matchMode: 'ALL' | 'ANY' = 'ALL'
): SearchHitResult[] {
  const terms = parseSearchQuery(rawQuery);
  if (terms.length === 0) return [];

  const results: SearchHitResult[] = [];

  for (const idx of indexes) {
    const tokenSet = new Set(idx.tokens || []);
    const matchedKeywords: string[] = [];
    let totalOccurrences = 0;

    for (const term of terms) {
      const exactHit = tokenSet.has(term.canonical);
      // Fallback: if multi-word term like "java_spring" isn't adjacent bigram, check if all sub-words exist
      const subParts = term.canonical.includes('_') ? term.canonical.split('_') : [];
      const subHit = !exactHit && subParts.length > 1 && subParts.every((p) => tokenSet.has(p));

      if (exactHit || subHit) {
        matchedKeywords.push(term.display);
        if (exactHit) {
          totalOccurrences += idx.tokenFreq?.[term.canonical] || 1;
        } else {
          totalOccurrences += subParts.reduce((acc, p) => acc + (idx.tokenFreq?.[p] || 1), 0);
        }
      }
    }

    if (matchMode === 'ALL' && matchedKeywords.length < terms.length) continue;
    if (matchMode === 'ANY' && matchedKeywords.length === 0) continue;

    const coverageRatio = matchedKeywords.length / terms.length;
    const freqBonus = Math.min(20, Math.round(Math.log2(1 + totalOccurrences) * 5));
    const score = Math.min(100, Math.round(coverageRatio * 80 + freqBonus));

    const highlightTerms = Array.from(
      new Set(
        matchedKeywords.flatMap((k) => [k, k.replace(/_/g, ' '), ...k.split(/\s+/)].filter((w) => w.length >= 2))
      )
    );

    results.push({
      candidateId: idx.candidateId,
      score,
      matchedKeywords,
      totalOccurrences,
      snippet: buildHighlightedSnippet(idx.snippetSource, highlightTerms),
      highlightTerms,
    });
  }

  return results.sort((a, b) => b.score - a.score || b.totalOccurrences - a.totalOccurrences);
}

/**
 * Find similar resumes based on weighted token overlap with a source resume.
 */
export function findSimilarResumes(
  sourceIndex: { candidateId: string; tokens: string[]; tokenFreq: Record<string, number> },
  allIndexes: { candidateId: string; tokens: string[]; tokenFreq: Record<string, number>; snippetSource: string }[],
  topN = 15
): SearchHitResult[] {
  const sourceTopTokens = Object.entries(sourceIndex.tokenFreq || {})
    .filter(([tok]) => !tok.includes('_') && tok.length >= 2 && !STOP_WORDS.has(tok))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 35)
    .map(([t]) => t);

  if (sourceTopTokens.length === 0) return [];
  const sourceSet = new Set(sourceTopTokens);

  const scored: SearchHitResult[] = [];
  for (const other of allIndexes) {
    if (other.candidateId === sourceIndex.candidateId) continue;
    const overlap = (other.tokens || []).filter((t) => sourceSet.has(t));
    if (overlap.length === 0) continue;

    const score = Math.min(100, Math.round((overlap.length / Math.min(15, sourceTopTokens.length)) * 100));
    const topOverlap = overlap.slice(0, 8);
    scored.push({
      candidateId: other.candidateId,
      score,
      matchedKeywords: topOverlap,
      totalOccurrences: overlap.length,
      snippet: buildHighlightedSnippet(other.snippetSource, topOverlap),
      highlightTerms: topOverlap,
    });
  }

  return scored.sort((a, b) => b.score - a.score || b.totalOccurrences - a.totalOccurrences).slice(0, topN);
}

/**
 * Rank candidates by keyword overlap against a Job Description (pasted text or requirement).
 */
export function rankByJobDescription(
  jdText: string,
  mustHaveSkills: string[],
  allIndexes: { candidateId: string; tokens: string[]; tokenFreq: Record<string, number>; snippetSource: string }[]
): SearchHitResult[] {
  const jdIndex = buildResumeSearchIndex(jdText, { skills: mustHaveSkills });
  const keyTerms = jdIndex.tokens
    .filter((t) => !STOP_WORDS.has(t) && t.length >= 2)
    .slice(0, 25);

  if (keyTerms.length === 0) return [];
  return searchIndexedResumes(allIndexes, keyTerms.join(', '), 'ANY');
}
