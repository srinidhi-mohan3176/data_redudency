'use strict';

const crypto = require('crypto');

// Fields we never compare/hash on, even if present in the payload.
const IGNORED_KEYS = new Set(['id', '__hash', 'createdAt']);

// Similarity band that gets flagged for manual review instead of
// being auto-rejected or auto-inserted.
const REVIEW_THRESHOLD = 0.75;

/**
 * Normalize a value for comparison: stringify, trim, lowercase,
 * collapse internal whitespace. Keeps comparisons stable against
 * things like "  Jane   Doe " vs "jane doe".
 */
function normalizeValue(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Classic Levenshtein edit distance.
 */
function levenshtein(a, b) {
  if (a === b) return 0;
  const al = a.length;
  const bl = b.length;
  if (al === 0) return bl;
  if (bl === 0) return al;

  let prevRow = new Array(bl + 1);
  let currRow = new Array(bl + 1);

  for (let j = 0; j <= bl; j++) prevRow[j] = j;

  for (let i = 1; i <= al; i++) {
    currRow[0] = i;
    for (let j = 1; j <= bl; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      currRow[j] = Math.min(
        prevRow[j] + 1,      // deletion
        currRow[j - 1] + 1,  // insertion
        prevRow[j - 1] + cost // substitution
      );
    }
    [prevRow, currRow] = [currRow, prevRow];
  }

  return prevRow[bl];
}

/**
 * Similarity in [0, 1] between two normalized strings, based on
 * edit distance relative to the longer string's length.
 */
function stringSimilarity(a, b) {
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  const distance = levenshtein(a, b);
  return 1 - distance / maxLen;
}

/**
 * Which keys to compare two records on: an explicit field list
 * if provided, otherwise the union of both records' own keys
 * (minus internal bookkeeping fields).
 */
function keysToCompare(a, b, fields) {
  if (Array.isArray(fields) && fields.length) {
    return fields.filter((k) => !IGNORED_KEYS.has(k));
  }
  const union = new Set([...Object.keys(a), ...Object.keys(b)]);
  IGNORED_KEYS.forEach((k) => union.delete(k));
  return Array.from(union);
}

/**
 * Deterministic hash of a record's comparable fields, used for
 * fast exact-duplicate detection.
 */
function computeHash(data, fields) {
  const keys = Array.isArray(fields) && fields.length
    ? fields.filter((k) => !IGNORED_KEYS.has(k))
    : Object.keys(data).filter((k) => !IGNORED_KEYS.has(k)).sort();

  const normalized = {};
  for (const key of keys) {
    normalized[key] = normalizeValue(data[key]);
  }

  return crypto
    .createHash('sha256')
    .update(JSON.stringify(normalized))
    .digest('hex');
}

/**
 * Average per-field string similarity between two records.
 */
function recordSimilarity(a, b, fields) {
  const keys = keysToCompare(a, b, fields);
  if (!keys.length) return 0;

  let total = 0;
  for (const key of keys) {
    total += stringSimilarity(normalizeValue(a[key]), normalizeValue(b[key]));
  }

  return total / keys.length;
}

/**
 * Classify an incoming record against the existing dataset.
 *
 * Returns:
 *   {
 *     classification: 'redundant' | 'false_positive' | 'unique',
 *     score: number,               // similarity to the closest match, 0-1
 *     matchedRecord: object|null,  // the closest existing record, if any
 *     hash: string,                // hash of the incoming record
 *   }
 *
 * - 'redundant'      exact hash match against an existing record.
 * - 'false_positive' close but not exact match (>= REVIEW_THRESHOLD);
 *                    needs a human to confirm it's really a duplicate.
 * - 'unique'         no meaningfully similar record found.
 */
function classifyRecord(data, existing = [], fields) {
  const hash = computeHash(data, fields);

  const exactMatch = existing.find((r) => r.__hash === hash);
  if (exactMatch) {
    return {
      classification: 'redundant',
      score: 1,
      matchedRecord: exactMatch,
      hash,
    };
  }

  let bestScore = 0;
  let bestMatch = null;

  for (const candidate of existing) {
    const score = recordSimilarity(data, candidate, fields);
    if (score > bestScore) {
      bestScore = score;
      bestMatch = candidate;
    }
  }

  const classification = bestMatch && bestScore >= REVIEW_THRESHOLD
    ? 'false_positive'
    : 'unique';

  return {
    classification,
    score: bestScore,
    matchedRecord: classification === 'unique' ? null : bestMatch,
    hash,
  };
}

module.exports = {
  classifyRecord,
  computeHash,
  recordSimilarity,
  stringSimilarity,
  levenshtein,
  REVIEW_THRESHOLD,
};
