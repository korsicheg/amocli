#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, readFile, realpath, rm } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = resolve(import.meta.dirname, '../..');
const defaultReceiptPath = join(repositoryRoot, '.tmp/live-verification-receipt.json');
const envPath = join(repositoryRoot, '.env.local');

export const OPERATION_IDS = Object.freeze({
  account: '["amocrm","crm","GET","/api/v4/account"]',
  segmentList: '["amocrm","crm","GET","/api/v4/customers/segments"]',
  segmentGet: '["amocrm","crm","GET","/api/v4/customers/segments/{id}"]',
  segmentCreate: '["amocrm","crm","POST","/api/v4/customers/segments"]',
  segmentUpdate: '["amocrm","crm","PATCH","/api/v4/customers/segments/{id}"]',
  segmentDelete: '["amocrm","crm","DELETE","/api/v4/customers/segments/{id}"]',
  statusList: '["amocrm","crm","GET","/api/v4/customers/statuses"]',
  statusGet: '["amocrm","crm","GET","/api/v4/customers/statuses/{id}"]',
  statusCreate: '["amocrm","crm","POST","/api/v4/customers/statuses"]',
  statusUpdate: '["amocrm","crm","PATCH","/api/v4/customers/statuses/{id}"]',
  statusDelete: '["amocrm","crm","DELETE","/api/v4/customers/statuses/{id}"]',
  filesList: '["amocrm","files","GET","/v1.0/files"]',
});

const MUTATION_EFFECTS = new Set(['create-or-action', 'update', 'delete-or-unlink']);
const EXPECTED_EXTERNAL_EFFECTS = new Set([
  'none',
  'internal-crm-change',
  'association-change',
  'account-configuration-change',
  'financial-record-change',
  'file-data-change',
  'creates-public-link',
  'may-contact-recipient',
  'external-message-or-channel-change',
]);
const EXPECTED_CONFIRMATIONS = new Set(['never', 'conditional', 'required', 'always']);
const EXPECTED_AVAILABILITIES = new Set(['documented', 'feature-gated', 'unknown']);
const METHODS = new Set(['GET', 'POST', 'PATCH', 'DELETE']);
const SENSITIVE_KEY = /(?:authorization|bearer|token|secret|password|api[-_]?key|credential)/iu;

export class LiveHarnessError extends Error {
  constructor(message, code = 'LIVE_HARNESS_ERROR') {
    super(message);
    this.name = 'LiveHarnessError';
    this.code = code;
  }
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function operationParts(operationId) {
  if (typeof operationId !== 'string') return undefined;
  try {
    const value = JSON.parse(operationId);
    if (
      !Array.isArray(value) ||
      value.length !== 4 ||
      value.some((item) => typeof item !== 'string') ||
      !METHODS.has(value[2])
    ) {
      return undefined;
    }
    return { product: value[0], service: value[1], method: value[2], path: value[3] };
  } catch {
    return undefined;
  }
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

export function deepFreeze(value, seen = new WeakSet()) {
  if (value === null || typeof value !== 'object' || seen.has(value)) return value;
  seen.add(value);
  for (const child of Array.isArray(value) ? value : Object.values(value)) deepFreeze(child, seen);
  return Object.freeze(value);
}

function replaceTemplates(value, fixturePrefix) {
  if (typeof value === 'string') return value.replaceAll('${fixturePrefix}', fixturePrefix);
  if (Array.isArray(value)) return value.map((item) => replaceTemplates(item, fixturePrefix));
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, replaceTemplates(item, fixturePrefix)]),
    );
  }
  return value;
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function manifestError(message) {
  throw new LiveHarnessError(message, 'LIVE_MANIFEST_INVALID');
}

function exactKeys(value, allowed, label) {
  if (!isRecord(value) || Object.keys(value).some((key) => !allowed.includes(key))) {
    manifestError(`${label} contains unsupported fields`);
  }
}

function familyOperationIds(family) {
  if (family.kind === 'files-read') return [family.listOperationId];
  return [
    family.capabilityOperationId,
    family.createOperationId,
    family.readOperationId,
    family.updateOperationId,
    family.deleteOperationId,
  ];
}

export function parseManifest(input) {
  if (!isRecord(input) || input.manifestVersion !== 3)
    manifestError('Live manifest version is unsupported');
  if (
    !isRecord(input.account) ||
    typeof input.account.accountId !== 'string' ||
    !/^[1-9][0-9]*$/u.test(input.account.accountId) ||
    typeof input.account.subdomain !== 'string' ||
    !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u.test(input.account.subdomain) ||
    typeof input.account.name !== 'string' ||
    input.account.name.trim().length === 0
  ) {
    manifestError('Live manifest requires an explicit valid account binding');
  }
  if (input.fixturePrefix !== 'amocli-live-verification-fixture-')
    manifestError('Live fixture prefix is not deterministic');
  if (
    !isRecord(input.limits) ||
    input.limits.maxObjectsPerKind !== 1 ||
    input.limits.maxTotalCreatedObjects !== 1
  ) {
    manifestError('Live object limits are invalid');
  }
  if (
    !isRecord(input.execution) ||
    input.execution.serializedAccountRunLease !== true ||
    input.execution.dryRunBeforeEveryMutation !== true ||
    input.execution.retryWrites !== false
  ) {
    manifestError('Live execution controls are invalid');
  }
  if (!Array.isArray(input.preflightReads) || input.preflightReads.length !== 1) {
    manifestError('Live preflight is invalid');
  }
  const preflight = input.preflightReads[0];
  if (
    !isRecord(preflight) ||
    preflight.operationId !== OPERATION_IDS.account ||
    !isRecord(preflight.arguments) ||
    preflight.arguments.with !== 'drive_url'
  ) {
    manifestError('Live account preflight is invalid');
  }
  if (!Array.isArray(input.families) || input.families.length !== 3) {
    manifestError('Live must declare exactly three families');
  }
  const kinds = input.families.map((family) => family?.kind);
  if (
    new Set(kinds).size !== 3 ||
    !kinds.includes('customer-segment') ||
    !kinds.includes('customer-status') ||
    !kinds.includes('files-read')
  ) {
    manifestError('Live family set is invalid');
  }
  const segmentFamily = input.families.find((family) => family.kind === 'customer-segment');
  const statusFamily = input.families.find((family) => family.kind === 'customer-status');
  const filesFamily = input.families.find((family) => family.kind === 'files-read');
  if (
    !isRecord(segmentFamily?.createBody) ||
    segmentFamily.createBody.name !== '${fixturePrefix}segment' ||
    !isRecord(statusFamily?.createBody) ||
    statusFamily.createBody.name !== '${fixturePrefix}status' ||
    typeof statusFamily.createBody.sort !== 'number' ||
    !isRecord(filesFamily) ||
    filesFamily.listOperationId !== OPERATION_IDS.filesList
  ) {
    manifestError('Live fixture payload contracts are invalid');
  }
  for (const family of input.families) {
    if (!isRecord(family) || family.maxObjects !== 1) manifestError('Live family cap is invalid');
    for (const id of familyOperationIds(family)) {
      if (typeof id !== 'string') manifestError('Live family operation ID is invalid');
    }
  }
  const operations = input.operations;
  if (!Array.isArray(operations)) manifestError('Live operations shape is invalid');
  const ids = operations.map((entry) => entry?.operationId);
  if (ids.some((id) => typeof id !== 'string') || new Set(ids).size !== ids.length) {
    manifestError('Live operations contain duplicate or invalid operation IDs');
  }
  const expected = new Set([OPERATION_IDS.account]);
  for (const family of input.families)
    for (const id of familyOperationIds(family)) expected.add(id);
  if (expected.size !== ids.length || [...expected].some((id) => !ids.includes(id))) {
    manifestError('Live operations do not exactly cover the declared DAG');
  }
  for (const entry of operations) {
    exactKeys(entry, ['operationId', 'expectedClassification'], 'Live operation');
    const parts = operationParts(entry.operationId);
    const classification = entry.expectedClassification;
    exactKeys(
      classification,
      ['effect', 'externalEffect', 'confirmation', 'availability'],
      'Live expectedClassification',
    );
    if (
      parts === undefined ||
      parts.product !== 'amocrm' ||
      !isRecord(classification) ||
      (classification.effect !== 'read' && !MUTATION_EFFECTS.has(classification.effect)) ||
      !EXPECTED_EXTERNAL_EFFECTS.has(classification.externalEffect) ||
      !EXPECTED_CONFIRMATIONS.has(classification.confirmation) ||
      !EXPECTED_AVAILABILITIES.has(classification.availability)
    ) {
      manifestError('Live operations contain an invalid expectedClassification');
    }
    if (parts.service === 'files' && classification.effect !== 'read') {
      manifestError('Live Files mutations are forbidden');
    }
    if (/roles|sources|catalog|leads|contacts|companies/u.test(entry.operationId)) {
      manifestError('Live operations contain an excluded operation');
    }
  }
  if (
    !isRecord(input.excluded) ||
    !Array.isArray(input.excluded.operations) ||
    typeof input.excluded.reason !== 'string'
  ) {
    manifestError('Live exclusions are invalid');
  }
  return input;
}

export function validateManifestAgainstRegistry(manifestInput, registry) {
  const manifest = parseManifest(manifestInput);
  if (!isRecord(registry) || !isRecord(registry.operations))
    manifestError('Live registry is invalid');
  for (const entry of manifest.operations) {
    const operation = registry.operations[entry.operationId];
    const parts = operationParts(entry.operationId);
    if (!isRecord(operation) || operation.dispatchable !== true || parts === undefined) {
      manifestError(`Live operation is not dispatchable: ${entry.operationId}`);
    }
    const metadata = operation.metadata;
    const expectedClassification = entry.expectedClassification;
    if (
      !isRecord(metadata) ||
      metadata.scope !== 'included' ||
      metadata.method !== parts.method ||
      metadata.path !== parts.path ||
      metadata.risk?.effect !== expectedClassification.effect ||
      metadata.risk?.externalEffect !== expectedClassification.externalEffect ||
      metadata.risk?.confirmation !== expectedClassification.confirmation ||
      metadata.availability !== expectedClassification.availability
    ) {
      manifestError(`Live registry classification drift: ${entry.operationId}`);
    }
    if (
      parts.service === 'files' &&
      (metadata.auth?.serviceOrigin !== 'drive-subdomain' ||
        metadata.auth?.credentialAudience !== 'files-service')
    ) {
      manifestError(`Live Files routing contract drift: ${entry.operationId}`);
    }
  }
  return manifest;
}

function assertResult(result, operationId) {
  if (
    !isRecord(result) ||
    result.version !== 1 ||
    result.operationId !== operationId ||
    !['success', 'error', 'partial'].includes(result.outcome)
  ) {
    throw new LiveHarnessError(
      `Live executor returned an invalid result for ${operationId}`,
      'LIVE_RESULT_INVALID',
    );
  }
  return result;
}

function resultValue(result) {
  if (result.outcome !== 'success') {
    throw new LiveHarnessError(
      `Live operation did not succeed: ${result.operationId}`,
      'LIVE_OPERATION_FAILED',
    );
  }
  return result.value;
}

function errorCode(result) {
  return result.outcome === 'error' &&
    isRecord(result.error) &&
    typeof result.error.code === 'string'
    ? result.error.code
    : undefined;
}

function isFeatureUnavailable(result) {
  return errorCode(result) === 'FEATURE_UNAVAILABLE';
}

function isUnknownOutcome(result) {
  return errorCode(result) === 'UNKNOWN_OUTCOME';
}

function redactString(value, secrets) {
  let output = value;
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length > 0)
      output = output.replaceAll(secret, '[REDACTED]');
  }
  return output
    .replace(/\bBearer\s+[^\s]+/giu, 'Bearer [REDACTED]')
    .replace(
      /\b(?:token|secret|password|api[-_]?key)\s*[:=]\s*[^\s,}]+/giu,
      (match) => `${match.split(/[:=]/u)[0]}=[REDACTED]`,
    );
}

function redactValue(value, secrets, depth = 0) {
  if (typeof value === 'string') return redactString(value, secrets);
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (depth > 6) return '[TRUNCATED]';
  if (Array.isArray(value))
    return value.slice(0, 32).map((item) => redactValue(item, secrets, depth + 1));
  if (!isRecord(value)) return '[REDACTED]';
  const result = {};
  for (const [key, child] of Object.entries(value).slice(0, 32)) {
    result[redactString(key, secrets)] = SENSITIVE_KEY.test(key)
      ? '[REDACTED]'
      : redactValue(child, secrets, depth + 1);
  }
  return result;
}

function receiptStep(result, phase, operationId, family, secrets) {
  return {
    phase,
    ...(family === undefined ? {} : { family }),
    operationId,
    outcome: result.outcome,
    result: redactValue(result, secrets),
  };
}

function exactId(value, expected, label) {
  const candidate = typeof value === 'number' ? String(value) : value;
  if (candidate !== expected)
    throw new LiveHarnessError(`${label} ID did not match the expected identity`);
}

function exactString(value, expected, label) {
  if (value !== expected)
    throw new LiveHarnessError(`${label} did not match the expected identity`);
}

function exactName(value, expected, label) {
  if (!isRecord(value) || value.name !== expected) {
    throw new LiveHarnessError(`${label} did not prove fixture ownership by exact name`);
  }
}

function createdCustomerId(value, collection) {
  if (collection === 'segments') {
    if (!isRecord(value) || (typeof value.id !== 'number' && typeof value.id !== 'string')) {
      throw new LiveHarnessError('segment create response was not a bare object with an ID');
    }
    return String(value.id);
  }
  if (
    !isRecord(value) ||
    !isRecord(value._embedded) ||
    !Array.isArray(value._embedded.statuses) ||
    value._embedded.statuses.length !== 1
  ) {
    throw new LiveHarnessError('status create response was not the exact HAL collection shape');
  }
  const item = value._embedded.statuses[0];
  if (!isRecord(item) || (typeof item.id !== 'number' && typeof item.id !== 'string')) {
    throw new LiveHarnessError('status create response did not contain one ID');
  }
  return String(item.id);
}

function addGate(state, family, reason) {
  if (!state.skippedFamilies.includes(family)) state.skippedFamilies.push(family);
  state.gates.push({ family, reason });
}

function familyByKind(manifest, kind) {
  const family = manifest.families.find((candidate) => candidate.kind === kind);
  if (family === undefined) throw new LiveHarnessError(`Live family is missing: ${kind}`);
  return family;
}

export async function runLive(options) {
  const manifest = parseManifest(options.manifest);
  if (!options.executor || typeof options.executor.execute !== 'function') {
    throw new LiveHarnessError('Live executor is required');
  }
  const secrets = options.recognizedSecrets ?? [];
  const operations = new Map(manifest.operations.map((entry) => [entry.operationId, entry]));
  const preflight = [];
  const steps = [];
  const residuals = [];
  const skippedFamilies = [];
  const testedFamilies = [];
  const gates = [];
  const created = [];
  const state = { failed: false, failure: undefined, skippedFamilies, gates };

  const call = async (operationId, rawArguments, phase, family, mutation) => {
    const entry = operations.get(operationId);
    if (entry === undefined)
      throw new LiveHarnessError(
        `operation is outside the Live operations: ${operationId}`,
        'LIVE_OPERATION_DENIED',
      );
    if (mutation === undefined) {
      if (entry.expectedClassification.effect !== 'read')
        throw new LiveHarnessError(`read call is not classified as read: ${operationId}`);
      const argumentsValue = deepFreeze(cloneJson(rawArguments));
      const result = assertResult(
        await options.executor.execute({ operationId, arguments: argumentsValue }),
        operationId,
      );
      const receipt = receiptStep(result, phase, operationId, family, secrets);
      if (phase === 'preflight') preflight.push(receipt);
      else steps.push(receipt);
      return result;
    }
    if (mutation !== true || entry.expectedClassification.effect === 'read') {
      throw new LiveHarnessError(
        `operation is not classified as a mutation: ${operationId}`,
        'LIVE_OPERATION_DENIED',
      );
    }
    const argumentsValue = deepFreeze(cloneJson(rawArguments));
    const dryRun = assertResult(
      await options.executor.execute(
        deepFreeze({
          operationId,
          arguments: argumentsValue,
          dryRun: true,
          confirmationProvided: true,
        }),
      ),
      operationId,
    );
    steps.push(receiptStep(dryRun, 'dry-run', operationId, family, secrets));
    if (dryRun.outcome !== 'success')
      throw new LiveHarnessError(`dry-run failed before ${operationId}`, 'LIVE_DRY_RUN_FAILED');
    const result = assertResult(
      await options.executor.execute(
        deepFreeze({ operationId, arguments: argumentsValue, confirmationProvided: true }),
      ),
      operationId,
    );
    steps.push(
      receiptStep(
        result,
        phase === 'cleanup' ? 'cleanup' : 'execute',
        operationId,
        family,
        secrets,
      ),
    );
    return result;
  };

  const markUnknownCreate = (family, operationId) => {
    residuals.push({ kind: family, unresolved: true, possiblyCreated: true, operationId });
    throw new LiveHarnessError(
      `create outcome is unresolved for ${family}; family stopped`,
      'LIVE_CREATE_UNKNOWN_OUTCOME',
    );
  };

  const runCustomer = async (family, collection, label) => {
    const capability = await call(family.capabilityOperationId, {}, 'preflight', family.kind);
    if (isFeatureUnavailable(capability)) {
      addGate(state, family.kind, `${label} unavailable`);
      return;
    }
    if (capability.outcome !== 'success')
      throw new LiveHarnessError(`${label} preflight failed`, 'LIVE_PREFLIGHT_FAILED');
    const createBody = replaceTemplates(family.createBody, manifest.fixturePrefix);
    const createResult = await call(
      family.createOperationId,
      { body: collection === 'segments' ? createBody : [createBody] },
      'execute',
      family.kind,
      true,
    );
    if (isFeatureUnavailable(createResult)) {
      addGate(state, family.kind, `${label} mutation unavailable`);
      return;
    }
    if (isUnknownOutcome(createResult)) markUnknownCreate(family.kind, family.createOperationId);
    const id = createdCustomerId(resultValue(createResult), collection);
    created.push({ kind: family.kind, id, family, cleanupAllowed: true });
    const name = createBody.name;
    const readResult = await call(
      family.readOperationId,
      { id: Number(id) },
      'execute',
      family.kind,
    );
    const readValue = resultValue(readResult);
    exactId(readValue?.id, id, `${family.kind} create readback`);
    exactName(readValue, name, `${family.kind} create readback`);
    const updateBody = replaceTemplates(family.updateBody, manifest.fixturePrefix);
    const updateResult = await call(
      family.updateOperationId,
      { id: Number(id), body: updateBody },
      'execute',
      family.kind,
      true,
    );
    if (updateResult.outcome !== 'success')
      throw new LiveHarnessError(`${family.kind} update failed`, 'LIVE_OPERATION_FAILED');
    const updatedReadResult = await call(
      family.readOperationId,
      { id: Number(id) },
      'execute',
      family.kind,
    );
    const updatedValue = resultValue(updatedReadResult);
    exactId(updatedValue?.id, id, `${family.kind} update readback`);
    exactName(updatedValue, updateBody.name, `${family.kind} update readback`);
  };

  const runFilesRead = async (family, accountValue) => {
    if (typeof accountValue?.drive_url !== 'string' || accountValue.drive_url.length === 0) {
      addGate(
        state,
        family.kind,
        'account preflight did not return drive_url; Files list was not tested',
      );
      return;
    }
    const result = await call(family.listOperationId, {}, 'preflight', family.kind);
    if (result.outcome === 'success') {
      testedFamilies.push(family.kind);
      return;
    }
    addGate(
      state,
      family.kind,
      isFeatureUnavailable(result)
        ? 'Files list gated by feature/scope response 402'
        : errorCode(result) === 'AUTHENTICATION_ERROR'
          ? 'Files list gated by permission response 403'
          : 'Files list was not tested because its safe read failed',
    );
  };

  try {
    const accountRead = await call(
      OPERATION_IDS.account,
      manifest.preflightReads[0].arguments,
      'preflight',
    );
    const accountValue = resultValue(accountRead);
    exactId(accountValue?.id, manifest.account.accountId, 'account identity');
    exactString(accountValue?.name, manifest.account.name, 'account name');
    exactString(accountValue?.subdomain, manifest.account.subdomain, 'account subdomain');
    const mode = accountValue?.customers_mode;
    if (mode === 'segments')
      await runCustomer(
        familyByKind(manifest, 'customer-segment'),
        'segments',
        'customer segments',
      );
    else if (mode === 'periodicity')
      await runCustomer(familyByKind(manifest, 'customer-status'), 'statuses', 'customer statuses');
    else
      addGate(
        state,
        'customer',
        mode === 'disabled' || mode === 'unavailable'
          ? `customer mode is ${mode}; no customer mutation attempted`
          : 'customer mode is unsupported; no customer mutation attempted',
      );
    await runFilesRead(familyByKind(manifest, 'files-read'), accountValue);
  } catch (error) {
    state.failed = true;
    state.failure =
      error instanceof LiveHarnessError
        ? { code: error.code, message: error.message }
        : {
            code: 'LIVE_EXECUTION_FAILED',
            message: redactString(
              error instanceof Error ? error.message : 'Live execution failed',
              secrets,
            ),
          };
  } finally {
    for (const item of created.slice().reverse()) {
      const residual = { kind: item.kind, id: item.id };
      if (!item.cleanupAllowed) {
        residuals.push({ ...residual, cleanup: 'not-attempted' });
        state.failed = true;
        state.failure ??= {
          code: 'LIVE_CLEANUP_UNAVAILABLE',
          message: 'created fixture could not be safely cleaned up',
        };
        continue;
      }
      try {
        const result = await call(
          item.family.deleteOperationId,
          { id: Number(item.id) },
          'cleanup',
          item.kind,
          true,
        );
        if (result.outcome !== 'success') {
          residuals.push({ ...residual, cleanup: 'failed' });
          state.failed = true;
          state.failure ??= {
            code: 'LIVE_CLEANUP_FAILED',
            message: 'created fixture could not be cleaned up',
          };
        }
      } catch (error) {
        residuals.push({ ...residual, cleanup: 'failed' });
        state.failed = true;
        state.failure ??= {
          code: 'LIVE_CLEANUP_FAILED',
          message: redactString(
            error instanceof Error ? error.message : 'fixture cleanup failed',
            secrets,
          ),
        };
      }
    }
  }

  return {
    manifestRunId: manifest.runId,
    accountId: manifest.account.accountId,
    subdomain: manifest.account.subdomain,
    status:
      state.failed || residuals.length > 0
        ? 'failed'
        : skippedFamilies.length > 0
          ? 'completed-with-skips'
          : 'completed',
    ...(state.failure === undefined ? {} : { failure: redactValue(state.failure, secrets) }),
    preflight,
    steps,
    residuals,
    skippedFamilies,
    testedFamilies,
    gates,
  };
}

function failureReceipt(manifest, error, secrets) {
  return {
    manifestRunId: manifest.runId,
    accountId: manifest.account.accountId,
    subdomain: manifest.account.subdomain,
    status: 'failed',
    preflight: [],
    steps: [],
    residuals: [],
    skippedFamilies: [],
    testedFamilies: [],
    gates: [],
    failure: redactValue(
      {
        code: error?.code ?? 'LIVE_EXECUTION_FAILED',
        message: error instanceof Error ? error.message : 'Live execution failed',
      },
      secrets,
    ),
  };
}

function appendCleanupFailure(receipt, error, secrets) {
  const cleanupFailure = redactValue(
    {
      code: 'LIVE_TEMP_CLEANUP_FAILED',
      message: error instanceof Error ? error.message : 'Live temporary directory cleanup failed',
    },
    secrets,
  );
  return {
    ...receipt,
    status: 'failed',
    cleanupFailure,
    residuals: [
      ...receipt.residuals,
      { kind: 'live-verification-run-directory', cleanup: 'failed', error: cleanupFailure },
    ],
  };
}

export async function finalizeLiveReceipt(options) {
  let finalReceipt = options.receipt;
  const secrets = options.recognizedSecrets ?? [];
  if (options.runDirectory !== undefined) {
    try {
      await (options.removeDirectory ?? rm)(options.runDirectory, { recursive: true, force: true });
    } catch (error) {
      finalReceipt = appendCleanupFailure(finalReceipt, error, secrets);
    }
  }
  try {
    await writeReservedReceipt(
      options.reservation,
      `${JSON.stringify({
        manifestSha256: options.manifestHash,
        acknowledgedManifestSha256: options.acknowledgedManifestHash,
        ...redactValue(finalReceipt, secrets),
      })}\n`,
    );
  } catch (error) {
    finalReceipt = {
      ...finalReceipt,
      status: 'failed',
      receiptWriteFailure: redactValue(
        {
          code: 'LIVE_RECEIPT_WRITE_FAILED',
          message: error instanceof Error ? error.message : 'Live receipt write failed',
        },
        secrets,
      ),
    };
  }
  try {
    await closeReservedReceipt(options.reservation);
  } catch (error) {
    finalReceipt = {
      ...finalReceipt,
      status: 'failed',
      receiptCloseFailure: redactValue(
        {
          code: 'LIVE_RECEIPT_CLOSE_FAILED',
          message: error instanceof Error ? error.message : 'Live receipt close failed',
        },
        secrets,
      ),
    };
  }
  return finalReceipt;
}

export async function runLiveWithRuntime(options) {
  const acquire = options.acquireAccountRunLease;
  const adapterFactory = options.createAccountLockAdapter;
  if (typeof acquire !== 'function' || typeof adapterFactory !== 'function')
    throw new LiveHarnessError(
      'Live account run lease adapters are required',
      'LIVE_LEASE_CONFIGURATION',
    );
  const lease = await acquire(options.accountId, { directory: options.stateDirectory });
  let receipt;
  let operationError;
  try {
    const runtime = await options.createRuntime({
      environment: options.environment,
      registry: options.registry,
      stateDirectory: options.stateDirectory,
      lockDirectory: options.stateDirectory,
      accountLock: adapterFactory(lease),
      ...(options.operationOptions === undefined
        ? {}
        : { operationOptions: options.operationOptions }),
    });
    receipt = await runLive({
      manifest: options.manifest,
      executor: runtime.executor,
      recognizedSecrets: options.recognizedSecrets,
    });
  } catch (error) {
    operationError = error;
  }
  let leaseCloseError;
  try {
    await lease.close();
  } catch (error) {
    leaseCloseError = error;
  }
  if (receipt === undefined) {
    if (operationError !== undefined) throw operationError;
    if (leaseCloseError !== undefined) throw leaseCloseError;
    throw new LiveHarnessError('Live runtime completed without a receipt', 'LIVE_RECEIPT_MISSING');
  }
  if (leaseCloseError === undefined) return receipt;
  const secrets = options.recognizedSecrets ?? [];
  return {
    ...receipt,
    status: 'failed',
    leaseCloseFailure: redactValue(
      {
        code: 'LIVE_LEASE_CLOSE_FAILED',
        message:
          leaseCloseError instanceof Error
            ? leaseCloseError.message
            : 'Live account run lease close failed',
      },
      secrets,
    ),
  };
}

function usage() {
  return [
    'Offline by default:',
    '  node scripts/live/verification.mjs --manifest <path>',
    '',
    'Live execution requires both exact acknowledgements:',
    '  node scripts/live/verification.mjs --execute --manifest <path> --manifest-sha256 <sha256> [--receipt <path>]',
  ].join('\n');
}

export function parseArgs(args) {
  let execute = false;
  let acknowledgedHash;
  let manifestPath;
  let receiptPath = defaultReceiptPath;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--execute') {
      if (execute) throw new LiveHarnessError('duplicate --execute', 'LIVE_ARGUMENTS_INVALID');
      execute = true;
      continue;
    }
    if (arg === '--manifest-sha256') {
      if (acknowledgedHash !== undefined)
        throw new LiveHarnessError('duplicate --manifest-sha256', 'LIVE_ARGUMENTS_INVALID');
      acknowledgedHash = args[++index];
      if (acknowledgedHash === undefined)
        throw new LiveHarnessError('--manifest-sha256 requires a value', 'LIVE_ARGUMENTS_INVALID');
      continue;
    }
    if (arg === '--manifest') {
      if (manifestPath !== undefined)
        throw new LiveHarnessError('duplicate --manifest', 'LIVE_ARGUMENTS_INVALID');
      manifestPath = args[++index];
      if (manifestPath === undefined || manifestPath.startsWith('-'))
        throw new LiveHarnessError('--manifest requires a path', 'LIVE_ARGUMENTS_INVALID');
      continue;
    }
    if (arg === '--receipt') {
      receiptPath = args[++index];
      if (receiptPath === undefined || receiptPath.startsWith('-'))
        throw new LiveHarnessError('--receipt requires a path', 'LIVE_ARGUMENTS_INVALID');
      continue;
    }
    if (arg === '--help' || arg === '-h') return { help: true };
    throw new LiveHarnessError(`unknown option: ${arg}`, 'LIVE_ARGUMENTS_INVALID');
  }
  if (!execute) {
    if (acknowledgedHash !== undefined || receiptPath !== defaultReceiptPath)
      throw new LiveHarnessError(
        'live options require the exact --execute flag',
        'LIVE_ARGUMENTS_INVALID',
      );
    return { execute: false, receiptPath, manifestPath };
  }
  if (manifestPath === undefined || !/^[0-9a-f]{64}$/u.test(acknowledgedHash ?? ''))
    throw new LiveHarnessError(
      '--execute requires a lowercase manifest SHA-256 acknowledgement',
      'LIVE_ARGUMENTS_INVALID',
    );
  return { execute: true, acknowledgedHash, receiptPath, manifestPath };
}

async function assertOwnerOnlyFile(filePath, label) {
  const stats = await lstat(filePath);
  const uid = typeof process.getuid === 'function' ? process.getuid() : undefined;
  if (
    stats.isSymbolicLink() ||
    !stats.isFile() ||
    (uid !== undefined && stats.uid !== uid) ||
    (stats.mode & 0o077) !== 0 ||
    (stats.mode & 0o400) === 0
  ) {
    throw new LiveHarnessError(
      `${label} must be an owner-only regular file`,
      'LIVE_CREDENTIAL_CONFIGURATION',
    );
  }
}

async function readOwnerOnlyToken() {
  await assertOwnerOnlyFile(envPath, '.env.local');
  let handle;
  try {
    handle = await open(envPath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    const text = await handle.readFile({ encoding: 'utf8' });
    const line = text
      .split(/\r?\n/u)
      .map((value) => value.trim())
      .find((value) => value.startsWith('AMOCRM_TOKEN='));
    if (line === undefined)
      throw new LiveHarnessError(
        'owner-only .env.local does not contain AMOCRM_TOKEN',
        'LIVE_CREDENTIAL_CONFIGURATION',
      );
    const raw = line.slice('AMOCRM_TOKEN='.length).trim();
    const token =
      raw.startsWith('"') && raw.endsWith('"')
        ? raw.slice(1, -1)
        : raw.startsWith("'") && raw.endsWith("'")
          ? raw.slice(1, -1)
          : raw;
    if (token.length === 0 || /\s/u.test(token))
      throw new LiveHarnessError('AMOCRM_TOKEN is invalid', 'LIVE_CREDENTIAL_CONFIGURATION');
    return token;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

function currentUid() {
  return typeof process.getuid === 'function' ? process.getuid() : undefined;
}

function pathWithinRoot(path, root) {
  const candidate = resolve(path);
  const trustedRoot = resolve(root);
  const distance = relative(trustedRoot, candidate);
  return (
    distance === '' ||
    (distance !== '..' && !distance.startsWith(`..${sep}`) && !isAbsolute(distance))
  );
}

function assertOwnedDirectoryStats(stats, path) {
  if (
    stats.isSymbolicLink() ||
    !stats.isDirectory() ||
    (currentUid() !== undefined && stats.uid !== currentUid()) ||
    (stats.mode & 0o022) !== 0 ||
    (stats.mode & 0o700) !== 0o700
  ) {
    throw new LiveHarnessError(`${path} is not a canonical owned directory`, 'LIVE_PATH_UNTRUSTED');
  }
}

async function validateExistingOwnedDirectory(path) {
  const absolute = resolve(path);
  const stats = await lstat(absolute);
  assertOwnedDirectoryStats(stats, absolute);
  if ((await realpath(absolute)) !== absolute) {
    throw new LiveHarnessError(`${absolute} is not canonical`, 'LIVE_PATH_UNTRUSTED');
  }
  return absolute;
}

export async function validateOwnedDirectory(path, options = {}) {
  const absolute = resolve(path);
  const trustedRoot = resolve(options.trustedRoot ?? repositoryRoot);
  if (!pathWithinRoot(absolute, trustedRoot)) {
    throw new LiveHarnessError(`${absolute} is outside its trusted root`, 'LIVE_PATH_UNTRUSTED');
  }
  const segments = relative(trustedRoot, absolute).split(sep).filter(Boolean);
  let current = await validateExistingOwnedDirectory(trustedRoot);
  for (const segment of segments) {
    current = join(current, segment);
    try {
      await validateExistingOwnedDirectory(current);
    } catch (error) {
      if (error?.code !== 'ENOENT' && !(error instanceof Error && /ENOENT/u.test(error.message)))
        throw error;
      if (!options.createMissing) throw error;
      try {
        await mkdir(current, { mode: 0o700 });
      } catch (mkdirError) {
        if (mkdirError?.code !== 'EEXIST') throw mkdirError;
      }
      await validateExistingOwnedDirectory(current);
    }
  }
  return absolute;
}

async function ownerOnlyDirectory(path, options = {}) {
  return validateOwnedDirectory(path, { ...options, createMissing: options.createMissing ?? true });
}

function assertOwnedRegularFileStats(stats, path) {
  if (
    stats.isSymbolicLink() ||
    !stats.isFile() ||
    (currentUid() !== undefined && stats.uid !== currentUid()) ||
    (stats.mode & 0o077) !== 0 ||
    (stats.mode & 0o400) === 0
  ) {
    throw new LiveHarnessError(`${path} is not an owner-only regular file`, 'LIVE_PATH_UNTRUSTED');
  }
}

export async function reserveReceipt(filePath, options = {}) {
  const absolute = resolve(filePath);
  const parent = dirname(absolute);
  await validateOwnedDirectory(parent, {
    trustedRoot: options.trustedRoot ?? repositoryRoot,
    createMissing: true,
  });
  try {
    const existing = await lstat(absolute);
    if (existing.isSymbolicLink())
      throw new LiveHarnessError(`${absolute} is a final symlink`, 'LIVE_PATH_UNTRUSTED');
    throw new LiveHarnessError(
      `${absolute} already exists; refusing overwrite`,
      'LIVE_RECEIPT_EXISTS',
    );
  } catch (error) {
    if (error?.code !== 'ENOENT' && !(error instanceof Error && /ENOENT/u.test(error.message)))
      throw error;
  }
  let handle;
  try {
    handle = await open(
      absolute,
      constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | (constants.O_NOFOLLOW ?? 0),
      0o600,
    );
    const stats = await handle.stat();
    assertOwnedRegularFileStats(stats, absolute);
    return { path: absolute, handle };
  } catch (error) {
    await handle?.close().catch(() => undefined);
    if (error?.code === 'EEXIST')
      throw new LiveHarnessError(
        `${absolute} already exists; refusing overwrite`,
        'LIVE_RECEIPT_EXISTS',
      );
    throw error;
  }
}

export async function writeReservedReceipt(reservation, content) {
  await reservation.handle.writeFile(content, 'utf8');
  await reservation.handle.sync();
}

export async function closeReservedReceipt(reservation) {
  await reservation.handle.close();
}

async function main(args = process.argv.slice(2), dependencies = {}) {
  const parsedArgs = parseArgs(args);
  if (parsedArgs.help) {
    process.stdout.write(`${usage()}\n`);
    return;
  }
  if (parsedArgs.manifestPath === undefined) {
    process.stdout.write(`${usage()}\n`);
    return;
  }
  const manifestBytes = await readFile(parsedArgs.manifestPath);
  const manifestHash = sha256(manifestBytes);
  const manifest = parseManifest(JSON.parse(manifestBytes.toString('utf8')));
  if (!parsedArgs.execute) {
    process.stdout.write(
      `${JSON.stringify({ mode: 'offline-review', manifestSha256: manifestHash, fixturePrefix: manifest.fixturePrefix, maxObjectsPerKind: manifest.limits.maxObjectsPerKind, maxTotalCreatedObjects: manifest.limits.maxTotalCreatedObjects, operationsCount: manifest.operations.length, families: manifest.families.map((family) => family.kind) })}\n`,
    );
    return;
  }
  if (parsedArgs.acknowledgedHash !== manifestHash)
    throw new LiveHarnessError(
      'manifest SHA-256 acknowledgement does not match the deterministic manifest',
      'LIVE_MANIFEST_HASH_MISMATCH',
    );

  const receiptReservation = await reserveReceipt(parsedArgs.receiptPath, {
    trustedRoot: repositoryRoot,
  });
  let token;
  let runDirectory;
  let finalReceipt;
  try {
    const [
      { createRuntime },
      { generatedRegistry },
      { composeOperationRegistry },
      { acquireAccountRunLease, createAccountLockAdapter },
    ] = await Promise.all([
      import('../../dist/runtime/index.js'),
      import('../../dist/registry/generated/registry.js'),
      import('../../dist/operations/index.js'),
      import('../../dist/transport/index.js'),
    ]);
    const composedRegistry = composeOperationRegistry(generatedRegistry);
    validateManifestAgainstRegistry(manifest, composedRegistry);
    token = await readOwnerOnlyToken();
    const tempRoot = await ownerOnlyDirectory(join(repositoryRoot, '.tmp'));
    runDirectory = await ownerOnlyDirectory(
      await mkdtemp(join(tempRoot, 'live-verification-live-')),
    );
    const stateDirectory = await ownerOnlyDirectory(
      join(repositoryRoot, '.tmp', 'live-verification-state'),
    );
    const environment = {
      AMOCRM_ACCOUNT_ID: manifest.account.accountId,
      AMOCRM_SUBDOMAIN: manifest.account.subdomain,
      AMOCRM_TOKEN: token,
      AMOCRM_STATE_DIR: stateDirectory,
    };
    finalReceipt = await runLiveWithRuntime({
      manifest,
      accountId: manifest.account.accountId,
      stateDirectory,
      environment,
      registry: generatedRegistry,
      createRuntime,
      acquireAccountRunLease,
      createAccountLockAdapter,
      recognizedSecrets: [token],
    });
  } catch (error) {
    finalReceipt = failureReceipt(manifest, error, token === undefined ? [] : [token]);
  }

  finalReceipt = await finalizeLiveReceipt({
    receipt:
      finalReceipt ??
      failureReceipt(
        manifest,
        new LiveHarnessError('Live receipt was not produced', 'LIVE_RECEIPT_MISSING'),
        token === undefined ? [] : [token],
      ),
    runDirectory,
    removeDirectory: dependencies.removeDirectory,
    reservation: receiptReservation,
    manifestHash,
    acknowledgedManifestHash: parsedArgs.acknowledgedHash,
    recognizedSecrets: token === undefined ? [] : [token],
  });
  process.stdout.write(
    `${JSON.stringify({ mode: 'live-complete', status: finalReceipt.status, receipt: receiptReservation.path, residuals: finalReceipt.residuals, skippedFamilies: finalReceipt.skippedFamilies, testedFamilies: finalReceipt.testedFamilies })}\n`,
  );
  if (finalReceipt.status === 'failed') process.exitCode = 1;
}

const isMain =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    await main();
  } catch (error) {
    process.stderr.write(
      `${redactString(error instanceof Error ? error.message : 'Live failed', [])}\n`,
    );
    process.exitCode = 1;
  }
}

export { main, repositoryRoot };
