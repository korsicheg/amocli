import { isAbsolute } from 'node:path';
import {
  CredentialAudienceSchema,
  CredentialMaterialSchema,
  CredentialProviderDescriptionSchema,
  CredentialRequestSchema,
  type CredentialMaterial,
  type CredentialProvider,
  type CredentialProviderDescription,
  type CredentialRequest,
} from '../contracts/index.js';
import {
  openSecureTokenFile,
  parseSingleToken,
  SecureTokenFileError,
} from '../secrets/secure-token-file.js';

export const ACCOUNT_TOKEN_ENV = 'AMOCRM_TOKEN';
export const ACCOUNT_ACCESS_TOKEN_ENV = 'AMOCRM_ACCESS_TOKEN';
export const ACCOUNT_TOKEN_FILE_ENV = 'AMOCRM_TOKEN_FILE';

export class CredentialConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CredentialConfigurationError';
  }
}

function validateSecret(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0 || /\s/u.test(value)) {
    throw new CredentialConfigurationError('credential token must be a non-empty opaque value');
  }
  if (
    [...value].some((character) => {
      const codePoint = character.codePointAt(0);
      return codePoint !== undefined && (codePoint <= 0x1f || codePoint === 0x7f);
    })
  ) {
    throw new CredentialConfigurationError('credential token must be a non-empty opaque value');
  }
  return value;
}

function parseRequest(request: CredentialRequest): CredentialRequest {
  return CredentialRequestSchema.parse(request);
}

function providerDescription(name: string): CredentialProviderDescription {
  return CredentialProviderDescriptionSchema.parse({
    providerType: 'out-of-band',
    name,
    audiences: ['crm-service'],
  });
}

function abortReason(signal: AbortSignal | undefined): Error {
  return signal?.reason instanceof Error
    ? signal.reason
    : new DOMException('aborted', 'AbortError');
}

export class EnvironmentCredentialProvider implements CredentialProvider {
  readonly #secret: string;
  readonly #name: string;

  constructor(secret: unknown, name = 'environment') {
    this.#secret = validateSecret(secret);
    this.#name = name;
  }

  describe(): CredentialProviderDescription {
    return providerDescription(this.#name);
  }

  getCredential(request: CredentialRequest): Promise<CredentialMaterial | null> {
    const parsed = parseRequest(request);
    if (parsed.audience !== 'crm-service') return Promise.resolve(null);
    return Promise.resolve(
      CredentialMaterialSchema.parse({
        audience: parsed.audience,
        scheme: 'bearer',
        secret: this.#secret,
      }),
    );
  }
}

export class ExternalTokenFileCredentialProvider implements CredentialProvider {
  readonly #path: string;
  readonly #name: string;

  constructor(path: unknown, name = 'owner-only-token-file') {
    if (typeof path !== 'string' || !isAbsolute(path)) {
      throw new CredentialConfigurationError('token file path must be absolute');
    }
    this.#path = path;
    this.#name = name;
  }

  describe(): CredentialProviderDescription {
    return providerDescription(this.#name);
  }

  async getCredential(
    request: CredentialRequest,
    context?: { readonly signal?: AbortSignal },
  ): Promise<CredentialMaterial | null> {
    const parsed = parseRequest(request);
    if (parsed.audience !== 'crm-service') return null;
    if (context?.signal?.aborted) throw abortReason(context.signal);
    let opened: Awaited<ReturnType<typeof openSecureTokenFile>> | undefined;
    let token: string;
    try {
      // Legacy CRM policy: owner-only (no group/world bits) and owner-readable,
      // so 0400/0600/0700 are accepted. No size limit, matching the prior
      // stdio/CLI contract; the whole file is read.
      opened = await openSecureTokenFile(this.#path, 'legacy');
      const contents = await opened.handle.readFile({ encoding: 'utf8' });
      if (context?.signal?.aborted) throw abortReason(context.signal);
      token = parseSingleToken(contents);
    } catch (error) {
      if (context?.signal?.aborted) throw abortReason(context.signal);
      if (error instanceof SecureTokenFileError) {
        if (error.code === 'invalid') {
          throw new CredentialConfigurationError('token file must contain exactly one token');
        }
        if (error.code !== 'unreadable') {
          throw new CredentialConfigurationError(
            'token file must be a readable owner-only regular file',
          );
        }
      }
      throw new CredentialConfigurationError('token file could not be opened safely');
    } finally {
      await opened?.handle.close().catch(() => undefined);
    }
    if (context?.signal?.aborted) throw abortReason(context.signal);
    return CredentialMaterialSchema.parse({
      audience: parsed.audience,
      scheme: 'bearer',
      secret: validateSecret(token),
    });
  }
}

export class MissingCredentialProvider implements CredentialProvider {
  readonly #name: string;

  constructor(name = 'unconfigured') {
    this.#name = name;
  }

  describe(): CredentialProviderDescription {
    return providerDescription(this.#name);
  }

  getCredential(request: CredentialRequest): Promise<CredentialMaterial | null> {
    CredentialAudienceSchema.parse(request.audience);
    return Promise.resolve(null);
  }
}

export type CredentialEnvironment = Readonly<Record<string, string | undefined>>;

export function credentialProviderFromEnvironment(
  environment: CredentialEnvironment = process.env,
): CredentialProvider {
  const token = environment[ACCOUNT_TOKEN_ENV];
  const accessToken = environment[ACCOUNT_ACCESS_TOKEN_ENV];
  const tokenFile = environment[ACCOUNT_TOKEN_FILE_ENV];
  if (
    (token !== undefined ? 1 : 0) +
      (accessToken !== undefined ? 1 : 0) +
      (tokenFile !== undefined ? 1 : 0) >
    1
  ) {
    throw new CredentialConfigurationError(
      'configure exactly one token environment variable or token file',
    );
  }
  if (token !== undefined) return new EnvironmentCredentialProvider(token);
  if (accessToken !== undefined)
    return new EnvironmentCredentialProvider(accessToken, 'access-token-environment');
  if (tokenFile !== undefined) return new ExternalTokenFileCredentialProvider(tokenFile);
  return new MissingCredentialProvider();
}
