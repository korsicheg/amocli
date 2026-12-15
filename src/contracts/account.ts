import { z } from 'zod';
import { CredentialAudienceSchema, OriginAudienceBindingSchema } from './origin.js';

export const MAX_ACCOUNT_ID = Number.MAX_SAFE_INTEGER;
const MAX_ACCOUNT_ID_TEXT = String(MAX_ACCOUNT_ID);

export const AccountIdSchema = z
  .string()
  .regex(/^[1-9][0-9]*$/)
  .refine(
    (value) =>
      value.length < MAX_ACCOUNT_ID_TEXT.length ||
      (value.length === MAX_ACCOUNT_ID_TEXT.length && value <= MAX_ACCOUNT_ID_TEXT),
    'account ID must be a canonical positive safe integer',
  );
export type AccountId = z.infer<typeof AccountIdSchema>;

export const AccountSubdomainSchema = z
  .string()
  .min(1)
  .max(63)
  .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/);
export type AccountSubdomain = z.infer<typeof AccountSubdomainSchema>;

export function crmBaseOrigin(subdomain: unknown): string {
  const normalizedSubdomain = AccountSubdomainSchema.parse(subdomain);
  return `https://${normalizedSubdomain}.amocrm.ru`;
}

export const AccountIdentitySchema = z
  .object({
    accountId: AccountIdSchema,
    subdomain: AccountSubdomainSchema,
  })
  .strict();
export type AccountIdentity = z.infer<typeof AccountIdentitySchema>;

export const AccountConfigSchema = z
  .object({
    identity: AccountIdentitySchema,
    origins: z.array(OriginAudienceBindingSchema).min(1),
  })
  .strict()
  .superRefine((config, context) => {
    const audiences = config.origins.map((origin) => origin.credentialAudience);
    if (!audiences.includes('crm-service')) {
      context.addIssue({
        code: 'custom',
        path: ['origins'],
        message: 'account configuration must bind the crm-service audience',
      });
    }
    if (new Set(audiences).size !== audiences.length) {
      context.addIssue({
        code: 'custom',
        path: ['origins'],
        message: 'account configuration cannot bind an audience more than once',
      });
    }
    const baseUrls = config.origins.map((origin) => origin.baseUrl);
    if (new Set(baseUrls).size !== baseUrls.length) {
      context.addIssue({
        code: 'custom',
        path: ['origins'],
        message: 'account configuration cannot bind multiple audiences to one origin',
      });
    }
    const crmOrigin = config.origins.find((origin) => origin.credentialAudience === 'crm-service');
    const expectedCrmOrigin = crmBaseOrigin(config.identity.subdomain);
    if (crmOrigin?.baseUrl !== expectedCrmOrigin) {
      context.addIssue({
        code: 'custom',
        path: ['origins'],
        message: `crm-service origin must be exactly ${expectedCrmOrigin}`,
      });
    }
  });
export type AccountConfig = z.infer<typeof AccountConfigSchema>;

export const AccountAudienceSetSchema = z
  .array(CredentialAudienceSchema)
  .min(1)
  .refine((audiences) => new Set(audiences).size === audiences.length, {
    message: 'credential audiences must be unique',
  });
export type AccountAudienceSet = z.infer<typeof AccountAudienceSetSchema>;
