import { chmod, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { checkAccountConfiguration, createRuntime } from '../../../src/runtime/index.js';

const parent = join(process.cwd(), 'test-output', 'account-diagnostics');
const directories: string[] = [];
const account = { AMOCRM_ACCOUNT_ID: '12345', AMOCRM_SUBDOMAIN: 'example' };

beforeAll(async () => {
  await mkdir(parent, { recursive: true });
});
afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('account configuration diagnostics', () => {
  it('identifies missing and invalid account identity without disclosing values', async () => {
    for (const [environment, expected] of [
      [{}, 'AMOCRM_ACCOUNT_ID'],
      [{ ...account, AMOCRM_ACCOUNT_ID: 'private-invalid-id' }, 'AMOCRM_ACCOUNT_ID'],
      [{ AMOCRM_ACCOUNT_ID: '12345' }, 'AMOCRM_SUBDOMAIN'],
      [{ ...account, AMOCRM_SUBDOMAIN: 'private.invalid' }, 'AMOCRM_SUBDOMAIN'],
      [{ ...account, AMOCRM_BASE_URL: '' }, 'AMOCRM_BASE_URL'],
      [{ ...account, AMOCRM_BASE_URL: 'https://other.amocrm.ru' }, 'does not match'],
    ] as const) {
      const result = await checkAccountConfiguration(environment);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.message).toContain(expected);
        expect(result.message).not.toContain('private');
      }
    }
    await expect(createRuntime({ environment: {} })).rejects.toThrow('AMOCRM_ACCOUNT_ID');
  });

  it('detects missing, conflicting, empty and invalid credential sources', async () => {
    const cases = [
      [{ ...account }, 'required'],
      [{ ...account, AMOCRM_TOKEN: '', AMOCRM_TOKEN_FILE: '/private-secret-path' }, 'conflict'],
      [{ ...account, AMOCRM_TOKEN: '' }, 'non-empty'],
      [{ ...account, AMOCRM_TOKEN: 'private secret' }, 'non-empty'],
      [{ ...account, AMOCRM_TOKEN_FILE: '' }, 'absolute'],
      [{ ...account, AMOCRM_TOKEN_FILE: '/private-secret-path/missing' }, 'missing'],
    ] as const;
    for (const [environment, expected] of cases) {
      const result = await checkAccountConfiguration(environment);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.message).toContain(expected);
        expect(result.message).not.toContain('private');
      }
    }
    expect(await checkAccountConfiguration({ ...account, AMOCRM_TOKEN: 'valid-token' })).toEqual({
      ok: true,
    });
  });

  it('reads and validates the real secure file on each check', async () => {
    const directory = await mkdtemp(join(parent, 'case-'));
    directories.push(directory);
    const path = join(directory, 'private-token-file');
    const environment = { ...account, AMOCRM_TOKEN_FILE: path };
    await writeFile(path, 'sensitive-token\n', { mode: 0o600 });
    await chmod(path, 0o600);
    expect(await checkAccountConfiguration(environment)).toEqual({ ok: true });
    await chmod(path, 0o640);
    const insecure = await checkAccountConfiguration(environment);
    expect(insecure.ok).toBe(false);
    if (!insecure.ok) expect(insecure.message).toContain('0600');
    await chmod(path, 0o600);
    await writeFile(path, '');
    const empty = await checkAccountConfiguration(environment);
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.message).toContain('empty');
    await writeFile(path, 'one\ntwo');
    const invalid = await checkAccountConfiguration(environment);
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.message).toContain('invalid');
    expect(JSON.stringify(invalid)).not.toContain(path);
    expect(JSON.stringify(invalid)).not.toContain('sensitive-token');
  });

  it('rejects a request rate amoCRM would not allow without disclosing the value', async () => {
    const environment = { ...account, AMOCRM_TOKEN: 'valid-token' };
    for (const rate of ['', '0', '-1', '7', 'private']) {
      const rejected = { ...environment, AMOCRM_MAX_REQUESTS_PER_SECOND: rate };
      const message = 'AMOCRM_MAX_REQUESTS_PER_SECOND must be a number above 0 and below 7';
      expect(await checkAccountConfiguration(rejected)).toEqual({ ok: false, message });
      await expect(createRuntime({ environment: rejected })).rejects.toThrow(message);
    }
    expect(
      await checkAccountConfiguration({ ...environment, AMOCRM_MAX_REQUESTS_PER_SECOND: '3' }),
    ).toEqual({ ok: true });
  });

  it('rejects a change author that is not a user ID without disclosing the value', async () => {
    const environment = { ...account, AMOCRM_TOKEN: 'valid-token' };
    for (const userId of ['', '0', '-1', '1.5', '1e3', '9007199254740993', 'private']) {
      const rejected = { ...environment, AMOCRM_AUTHOR_USER_ID: userId };
      const message = 'AMOCRM_AUTHOR_USER_ID must be the numeric ID of an amoCRM user';
      expect(await checkAccountConfiguration(rejected)).toEqual({ ok: false, message });
      await expect(createRuntime({ environment: rejected })).rejects.toThrow(message);
    }
    expect(
      await checkAccountConfiguration({ ...environment, AMOCRM_AUTHOR_USER_ID: '501' }),
    ).toEqual({ ok: true });
  });
});
