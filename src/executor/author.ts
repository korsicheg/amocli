import { canonicalOperationId, type HttpMethod, type OperationId } from '../contracts/index.js';
import { isPlainRecord } from '../safety/validation.js';

type BodyItem = Readonly<Record<string, unknown>>;
type AuthorMark = (item: BodyItem, userId: number) => BodyItem;

const markCreator: AuthorMark = (item, userId) => ({ created_by: userId, ...item });

const markEditor: AuthorMark = (item, userId) => ({ updated_by: userId, ...item });

const markLinker: AuthorMark = (item, userId) => {
  const metadata = item['metadata'] ?? {};
  return isPlainRecord(metadata)
    ? { ...item, metadata: { updated_by: userId, ...metadata } }
    : item;
};

function marksFor(
  method: HttpMethod,
  paths: readonly string[],
  mark: AuthorMark,
): readonly (readonly [OperationId, AuthorMark])[] {
  return paths.map((path) => [
    canonicalOperationId({ product: 'amocrm', service: 'crm', method, path }),
    mark,
  ]);
}

const AUTHOR_MARKS: ReadonlyMap<OperationId, AuthorMark> = new Map([
  ...marksFor(
    'POST',
    [
      '/api/v4/leads',
      '/api/v4/leads/complex',
      '/api/v4/contacts',
      '/api/v4/companies',
      '/api/v4/customers',
      '/api/v4/customers/{customer_id}/transactions',
      '/api/v4/tasks',
      '/api/v4/calls',
      '/api/v4/{entity_type}/notes',
      '/api/v4/{entity_type}/{entity_id}/notes',
    ],
    markCreator,
  ),
  ...marksFor(
    'PATCH',
    [
      '/api/v4/leads',
      '/api/v4/leads/{id}',
      '/api/v4/contacts',
      '/api/v4/contacts/{id}',
      '/api/v4/companies',
      '/api/v4/companies/{id}',
      '/api/v4/customers',
      '/api/v4/customers/{id}',
      '/api/v4/tasks',
      '/api/v4/tasks/{id}',
    ],
    markEditor,
  ),
  ...marksFor(
    'POST',
    ['/api/v4/{entity_type}/link', '/api/v4/{entity_type}/{entity_id}/link'],
    markLinker,
  ),
]);

/** Names the user as the author of a write. An author already in the arguments stays. */
export function recordAuthor(
  operationId: OperationId,
  argumentsValue: unknown,
  userId: number,
): unknown {
  const mark = AUTHOR_MARKS.get(operationId);
  if (mark === undefined || !isPlainRecord(argumentsValue)) return argumentsValue;
  const body = argumentsValue['body'];
  const markItem = (item: unknown): unknown => (isPlainRecord(item) ? mark(item, userId) : item);
  if (Array.isArray(body)) return { ...argumentsValue, body: body.map(markItem) };
  return isPlainRecord(body) ? { ...argumentsValue, body: markItem(body) } : argumentsValue;
}
