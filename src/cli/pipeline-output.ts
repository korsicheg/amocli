import type { JsonValue, ResultEnvelope } from '../contracts/index.js';

type JsonObject = { [key: string]: JsonValue };
const object = (value: JsonValue | undefined): value is JsonObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const array = (value: JsonValue | undefined): value is JsonValue[] => Array.isArray(value);

function withoutLinks(value: JsonValue): JsonValue {
  if (array(value)) return value.map(withoutLinks);
  if (!object(value)) return value;
  const result: JsonObject = {};
  for (const [key, nested] of Object.entries(value)) {
    if (key === '_links') result['__truncated'] = true;
    else if (key !== '__truncated' || result['__truncated'] !== true)
      result[key] = withoutLinks(nested);
  }
  return result;
}

function essential(value: JsonValue, keys: readonly string[]): JsonValue {
  if (!object(value)) return value;
  const result: JsonObject = { __truncated: true };
  for (const key of keys) {
    if (value[key] !== undefined) result[key] = value[key];
  }
  return result;
}

/** Yields increasingly compact, explicitly marked versions of a sanitized pipeline list. */
export function* compactPipelineList(result: ResultEnvelope): Generator<ResultEnvelope> {
  if (result.outcome !== 'success' || !object(result.value)) return;
  const embedded = result.value['_embedded'];
  if (!object(embedded) || !array(embedded['pipelines'])) return;

  const noLinks = { ...result, value: withoutLinks(result.value) };
  yield noLinks;

  const pipelines = embedded['pipelines'].map((pipeline) => {
    const compact = essential(pipeline, ['id', 'name']);
    if (!object(compact) || !object(pipeline)) return compact;
    const inner = pipeline['_embedded'];
    if (object(inner) && array(inner['statuses'])) {
      Object.assign(compact, {
        _embedded: {
          __truncated: true,
          statuses: inner['statuses'].map((status) =>
            essential(status, ['id', 'name', 'pipeline_id']),
          ),
        },
      });
    }
    return compact;
  });
  const value: JsonObject = { __truncated: true, _embedded: { __truncated: true, pipelines } };
  const compact = { ...result, value };
  yield compact;

  // Keep identifiers and as much of each name as possible before dropping records.
  for (const pipeline of pipelines) {
    if (!object(pipeline)) continue;
    const shorten = (record: JsonObject): void => {
      if (typeof record['name'] === 'string' && Array.from(record['name']).length > 128) {
        record['name'] = `${Array.from(record['name']).slice(0, 128).join('')}[TRUNCATED]`;
      }
    };
    shorten(pipeline);
    const inner = pipeline['_embedded'];
    if (object(inner) && array(inner['statuses'])) {
      for (const status of inner['statuses']) if (object(status)) shorten(status);
    }
  }
  yield compact;

  // Drop statuses round-robin before pipelines so every pipeline can retain its identity.
  let removed = true;
  while (removed) {
    removed = false;
    for (let index = pipelines.length - 1; index >= 0; index--) {
      const pipeline = pipelines[index];
      if (!object(pipeline)) continue;
      const inner = pipeline['_embedded'];
      if (object(inner) && array(inner['statuses']) && inner['statuses'].length) {
        inner['statuses'].pop();
        Object.assign(inner, { __truncated: true });
        removed = true;
      }
    }
    if (removed) yield compact;
  }
  while (pipelines.length) {
    pipelines.pop();
    yield compact;
  }
}
