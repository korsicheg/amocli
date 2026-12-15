import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { errorResult, successResult, type ResultEnvelope } from '../../src/contracts/result.js';
import { composeOperationRegistry } from '../../src/operations/index.js';
import { generatedRegistry } from '../../src/registry/generated/registry.js';

type HarnessManifest = {
  readonly account: {
    readonly accountId: string;
    readonly name: string;
    readonly subdomain: string;
  };
  readonly limits: { readonly maxObjectsPerKind: number; readonly maxTotalCreatedObjects: number };
  readonly families: readonly { readonly kind: string }[];
  readonly operations: readonly {
    readonly operationId: string;
    readonly expectedClassification: {
      readonly effect: string;
      readonly externalEffect: string;
      readonly confirmation: string;
      readonly availability: string;
    };
  }[];
};
type HarnessReceipt = {
  readonly status: string;
  readonly residuals: readonly unknown[];
  readonly skippedFamilies: readonly string[];
  readonly testedFamilies: readonly string[];
  readonly gates: readonly unknown[];
  readonly leaseCloseFailure?: unknown;
};
type LiveModule = {
  readonly OPERATION_IDS: Readonly<Record<string, string>>;
  readonly deepFreeze: <T>(value: T) => T;
  readonly parseManifest: (input: unknown) => HarnessManifest;
  readonly runLive: (options: {
    readonly manifest: HarnessManifest;
    readonly executor: { readonly execute: (request: unknown) => Promise<ResultEnvelope> };
    readonly recognizedSecrets?: readonly string[];
  }) => Promise<HarnessReceipt>;
  readonly runLiveWithRuntime: (options: {
    readonly manifest: HarnessManifest;
    readonly accountId: string;
    readonly stateDirectory: string;
    readonly environment: Record<string, string>;
    readonly registry: unknown;
    readonly createRuntime: (options: unknown) => Promise<{ readonly executor: FakeExecutor }>;
    readonly acquireAccountRunLease: (...args: readonly unknown[]) => Promise<FakeRunLease>;
    readonly createAccountLockAdapter: (lease: FakeRunLease) => unknown;
    readonly recognizedSecrets?: readonly string[];
  }) => Promise<HarnessReceipt>;
  readonly validateManifestAgainstRegistry: (
    manifest: unknown,
    registry: unknown,
  ) => HarnessManifest;
};

// @ts-expect-error scripts/live is intentionally not part of the shipped TypeScript program.
const importedLive: unknown = await import('../../scripts/live/verification.mjs');
const {
  OPERATION_IDS,
  deepFreeze,
  parseManifest,
  runLive,
  runLiveWithRuntime,
  validateManifestAgainstRegistry,
} = importedLive as LiveModule;
const manifest = parseManifest(
  JSON.parse(
    await readFile(new URL('../../scripts/live/manifest.example.json', import.meta.url), 'utf8'),
  ),
);
const secretCanary = 'live-verification-secret-canary-must-not-appear';

function unknownResult(operationId: string): ResultEnvelope {
  return errorResult(operationId, {
    code: 'UNKNOWN_OUTCOME',
    message: 'dispatch outcome is unknown',
    retryability: 'after-reconciliation',
  });
}

function gatedResult(
  operationId: string,
  code: 'FEATURE_UNAVAILABLE' | 'AUTHENTICATION_ERROR',
): ResultEnvelope {
  return errorResult(operationId, { code, message: 'gated', retryability: 'never' });
}

class FakeRunLease {
  readonly accountId = '987654321';
  readonly closed: { value: boolean };
  readonly closeFailure: string | undefined;
  constructor(closed: { value: boolean }, closeFailure?: string) {
    this.closed = closed;
    this.closeFailure = closeFailure;
  }
  async close(): Promise<void> {
    await Promise.resolve();
    this.closed.value = true;
    if (this.closeFailure !== undefined) throw new Error(this.closeFailure);
  }
}

class FakeExecutor {
  readonly requests: Array<{
    readonly operationId: string;
    readonly dryRun: boolean;
    readonly arguments: Record<string, unknown>;
  }> = [];
  readonly deleted: string[] = [];
  readonly options: {
    readonly mode: string;
    readonly driveUrl?: string;
    readonly filesCode?: 'FEATURE_UNAVAILABLE' | 'AUTHENTICATION_ERROR';
    readonly unknownCreate?: boolean;
  };
  #updated = false;

  constructor(options: Partial<FakeExecutor['options']> = {}) {
    this.options = { mode: 'segments', ...options };
  }

  async execute(request: unknown): Promise<ResultEnvelope> {
    await Promise.resolve();
    const input = request as {
      readonly operationId: string;
      readonly dryRun?: boolean;
      readonly arguments?: Record<string, unknown>;
    };
    const argumentsValue = input.arguments ?? {};
    this.requests.push({
      operationId: input.operationId,
      dryRun: input.dryRun === true,
      arguments: argumentsValue,
    });
    expect(Object.isFrozen(argumentsValue)).toBe(true);
    if (input.dryRun === true) return successResult(input.operationId, { dryRun: true });
    if (input.operationId === OPERATION_IDS['account']) {
      return successResult(input.operationId, {
        id: 987654321,
        name: 'Example Account',
        subdomain: 'example-account',
        customers_mode: this.options.mode,
        ...(this.options.driveUrl === undefined ? {} : { drive_url: this.options.driveUrl }),
        note: secretCanary,
      });
    }
    if (
      input.operationId === OPERATION_IDS['segmentList'] ||
      input.operationId === OPERATION_IDS['statusList']
    ) {
      return successResult(input.operationId, { _embedded: {} });
    }
    if (input.operationId === OPERATION_IDS['filesList']) {
      return this.options.filesCode === undefined
        ? successResult(input.operationId, { _embedded: { files: [] } })
        : gatedResult(input.operationId, this.options.filesCode);
    }
    if (input.operationId === OPERATION_IDS['segmentCreate']) {
      return this.options.unknownCreate
        ? unknownResult(input.operationId)
        : successResult(input.operationId, { id: 101 });
    }
    if (input.operationId === OPERATION_IDS['segmentGet']) {
      return successResult(input.operationId, {
        id: 101,
        name: this.#updated
          ? 'amocli-live-verification-fixture-segment-updated'
          : 'amocli-live-verification-fixture-segment',
      });
    }
    if (input.operationId === OPERATION_IDS['segmentUpdate']) {
      this.#updated = true;
      return successResult(input.operationId, {
        id: 101,
        name: 'amocli-live-verification-fixture-segment-updated',
      });
    }
    if (input.operationId === OPERATION_IDS['segmentDelete']) {
      this.deleted.push('segment:101');
      return successResult(input.operationId);
    }
    if (input.operationId === OPERATION_IDS['statusCreate'])
      return successResult(input.operationId, { _embedded: { statuses: [{ id: 102 }] } });
    if (input.operationId === OPERATION_IDS['statusGet'])
      return successResult(input.operationId, {
        id: 102,
        name: this.#updated
          ? 'amocli-live-verification-fixture-status-updated'
          : 'amocli-live-verification-fixture-status',
      });
    if (input.operationId === OPERATION_IDS['statusUpdate']) {
      this.#updated = true;
      return successResult(input.operationId, {
        id: 102,
        name: 'amocli-live-verification-fixture-status-updated',
      });
    }
    if (input.operationId === OPERATION_IDS['statusDelete']) {
      this.deleted.push('status:102');
      return successResult(input.operationId);
    }
    throw new Error(`unexpected fake operation ${input.operationId}`);
  }
}

async function runWithFake(options: ConstructorParameters<typeof FakeExecutor>[0] = {}) {
  const executor = new FakeExecutor(options);
  const receipt = await runLive({ manifest, executor, recognizedSecrets: [secretCanary] });
  return { receipt, executor };
}

function operationMethod(operationId: string): string {
  const parsed: unknown = JSON.parse(operationId);
  if (!Array.isArray(parsed) || typeof parsed[2] !== 'string')
    throw new Error('invalid operation ID');
  return parsed[2];
}

describe('Live offline verification harness', () => {
  it('validates an explicit example account binding, one-object cap, safe Files read only, and current registry contracts', () => {
    expect(manifest.account).toEqual({
      accountId: '987654321',
      name: 'Example Account',
      subdomain: 'example-account',
    });
    expect(manifest.limits).toEqual({ maxObjectsPerKind: 1, maxTotalCreatedObjects: 1 });
    expect(manifest.families.map((family) => family.kind)).toEqual([
      'customer-segment',
      'customer-status',
      'files-read',
    ]);
    expect(
      manifest.operations.every(
        (entry) => Object.keys(entry).sort().join(',') === 'expectedClassification,operationId',
      ),
    ).toBe(true);
    expect(
      manifest.operations.every(
        (entry) =>
          !entry.operationId.includes('files') || entry.expectedClassification.effect === 'read',
      ),
    ).toBe(true);
    expect(() => parseManifest({ ...manifest, operations: undefined })).toThrow(
      /operations shape/u,
    );
    expect(() =>
      validateManifestAgainstRegistry(manifest, composeOperationRegistry(generatedRegistry)),
    ).not.toThrow();
  });

  it('runs only active segments, freezes exact args, dry-runs immediately, and cleans the known ID', async () => {
    const { receipt, executor } = await runWithFake();
    expect(receipt.status).toBe('completed-with-skips');
    expect(receipt.skippedFamilies).toEqual(['files-read']);
    expect(executor.deleted).toEqual(['segment:101']);
    expect(
      executor.requests.some((request) => request.operationId === OPERATION_IDS['statusCreate']),
    ).toBe(false);
    const mutations = executor.requests.filter(
      (request) =>
        !request.dryRun &&
        ['POST', 'PATCH', 'DELETE'].includes(operationMethod(request.operationId)),
    );
    expect(mutations).toHaveLength(3);
    for (const request of mutations) {
      const index = executor.requests.indexOf(request);
      expect(executor.requests[index - 1]).toMatchObject({
        operationId: request.operationId,
        dryRun: true,
        arguments: request.arguments,
      });
    }
    expect(JSON.stringify(receipt)).not.toContain(secretCanary);
  });

  it('runs statuses for periodicity with one item containing name and sort', async () => {
    const { receipt, executor } = await runWithFake({ mode: 'periodicity' });
    expect(receipt.status).toBe('completed-with-skips');
    expect(
      executor.requests.some((request) => request.operationId === OPERATION_IDS['segmentCreate']),
    ).toBe(false);
    expect(
      executor.requests.find(
        (request) => request.operationId === OPERATION_IDS['statusCreate'] && !request.dryRun,
      )?.arguments,
    ).toEqual({ body: [{ name: 'amocli-live-verification-fixture-status', sort: 100 }] });
    expect(executor.deleted).toEqual(['status:102']);
  });

  it('gates disabled or unsupported mode without customer mutation', async () => {
    for (const mode of ['disabled', 'unavailable', 'dynamic']) {
      const { receipt, executor } = await runWithFake({ mode });
      expect(receipt.status).toBe('completed-with-skips');
      expect(receipt.skippedFamilies).toContain('customer');
      expect(
        executor.requests.some(
          (request) =>
            !request.dryRun &&
            ['POST', 'PATCH', 'DELETE'].includes(operationMethod(request.operationId)),
        ),
      ).toBe(false);
    }
  });

  it('records unresolved possibly-created outcome and stops that family', async () => {
    const { receipt, executor } = await runWithFake({ unknownCreate: true });
    expect(receipt.status).toBe('failed');
    expect(receipt.residuals).toEqual([
      {
        kind: 'customer-segment',
        unresolved: true,
        possiblyCreated: true,
        operationId: OPERATION_IDS['segmentCreate'],
      },
    ]);
    expect(
      executor.requests.some((request) => request.operationId === OPERATION_IDS['segmentDelete']),
    ).toBe(false);
  });

  it('reports Files list tested on success and gated on 402/403 without mutation', async () => {
    const tested = await runWithFake({
      mode: 'disabled',
      driveUrl: 'https://verification.example.invalid',
    });
    expect(tested.receipt.testedFamilies).toEqual(['files-read']);
    expect(tested.receipt.gates).toEqual([
      { family: 'customer', reason: 'customer mode is disabled; no customer mutation attempted' },
    ]);
    for (const code of ['FEATURE_UNAVAILABLE', 'AUTHENTICATION_ERROR'] as const) {
      const gated = await runWithFake({
        mode: 'disabled',
        driveUrl: 'https://verification.example.invalid',
        filesCode: code,
      });
      expect(gated.receipt.skippedFamilies).toContain('files-read');
      expect(gated.receipt.testedFamilies).toEqual([]);
      expect(
        gated.executor.requests.some((request) => operationMethod(request.operationId) !== 'GET'),
      ).toBe(false);
    }
  });

  it('uses a fake shared account run lease, passes its adapter and state root to runtime, then closes after cleanup', async () => {
    const closed = { value: false };
    const lease = new FakeRunLease(closed);
    let runtimeOptions;
    const executor = new FakeExecutor({ mode: 'disabled' });
    const receipt = await runLiveWithRuntime({
      manifest,
      accountId: manifest.account.accountId,
      stateDirectory: '/fake/state-root',
      environment: {
        AMOCRM_ACCOUNT_ID: '987654321',
        AMOCRM_SUBDOMAIN: 'example-account',
        AMOCRM_TOKEN: 'fake-only',
      },
      registry: generatedRegistry,
      acquireAccountRunLease: (accountId: unknown, options: unknown) => {
        expect(accountId).toBe('987654321');
        expect(options).toEqual({ directory: '/fake/state-root' });
        return Promise.resolve(lease);
      },
      createAccountLockAdapter: (receivedLease: unknown) => {
        expect(receivedLease).toBe(lease);
        return { accountId: '987654321', marker: 'borrowed-adapter' };
      },
      createRuntime: (options: unknown) => {
        runtimeOptions = options as Record<string, unknown>;
        return Promise.resolve({ executor });
      },
    });
    expect(receipt.status).toBe('completed-with-skips');
    expect(runtimeOptions).toMatchObject({
      stateDirectory: '/fake/state-root',
      lockDirectory: '/fake/state-root',
      accountLock: { marker: 'borrowed-adapter' },
    });
    expect(closed.value).toBe(true);
  });

  it('preserves unresolved receipt data when lease close fails', async () => {
    const closed = { value: false };
    const lease = new FakeRunLease(closed, 'lease-close-secret');
    const executor = new FakeExecutor({ unknownCreate: true });
    const receipt = await runLiveWithRuntime({
      manifest,
      accountId: manifest.account.accountId,
      stateDirectory: '/fake/state-root',
      environment: {
        AMOCRM_ACCOUNT_ID: '987654321',
        AMOCRM_SUBDOMAIN: 'example-account',
        AMOCRM_TOKEN: 'fake-only',
      },
      registry: generatedRegistry,
      acquireAccountRunLease: () => Promise.resolve(lease),
      createAccountLockAdapter: () => ({ accountId: '987654321' }),
      createRuntime: () => Promise.resolve({ executor }),
      recognizedSecrets: ['lease-close-secret'],
    });
    expect(receipt.status).toBe('failed');
    expect(receipt.residuals).toEqual([
      {
        kind: 'customer-segment',
        unresolved: true,
        possiblyCreated: true,
        operationId: OPERATION_IDS['segmentCreate'],
      },
    ]);
    expect(receipt.leaseCloseFailure).toEqual({
      code: 'LIVE_LEASE_CLOSE_FAILED',
      message: '[REDACTED]',
    });
    expect(closed.value).toBe(true);
  });

  it('deep-freezes nested values', () => {
    const value = { body: [{ name: 'fixture', sort: 100 }] };
    expect(deepFreeze(value)).toBe(value);
    expect(Object.isFrozen(value.body[0])).toBe(true);
  });
});
