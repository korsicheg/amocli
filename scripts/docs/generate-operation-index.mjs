#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import prettier from 'prettier';
import { resolve } from 'node:path';
import { isDispatchableOperation } from '../../dist/contracts/operation.js';
import { runCli } from '../../dist/cli/command.js';

const repositoryRoot = resolve(import.meta.dirname, '../..');
const operationsPath = resolve(repositoryRoot, 'docs/reference/operations.md');
const commandsPath = resolve(repositoryRoot, 'docs/reference/commands.md');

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
    total: 166,
    included: 162,
    effectiveCallable: 160,
    includedDescriptors: 2,
    deferred: 4,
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
    'Use `amocli --help --json` to browse resources and `amocli <resource> <action> --help --json` to inspect arguments, examples and effects. Validate requests and supply any required confirmation before calling an operation. Do not turn an `@family/...` path, an `ANY` method, or a deferred row into an HTTP request.',
    '',
  ].join('\n')}`;
  return prettier.format(source, { parser: 'markdown' });
}

// Go through the same JSON help path that users see rather than reconstructing routes.
export function resourceCommandHelp(cli = runCli) {
  function help(path) {
    const result = cli([...path, '--help', '--json']);
    if (result.exitCode !== 0 || !result.stdout)
      throw new Error(`structured help failed for ${path.join(' ') || 'root'}`);
    return JSON.parse(result.stdout);
  }
  const root = help([]);
  return root.commands.flatMap(({ name }) => {
    const group = help([name]);
    if (group.kind !== 'group') return [];
    return [{ ...group, commands: group.commands.map((command) => help([name, command.name])) }];
  });
}

function requiredInput(input) {
  const alternative = input.requiredUnless?.length
    ? ` (or ${input.requiredUnless.map(code).join(', ')})`
    : '';
  return `${code(input.name)} (${markdown(input.type)})${alternative}`;
}

export async function renderCommandReference(groups) {
  const count = groups.reduce((total, group) => total + group.commands.length, 0);
  const lines = [
    '<!-- GENERATED FILE. Run: node scripts/docs/generate-operation-index.mjs -->',
    '<!-- Source: amocli structured JSON help; do not edit entries by hand. -->',
    '# CLI resource commands',
    '',
    `This reference lists ${count} resource commands from structured help. Commands include aliases and workflows, so their count differs from the 160 callable operations in the [operation index](operations.md).`,
    '',
    'Use `--dry-run` to validate a write. Use `--confirm` only when you intend to execute it. Required complete-input fields apply to `--input` and `--stdin`. Replace example values with your own. For constraints and optional flags, run `amocli <resource> <action> --help --json`.',
    '',
    '## Find a resource',
    '',
    groups.map(({ path }) => `[${path[0]}](#${path[0]})`).join(' · '),
    '',
  ];
  for (const group of groups) {
    lines.push(`## ${group.path[0]}`, '', group.summary, '');
    for (const command of group.commands) {
      const requiredArguments = command.arguments.filter((input) => input.required);
      const requiredOptions = command.options.filter((input) => input.required);
      const requiredFields = (command.completeInputSelectors ?? []).filter(
        (input) => input.required,
      );
      const required = [...requiredArguments, ...requiredOptions];
      const effects = command.effects.map(
        (effect) =>
          `${effect.type}; ${effect.confirmationRequired ? '--confirm required' : 'confirmation not required'}`,
      );
      lines.push(
        `### ${command.path.join(' ')}`,
        '',
        command.summary,
        '',
        `- Required arguments and options: ${required.length ? required.map(requiredInput).join('; ') : 'None listed'}.`,
        `- Required complete-input fields: ${requiredFields.length ? requiredFields.map(requiredInput).join('; ') : 'None listed'}.`,
        `- Effect: ${effects.map(markdown).join('; ')} (scope: ${markdown(command.effectScope)}).`,
      );
      if (command.inputSources.length)
        lines.push(`- Complete input sources: ${command.inputSources.map(code).join(', ')}.`);
      if (command.prerequisite) lines.push(`- Prerequisite: ${command.prerequisite}`);
      for (const example of command.examples) {
        if (example.invocation) lines.push(`- Example: ${code(example.invocation)}`);
        if (example.input !== undefined)
          lines.push(`- Example complete input: ${code(JSON.stringify(example.input))}`);
      }
      if (command.exampleUnavailable) lines.push(`- ${command.exampleUnavailable}`);
      lines.push('');
    }
  }
  return prettier.format(lines.join('\n'), { parser: 'markdown' });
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
  const outputs = [
    [operationsPath, await renderOperationIndex(await composedRegistry())],
    [commandsPath, await renderCommandReference(resourceCommandHelp())],
  ];
  for (const [path, rendered] of outputs) {
    if (check) {
      const existing = await readFile(path, 'utf8');
      if (existing !== rendered) throw new Error(`${path} is stale`);
    } else {
      await writeFile(path, rendered, 'utf8');
      process.stdout.write(`generated ${path}\n`);
    }
  }
}

const isMain =
  process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(import.meta.filename);
if (isMain) await main();
