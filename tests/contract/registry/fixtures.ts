import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseJsonDocument } from '../../../src/registry/json.js';

export const inventory = parseJsonDocument(
  readFileSync(fileURLToPath(new URL('../../../specs/inventory/operations.json', import.meta.url))),
  'inventory',
);

export const accountId = '["amocrm","crm","GET","/api/v4/account"]';
export const leadsCreateId = '["amocrm","crm","POST","/api/v4/leads"]';

export function schemaSource(): unknown {
  return {
    openapi: '3.1.0',
    info: { title: 'reviewed local fixture', version: '1.0.0' },
    servers: [{ url: 'https://must-not-route.example.test' }],
    components: {
      schemas: {
        Lead: {
          type: 'object',
          required: ['name'],
          properties: { name: { type: 'string', minLength: 1 } },
          additionalProperties: false,
        },
        LeadBatch: {
          type: 'object',
          required: ['RAW_BODY'],
          properties: {
            RAW_BODY: { type: 'array', minItems: 1, items: { $ref: '#/components/schemas/Lead' } },
          },
          additionalProperties: false,
        },
        Account: {
          type: 'object',
          properties: { id: { type: 'integer' } },
          additionalProperties: false,
        },
      },
    },
    paths: {
      '/api/v4/account': {
        get: {
          parameters: [{ name: 'with', in: 'query', schema: { type: 'string' } }],
          responses: {
            '200': {
              content: { 'application/json': { schema: { $ref: '#/components/schemas/Account' } } },
            },
          },
        },
      },
      '/api/v4/leads': {
        post: {
          requestBody: {
            required: true,
            content: { 'application/json': { schema: { $ref: '#/components/schemas/LeadBatch' } } },
          },
          responses: {
            '200': {
              content: {
                'application/json': {
                  schema: { type: 'array', items: { $ref: '#/components/schemas/Lead' } },
                },
              },
            },
          },
        },
      },
    },
  };
}

export function sourceWithPath(
  path: string,
  method: string,
  operation: Record<string, unknown>,
): Record<string, unknown> {
  return {
    openapi: '3.1.0',
    info: { title: 'fixture', version: '1.0.0' },
    paths: { [path]: { [method]: operation } },
  };
}
