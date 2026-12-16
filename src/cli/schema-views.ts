import type { JsonSchema } from '../registry/types.js';
import { validateJsonValue } from '../registry/validator.js';
import type { RegistryOperation } from '../registry/types.js';

export type SchemaView = 'required' | 'input-only' | 'example';

const EXAMPLES: Readonly<Record<string, unknown>> = {
  '["amocrm","crm","GET","/api/v4/leads"]': {},
  '["amocrm","crm","GET","/api/v4/leads/{id}"]': { id: 12345 },
  '["amocrm","crm","PATCH","/api/v4/leads/{id}"]': { id: 12345, body: { name: 'Example lead' } },
  '["amocrm","crm","PATCH","/api/v4/leads"]': { body: [{ id: 12345, name: 'Example lead' }] },
  '["amocrm","crm","POST","/api/v4/leads"]': { body: [{ name: 'Example lead' }] },
  '["amocrm","crm","POST","/api/v4/leads/complex"]': { body: [{ name: 'Example lead' }] },
};

export function exampleFor(operation: RegistryOperation): unknown {
  let example = EXAMPLES[operation.metadata.id];
  const schema = operation.request.inputSchema;
  if (
    example === undefined &&
    operation.metadata.id.includes('"GET"') &&
    typeof schema === 'object' &&
    Array.isArray(schema.required)
  ) {
    const simple: Record<string, unknown> = {};
    for (const name of schema.required) {
      if (typeof name !== 'string') return undefined;
      if (name === 'id' || name.endsWith('_id')) simple[name] = 12345;
      else if (name === 'entity_type') simple[name] = 'leads';
      else return undefined;
    }
    example = simple;
  } else if (example === undefined && operation.metadata.id.includes('"GET"')) example = {};
  return example !== undefined && validateJsonValue(example, operation.request.inputSchema).success
    ? example
    : undefined;
}

export function requiredInputs(schema: JsonSchema): unknown[] {
  if (typeof schema === 'boolean' || !Array.isArray(schema.required)) return [];
  const properties = schema.properties;
  if (!properties || typeof properties !== 'object' || Array.isArray(properties)) return [];
  return schema.required
    .filter((name): name is string => typeof name === 'string')
    .map((name) => {
      const child = (properties as Record<string, JsonSchema>)[name];
      const object = child && typeof child === 'object' ? child : {};
      const nested = requiredInputs(child ?? true);
      const items = object.items;
      const itemRequired =
        items && (typeof items === 'boolean' || typeof items === 'object') && !Array.isArray(items)
          ? requiredInputs(items as JsonSchema)
          : [];
      return {
        name,
        type: object.type ?? 'unknown',
        ...(nested.length ? { required: nested } : {}),
        ...(itemRequired.length ? { items: { required: itemRequired } } : {}),
      };
    });
}
