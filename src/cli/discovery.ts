import type { RegistryOperation } from '../registry/types.js';
import { COMMAND_ALIASES } from './catalog.js';

export type DiscoveryOptions = {
  readonly action: 'list' | 'search';
  readonly query?: string;
  readonly family?: string;
  readonly dispatchable: boolean;
  readonly page: number;
};

export function compactDiscovery(
  operations: readonly RegistryOperation[],
  options: DiscoveryOptions,
) {
  const query = options.query?.toLowerCase();
  const matches = operations.filter((operation) => {
    const metadata = operation.metadata;
    const name = COMMAND_ALIASES.find(([, id]) => id === metadata.id)?.[0];
    return (
      (options.family === undefined || metadata.family === options.family) &&
      (!options.dispatchable || operation.dispatchable) &&
      (query === undefined ||
        [
          name ?? '',
          metadata.id,
          metadata.title ?? '',
          metadata.family,
          metadata.method,
          metadata.path,
          metadata.scope,
          metadata.implementation,
          metadata.availability,
        ].some((value) => value.toLowerCase().includes(query)))
    );
  });
  const offset = (options.page - 1) * 50;
  return {
    version: 1,
    command: `ops.${options.action}`,
    total: matches.length,
    page: options.page,
    nextPage: offset + 50 < matches.length ? options.page + 1 : null,
    operations: matches.slice(offset, offset + 50).map((operation) => ({
      name: COMMAND_ALIASES.find(([, id]) => id === operation.metadata.id)?.[0] ?? null,
      id: operation.metadata.id,
      family: operation.metadata.family,
      title: operation.metadata.title,
      availability: operation.metadata.availability,
      dispatchable: operation.dispatchable,
    })),
  };
}
