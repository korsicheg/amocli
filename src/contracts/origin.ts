import { z } from 'zod';

export const ServiceOriginSchema = z.enum([
  'account-subdomain',
  'drive-subdomain',
  'amojo',
  'api-domain',
]);
export type ServiceOrigin = z.infer<typeof ServiceOriginSchema>;

export const CredentialAudienceSchema = z.enum([
  'crm-service',
  'files-service',
  'channel-service',
  'account-domain-service',
]);
export type CredentialAudience = z.infer<typeof CredentialAudienceSchema>;

export const OriginUrlSchema = z
  .string()
  .url()
  .refine((value) => {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      url.username === '' &&
      url.password === '' &&
      url.search === '' &&
      url.hash === '' &&
      url.port === '' &&
      url.pathname === '/'
    );
  }, 'origin must be an HTTPS origin without credentials, query, fragment, port, or path');
export type OriginUrl = z.infer<typeof OriginUrlSchema>;

const AccountOriginBindingSchema = z
  .object({
    serviceOrigin: z.literal('account-subdomain'),
    credentialAudience: z.literal('crm-service'),
    baseUrl: OriginUrlSchema,
  })
  .strict();

const DriveOriginBindingSchema = z
  .object({
    serviceOrigin: z.literal('drive-subdomain'),
    credentialAudience: z.literal('files-service'),
    baseUrl: OriginUrlSchema,
  })
  .strict();

const AmojoOriginBindingSchema = z
  .object({
    serviceOrigin: z.literal('amojo'),
    credentialAudience: z.literal('channel-service'),
    baseUrl: OriginUrlSchema,
  })
  .strict();

const ApiOriginBindingSchema = z
  .object({
    serviceOrigin: z.literal('api-domain'),
    credentialAudience: z.literal('account-domain-service'),
    baseUrl: OriginUrlSchema,
  })
  .strict();

export const OriginAudienceBindingSchema = z.discriminatedUnion('serviceOrigin', [
  AccountOriginBindingSchema,
  DriveOriginBindingSchema,
  AmojoOriginBindingSchema,
  ApiOriginBindingSchema,
]);
export type OriginAudienceBinding = z.infer<typeof OriginAudienceBindingSchema>;

export const ORIGIN_AUDIENCE_PAIRS: ReadonlyArray<readonly [ServiceOrigin, CredentialAudience]> = [
  ['account-subdomain', 'crm-service'],
  ['drive-subdomain', 'files-service'],
  ['amojo', 'channel-service'],
  ['api-domain', 'account-domain-service'],
];

export function isOriginAudiencePair(
  serviceOrigin: ServiceOrigin,
  credentialAudience: CredentialAudience,
): boolean {
  return ORIGIN_AUDIENCE_PAIRS.some(
    ([knownOrigin, knownAudience]) =>
      knownOrigin === serviceOrigin && knownAudience === credentialAudience,
  );
}
