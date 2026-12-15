import { z } from 'zod';
import { CredentialAudienceSchema } from './origin.js';

export const CredentialSchemeSchema = z.literal('bearer');
export type CredentialScheme = z.infer<typeof CredentialSchemeSchema>;

export const CredentialMaterialSchema = z
  .object({
    audience: CredentialAudienceSchema,
    scheme: CredentialSchemeSchema,
    secret: z.string().min(1),
  })
  .strict();
export type CredentialMaterial = z.infer<typeof CredentialMaterialSchema>;

export const CredentialRequestSchema = z
  .object({
    audience: CredentialAudienceSchema,
  })
  .strict();
export type CredentialRequest = z.infer<typeof CredentialRequestSchema>;

export const CredentialProviderDescriptionSchema = z
  .object({
    providerType: z.literal('out-of-band'),
    name: z.string().min(1).max(128),
    audiences: z.array(CredentialAudienceSchema).min(1),
  })
  .strict()
  .superRefine((description, context) => {
    if (new Set(description.audiences).size !== description.audiences.length) {
      context.addIssue({
        code: 'custom',
        path: ['audiences'],
        message: 'credential provider audiences must be unique',
      });
    }
  });
export type CredentialProviderDescription = z.infer<typeof CredentialProviderDescriptionSchema>;

export const CredentialStatusSchema = z
  .object({
    audience: CredentialAudienceSchema,
    scheme: CredentialSchemeSchema,
    configured: z.boolean(),
  })
  .strict();
export type CredentialStatus = z.infer<typeof CredentialStatusSchema>;

export interface CredentialProvider {
  describe(): CredentialProviderDescription;
  getCredential(
    request: CredentialRequest,
    context?: { readonly signal?: AbortSignal },
  ): Promise<CredentialMaterial | null>;
}

export function parseCredentialMaterial(input: unknown): CredentialMaterial {
  return CredentialMaterialSchema.parse(input);
}

export function credentialStatus(credential: CredentialMaterial | null): CredentialStatus | null {
  if (credential === null) {
    return null;
  }
  const material = parseCredentialMaterial(credential);
  return CredentialStatusSchema.parse({
    audience: material.audience,
    scheme: material.scheme,
    configured: true,
  });
}

export function redactCredential(credential: CredentialMaterial | null): CredentialStatus | null {
  return credentialStatus(credential);
}

export function serializeCredentialStatus(credential: CredentialMaterial | null): string {
  return JSON.stringify(redactCredential(credential));
}
