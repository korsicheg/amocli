import { describe, expect, it } from 'vitest';
import {
  AccountConfigSchema,
  CredentialProviderDescriptionSchema,
  crmBaseOrigin,
  OriginAudienceBindingSchema,
  serializeCredentialStatus,
  redactCredential,
  type CredentialProvider,
} from '../../src/contracts/index.js';
import { classifyConfirmation } from '../../src/confirmation/index.js';
import { accountConfig, credential, readOperationMetadata } from './fixtures/contracts.fixture.js';

describe('account, origin, credential, and confirmation contracts', () => {
  it('accepts exact service-origin and credential-audience pairs', () => {
    expect(AccountConfigSchema.safeParse(accountConfig).success).toBe(true);
    expect(
      OriginAudienceBindingSchema.safeParse({
        serviceOrigin: 'amojo',
        credentialAudience: 'channel-service',
        baseUrl: 'https://amojo.example.test/',
      }).success,
    ).toBe(true);
  });

  it('rejects unsafe origins and mismatched audiences', () => {
    expect(crmBaseOrigin('example')).toBe('https://example.amocrm.ru');
    expect(() => crmBaseOrigin('Example')).toThrow();

    expect(
      AccountConfigSchema.safeParse({
        ...accountConfig,
        origins: [
          {
            serviceOrigin: 'account-subdomain',
            credentialAudience: 'files-service',
            baseUrl: 'https://example.amocrm.ru',
          },
        ],
      }).success,
    ).toBe(false);

    const withCrmOrigin = (baseUrl: string) =>
      AccountConfigSchema.safeParse({
        ...accountConfig,
        origins: [
          {
            serviceOrigin: 'account-subdomain',
            credentialAudience: 'crm-service',
            baseUrl,
          },
          {
            serviceOrigin: 'drive-subdomain',
            credentialAudience: 'files-service',
            baseUrl: 'https://drive.amocrm.ru/',
          },
        ],
      });
    for (const baseUrl of [
      'https://other.amocrm.ru',
      'https://example.amocrm.ru.evil.test',
      'https://example.amocrm.ru:443',
      'https://example.amocrm.ru/',
      'https://example.amocrm.ru/path',
      'https://example.amocrm.ru?next=evil',
      'https://user:pass@example.amocrm.ru',
      'https://EXAMPLE.amocrm.ru',
    ]) {
      expect(withCrmOrigin(baseUrl).success).toBe(false);
    }
    expect(
      AccountConfigSchema.safeParse({
        ...accountConfig,
        origins: [
          {
            serviceOrigin: 'account-subdomain',
            credentialAudience: 'crm-service',
            baseUrl: 'https://example.amocrm.ru',
          },
          {
            serviceOrigin: 'drive-subdomain',
            credentialAudience: 'files-service',
            baseUrl: 'https://example.amocrm.ru',
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      OriginAudienceBindingSchema.safeParse({
        serviceOrigin: 'account-subdomain',
        credentialAudience: 'crm-service',
        baseUrl: 'http://example.amocrm.ru/',
      }).success,
    ).toBe(false);
    expect(
      OriginAudienceBindingSchema.safeParse({
        serviceOrigin: 'account-subdomain',
        credentialAudience: 'crm-service',
        baseUrl: 'https://user:pass@example.amocrm.ru/',
      }).success,
    ).toBe(false);
  });

  it('keeps the credential provider interface secret-bearing only at lookup time', async () => {
    const provider: CredentialProvider = {
      describe: () => ({
        providerType: 'out-of-band',
        name: 'fixture-provider',
        audiences: ['crm-service'],
      }),
      getCredential: ({ audience }) =>
        Promise.resolve({
          audience,
          scheme: 'bearer',
          secret: credential.secret,
        }),
    };

    expect(CredentialProviderDescriptionSchema.safeParse(provider.describe()).success).toBe(true);
    const material = await provider.getCredential({ audience: 'crm-service' });
    const safe = redactCredential(material);
    const serialized = serializeCredentialStatus(material);

    expect(safe).toEqual({ audience: 'crm-service', scheme: 'bearer', configured: true });
    expect(serialized).not.toContain(credential.secret);
    expect(serialized).not.toContain('secret');
  });

  it('classifies confirmation from canonical metadata', () => {
    expect(classifyConfirmation(readOperationMetadata)).toMatchObject({
      operationId: readOperationMetadata.id,
      required: false,
      reasons: [],
    });
  });
});
