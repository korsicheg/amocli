import type { ResultEnvelope } from '../contracts/index.js';

export type OutputOptions = { mode: 'json' | 'table' | 'plain'; fields?: string[] };

type RecordValue = Record<string, unknown>;
const record = (value: unknown): value is RecordValue =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function project(value: unknown, fields: string[], collection?: string): unknown {
  if (Array.isArray(value)) return value.map((item) => project(item, fields));
  if (!record(value)) return value;
  if (collection && record(value['_embedded']) && Array.isArray(value['_embedded'][collection])) {
    const embedded = value['_embedded'];
    return {
      ...value,
      _embedded: { ...embedded, [collection]: project(embedded[collection], fields) },
    };
  }
  return Object.fromEntries(
    fields.filter((field) => Object.hasOwn(value, field)).map((field) => [field, value[field]]),
  );
}

function records(value: unknown, collection?: string): RecordValue[] {
  if (Array.isArray(value)) return value.filter(record);
  if (!record(value)) return [];
  if (collection && record(value['_embedded'])) {
    const list = value['_embedded'][collection];
    if (Array.isArray(list)) return list.filter(record);
    if (!Object.hasOwn(value, 'id')) return [];
  }
  return [value];
}

function cell(value: unknown): string {
  if (value === undefined || value === null) return '';
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return Array.from(text ?? '', (char) => {
    const code = char.codePointAt(0)!;
    return code < 32 || (code >= 127 && code <= 159) ? ' ' : char;
  }).join('');
}

export function formatOutput(
  result: ResultEnvelope,
  options: OutputOptions,
  collection?: string,
): string {
  const fields = options.fields;
  const transformed =
    result.outcome === 'success' && fields && result.value !== undefined
      ? { ...result, value: project(result.value, fields, collection) }
      : result.outcome === 'partial' && fields
        ? {
            ...result,
            items: result.items.map((item) =>
              item.outcome === 'success' && item.value !== undefined
                ? { ...item, value: project(item.value, fields, collection) }
                : item,
            ),
          }
        : result;
  if (options.mode === 'json' || result.outcome !== 'success')
    return `${JSON.stringify(transformed)}\n`;
  const rows = records(
    fields && result.value !== undefined ? project(result.value, fields, collection) : result.value,
    collection,
  );
  const columns = fields ?? [...new Set(rows.flatMap((row) => Object.keys(row)))].sort();
  const lines = rows.map((row) => columns.map((field) => cell(row[field])).join('\t'));
  if (options.mode === 'table' && columns.length) lines.unshift(columns.join('\t'));
  return lines.length ? `${lines.join('\n')}\n` : '';
}
