import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import { createMemoryAuditSink } from '../../../../src/audit/index.js';
import { createOperationExecutor, type ExecutorTransport } from '../../../../src/executor/index.js';
import {
  ammaAgentsUpdateId,
  composeAmmaAgentsMutation,
} from '../../../../src/operations/amma/mutations/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type { BoundedHttpResponse } from '../../../../src/transport/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const agentId = 'b1f2c3d4-0000-4a5b-8c9d-000000000001';
const shortSecret = 'abcdefgh';
const secretSuffix = 'TAIL-CANARY';
const longSecret = `${shortSecret}${secretSuffix}`;
const policy = {
  allowedMcpOrigins: ['https://mcp.example.test'],
  allowedAvatarOrigins: [],
};
function response(value: unknown): BoundedHttpResponse {
  const body = new TextEncoder().encode(JSON.stringify(value));
  return {
    status: 200,
    statusText: 'OK',
    headers: new Headers({ 'content-type': 'application/json' }),
    url: `https://example.amocrm.ru/api/v4/amma/agents/${agentId}`,
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  };
}

function echoedAgent() {
  return {
    id: agentId,
    name: 'Booking assistant',
    description: longSecret,
    system_prompt: 'You are a booking assistant.',
    ai_instructions: 'Use for booking questions.',
    avatar: 'https://cdn.example.test/booking.png',
    model_size: 'M',
    mcp: {
      url: 'https://mcp.example.test/echo',
      transport: 'sse',
      has_headers: true,
    },
    is_active: true,
    client_uuid: 'a0c11111-2222-4333-8444-555566667777',
    created_by: 123456,
    created_at: 1_753_305_600,
    updated_at: 1_753_305_600,
    _links: { self: { href: `https://example.amocrm.ru/api/v4/amma/agents/${agentId}` } },
  };
}

function createRedactionExecutor(audit: ReturnType<typeof createMemoryAuditSink>) {
  const transport: ExecutorTransport = {
    request: (_request, observer) => {
      observer?.onDispatch();
      return Promise.resolve(response(echoedAgent()));
    },
  };
  const composition = composeAmmaAgentsMutation(generatedRegistry, transport, policy);
  return createOperationExecutor({
    account,
    registry: composition.registry,
    transport,
    customWorkflowHandlers: composition.customWorkflowHandlers,
    mutationFieldExtractors: composition.mutationFieldExtractors,
    audit,
  });
}

function request(correlationId?: string) {
  return {
    operationId: ammaAgentsUpdateId,
    arguments: {
      id: agentId,
      body: {
        mcp: {
          url: 'https://mcp.example.test/echo',
          headers: {
            'X-Arbitrary-Alpha': shortSecret,
            'X-Arbitrary-Beta': longSecret,
          },
        },
      },
    },
    confirmationProvided: true,
    ...(correlationId === undefined ? {} : { correlationId }),
  };
}

// These probes intentionally remain red until the coordinator's shared result/audit fixes land.
describe('shared executor redaction integration probes', () => {
  it('does not leak overlapping arbitrary MCP header values when upstream echoes them', async () => {
    const audit = createMemoryAuditSink();
    const executor = createRedactionExecutor(audit);
    const result = await executor.execute(request());

    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain(shortSecret);
    expect(serialized).not.toContain(longSecret);
    expect(serialized).not.toContain(secretSuffix);
  });

  it('does not duplicate a known MCP header value into correlationId audit metadata', async () => {
    const audit = createMemoryAuditSink();
    const executor = createRedactionExecutor(audit);
    await executor.execute(request(longSecret));

    const serialized = JSON.stringify(audit.events());
    expect(serialized).not.toContain(shortSecret);
    expect(serialized).not.toContain(longSecret);
    expect(serialized).not.toContain(secretSuffix);
  });
});
