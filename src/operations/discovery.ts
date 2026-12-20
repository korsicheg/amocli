import { generatedRegistry } from '../registry/index.js';
import type { Registry } from '../registry/types.js';
import { composeOperationRegistry, hasIntegratedOperationSurface } from './index.js';

export const COMPOSED_GENERATED_REGISTRY = composeOperationRegistry(generatedRegistry);

export function discoveryRegistry(registry: Registry): Registry {
  if (registry === generatedRegistry) return COMPOSED_GENERATED_REGISTRY;
  return hasIntegratedOperationSurface(registry) ? composeOperationRegistry(registry) : registry;
}
