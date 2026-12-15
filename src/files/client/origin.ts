import { AccountConfigSchema, OriginUrlSchema, type AccountConfig } from '../../contracts/index.js';
import { validationError } from '../../transport/index.js';

function hasExplicitPort(value: string): boolean {
  const authority = value.match(/^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)/iu)?.[1];
  return authority !== undefined && /:\d+$/u.test(authority);
}

function hasControlCharacter(value: string): boolean {
  return [...value].some((character) => {
    const codePoint = character.codePointAt(0);
    return codePoint !== undefined && (codePoint <= 0x1f || codePoint === 0x7f);
  });
}

function accountOrigin(account: AccountConfig): string {
  const parsed = AccountConfigSchema.parse(account);
  const binding = parsed.origins.find((origin) => origin.credentialAudience === 'crm-service');
  if (binding === undefined) throw validationError('CRM origin is not configured');
  return new URL(binding.baseUrl).origin;
}

/**
 * Validate the origin returned by the CRM account endpoint before it becomes a
 * credential audience. The drive is an amoCRM subdomain, not an arbitrary
 * URL supplied by an operation argument.
 */
export function validateFilesOrigin(value: unknown, account?: AccountConfig): string {
  if (typeof value !== 'string' || value.length === 0 || hasControlCharacter(value)) {
    throw validationError('Files drive_url must be a non-empty URL');
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw validationError('Files drive_url is invalid');
  }

  const hostname = url.hostname.toLowerCase();
  if (
    url.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    url.port !== '' ||
    hasExplicitPort(value) ||
    url.pathname !== '/' ||
    url.search !== '' ||
    url.hash !== '' ||
    hostname === 'amocrm.ru' ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+amocrm\.ru$/u.test(hostname)
  ) {
    throw validationError('Files drive_url must be an exact HTTPS amoCRM origin');
  }

  const origin = url.origin;
  if (account !== undefined && origin === accountOrigin(account)) {
    throw validationError('Files drive origin must be distinct from the CRM origin');
  }
  OriginUrlSchema.parse(`${origin}/`);
  return origin;
}

function validateRelativeContinuation(value: string): void {
  if (
    value.length === 0 ||
    value.startsWith('//') ||
    value.includes('\\') ||
    value.includes('://') ||
    hasControlCharacter(value)
  ) {
    throw validationError('Files continuation URL is not a safe same-origin URL');
  }
}

/**
 * Validate an upload/download URL against the immutable drive origin. A
 * relative URL is accepted only as a same-origin continuation; an absolute
 * URL must repeat the exact origin. The returned URL is canonical and safe to
 * turn into an origin-relative transport request.
 */
export function validateFilesUrl(value: unknown, driveOrigin: string): URL {
  const trustedOrigin = validateFilesOrigin(driveOrigin);
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.includes('\\') ||
    hasControlCharacter(value)
  ) {
    throw validationError('Files URL must be a non-empty URL');
  }

  const isRelative = value.startsWith('/') && !value.startsWith('//');
  if (isRelative) validateRelativeContinuation(value);
  if (!isRelative && !/^[a-z][a-z0-9+.-]*:\/\//iu.test(value)) {
    throw validationError('Files URL must be absolute or origin-relative');
  }

  let url: URL;
  try {
    url = new URL(value, `${trustedOrigin}/`);
  } catch {
    throw validationError('Files URL is invalid');
  }

  if (
    url.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    url.port !== '' ||
    (!isRelative && hasExplicitPort(value)) ||
    url.origin !== trustedOrigin ||
    url.hash !== ''
  ) {
    throw validationError('Files URL leaves the trusted HTTPS drive origin');
  }
  return url;
}

export function validateFilesContinuationUrl(value: unknown, driveOrigin: string): URL | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.length === 0) {
    throw validationError('Files next_url must be a non-empty URL when present');
  }
  return validateFilesUrl(value, driveOrigin);
}

export function urlAsTransportPath(
  url: URL,
  driveOrigin: string,
): {
  readonly path: string;
  readonly query?: URLSearchParams;
} {
  const validated = validateFilesUrl(url.toString(), driveOrigin);
  const query = new URLSearchParams(validated.searchParams);
  return query.size === 0 ? { path: validated.pathname } : { path: validated.pathname, query };
}
