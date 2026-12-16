import { CURRENCY_ROUTES } from './route-families/currencies.js';
import { ADMINISTRATION_ROUTES } from './route-families/administration.js';

/** Reviewed complete-input routes. Add independent family modules to this list. */
export const GENERIC_ROUTES: readonly (readonly [group: string, action: string, id: string])[] = [
  ...CURRENCY_ROUTES,
  ...ADMINISTRATION_ROUTES,
];

export const GENERIC_ALIASES = GENERIC_ROUTES.map(
  ([group, action, id]) => [`${group}.${action}`, id] as const,
);

export const GENERIC_RESOURCE_ROUTES: Readonly<Record<string, Readonly<Record<string, string>>>> =
  GENERIC_ROUTES.reduce<Record<string, Record<string, string>>>((groups, [group, action]) => {
    const actions = (groups[group] ??= {});
    if (Object.hasOwn(actions, action)) throw new Error(`Duplicate route: ${group} ${action}`);
    actions[action] = `${group}.${action}`;
    return groups;
  }, {});
