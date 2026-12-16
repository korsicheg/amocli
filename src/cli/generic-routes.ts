import { CURRENCY_ROUTES } from './route-families/currencies.js';
import { CUSTOMER_ROUTES } from './route-families/customers.js';
import { INTEGRATION_ROUTES } from './route-families/integrations.js';
import { ACTIVITY_LINK_ROUTES } from './route-families/activity-links.js';
import { FIELDS_CATALOGS_TAGS_ROUTES } from './route-families/fields-catalogs-tags.js';
import { ADMINISTRATION_ROUTES } from './route-families/administration.js';
import { FILE_ROUTES } from './route-families/files.js';
import { UNSORTED_SOURCES_ROUTES } from './route-families/unsorted-sources.js';

/** Reviewed complete-input routes. Add independent family modules to this list. */
export const GENERIC_ROUTES: readonly (readonly [group: string, action: string, id: string])[] = [
  ...CURRENCY_ROUTES,
  ...CUSTOMER_ROUTES,
  ...INTEGRATION_ROUTES,
  ...ACTIVITY_LINK_ROUTES,
  ...FIELDS_CATALOGS_TAGS_ROUTES,
  ...ADMINISTRATION_ROUTES,
  ...FILE_ROUTES,
  ...UNSORTED_SOURCES_ROUTES,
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
