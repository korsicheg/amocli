import {
  CredentialMaterialSchema,
  CredentialProviderDescriptionSchema,
  CredentialRequestSchema,
  type CredentialMaterial,
  type CredentialProvider,
  type CredentialProviderDescription,
} from '../../contracts/index.js';

function abortReason(signal: AbortSignal | undefined): Error {
  return signal?.reason instanceof Error
    ? signal.reason
    : new DOMException('aborted', 'AbortError');
}

/**
 * Adapt the single configured CRM credential to the Files audience without
 * forwarding a previously-created header set. The secret is reconstructed
 * into a fresh credential material object for every request.
 */
export class FilesCredentialProvider implements CredentialProvider {
  readonly #source: CredentialProvider;

  constructor(source: CredentialProvider) {
    this.#source = source;
  }

  describe(): CredentialProviderDescription {
    return CredentialProviderDescriptionSchema.parse({
      providerType: 'out-of-band',
      name: `${this.#source.describe().name}:files`,
      audiences: ['files-service'],
    });
  }

  async getCredential(
    request: Parameters<CredentialProvider['getCredential']>[0],
    context?: Parameters<CredentialProvider['getCredential']>[1],
  ): Promise<CredentialMaterial | null> {
    const parsed = CredentialRequestSchema.parse(request);
    if (parsed.audience !== 'files-service') return null;
    if (context?.signal?.aborted) throw abortReason(context.signal);
    const material = await this.#source.getCredential({ audience: 'crm-service' }, context);
    if (material === null) return null;
    const sourceMaterial = CredentialMaterialSchema.parse(material);
    if (sourceMaterial.audience !== 'crm-service') {
      throw new Error('configured credential provider returned the wrong CRM audience');
    }
    return CredentialMaterialSchema.parse({
      audience: 'files-service',
      scheme: sourceMaterial.scheme,
      secret: sourceMaterial.secret,
    });
  }
}

export function createFilesCredentialProvider(source: CredentialProvider): CredentialProvider {
  return new FilesCredentialProvider(source);
}
