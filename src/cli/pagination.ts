import {
  ERROR_CODES,
  partialResult,
  successResult,
  type ResultEnvelope,
} from '../contracts/index.js';

export const PAGE_BUDGET = 100;

type Success = Extract<ResultEnvelope, { outcome: 'success' }>;
type Json = NonNullable<Success['value']>;
const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Collect only reviewed lead collection shapes; never follow an upstream URL. */
export async function collectPages(
  operationId: string,
  collection: string,
  maxItems: number | undefined,
  fetchPage: (page: number, limit?: number) => Promise<ResultEnvelope>,
  checkSize: (result: ResultEnvelope) => void,
  accountOrigin?: string,
): Promise<ResultEnvelope> {
  const records: Json[] = [];
  const seen = new Set<string>();
  let template: Record<string, unknown> | undefined;
  let arrayShape = false;
  const value = (): Json => {
    if (arrayShape) return records;
    const base = template ?? {};
    return {
      ...base,
      _embedded: { ...(object(base['_embedded']) ? base['_embedded'] : {}), [collection]: records },
    } as Json;
  };
  const incomplete = (
    error: Extract<ResultEnvelope, { outcome: 'error' }>['error'],
  ): ResultEnvelope =>
    partialResult(operationId, [
      { index: 0, outcome: 'success', value: value() },
      error.code === 'UNKNOWN_OUTCOME'
        ? { index: 1, outcome: 'unknown-outcome', error: { ...error, code: 'UNKNOWN_OUTCOME' } }
        : { index: 1, outcome: 'error', error: { ...error, code: error.code } },
    ]);
  const interrupted = () =>
    incomplete({
      code: ERROR_CODES.UPSTREAM_FAILURE,
      message: 'Pagination incomplete',
      retryability: 'never',
    });
  for (let page = 1; page <= PAGE_BUDGET; page++) {
    const result = await fetchPage(
      page,
      maxItems === undefined ? undefined : maxItems - records.length,
    );
    if (result.outcome !== 'success') {
      if (page === 1) return result;
      if (result.outcome === 'error') return incomplete(result.error);
      return interrupted();
    }
    const data = result.value;
    if (data === undefined) return successResult(operationId, value());
    if (data === null) return interrupted();
    let rows: Json[];
    let next: unknown;
    if (Array.isArray(data)) {
      if (page > 1 && !arrayShape) return interrupted();
      arrayShape = true;
      rows = data as Json[];
    } else if (
      object(data) &&
      object(data['_embedded']) &&
      Array.isArray(data['_embedded'][collection])
    ) {
      if (arrayShape) return interrupted();
      template = data;
      rows = data['_embedded'][collection] as Json[];
      if (Object.hasOwn(data, '_links') && !object(data['_links'])) return interrupted();
      next = object(data['_links']) ? data['_links']['next'] : undefined;
    } else return interrupted();
    if (rows.some((row) => !object(row))) return interrupted();
    const remaining = maxItems === undefined ? undefined : maxItems - records.length;
    records.push(...rows.slice(0, remaining));
    checkSize(successResult(operationId, value()));
    if (next === undefined || next === null)
      return rows.length > (remaining ?? rows.length)
        ? interrupted()
        : successResult(operationId, value());
    const cursor =
      typeof next === 'string'
        ? next
        : object(next) && typeof next['href'] === 'string'
          ? next['href']
          : undefined;
    if (!cursor || seen.has(cursor)) return interrupted();
    try {
      const url = new URL(cursor, 'https://pagination.invalid');
      const pages = url.searchParams.getAll('page');
      if (
        cursor.startsWith('//') ||
        cursor.includes('\\') ||
        Array.from(cursor).some((char) => char.charCodeAt(0) <= 32 || char.charCodeAt(0) === 127) ||
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        url.port ||
        url.hash ||
        (url.origin !== 'https://pagination.invalid' && url.origin !== accountOrigin) ||
        (url.pathname !== '/' && url.pathname !== `/api/v4/${collection}`) ||
        pages.length !== 1 ||
        pages[0] !== String(page + 1)
      )
        return interrupted();
    } catch {
      return interrupted();
    }
    seen.add(cursor);
    if (maxItems !== undefined && records.length >= maxItems) return interrupted();
  }
  return interrupted();
}
