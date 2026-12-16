import { isDispatchableOperation } from '../contracts/operation.js';
import type { Registry } from '../registry/types.js';
import { COMMAND_ALIASES } from './catalog.js';
import { RESOURCE_ROUTES } from './routes.js';

/** Return the missing effective operations without treating shortcuts as primary routes. */
export function routeCoverage(
  registry: Registry,
  routes: typeof RESOURCE_ROUTES = RESOURCE_ROUTES,
): { covered: string[]; missing: string[] } {
  const targets = new Map<string, string>();
  const seenPaths = new Set<string>();
  const aliases = new Map(COMMAND_ALIASES);
  for (const [group, actions] of Object.entries(routes)) {
    for (const [action, target] of Object.entries(actions)) {
      if (target !== `${group}.${action}`) continue;
      const path = `${group} ${action}`;
      if (seenPaths.has(path)) throw new Error(`Duplicate route: ${path}`);
      seenPaths.add(path);
      const id = aliases.get(target);
      if (!id || !registry.operations[id]) throw new Error(`Missing route target: ${path}`);
      if (targets.has(id)) throw new Error(`Duplicate route target: ${id}`);
      targets.set(id, path);
    }
  }
  const effective = Object.values(registry.operations)
    .filter(
      ({ metadata, dispatchable }) =>
        metadata.scope === 'included' &&
        dispatchable &&
        (metadata.implementation === 'implemented' ||
          metadata.implementation === 'custom-workflow') &&
        isDispatchableOperation(metadata),
    )
    .map(({ metadata }) => metadata.id)
    .sort();
  const effectiveSet = new Set<string>(effective);
  for (const [id, path] of targets) {
    if (!effectiveSet.has(id)) throw new Error(`Unexpected route target: ${path} -> ${id}`);
  }
  return {
    covered: effective.filter((id) => targets.has(id)),
    missing: effective.filter((id) => !targets.has(id)),
  };
}

/** Fail open for legacy discovery when a route is missing or inconsistent. */
export function hasCompleteRouteCoverage(registry: Registry): boolean {
  try {
    return routeCoverage(registry).missing.length === 0;
  } catch {
    return false;
  }
}
