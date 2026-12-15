import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import {
  ammaAgentsCreateId,
  ammaAgentsDeleteId,
  ammaAgentsUpdateId,
  compileAmmaAgentsMutationRequest,
  composeAmmaAgentsMutation,
  createAmmaAgentsMutationWorkflowHandlers,
  parseAmmaAgentsMutationResponse,
} from '../../../../src/operations/amma/mutations/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const signal = new AbortController().signal;
const policy = {
  allowedMcpOrigins: ['https://mcp.example.test'],
  allowedAvatarOrigins: ['https://cdn.example.test'],
};
const agentId = 'b1f2c3d4-0000-4a5b-8c9d-000000000001';
const secondAgentId = 'c1f2c3d4-0000-4a5b-8c9d-000000000002';

function response(
  value: unknown,
  status: number,
  contentType = 'application/json',
): BoundedHttpResponse {
  const body =
    value === undefined ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(value));
  return {
    status,
    statusText: status === 201 ? 'Created' : status === 204 ? 'No Content' : 'OK',
    headers: new Headers(contentType === '' ? {} : { 'content-type': contentType }),
    url: 'https://example.amocrm.ru/api/v4/amma/agents',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  };
}

function agent(id: string) {
  return {
    id,
    name: 'Booking assistant',
    description: 'Checks appointments',
    system_prompt: 'You are a booking assistant.',
    ai_instructions: 'Use for booking questions.',
    avatar: 'https://cdn.example.test/booking.png',
    model_size: 'M',
    mcp: {
      url: 'https://mcp.example.test/booking',
      transport: 'sse',
      has_headers: true,
    },
    is_active: true,
    client_uuid: 'a0c11111-2222-4333-8444-555566667777',
    created_by: 123456,
    created_at: 1_753_305_600,
    updated_at: 1_753_305_600,
    _links: { self: { href: `https://example.amocrm.ru/api/v4/amma/agents/${id}` } },
  };
}

const createdCollection = {
  _total_items: 2,
  _embedded: { agents: [agent(secondAgentId), agent(agentId)] },
  _links: { self: { href: 'https://example.amocrm.ru/api/v4/amma/agents' } },
};
const updateResult = agent(agentId);

describe('Amma agent mutation wire workflows', () => {
  it('emits exact root-array POST, bare UUID PATCH and bodyless UUID DELETE requests', () => {
    const createRequest = compileAmmaAgentsMutationRequest(
      ammaAgentsCreateId,
      {
        body: [
          {
            name: 'Booking assistant',
            description: 'Checks appointments',
            system_prompt: 'You are a booking assistant.',
            mcp: {
              url: 'https://mcp.example.test/booking',
              transport: 'sse',
              headers: { Authorization: 'secret-header-value' },
            },
          },
        ],
      },
      account.identity.accountId,
      signal,
      undefined,
      policy,
    );
    expect(createRequest).toMatchObject({
      method: 'POST',
      path: '/api/v4/amma/agents',
      effect: 'create-or-action',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: '[{"name":"Booking assistant","description":"Checks appointments","system_prompt":"You are a booking assistant.","mcp":{"url":"https://mcp.example.test/booking","transport":"sse","headers":{"Authorization":"secret-header-value"}}}]',
      signal,
    });
    expect(createRequest.retryPolicy).toBeUndefined();

    const updateRequest = compileAmmaAgentsMutationRequest(
      ammaAgentsUpdateId,
      {
        id: agentId,
        body: { mcp: { url: 'https://mcp.example.test/replacement' }, is_active: false },
      },
      account.identity.accountId,
      signal,
      undefined,
      policy,
    );
    expect(updateRequest).toMatchObject({
      method: 'PATCH',
      path: `/api/v4/amma/agents/${agentId}`,
      effect: 'update',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: '{"mcp":{"url":"https://mcp.example.test/replacement"},"is_active":false}',
      signal,
    });
    expect(updateRequest.retryPolicy).toBeUndefined();

    const deleteRequest = compileAmmaAgentsMutationRequest(
      ammaAgentsDeleteId,
      { id: agentId },
      account.identity.accountId,
      signal,
      undefined,
      policy,
    );
    expect(deleteRequest).toMatchObject({
      method: 'DELETE',
      path: `/api/v4/amma/agents/${agentId}`,
      effect: 'delete-or-unlink',
      headers: { accept: 'application/json' },
      signal,
    });
    expect(deleteRequest.body).toBeUndefined();
  });

  it('accepts POST 201 HAL collection correlation independent of response order', () => {
    expect(
      parseAmmaAgentsMutationResponse(ammaAgentsCreateId, response(createdCollection, 201), {
        kind: 'create',
        count: 2,
      }),
    ).toMatchObject({ outcome: 'success', value: createdCollection });
    expect(
      parseAmmaAgentsMutationResponse(ammaAgentsCreateId, response(createdCollection, 200), {
        kind: 'create',
        count: 2,
      }),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-status-invalid' } },
    });
    expect(
      parseAmmaAgentsMutationResponse(
        ammaAgentsCreateId,
        response(
          {
            ...createdCollection,
            _embedded: { agents: [agent(agentId), agent(agentId.toUpperCase())] },
          },
          201,
        ),
        { kind: 'create', count: 2 },
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
    });
  });

  it('correlates PATCH detail ID captured before dispatch and requires DELETE 204 empty', () => {
    expect(
      parseAmmaAgentsMutationResponse(ammaAgentsUpdateId, response(updateResult, 200), {
        kind: 'update',
        id: agentId,
      }),
    ).toMatchObject({ outcome: 'success', value: updateResult });
    expect(
      parseAmmaAgentsMutationResponse(
        ammaAgentsUpdateId,
        response({ ...updateResult, id: secondAgentId }, 200),
        { kind: 'update', id: agentId },
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
    });
    expect(
      parseAmmaAgentsMutationResponse(ammaAgentsDeleteId, response(undefined, 204)),
    ).toMatchObject({
      outcome: 'success',
    });
    expect(parseAmmaAgentsMutationResponse(ammaAgentsDeleteId, response({}, 200))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME' },
    });
  });

  it('uses only the account CRM transport, never target URLs, and redacts secret-bearing failures', async () => {
    const captures: TransportRequest[] = [];
    const composition = composeAmmaAgentsMutation(
      generatedRegistry,
      {
        request: (request, observer) => {
          captures.push(request);
          observer?.onDispatch();
          return Promise.resolve(response(updateResult, 200));
        },
      },
      policy,
    );
    const handlers = createAmmaAgentsMutationWorkflowHandlers(
      {
        request: (request, observer) => {
          captures.push(request);
          observer?.onDispatch();
          return Promise.resolve(
            response({ ...updateResult, description: 'secret-value-123456' }, 200),
          );
        },
      },
      policy,
      composition.registry,
    );
    const operation = composition.registry.operations[ammaAgentsUpdateId];
    if (operation === undefined) throw new Error('update operation missing');
    const args: Record<string, unknown> = {
      id: agentId,
      body: {
        mcp: {
          url: 'https://mcp.example.test/replacement',
          headers: { 'X-Key': 'secret-value-123456' },
        },
      },
    };
    const outputPromise = handlers[ammaAgentsUpdateId]?.({
      operation,
      arguments: args,
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    args['id'] = secondAgentId;
    const output = await outputPromise;
    expect(output).toMatchObject({ dispatched: true, result: { outcome: 'success' } });
    expect(captures[0]).toMatchObject({ path: `/api/v4/amma/agents/${agentId}` });
    expect(JSON.stringify(output)).not.toContain('secret-value-123456');
  });

  it('rejects credentials, private/local hosts, explicit ports and unallowlisted origins before dispatch', () => {
    for (const url of [
      'http://mcp.example.test/tool',
      'https://user:pass@mcp.example.test/tool',
      'https://mcp.example.test:8443/tool',
      'https://127.0.0.1/tool',
      'https://10.0.0.1/tool',
      'https://[::1]/tool',
      'https://mcp.internal/tool',
      'https://other.example.test/tool',
    ]) {
      expect(() =>
        compileAmmaAgentsMutationRequest(
          ammaAgentsUpdateId,
          { id: agentId, body: { mcp: { url } } },
          account.identity.accountId,
          signal,
          undefined,
          policy,
        ),
      ).toThrow();
    }
    expect(() =>
      compileAmmaAgentsMutationRequest(
        ammaAgentsCreateId,
        {
          body: [
            {
              name: 'Booking assistant',
              description: 'Checks appointments',
              system_prompt: 'You are a booking assistant.',
              avatar: 'https://other.example.test/avatar.png',
              mcp: { url: 'https://mcp.example.test/booking' },
            },
          ],
        },
        account.identity.accountId,
        signal,
        undefined,
        policy,
      ),
    ).toThrow(/allowlist/iu);
    expect(() =>
      compileAmmaAgentsMutationRequest(
        ammaAgentsUpdateId,
        {
          id: agentId,
          body: {
            mcp: {
              url: 'https://mcp.example.test/booking',
              headers: { Authorization: 'short' },
            },
          },
        },
        account.identity.accountId,
        signal,
        undefined,
        policy,
      ),
    ).toThrow(/safely redacted/iu);
  });
});
