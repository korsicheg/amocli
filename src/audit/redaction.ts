const REDACTED_VALUE = '[REDACTED]';
const MAX_STRING_LENGTH = 2_048;

const SECRET_PATTERNS = [
  /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}\b/gi,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
  /\b(?:sk[-_]live|sk-|gh[pousr]_|xox[baprs]-|AIza)[A-Za-z0-9_-]{16,}\b/g,
  /\b(?:api[-_]?key|access[-_]?token|refresh[-_]?token|id[-_]?token|token|secret|password|authorization|private[-_]?key)\b\s*[:=]\s*(?:"[^"]{8,}"|'[^']{8,}'|[A-Za-z0-9._~+/=-]{8,})/gi,
];

function redactionRanges(
  text: string,
  secrets: readonly string[],
): Array<{ start: number; end: number }> {
  const ranges: Array<{ start: number; end: number }> = [];
  const uniqueSecrets = [...new Set(secrets)]
    .filter((secret) => secret.length > 0)
    .sort((left, right) => right.length - left.length || left.localeCompare(right));
  for (const secret of uniqueSecrets) {
    let start = text.indexOf(secret);
    while (start >= 0) {
      ranges.push({ start, end: start + secret.length });
      start = text.indexOf(secret, start + 1);
    }
  }
  for (const pattern of SECRET_PATTERNS) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      if (match.index !== undefined)
        ranges.push({ start: match.index, end: match.index + match[0].length });
    }
  }
  ranges.sort((left, right) => left.start - right.start || right.end - left.end);
  const merged: Array<{ start: number; end: number }> = [];
  for (const range of ranges) {
    const previous = merged.at(-1);
    if (!previous || range.start > previous.end) {
      merged.push({ ...range });
    } else if (range.end > previous.end) {
      previous.end = range.end;
    }
  }
  return merged;
}

export function redactAuditText(text: string, secrets: readonly string[] = []): string {
  const ranges = redactionRanges(text, secrets);
  let output = '';
  let cursor = 0;
  for (const range of ranges) {
    if (range.start < cursor) continue;
    output += text.slice(cursor, range.start);
    output += REDACTED_VALUE;
    cursor = range.end;
  }
  output += text.slice(cursor);
  return output.length > MAX_STRING_LENGTH
    ? `${output.slice(0, MAX_STRING_LENGTH)}[TRUNCATED]`
    : output;
}

export function auditTextContainsSecret(text: string, secrets: readonly string[] = []): boolean {
  return redactAuditText(text, secrets) !== text;
}
