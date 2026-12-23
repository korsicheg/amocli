import { describe, expect, it } from 'vitest';
import { canonicalOperationId } from '../../../src/index.js';
import { createRuntime, type RuntimeEnvironment } from '../../../src/runtime/index.js';
import type { AccountLockLike, FetchImplementation } from '../../../src/transport/index.js';

const AUTHOR = 501;
const configuredAuthor: RuntimeEnvironment = { AMOCRM_AUTHOR_USER_ID: String(AUTHOR) };

const openLock: AccountLockLike = {
  acquire: () => Promise.resolve({ path: 'open-lock', release: () => Promise.resolve() }),
};

async function bodySentFor(
  method: 'POST' | 'PATCH',
  path: string,
  argumentsValue: Readonly<Record<string, unknown>>,
  settings: RuntimeEnvironment = configuredAuthor,
): Promise<unknown> {
  const sentBodies: unknown[] = [];
  const amoCrm: FetchImplementation = (_input, init) => {
    sentBodies.push(JSON.parse(init?.body as string));
    return Promise.resolve(new Response('{}', { status: 400 }));
  };
  const runtime = await createRuntime({
    environment: {
      AMOCRM_ACCOUNT_ID: '12345',
      AMOCRM_SUBDOMAIN: 'example',
      AMOCRM_TOKEN: 'change-author-test-token',
      ...settings,
    },
    accountLock: openLock,
    fetch: amoCrm,
  });
  await runtime.executor.execute({
    operationId: canonicalOperationId({ product: 'amocrm', service: 'crm', method, path }),
    arguments: argumentsValue,
    confirmationProvided: true,
  });
  expect(sentBodies).toHaveLength(1);
  return sentBodies[0];
}

const lead = { entity_type: 'leads', entity_id: 7 };
const note = { note_type: 'common', params: { text: 'Called' } };
const contactLink = { to_entity_id: 9, to_entity_type: 'contacts' };

describe('configured change author', () => {
  it.each([
    ['/api/v4/leads', { body: [{ name: 'Deal' }] }],
    ['/api/v4/leads/complex', { body: [{ name: 'Deal' }] }],
    ['/api/v4/contacts', { body: [{ name: 'Ada' }] }],
    ['/api/v4/companies', { body: [{ name: 'Example' }] }],
    ['/api/v4/customers', { body: [{ name: 'Ada' }] }],
    ['/api/v4/customers/{customer_id}/transactions', { customer_id: 7, body: [{ price: 10 }] }],
    ['/api/v4/tasks', { body: [{ text: 'Call', complete_till: 1714694400 }] }],
    [
      '/api/v4/calls',
      { body: [{ direction: 'inbound', uniq: 'u', duration: 1, source: 's', phone: '1' }] },
    ],
    ['/api/v4/{entity_type}/notes', { entity_type: 'leads', body: [{ entity_id: 7, ...note }] }],
    ['/api/v4/{entity_type}/{entity_id}/notes', { ...lead, body: [note] }],
  ])('names the creator in POST %s', async (path, argumentsValue) => {
    expect(await bodySentFor('POST', path, argumentsValue)).toMatchObject([
      { ...argumentsValue.body[0], created_by: AUTHOR },
    ]);
  });

  it.each([
    ['/api/v4/leads', { id: 7, price: 10 }],
    ['/api/v4/contacts', { id: 7, name: 'Ada' }],
    ['/api/v4/companies', { id: 7, name: 'Example' }],
    ['/api/v4/customers', { id: 7, name: 'Ada' }],
    ['/api/v4/tasks', { id: 7, text: 'Call' }],
  ])('names the editor in PATCH %s and its single form', async (path, { id, ...changes }) => {
    expect(await bodySentFor('PATCH', path, { body: [{ id, ...changes }] })).toEqual([
      { id, ...changes, updated_by: AUTHOR },
    ]);
    expect(await bodySentFor('PATCH', `${path}/{id}`, { id, body: changes })).toEqual({
      ...changes,
      updated_by: AUTHOR,
    });
  });

  it('names the author of a new link in its metadata', async () => {
    expect(
      await bodySentFor('POST', '/api/v4/{entity_type}/{entity_id}/link', {
        ...lead,
        body: [contactLink],
      }),
    ).toEqual([{ ...contactLink, metadata: { updated_by: AUTHOR } }]);
  });

  it('keeps the metadata a new link already has', async () => {
    const mainContact = { entity_id: 7, ...contactLink };
    expect(
      await bodySentFor('POST', '/api/v4/{entity_type}/link', {
        entity_type: 'leads',
        body: [{ ...mainContact, metadata: { is_main: true } }],
      }),
    ).toEqual([{ ...mainContact, metadata: { is_main: true, updated_by: AUTHOR } }]);
  });

  it('keeps an author named in the arguments', async () => {
    const changes = { price: 10, updated_by: 0 };
    expect(await bodySentFor('PATCH', '/api/v4/leads/{id}', { id: 7, body: changes })).toEqual(
      changes,
    );
  });

  it('adds nothing when the variable is unset', async () => {
    const changes = { price: 10 };
    expect(await bodySentFor('PATCH', '/api/v4/leads/{id}', { id: 7, body: changes }, {})).toEqual(
      changes,
    );
  });
});
