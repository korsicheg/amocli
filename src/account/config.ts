import { z } from 'zod';
import {
  AccountConfigSchema,
  AccountIdSchema,
  AccountSubdomainSchema,
  crmBaseOrigin,
  type AccountConfig,
  type AccountId,
  type CredentialProvider,
} from '../contracts/index.js';
import { credentialProviderFromEnvironment, type CredentialEnvironment } from './credentials.js';

export const ACCOUNT_ID_ENV = 'AMOCRM_ACCOUNT_ID';
export const ACCOUNT_SUBDOMAIN_ENV = 'AMOCRM_SUBDOMAIN';
export const ACCOUNT_BASE_URL_ENV = 'AMOCRM_BASE_URL';

export class AccountConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AccountConfigurationError';
  }
}

const SingleAccountInputSchema = z
  .object({
    accountId: z.unknown(),
    subdomain: z.unknown(),
    origins: z.unknown().optional(),
  })
  .strict();

function freezeConfig(config: AccountConfig): AccountConfig {
  Object.freeze(config.identity);
  for (const origin of config.origins) Object.freeze(origin);
  Object.freeze(config.origins);
  Object.freeze(config);
  return config;
}

export function parseAccountConfig(input: unknown): AccountConfig {
  return freezeConfig(AccountConfigSchema.parse(input));
}

export function createSingleAccountConfig(input: unknown): AccountConfig {
  const parsed = SingleAccountInputSchema.parse(input);
  const accountId = AccountIdSchema.parse(parsed.accountId);
  const subdomain = AccountSubdomainSchema.parse(parsed.subdomain);
  const config = AccountConfigSchema.parse({
    identity: { accountId, subdomain },
    origins:
      parsed.origins === undefined
        ? [
            {
              serviceOrigin: 'account-subdomain',
              credentialAudience: 'crm-service',
              baseUrl: crmBaseOrigin(subdomain),
            },
          ]
        : parsed.origins,
  });
  return freezeConfig(config);
}

export class ImmutableAccountBinding {
  readonly #accountId: AccountId;

  constructor(accountId: unknown) {
    this.#accountId = AccountIdSchema.parse(accountId);
  }

  get accountId(): AccountId {
    return this.#accountId;
  }

  assert(accountId: unknown): AccountId {
    const parsed = AccountIdSchema.parse(accountId);
    if (parsed !== this.#accountId) {
      throw new AccountConfigurationError(
        'account ID does not match the immutable account binding',
      );
    }
    return parsed;
  }
}

export function bindAccountId(accountId: unknown): ImmutableAccountBinding {
  return new ImmutableAccountBinding(accountId);
}

export function accountBinding(config: unknown): ImmutableAccountBinding {
  const parsed = AccountConfigSchema.parse(config);
  return new ImmutableAccountBinding(parsed.identity.accountId);
}

export interface AccountSetup {
  readonly config: AccountConfig;
  readonly binding: ImmutableAccountBinding;
  readonly credentialProvider: CredentialProvider;
}

function hasExplicitPort(value: string): boolean {
  const authority = value.match(/^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)/iu)?.[1];
  return authority !== undefined && /:\d+$/u.test(authority);
}

function subdomainFromBaseUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new AccountConfigurationError('account base URL is invalid');
  }
  const suffix = '.amocrm.ru';
  if (
    url.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    url.port !== '' ||
    hasExplicitPort(value) ||
    url.pathname !== '/' ||
    url.search !== '' ||
    url.hash !== '' ||
    !url.hostname.endsWith(suffix)
  ) {
    throw new AccountConfigurationError('account base URL must be an exact HTTPS amoCRM origin');
  }
  const subdomain = url.hostname.slice(0, -suffix.length);
  if (!AccountSubdomainSchema.safeParse(subdomain).success) {
    throw new AccountConfigurationError(`${ACCOUNT_BASE_URL_ENV} has an invalid subdomain`);
  }
  return subdomain;
}

export function parseAccountConfigFromEnvironment(
  environment: CredentialEnvironment = process.env,
): AccountConfig {
  const accountId = environment[ACCOUNT_ID_ENV];
  const configuredSubdomain = environment[ACCOUNT_SUBDOMAIN_ENV];
  const baseUrl = environment[ACCOUNT_BASE_URL_ENV];
  if (accountId === undefined || accountId.length === 0)
    throw new AccountConfigurationError(`${ACCOUNT_ID_ENV} is required and must not be empty`);
  if (!AccountIdSchema.safeParse(accountId).success)
    throw new AccountConfigurationError(`${ACCOUNT_ID_ENV} is invalid`);
  if (configuredSubdomain === undefined && baseUrl === undefined)
    throw new AccountConfigurationError(
      `configure ${ACCOUNT_SUBDOMAIN_ENV} or ${ACCOUNT_BASE_URL_ENV}`,
    );
  if (
    configuredSubdomain !== undefined &&
    !AccountSubdomainSchema.safeParse(configuredSubdomain).success
  )
    throw new AccountConfigurationError(`${ACCOUNT_SUBDOMAIN_ENV} is empty or invalid`);
  if (baseUrl !== undefined && baseUrl.length === 0)
    throw new AccountConfigurationError(`${ACCOUNT_BASE_URL_ENV} must not be empty`);
  try {
    let subdomain: string;
    if (configuredSubdomain !== undefined) subdomain = configuredSubdomain;
    else if (baseUrl !== undefined) subdomain = subdomainFromBaseUrl(baseUrl);
    else throw new AccountConfigurationError('account base URL is required');
    const config = createSingleAccountConfig({ accountId, subdomain });
    if (baseUrl !== undefined && subdomainFromBaseUrl(baseUrl) !== subdomain) {
      throw new AccountConfigurationError(
        'account base URL does not match the exact account origin',
      );
    }
    return config;
  } catch (error) {
    if (error instanceof AccountConfigurationError) throw error;
    throw new AccountConfigurationError('account environment configuration is invalid');
  }
}

export function createAccountSetupFromEnvironment(
  environment: CredentialEnvironment = process.env,
): AccountSetup {
  const config = parseAccountConfigFromEnvironment(environment);
  return Object.freeze({
    config,
    binding: new ImmutableAccountBinding(config.identity.accountId),
    credentialProvider: credentialProviderFromEnvironment(environment),
  });
}
