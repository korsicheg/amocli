import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { lstat, readFile, realpath, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const execFileAsync = promisify(execFile);
const sandboxRoot = await realpath(resolve(process.cwd()));
const expectedVersion = '0.3.3';
const expectedRegistryRows = 167;
const expectedIntegratedOperationCount = 162;
const expectedDispatchableOperationCount = 160;
const expectedDescriptorCount = 2;
const expectedRegistryDescriptorRows = 3;
const networkGuardPath = join(sandboxRoot, 'network-guard.mjs');
const runtimeEnvironment = {
  PATH: process.env.PATH ?? '',
  HOME: process.env.HOME ?? sandboxRoot,
  LANG: process.env.LANG ?? 'C',
  LC_ALL: process.env.LC_ALL ?? 'C',
  NODE_OPTIONS: `--import=${networkGuardPath}`,
};

function record(value, label) {
  assert.equal(typeof value, 'object', `${label} must be an object`);
  assert.notEqual(value, null, `${label} must not be null`);
  assert.equal(Array.isArray(value), false, `${label} must not be an array`);
  return value;
}

function parseJson(text, label) {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${label} is not JSON`, { cause: error });
  }
}

function textContent(result) {
  const content = Array.isArray(result.content) ? result.content : [];
  const item = content.find((candidate) => candidate?.type === 'text');
  assert.equal(typeof item?.text, 'string', 'MCP result did not contain text content');
  return item.text;
}

function withTimeout(promise, milliseconds, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out`)), milliseconds);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function verifyNetworkGuard() {
  await stat(networkGuardPath);
  assert.equal(
    process.env.NODE_OPTIONS,
    `--import=${networkGuardPath}`,
    'installed verifier did not receive the trusted network guard only',
  );
  await assert.rejects(
    async () => {
      await fetch('https://example.com');
    },
    (error) => error?.code === 'NETWORK_BLOCKED',
  );

  const server = createServer((_request, response) => response.end('loopback-ok'));
  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, '127.0.0.1', resolveListen);
  });
  try {
    const address = server.address();
    assert.equal(typeof address, 'object');
    const response = await fetch(`http://127.0.0.1:${address.port}`);
    assert.equal(await response.text(), 'loopback-ok');
  } finally {
    await new Promise((resolveClose, rejectClose) =>
      server.close((error) => (error ? rejectClose(error) : resolveClose())),
    );
  }

  return { externalBlocked: true, loopbackAllowed: true };
}

async function runBinary(binary, args) {
  const result = await execFileAsync(binary, args, {
    cwd: sandboxRoot,
    env: runtimeEnvironment,
    encoding: 'utf8',
    maxBuffer: 256 * 1024,
    timeout: 5000,
  });
  assert.equal(result.stderr, '', `${binary} ${args.join(' ')} wrote to stderr`);
  return result.stdout;
}

async function inspectPackage() {
  const resolvedEntry = fileURLToPath(await import.meta.resolve('@mxl/amocli'));
  const installedPackageRoot = resolve(dirname(resolvedEntry), '..');
  assert.equal(installedPackageRoot, join(sandboxRoot, 'node_modules', '@mxl', 'amocli'));
  assert.equal(
    resolvedEntry,
    join(installedPackageRoot, 'dist', 'index.js'),
    'package import did not resolve to the installed dist entry point',
  );
  assert.equal(
    resolvedEntry.startsWith(join(sandboxRoot, 'node_modules') + '/'),
    true,
    'package import resolved outside the isolated sandbox',
  );
  const packageJson = record(
    parseJson(await readFile(join(installedPackageRoot, 'package.json'), 'utf8'), 'package.json'),
    'package.json',
  );
  assert.equal(packageJson.name, '@mxl/amocli');
  assert.equal(packageJson.version, expectedVersion);
  assert.equal(packageJson.type, 'module');
  assert.equal(packageJson.main, './dist/index.js');
  assert.equal(packageJson.types, './dist/index.d.ts');
  assert.deepEqual(packageJson.engines, { node: '>=24.21.0 <25 || >=26.0.0 <27' });
  assert.deepEqual(packageJson.bin, {
    amocli: 'dist/cli/main.js',
    'amocli-mcp': 'dist/mcp/main.js',
  });
  assert.deepEqual(packageJson.exports, {
    '.': { types: './dist/index.d.ts', import: './dist/index.js' },
  });
  assert.deepEqual(packageJson.files, [
    'dist/**/*.js',
    'dist/**/*.d.ts',
    'skills/amocli/SKILL.md',
    'NOTICE*',
    'THIRD_PARTY_NOTICES.md',
  ]);
  const notices = await readFile(join(installedPackageRoot, 'THIRD_PARTY_NOTICES.md'), 'utf8');
  const skill = await readFile(join(installedPackageRoot, 'skills/amocli/SKILL.md'), 'utf8');
  assert.match(skill, /^---\r?\nname: amocli\r?\n/u);
  assert.ok(skill.includes('amocli --help --json'));
  assert.match(notices, /^Copyright \(c\) 2020 Hexlet\s*$/mu);
  assert.match(notices, /^Copyright \(c\) 2020 amoCRM\.\s*$/mu);

  const binTargets = {};
  for (const [name, relativePath] of Object.entries(packageJson.bin)) {
    const linkPath = join(sandboxRoot, 'node_modules', '.bin', name);
    const linkStats = await lstat(linkPath);
    assert.equal(linkStats.isSymbolicLink() || linkStats.isFile(), true, `${name} bin is missing`);
    const packageTarget = resolve(installedPackageRoot, relativePath);
    const targetStats = await stat(packageTarget);
    assert.notEqual(targetStats.mode & 0o111, 0, `${name} package target is not executable`);
    const firstLine = (await readFile(packageTarget, 'utf8')).split(/\r?\n/u, 1)[0];
    assert.equal(firstLine, '#!/usr/bin/env node', `${name} is missing the Node shebang`);
    if (linkStats.isSymbolicLink()) {
      assert.equal(await realpath(linkPath), packageTarget);
    } else {
      const launcher = await readFile(linkPath, 'utf8');
      assert.equal(
        launcher.includes(relativePath),
        true,
        `${name} launcher does not name the installed package target`,
      );
    }
    const launcherStats = await stat(linkPath);
    assert.notEqual(launcherStats.mode & 0o111, 0, `${name} launcher is not executable`);
    binTargets[name] = linkPath;
  }

  const packageModule = await import('@mxl/amocli');
  assert.equal(packageModule.APP_NAME, 'amocli');
  assert.equal(packageModule.APP_VERSION, expectedVersion);
  assert.equal(typeof packageModule.runCli, 'function');
  assert.equal(typeof packageModule.composeOperationRegistry, 'function');
  assert.equal(typeof packageModule.createMcpServer, 'function');

  const registry = packageModule.composeOperationRegistry(packageModule.generatedRegistry);
  const rows = Object.values(registry.operations);
  const integratedIds = [...packageModule.INTEGRATED_OPERATION_IDS];
  const dispatchableIds = [...packageModule.INTEGRATED_DISPATCHABLE_OPERATION_IDS];
  const integratedDispatchable = new Set(dispatchableIds);
  const descriptorIds = integratedIds.filter((id) => !integratedDispatchable.has(id));
  assert.equal(new Set(integratedIds).size, expectedIntegratedOperationCount);
  assert.equal(integratedIds.length, expectedIntegratedOperationCount);
  assert.equal(new Set(dispatchableIds).size, expectedDispatchableOperationCount);
  assert.equal(dispatchableIds.length, expectedDispatchableOperationCount);
  assert.equal(descriptorIds.length, expectedDescriptorCount);
  for (const id of descriptorIds) {
    const operation = registry.operations[id];
    assert.equal(operation?.dispatchable, false, `descriptor ${id} is dispatchable`);
    assert.equal(operation?.metadata.implementation, 'descriptor');
  }

  const callableRows = rows.filter(
    (operation) =>
      operation.dispatchable &&
      operation.metadata.scope === 'included' &&
      ['implemented', 'custom-workflow'].includes(operation.metadata.implementation),
  );
  const descriptorRows = rows.filter(
    (operation) => operation.metadata.implementation === 'descriptor',
  );
  assert.equal(callableRows.length, expectedDispatchableOperationCount);
  assert.equal(descriptorRows.length, expectedRegistryDescriptorRows);
  assert.equal(rows.filter((operation) => operation.metadata.scope === 'deferred').length, 5);
  assert.equal(
    rows.filter((operation) => operation.metadata.operationKind === 'unresolved-operation').length,
    1,
  );

  const cliList = parseJson(
    await runBinary(binTargets.amocli, ['operations', 'list']),
    'CLI discovery',
  );
  assert.equal(cliList.command, 'operations.list');
  assert.equal(cliList.count, expectedRegistryRows);
  assert.equal(cliList.count, cliList.operations.length);
  const cliIds = new Set(cliList.operations.map((operation) => operation.id));
  assert.equal(cliIds.size, expectedRegistryRows);
  for (const id of integratedIds) assert.equal(cliIds.has(id), true, `CLI omitted ${id}`);
  for (const id of descriptorIds) {
    const described = parseJson(
      await runBinary(binTargets.amocli, ['operations', 'describe', id]),
      `CLI descriptor ${id}`,
    );
    assert.equal(described.operation.dispatchable, false);
    assert.equal(described.operation.metadata.implementation, 'descriptor');
  }

  const exportedList = packageModule.runCli(['operations', 'list']);
  assert.equal(exportedList.exitCode, 0);
  assert.deepEqual(parseJson(exportedList.stdout, 'exported discovery'), cliList);
  assert.equal((await runBinary(binTargets.amocli, ['--help'])).includes('Usage: amocli'), true);
  assert.equal((await runBinary(binTargets.amocli, ['--version'])).trim(), 'amocli 0.3.3');

  return {
    packageRoot: 'isolated/node_modules/@mxl/amocli',
    registryRows: rows.length,
    integratedOperations: integratedIds.length,
    dispatchableOperations: dispatchableIds.length,
    integratedDescriptors: descriptorIds.length,
    registryDescriptorRows: descriptorRows.length,
    cliDescriptorChecks: descriptorIds.length,
    cliDiscoveryCount: cliList.count,
    callableRows: callableRows.length,
  };
}

async function verifyMcp(binPath) {
  const client = new Client({ name: 'amocli-package-client', version: expectedVersion });
  const transport = new StdioClientTransport({
    command: binPath,
    cwd: sandboxRoot,
    stderr: 'pipe',
  });
  let stderr = '';
  transport.stderr?.setEncoding?.('utf8');
  transport.stderr?.on('data', (chunk) => {
    stderr = `${stderr}${String(chunk)}`.slice(-16 * 1024);
  });

  try {
    await withTimeout(client.connect(transport), 5000, 'packaged MCP initialize');
    const tools = await withTimeout(client.listTools(), 5000, 'packaged MCP tools/list');
    const toolNames = tools.tools.map((tool) => tool.name);
    for (const name of ['status', 'operations_search', 'operations_describe', 'operation_call']) {
      assert.equal(toolNames.includes(name), true, `packaged MCP omitted ${name}`);
    }
    const status = await withTimeout(
      client.callTool({ name: 'status', arguments: {} }),
      5000,
      'packaged MCP status tools/call',
    );
    assert.notEqual(status.isError, true);
    assert.equal(textContent(status).includes('offline-bootstrap'), true);
    assert.equal(stderr.includes('protocol error'), false);
    return { initialized: true, tools: toolNames.length, stdoutProtocolOnly: true };
  } finally {
    await withTimeout(client.close(), 5000, 'packaged MCP shutdown');
    assert.equal(transport.pid, null, 'packaged MCP child did not shut down');
  }
}

const network = await verifyNetworkGuard();
const inspected = await inspectPackage();
const mcp = await verifyMcp(join(sandboxRoot, 'node_modules', '.bin', 'amocli-mcp'));
process.stdout.write(
  `${JSON.stringify({ version: 'installed-artifact-v1', node: process.versions.node, network, ...inspected, mcp })}\n`,
);
