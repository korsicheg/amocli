import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { canonicalOperationId } from '../../src/contracts/index.js';
import { composeOperationRegistry } from '../../src/operations/index.js';
import { generatedRegistry } from '../../src/registry/generated/registry.js';

const repositoryRoot = resolve(import.meta.dirname, '../..');
const operationsDocPath = resolve(repositoryRoot, 'docs/operator/operations.md');
const composedRegistry = composeOperationRegistry(generatedRegistry);

type OperationIndexModule = {
  readonly operationIndexStats: (registry: typeof composedRegistry) => Record<string, number>;
  readonly renderOperationIndex: (registry: typeof composedRegistry) => Promise<string>;
};

const operationIndex = (await import(
  // @ts-expect-error scripts/docs is intentionally not part of the shipped TypeScript program.
  '../../scripts/docs/generate-operation-index.mjs'
)) as unknown as OperationIndexModule;
const { operationIndexStats, renderOperationIndex } = operationIndex;

function readText(path: string): Promise<string> {
  return readFile(path, 'utf8');
}

describe('operator documentation artifacts', () => {
  it('matches the final composed registry and required coverage counts', async () => {
    const document = await readText(operationsDocPath);
    expect(document).toBe(await renderOperationIndex(composedRegistry));
    expect(document).toContain('| Registry flag (raw) | Effective callable |');
    const deferredFollowerRow = document
      .split('\n')
      .find((line) => line.includes('/api/v4/{entity_type}/{entity_id}/followers'));
    expect(deferredFollowerRow).toBeDefined();
    if (deferredFollowerRow === undefined) throw new Error('deferred follower row is missing');
    expect(deferredFollowerRow).toMatch(/\|\s+yes\s+\|\s+no\s+\|/u);
    const deferredSection = document.split('## Deferred descriptor and evidence rows')[1] ?? '';
    const deferredRows = (deferredSection.split('## Use the live surface')[0] ?? '')
      .split('\n')
      .filter((line) => line.startsWith('| `["'));
    expect(deferredRows).toHaveLength(5);
    expect(deferredRows.every((line) => /\|\s+(?:yes|no)\s+\|\s+no\s+\|/u.test(line))).toBe(true);
    expect(operationIndexStats(composedRegistry)).toMatchObject({
      total: 167,
      included: 162,
      effectiveCallable: 160,
      includedDescriptors: 2,
      deferred: 5,
    });
  });

  it('does not treat an included missing dispatchable row as effectively callable', () => {
    const template = Object.values(composedRegistry.operations).find(
      (operation) =>
        operation.metadata.scope === 'included' &&
        operation.metadata.implementation === 'custom-workflow',
    );
    expect(template).toBeDefined();
    if (template === undefined) throw new Error('implemented operation template is missing');

    const operationId = canonicalOperationId({
      product: template.metadata.product,
      service: template.metadata.service,
      method: template.metadata.method,
      path: '/api/v4/__synthetic_missing__',
    });
    const synthetic = {
      ...template,
      metadata: {
        ...template.metadata,
        id: operationId,
        path: '/api/v4/__synthetic_missing__' as const,
        implementation: 'missing' as const,
      },
      dispatchable: true,
    };
    const stats = operationIndexStats({
      ...composedRegistry,
      operations: { ...composedRegistry.operations, [operationId]: synthetic },
    });

    expect(synthetic.metadata.scope).toBe('included');
    expect(synthetic.metadata.implementation).toBe('missing');
    expect(synthetic.dispatchable).toBe(true);
    expect(stats).toMatchObject({
      total: 168,
      included: 163,
      effectiveCallable: 160,
      includedDescriptors: 2,
      deferred: 5,
    });
  });
});
