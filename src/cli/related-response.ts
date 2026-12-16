export const responseRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function relatedCollection(
  value: unknown,
  name: string,
): { items: Record<string, unknown>[]; incomplete: boolean } | undefined {
  if (!responseRecord(value) || !responseRecord(value['_embedded'])) return undefined;
  const items = value['_embedded'][name];
  if (!Array.isArray(items) || !items.every(responseRecord)) return undefined;
  if (Object.hasOwn(value, '_links') && !responseRecord(value['_links'])) return undefined;
  const next = responseRecord(value['_links']) ? value['_links']['next'] : undefined;
  if (
    next !== undefined &&
    next !== null &&
    !(responseRecord(next) && typeof next['href'] === 'string' && next['href'].length > 0)
  )
    return undefined;
  return { items, incomplete: items.length >= 32 || next != null };
}
