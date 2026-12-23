export function matchesMediaType(actual: string | null, ...accepted: readonly string[]): boolean {
  if (actual === null) return false;
  const normalized = actual.split(';', 1)[0]?.trim().toLowerCase();
  return accepted.some((mediaType) => normalized === mediaType.toLowerCase());
}
