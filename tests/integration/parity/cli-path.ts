import { COMMAND_ALIASES } from '../../../src/cli/catalog.js';
import { RESOURCE_ROUTES } from '../../../src/cli/routes.js';

export function cliPath(id: string): string[] {
  const alias = COMMAND_ALIASES.find(([, operationId]) => operationId === id)?.[0];
  for (const [group, actions] of Object.entries(RESOURCE_ROUTES))
    for (const [action, target] of Object.entries(actions))
      if (target === alias) return [group, action];
  throw new Error(`Missing resource route for ${id}`);
}
