import { describe, expect, it } from 'vitest';
import { canonicalOperationId } from '../../../src/index.js';
import { createRuntime, type RuntimeEnvironment } from '../../../src/runtime/index.js';
import type { AccountLockLike, FetchImplementation } from '../../../src/transport/index.js';

const DRIVE_ORIGIN = 'https://drive.example.amocrm.ru';
const listFilesId = canonicalOperationId({
  product: 'amocrm',
  service: 'files',
  method: 'GET',
  path: '/v1.0/files',
});

function jsonResponse(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

const amoCrm: FetchImplementation = (input) =>
  Promise.resolve(
    new URL(input).origin === DRIVE_ORIGIN
      ? jsonResponse({ _embedded: { files: [] } })
      : jsonResponse({ id: 12345, drive_url: DRIVE_ORIGIN }),
  );

async function dispatchIntervalsOfFilesList(settings: RuntimeEnvironment): Promise<number[]> {
  const intervals: number[] = [];
  const accountLock: AccountLockLike = {
    acquire: () =>
      Promise.resolve({
        path: 'recording-lock',
        reserveDispatch: (intervalMs) => {
          intervals.push(intervalMs);
          return Promise.resolve();
        },
        release: () => Promise.resolve(),
      }),
  };
  const runtime = await createRuntime({
    environment: {
      AMOCRM_ACCOUNT_ID: '12345',
      AMOCRM_SUBDOMAIN: 'example',
      AMOCRM_TOKEN: 'rate-limit-test-token',
      ...settings,
    },
    accountLock,
    fetch: amoCrm,
  });
  const result = await runtime.executor.execute({ operationId: listFilesId, arguments: {} });
  expect(result).toMatchObject({ outcome: 'success' });
  return intervals;
}

describe('configured request rate', () => {
  it('spaces both CRM and Files requests by AMOCRM_MAX_REQUESTS_PER_SECOND', async () => {
    expect(await dispatchIntervalsOfFilesList({ AMOCRM_MAX_REQUESTS_PER_SECOND: '2.5' })).toEqual([
      400, 400,
    ]);
  });

  it('keeps six requests per second when the variable is unset', async () => {
    expect(await dispatchIntervalsOfFilesList({})).toEqual([1000 / 6, 1000 / 6]);
  });
});
