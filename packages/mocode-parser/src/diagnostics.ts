export type Severity = 'error' | 'warning';

/**
 * Stable diagnostic codes. Tests and tools match on these, never on message text.
 */
export const DIAGNOSTIC_CODES = [
  'missing-header',
  'bad-header',
  'no-steps',
  'unknown-directive',
  'outside-step',
  'bad-step',
  'bad-duration',
  'unknown-timing',
  'unknown-group',
  'unknown-action',
  'missing-value',
  'bad-number',
  'out-of-range',
  'duplicate-channel',
  'bad-side',
  'bad-ground-lock',
  'bad-repeat',
  'unterminated-string',
  'internal-error'
] as const;

export type DiagnosticCode = (typeof DIAGNOSTIC_CODES)[number];

export interface Diagnostic {
  readonly code: DiagnosticCode;
  readonly message: string;
  /** 1-based line number. */
  readonly line: number;
  /** 1-based column number. */
  readonly column: number;
  readonly severity: Severity;
}

/** Levenshtein distance, used for "did you mean" hints. */
export function editDistance(a: string, b: string): number {
  const prev: number[] = new Array<number>(b.length + 1);
  const curr: number[] = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j]!;
  }
  return prev[b.length]!;
}

/** Closest candidate within a tolerance that scales with word length. */
export function didYouMean(word: string, candidates: readonly string[]): string | undefined {
  let best: string | undefined;
  let bestScore = Number.POSITIVE_INFINITY;
  const limit = Math.max(2, Math.floor(word.length / 2));
  for (const candidate of candidates) {
    const score = editDistance(word.toLowerCase(), candidate.toLowerCase());
    if (score < bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best !== undefined && bestScore <= limit ? best : undefined;
}

export function hint(word: string, candidates: readonly string[]): string {
  const suggestion = didYouMean(word, candidates);
  return suggestion === undefined ? '' : ` — did you mean "${suggestion}"?`;
}
