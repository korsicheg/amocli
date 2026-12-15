import {
  AccountConfigSchema,
  OriginUrlSchema,
  HostPolicySchema,
  type HostPolicy,
  type ServiceOrigin,
} from '../contracts/index.js';
import { validationError } from './errors.js';

function hasExplicitPort(value: string): boolean {
  const authority = value.match(/^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)/iu)?.[1];
  return authority !== undefined && /:\d+$/u.test(authority);
}

export function originForService(config: unknown, serviceOrigin: ServiceOrigin): string {
  const parsed = AccountConfigSchema.parse(config);
  const binding = parsed.origins.find((origin) => origin.serviceOrigin === serviceOrigin);
  if (binding === undefined) {
    throw validationError(`service origin ${serviceOrigin} is not configured for the account`);
  }
  return new URL(binding.baseUrl).origin;
}

export function immutableHostPolicy(input: unknown): HostPolicy {
  const policy = HostPolicySchema.parse(input);
  Object.freeze(policy.redirect);
  Object.freeze(policy);
  return policy;
}

export function createHostPolicy(
  config: unknown,
  serviceOrigin: ServiceOrigin = 'account-subdomain',
  options: Partial<HostPolicy['redirect']> = {},
): HostPolicy {
  const parsed = AccountConfigSchema.parse(config);
  const binding = parsed.origins.find((origin) => origin.serviceOrigin === serviceOrigin);
  if (binding === undefined) {
    throw validationError(`service origin ${serviceOrigin} is not configured for the account`);
  }
  const redirect = {
    mode: options.mode ?? 'manual',
    maxHops: options.maxHops ?? 3,
    allowOriginChange: false as const,
    credentialForwarding: options.credentialForwarding ?? 'same-origin-only',
  };
  return immutableHostPolicy({
    serviceOrigin: binding.serviceOrigin,
    credentialAudience: binding.credentialAudience,
    allowedBaseUrl: new URL(binding.baseUrl).origin,
    redirect,
  });
}

export function validateAllowedOrigin(policy: HostPolicy): URL {
  const parsed = HostPolicySchema.parse(policy);
  const url = new URL(parsed.allowedBaseUrl);
  if (
    url.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    url.port !== '' ||
    hasExplicitPort(parsed.allowedBaseUrl) ||
    url.pathname !== '/' ||
    url.search !== '' ||
    url.hash !== ''
  ) {
    throw validationError('allowed origin must be an exact HTTPS origin');
  }
  OriginUrlSchema.parse(`${url.origin}/`);
  return url;
}

export function validateOperationPath(path: unknown): string {
  if (typeof path !== 'string' || path.length === 0) {
    throw validationError('operation path must be a non-empty origin-relative path');
  }
  if (
    !path.startsWith('/') ||
    path.startsWith('//') ||
    path.includes('://') ||
    path.includes('?') ||
    path.includes('#') ||
    path.includes('\\') ||
    [...path].some((character) => {
      const codePoint = character.codePointAt(0);
      return codePoint !== undefined && (codePoint <= 0x1f || codePoint === 0x7f);
    })
  ) {
    throw validationError('operation path must be an origin-relative API path');
  }
  return path;
}

export type QueryValue = string | number | boolean | readonly (string | number | boolean)[];
export type QueryParameters = Readonly<Record<string, QueryValue>> | URLSearchParams;

export function operationUrl(policy: HostPolicy, path: unknown, query?: QueryParameters): URL {
  const origin = validateAllowedOrigin(policy);
  const relativePath = validateOperationPath(path);
  const url = new URL(relativePath, `${origin.origin}/`);
  if (
    url.origin !== origin.origin ||
    url.username !== '' ||
    url.password !== '' ||
    url.port !== ''
  ) {
    throw validationError('operation URL does not match the configured origin');
  }
  if (query instanceof URLSearchParams) {
    url.search = query.toString();
  } else if (query !== undefined) {
    for (const [key, value] of Object.entries(query)) {
      if (Array.isArray(value)) {
        for (const item of value) url.searchParams.append(key, String(item));
      } else {
        url.searchParams.append(key, String(value));
      }
    }
  }
  return url;
}

export function redirectUrl(policy: HostPolicy, current: URL, location: string): URL {
  const origin = validateAllowedOrigin(policy);
  let next: URL;
  try {
    next = new URL(location, current);
  } catch {
    throw validationError('upstream redirect location is invalid');
  }
  if (
    next.protocol !== 'https:' ||
    next.username !== '' ||
    next.password !== '' ||
    next.port !== '' ||
    hasExplicitPort(location) ||
    next.origin !== origin.origin
  ) {
    throw validationError('upstream redirect leaves the configured HTTPS origin');
  }
  return next;
}
