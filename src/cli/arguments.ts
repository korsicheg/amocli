import type { JsonSchema, Registry } from '../registry/types.js';
import { lookupOperation } from '../registry/index.js';
import { validateJsonValue } from '../registry/validator.js';
import { resolveCommandName } from './catalog.js';

export function positiveId(raw: string | undefined): number | undefined {
  if (raw === undefined || !/^[0-9]+$/.test(raw)) return undefined;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

export function inputProperties(
  registry: Registry,
  name: string | undefined,
): Record<string, JsonSchema> {
  const id = name === undefined ? undefined : resolveCommandName(name);
  const schema = id === undefined ? undefined : lookupOperation(registry, id)?.request.inputSchema;
  if (
    typeof schema !== 'object' ||
    schema === null ||
    typeof schema.properties !== 'object' ||
    schema.properties === null ||
    Array.isArray(schema.properties)
  )
    return {};
  return schema.properties as Record<string, JsonSchema>;
}

export function schemaOptions(
  registry: Registry,
  name: string,
  candidates: readonly string[],
): string[] {
  const properties = inputProperties(registry, name);
  return candidates.filter((candidate) =>
    Object.hasOwn(properties, candidate.slice(2).replaceAll('-', '_')),
  );
}

export function schemaInteger(raw: string, schema: JsonSchema | undefined): number | undefined {
  const value = positiveId(raw);
  return value !== undefined && schema !== undefined && validateJsonValue(value, schema).success
    ? value
    : undefined;
}

export function schemaId(
  raw: string | undefined,
  schema: JsonSchema | undefined,
): number | undefined {
  return raw === undefined ? undefined : schemaInteger(raw, schema);
}

export function safePageSize(schema: JsonSchema | undefined, requested = 32): number | undefined {
  const max = Math.min(requested, 32);
  return Array.from({ length: max }, (_, index) => max - index).find(
    (value) => schemaInteger(String(value), schema) !== undefined,
  );
}

export function schemaOptionHelp(
  registry: Registry,
  name: string,
  candidates: readonly string[],
): string {
  const properties = inputProperties(registry, name);
  return schemaOptions(registry, name, candidates)
    .map((flag) => {
      const schema = properties[flag.slice(2).replaceAll('-', '_')];
      if (typeof schema !== 'object' || schema === null) return flag;
      const min = typeof schema.minimum === 'number' ? schema.minimum : undefined;
      const max = typeof schema.maximum === 'number' ? schema.maximum : undefined;
      const kind =
        schema.type === 'object'
          ? 'JSON object'
          : schema.type === 'integer'
            ? min !== undefined && max !== undefined
              ? `${min}-${max}`
              : 'integer'
            : 'text';
      return `${flag} <${kind}>`;
    })
    .join(', ');
}
