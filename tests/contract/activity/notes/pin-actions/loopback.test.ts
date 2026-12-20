import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../../src/account/index.js';
import type { CredentialMaterial, CredentialProvider } from '../../../../../src/contracts/index.js';
import { createOperationExecutor } from '../../../../../src/executor/index.js';
import {
  entityNotesPinId,
  entityNotesUnpinId,
  composeNotePinActions,
} from '../../../../../src/operations/activity/notes/pin-actions/index.js';
import { generatedRegistry } from '../../../../../src/registry/generated/registry.js';
import { SafeHttpTransport, type FetchImplementation } from '../../../../../src/transport/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });

class SyntheticCredentialProvider implements CredentialProvider {
  describe() {
    return {
      providerType: 'out-of-band' as const,
      name: 'notes-pin-actions-loopback',
      audiences: ['crm-service' as const],
    };
  }

  getCredential(): Promise<CredentialMaterial> {
    return Promise.resolve({
      audience: 'crm-service',
      scheme: 'bearer',
      secret: 'notes-pin-actions-loopback-token',
    });
  }
}

type CapturedRequest = {
  readonly method: string;
  readonly url: string;
  readonly accept: string | undefined;
  readonly authorization: string | undefined;
  readonly contentType: string | undefined;
  readonly body: string;
};

function captureRequest(request: IncomingMessage): Promise<CapturedRequest> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () =>
      resolve({
        method: request.method ?? '',
        url: request.url ?? '',
        accept: request.headers.accept,
        authorization: request.headers.authorization,
        contentType: request.headers['content-type'],
        body: Buffer.concat(chunks).toString('utf8'),
      }),
    );
    request.on('error', reject);
  });
}

function startLoopback(
  handler: (request: IncomingMessage, response: ServerResponse) => void,
): Promise<{ readonly server: ReturnType<typeof createServer>; readonly port: number }> {
  return new Promise((resolve) => {
    const server = createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') throw new Error('loopback bind failed');
      resolve({ server, port: address.port });
    });
  });
}

describe('note pin action production loopback', () => {
  it('enforces confirmation and dispatches exact bodyless pin/unpin requests', async () => {
    const captures: CapturedRequest[] = [];
    const loopback = await startLoopback((request, response) => {
      void captureRequest(request).then((captured) => {
        captures.push(captured);
        if (captured.url.endsWith('/pin')) {
          response.writeHead(204);
          response.end();
          return;
        }
        response.writeHead(204);
        response.end();
      });
    });
    const fetchImplementation: FetchImplementation = async (input, init) => {
      const target = new URL(input);
      return fetch(`http://127.0.0.1:${loopback.port}${target.pathname}${target.search}`, init);
    };
    const transport = new SafeHttpTransport({
      account,
      credentials: new SyntheticCredentialProvider(),
      fetch: fetchImplementation,
      lockDirectory: join(
        process.cwd(),
        'test-output',
        't13e-notes-pin-actions-loopback',
        randomUUID(),
      ),
    });
    const composition = composeNotePinActions(generatedRegistry, transport);
    const executor = createOperationExecutor({
      account,
      registry: composition.registry,
      transport,
      customWorkflowHandlers: composition.customWorkflowHandlers,
      mutationFieldExtractors: composition.mutationFieldExtractors,
      now: () => 0,
      createCorrelationId: () => 't13e-notes-pin-actions-correlation',
    });

    try {
      const unconfirmed = await executor.execute({
        operationId: entityNotesPinId,
        arguments: { entity_type: 'leads', id: 101 },
      });
      expect(unconfirmed).toMatchObject({
        outcome: 'error',
        error: { code: 'POLICY_DENIED', details: { reason: 'confirmation-required' } },
      });
      expect(captures).toHaveLength(0);

      const pin = await executor.execute({
        operationId: entityNotesPinId,
        confirmationProvided: true,
        arguments: { entity_type: 'leads', id: 101 },
      });
      const unpin = await executor.execute({
        operationId: entityNotesUnpinId,
        confirmationProvided: true,
        arguments: { entity_type: 'leads', id: 101 },
      });

      expect(pin).toMatchObject({ outcome: 'success' });
      expect(unpin).toMatchObject({ outcome: 'success' });
      expect(captures).toEqual([
        {
          method: 'POST',
          url: '/api/v4/leads/notes/101/pin',
          accept: 'application/json',
          authorization: 'Bearer notes-pin-actions-loopback-token',
          contentType: undefined,
          body: '',
        },
        {
          method: 'POST',
          url: '/api/v4/leads/notes/101/unpin',
          accept: 'application/json',
          authorization: 'Bearer notes-pin-actions-loopback-token',
          contentType: undefined,
          body: '',
        },
      ]);
    } finally {
      loopback.server.close();
      await once(loopback.server, 'close');
    }
  });
});
