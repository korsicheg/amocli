import { chmod, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  ACCOUNT_BASE_URL_ENV,
  ACCOUNT_ID_ENV,
  ACCOUNT_SUBDOMAIN_ENV,
  ACCOUNT_TOKEN_ENV,
  ACCOUNT_TOKEN_FILE_ENV,
  AccountConfigurationError,
  ExternalTokenFileCredentialProvider,
  ImmutableAccountBinding,
  createAccountSetupFromEnvironment,
  createSingleAccountConfig,
  credentialProviderFromEnvironment,
} from '../../../src/account/index.js';
import { AccountIdSchema, MAX_ACCOUNT_ID } from '../../../src/contracts/index.js';
import { SECURE_TOKEN_FILE_MAX_BYTES } from '../../../src/secrets/secure-token-file.js';

const tempParent = join(process.cwd(), 'test-output', 't05-account');
const tempDirectories: string[] = [];

beforeAll(async () => {
  await mkdir(tempParent, { recursive: true });
});

afterEach(async () => {
  await Promise.all(
    tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('single-account configuration and credentials', () => {
  it('accepts only canonical positive safe-integer account IDs', () => {
    const maximum = String(MAX_ACCOUNT_ID);
    expect(AccountIdSchema.safeParse('1').success).toBe(true);
    expect(AccountIdSchema.safeParse(maximum).success).toBe(true);
    expect(AccountIdSchema.safeParse(String(MAX_ACCOUNT_ID + 1)).success).toBe(false);
    expect(AccountIdSchema.safeParse('012345').success).toBe(false);
    expect(AccountIdSchema.safeParse('9'.repeat(maximum.length + 1)).success).toBe(false);
    expect(() => new ImmutableAccountBinding(String(MAX_ACCOUNT_ID + 1))).toThrow();
  });

  it('creates an immutable exact CRM origin and binding', () => {
    const config = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
    expect(config.identity).toEqual({ accountId: '12345', subdomain: 'example' });
    expect(config.origins).toEqual([
      {
        serviceOrigin: 'account-subdomain',
        credentialAudience: 'crm-service',
        baseUrl: 'https://example.amocrm.ru',
      },
    ]);
    expect(Object.isFrozen(config)).toBe(true);
    expect(Object.isFrozen(config.identity)).toBe(true);
    expect(Object.isFrozen(config.origins)).toBe(true);
    const binding = new ImmutableAccountBinding(config.identity.accountId);
    expect(binding.assert('12345')).toBe('12345');
    expect(() => binding.assert('54321')).toThrow(AccountConfigurationError);
    expect(() => createSingleAccountConfig({ accountId: '12345', subdomain: 'Example' })).toThrow();
    expect(() =>
      createSingleAccountConfig({ accountId: '12345', subdomain: 'example.evil' }),
    ).toThrow();
  });

  it('parses account and token environment without reading project dotenv files', async () => {
    const secret = 'environment-token-123456789';
    const setup = createAccountSetupFromEnvironment({
      [ACCOUNT_ID_ENV]: '12345',
      [ACCOUNT_BASE_URL_ENV]: 'https://example.amocrm.ru/',
      [ACCOUNT_TOKEN_ENV]: secret,
    });
    const material = await setup.credentialProvider.getCredential({ audience: 'crm-service' });
    expect(material?.secret).toBe(secret);
    expect(await setup.credentialProvider.getCredential({ audience: 'files-service' })).toBeNull();
    for (const unsafeBaseUrl of [
      'https://user:pass@example.amocrm.ru/',
      'https://example.amocrm.ru:443/',
      'https://example.amocrm.ru/path',
      'https://example.amocrm.ru?next=evil',
      'https://example.amocrm.ru.evil.test/',
    ]) {
      expect(() =>
        createAccountSetupFromEnvironment({
          [ACCOUNT_ID_ENV]: '12345',
          [ACCOUNT_SUBDOMAIN_ENV]: 'example',
          [ACCOUNT_BASE_URL_ENV]: unsafeBaseUrl,
        }),
      ).toThrow();
    }
    const unconfigured = credentialProviderFromEnvironment({
      [ACCOUNT_ID_ENV]: '12345',
      [ACCOUNT_SUBDOMAIN_ENV]: 'example',
    });
    expect(await unconfigured.getCredential({ audience: 'crm-service' })).toBeNull();
    expect(() =>
      credentialProviderFromEnvironment({
        [ACCOUNT_TOKEN_ENV]: secret,
        [ACCOUNT_TOKEN_FILE_ENV]: '/tmp/explicit-token',
      }),
    ).toThrow();
  });

  it('ignores the removed access-token alias', async () => {
    const alias = 'synthetic-removed-token';
    const unconfigured = credentialProviderFromEnvironment({ AMOCRM_ACCESS_TOKEN: alias });
    expect(await unconfigured.getCredential({ audience: 'crm-service' })).toBeNull();
    const configured = credentialProviderFromEnvironment({
      AMOCRM_ACCESS_TOKEN: alias,
      [ACCOUNT_TOKEN_ENV]: 'synthetic-current-token',
    });
    expect((await configured.getCredential({ audience: 'crm-service' }))?.secret).toBe(
      'synthetic-current-token',
    );
  });

  it('accepts only an explicitly configured owner-only token file', async () => {
    const directory = await mkdtemp(join(tempParent, 'case-'));
    tempDirectories.push(directory);
    const tokenPath = join(directory, 'token');
    const secret = 'file-token-123456789';
    await writeFile(tokenPath, `${secret}\n`, { mode: 0o600 });
    await chmod(tokenPath, 0o600);
    const provider = new ExternalTokenFileCredentialProvider(tokenPath);
    const material = await provider.getCredential({ audience: 'crm-service' });
    expect(material?.secret).toBe(secret);
    const stored = await readFile(tokenPath, 'utf8');
    expect(stored).toContain(secret);
    await chmod(tokenPath, 0o640);
    await expect(provider.getCredential({ audience: 'crm-service' })).rejects.toThrow();
  });

  it('rejects every non-0600 mode, including owner-only modes', async () => {
    const directory = await mkdtemp(join(tempParent, 'case-'));
    tempDirectories.push(directory);
    for (const mode of [0o400, 0o700, 0o640, 0o1600]) {
      const tokenPath = join(directory, `token-${mode.toString(8)}`);
      await writeFile(tokenPath, 'synthetic-token\n', { mode });
      await chmod(tokenPath, mode);
      const provider = new ExternalTokenFileCredentialProvider(tokenPath);
      await expect(provider.getCredential({ audience: 'crm-service' })).rejects.toThrow('0600');
    }
  });

  it('bounds token bytes and rejects invalid contents', async () => {
    const directory = await mkdtemp(join(tempParent, 'case-'));
    tempDirectories.push(directory);
    const path = join(directory, 'token');
    await writeFile(path, 'x'.repeat(SECURE_TOKEN_FILE_MAX_BYTES), { mode: 0o600 });
    await chmod(path, 0o600);
    const provider = new ExternalTokenFileCredentialProvider(path);
    expect((await provider.getCredential({ audience: 'crm-service' }))?.secret).toHaveLength(
      SECURE_TOKEN_FILE_MAX_BYTES,
    );
    await writeFile(path, 'x'.repeat(SECURE_TOKEN_FILE_MAX_BYTES + 1));
    await expect(provider.getCredential({ audience: 'crm-service' })).rejects.toThrow('too large');
    await writeFile(path, 'one\ntwo');
    await expect(provider.getCredential({ audience: 'crm-service' })).rejects.toThrow(
      'exactly one',
    );
  });
});
