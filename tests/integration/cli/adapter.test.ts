import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  accountConfig,
  readOperationId,
  readOperationMetadata,
} from '../../contracts/fixtures/contracts.fixture.js';
import {
  CLI_EXIT_CODES,
  CLI_LIMITS,
  runCli,
  type SharedOperationExecutor,
} from '../../../src/cli/index.js';
import {
  canonicalOperationId,
  ERROR_CODES,
  errorResult,
  successResult,
  type OperationMetadata,
  type ResultEnvelope,
} from '../../../src/contracts/index.js';
import { createOperationExecutor, executorError } from '../../../src/executor/index.js';
import type { ExecutorTransport } from '../../../src/executor/types.js';
import type { Registry, RegistryOperation } from '../../../src/registry/types.js';

function operation(metadata: OperationMetadata): RegistryOperation {
  return {
    metadata,
    routing: {
      serviceOrigin: metadata.auth.serviceOrigin,
      credentialAudience: metadata.auth.credentialAudience,
    },
    dispatchable: true,
    request: {
      parameters: [],
      body: null,
      inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: true },
    },
    response: null,
    schemaSourceIds: [],
  };
}

function registry(operations: readonly RegistryOperation[]): Registry {
  return {
    schemaVersion: 1,
    schemaDialect: 'https://json-schema.org/draft/2020-12/schema',
    inventoryId: 'cli-integration',
    generatedAt: '2026-09-11',
    sourceIds: [],
    sourceProvenance: [],
    overlayIds: [],
    operations: Object.fromEntries(operations.map((item) => [item.metadata.id, item])),
    families: [],
  };
}

function writeMetadata(): OperationMetadata {
  const method = 'POST' as const;
  const path = '/api/v4/leads';
  return {
    ...readOperationMetadata,
    id: canonicalOperationId({ product: 'amocrm', service: 'crm', method, path }),
    method,
    path,
    implementation: 'implemented',
    risk: {
      ...readOperationMetadata.risk,
      effect: 'create-or-action',
      externalEffect: 'internal-crm-change',
      confirmation: 'never',
    },
  };
}

function inputStream(...chunks: readonly string[]): AsyncIterable<string> {
  return {
    async *[Symbol.asyncIterator]() {
      await Promise.resolve();
      yield* chunks;
    },
  };
}

function resultExecutor(
  operationId: string,
  requests: unknown[],
  result: ResultEnvelope = successResult(operationId, { ok: true }),
): SharedOperationExecutor {
  return {
    execute: (request) => {
      requests.push(request);
      return Promise.resolve(result);
    },
  };
}

function parseJson(text: string | undefined): unknown {
  return JSON.parse(text ?? '') as unknown;
}

function nextTurn(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

describe('CLI executor integration', () => {
  it('passes file and stdin JSON through the shared executor and supports dry-run', async () => {
    const requests: unknown[] = [];
    const executor = resultExecutor(readOperationId, requests);
    const outputRoot = join(process.cwd(), 'test-output');
    await mkdir(outputRoot, { recursive: true });
    const directory = await mkdtemp(join(outputRoot, 'amocli-cli-'));
    const inputPath = join(directory, 'input.json');
    await writeFile(inputPath, '{"body":{"z":1,"a":2}}', 'utf8');

    const fileResult = await runCli(['leads', 'list', '--input', inputPath, '--dry-run'], {
      executor,
    });
    const stdinResult = await runCli(['leads', 'list', '--stdin'], {
      executor,
      stdin: inputStream('{"body":[1,false,null]}'),
    });

    expect(fileResult.exitCode).toBe(CLI_EXIT_CODES.SUCCESS);
    expect(stdinResult.exitCode).toBe(CLI_EXIT_CODES.SUCCESS);
    expect(requests).toHaveLength(2);
    expect(requests[0]).toMatchObject({
      operationId: readOperationId,
      arguments: { body: { z: 1, a: 2 } },
      dryRun: true,
    });
    expect(requests[1]).toMatchObject({
      operationId: readOperationId,
      arguments: { body: [1, false, null] },
      dryRun: false,
    });
  });

  it('rejects invalid and oversized JSON before executor invocation', async () => {
    const requests: unknown[] = [];
    const executor = resultExecutor(readOperationId, requests);
    const invalid = await runCli(['leads', 'list', '--stdin'], {
      executor,
      stdin: inputStream('{"body":'),
    });
    const oversized = await runCli(['leads', 'list', '--stdin'], {
      executor,
      stdin: inputStream('"', 'x'.repeat(CLI_LIMITS.maxInputBytes), '"'),
    });

    expect(invalid).toMatchObject({ exitCode: CLI_EXIT_CODES.USAGE });
    expect(invalid.stderr).toContain('not valid JSON');
    expect(oversized).toMatchObject({ exitCode: CLI_EXIT_CODES.USAGE });
    expect(oversized.stderr).toContain('exceeds the safe size limit');
    expect(requests).toHaveLength(0);
  });

  it('maps shared results to stable exit codes and deterministic JSON', async () => {
    const successfulRequests: unknown[] = [];
    const successful = await runCli(['leads', 'list'], {
      executor: resultExecutor(
        readOperationId,
        successfulRequests,
        successResult(readOperationId, { z: 1, a: 2 }),
      ),
    });
    const denied = await runCli(['leads', 'list'], {
      executor: resultExecutor(
        readOperationId,
        [],
        errorResult(readOperationId, executorError(ERROR_CODES.POLICY_DENIED, 'never')),
      ),
    });

    expect(successful.exitCode).toBe(CLI_EXIT_CODES.SUCCESS);
    expect(parseJson(successful.stdout)).toMatchObject({
      outcome: 'success',
      value: { a: 2, z: 1 },
    });
    expect(denied.exitCode).toBe(CLI_EXIT_CODES.OPERATION_FAILED);
    expect(parseJson(denied.stdout)).toMatchObject({
      outcome: 'error',
      error: { code: ERROR_CODES.POLICY_DENIED },
    });
  });

  it('denies a write without dispatching or using credentials', async () => {
    const write = operation(writeMetadata());
    let networkCalls = 0;
    const transport: ExecutorTransport = {
      request: () => {
        networkCalls += 1;
        return Promise.reject(new Error('network must not be reached'));
      },
    };
    const executor = createOperationExecutor({
      account: accountConfig,
      registry: registry([write]),
      mutationFieldExtractors: { [write.metadata.id]: () => ['/@action'] },
      transport,
    });

    const result = await runCli(['leads', 'create', '--stdin'], {
      executor,
      registry: registry([write]),
      stdin: inputStream('{"body":[]}'),
    });

    expect(result.exitCode).toBe(CLI_EXIT_CODES.OPERATION_FAILED);
    expect(parseJson(result.stdout)).toMatchObject({
      outcome: 'error',
      error: { code: ERROR_CODES.POLICY_DENIED },
    });
    expect(networkCalls).toBe(0);
  });

  it('returns promptly when a never-resolving executor ignores SIGINT', async () => {
    const controller = new AbortController();
    let started = false;
    const executor: SharedOperationExecutor = {
      execute: () => {
        started = true;
        return new Promise<ResultEnvelope>(() => undefined);
      },
    };
    const pending = runCli(['leads', 'list'], { executor, signal: controller.signal });
    await nextTurn();
    controller.abort(new DOMException('interrupted', 'AbortError'));
    const result = await pending;

    expect(started).toBe(true);
    expect(result.exitCode).toBe(CLI_EXIT_CODES.CANCELLED);
    expect(parseJson(result.stdout)).toMatchObject({
      outcome: 'error',
      error: { code: ERROR_CODES.TIMEOUT, details: { reason: 'cli-cancelled' } },
    });
  });

  it('returns promptly when a never-resolving executor ignores a deadline', async () => {
    let started = false;
    const executor: SharedOperationExecutor = {
      execute: () => {
        started = true;
        return new Promise<ResultEnvelope>(() => undefined);
      },
    };
    const result = await runCli(['leads', 'list'], {
      executor,
      deadline: Date.now() + 25,
    });

    expect(started).toBe(true);
    expect(result.exitCode).toBe(CLI_EXIT_CODES.TIMEOUT);
    expect(parseJson(result.stdout)).toMatchObject({
      outcome: 'error',
      error: { code: ERROR_CODES.TIMEOUT, details: { reason: 'cli-deadline-exceeded' } },
    });
  });

  it('observes a late executor rejection without writing after cancellation', async () => {
    const controller = new AbortController();
    let rejectLate: (reason?: unknown) => void = () => undefined;
    const executor: SharedOperationExecutor = {
      execute: () =>
        new Promise<ResultEnvelope>((_resolve, reject) => {
          rejectLate = (reason?: unknown) =>
            reject(reason instanceof Error ? reason : new Error('late executor failure'));
        }),
    };
    const pending = runCli(['leads', 'list'], { executor, signal: controller.signal });
    await nextTurn();
    controller.abort(new DOMException('interrupted', 'AbortError'));
    const result = await pending;
    rejectLate(new Error('late executor failure'));
    await nextTurn();

    expect(result.exitCode).toBe(CLI_EXIT_CODES.CANCELLED);
    expect(parseJson(result.stdout)).toMatchObject({
      outcome: 'error',
      error: { details: { reason: 'cli-cancelled' } },
    });
  });

  it('cancels an in-flight shared executor on SIGINT-equivalent abort', async () => {
    const controller = new AbortController();
    const executor: SharedOperationExecutor = {
      execute: (request) =>
        new Promise<ResultEnvelope>((_resolve, reject) => {
          const signal = (request as { signal: AbortSignal }).signal;
          signal.addEventListener(
            'abort',
            () => reject(signal.reason instanceof Error ? signal.reason : new Error('cancelled')),
            { once: true },
          );
        }),
    };
    const pending = runCli(['leads', 'list'], { executor, signal: controller.signal });
    controller.abort(new DOMException('interrupted', 'AbortError'));

    await expect(pending).resolves.toMatchObject({ exitCode: CLI_EXIT_CODES.CANCELLED });
  });
});
