#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import prettier from 'prettier';
import { resolve } from 'node:path';
import { isDispatchableOperation } from '../../dist/contracts/operation.js';

const repositoryRoot = resolve(import.meta.dirname, '../..');
const outputPath = resolve(repositoryRoot, 'docs/operator/operations.md');

function markdown(value) {
  return String(value).replaceAll('|', '\\|').replaceAll('\n', ' ');
}

function code(value) {
  return `\`${markdown(value)}\``;
}

function compareCanonical(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function operationRows(registry) {
  return Object.values(registry.operations).sort((left, right) =>
    compareCanonical(left.metadata.id, right.metadata.id),
  );
}

function isEffectiveCallable(operation) {
  const implementation = operation.metadata.implementation;
  return (
    operation.metadata.scope === 'included' &&
    operation.dispatchable &&
    (implementation === 'implemented' || implementation === 'custom-workflow') &&
    isDispatchableOperation(operation.metadata)
  );
}

export function operationIndexStats(registry) {
  const rows = operationRows(registry);
  const included = rows.filter((operation) => operation.metadata.scope === 'included');
  const deferred = rows.filter((operation) => operation.metadata.scope === 'deferred');
  const effectiveCallableRows = included.filter((operation) => isEffectiveCallable(operation));
  const includedDescriptors = included.filter(
    (operation) =>
      !isEffectiveCallable(operation) && operation.metadata.implementation === 'descriptor',
  );
  return {
    total: rows.length,
    included: included.length,
    effectiveCallable: effectiveCallableRows.length,
    includedDescriptors: includedDescriptors.length,
    deferred: deferred.length,
  };
}

function assertExpectedStats(stats) {
  const expected = {
    total: 167,
    included: 162,
    effectiveCallable: 160,
    includedDescriptors: 2,
    deferred: 5,
  };
  for (const [key, value] of Object.entries(expected)) {
    if (stats[key] !== value) {
      throw new Error(`operation index ${key} count ${stats[key]} does not match ${value}`);
    }
  }
}

function row(operation) {
  const metadata = operation.metadata;
  const isCallable = isEffectiveCallable(operation);
  return [
    code(metadata.id),
    markdown(metadata.service),
    markdown(metadata.family),
    markdown(metadata.method),
    code(metadata.path),
    markdown(metadata.risk.effect),
    markdown(metadata.implementation),
    markdown(metadata.availability),
    markdown(metadata.verification),
    operation.dispatchable ? 'yes' : 'no',
    isCallable ? 'yes' : 'no',
  ].join(' | ');
}

function table(rows) {
  return [
    '| Operation ID | Service | Family | Method | Path | Effect | Implementation | Availability | Verification | Registry flag (raw) | Effective callable |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map(row),
  ].join('\n');
}

export async function renderOperationIndex(registry) {
  const stats = operationIndexStats(registry);
  assertExpectedStats(stats);
  const rows = operationRows(registry);
  const included = rows.filter((operation) => operation.metadata.scope === 'included');
  const deferred = rows.filter((operation) => operation.metadata.scope === 'deferred');
  const source = `${[
    '<!-- GENERATED FILE. Run: node scripts/docs/generate-operation-index.mjs -->',
    '<!-- Source: composeOperationRegistry(generatedRegistry); do not edit rows by hand. -->',
    '# Operator operation index',
    '',
    'This index is generated from the final composed registry, not from a hand-maintained operation list. IDs are sorted by their canonical compact JSON identity. `Registry flag (raw)` reports the registry value for provenance; `Effective callable` is the stricter executor decision after scope, implementation, method, and path checks. A row marked `Effective callable: no` is descriptive only and must not be sent to the HTTP executor.',
    '',
    `- Registry rows: **${stats.total}**`,
    `- Included rows: **${stats.included}**`,
    `- Included effectively callable rows: **${stats.effectiveCallable}**`,
    `- Included integrated descriptor rows: **${stats.includedDescriptors}**`,
    `- Deferred rows shown separately: **${stats.deferred}**`,
    '',
    '## Included operations',
    '',
    'The included set accounts for all 162 included inventory IDs: 160 effectively callable operations and two integrated product-settings descriptors. The descriptor rows are present for discovery and schema reconciliation only.',
    '',
    table(included),
    '',
    '## Deferred descriptor and evidence rows',
    '',
    'Deferred rows are retained for reconciliation and discovery only and are never effectively callable. Their raw registry flag may be `yes` for evidence-backed routes, but scope keeps every deferred row outside callable coverage. The final composed registry marks the unresolved subscription route as a descriptor; the remaining deferred rows are evidence-only routes without a callable implementation.',
    '',
    table(deferred),
    '',
    '## Use the live surface',
    '',
    'Use `node dist/cli/main.js operations list` for the current bounded surface, `node dist/cli/main.js operations search <query>` to filter it, `node dist/cli/main.js operations describe <operation-id>` or `node dist/cli/main.js schema <operation-id>` for request/response schemas, and `node dist/cli/main.js call <operation-id>` only after canonical registry metadata validates and any required server-side confirmation is supplied. Do not turn an `@family/...` path, an `ANY` method, or a deferred row into an HTTP request.',
    '',
  ].join('\n')}`;
  return prettier.format(source, { parser: 'markdown' });
}

async function composedRegistry() {
  const [{ generatedRegistry }, { composeOperationRegistry }] = await Promise.all([
    import('../../dist/registry/generated/registry.js'),
    import('../../dist/operations/index.js'),
  ]);
  return composeOperationRegistry(generatedRegistry);
}

async function main(args = process.argv.slice(2)) {
  const check = args.includes('--check');
  const unknown = args.filter((arg) => arg !== '--check');
  if (unknown.length > 0) throw new Error(`unknown option ${unknown[0]}`);
  const rendered = await renderOperationIndex(await composedRegistry());
  if (check) {
    const existing = await readFile(outputPath, 'utf8');
    if (existing !== rendered) throw new Error(`${outputPath} is stale`);
    return;
  }
  await writeFile(outputPath, rendered, 'utf8');
  process.stdout.write(`generated ${outputPath}\n`);
}

const isMain =
  process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(import.meta.filename);
if (isMain) await main();
