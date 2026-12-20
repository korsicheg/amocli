import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import type { CredentialMaterial, CredentialProvider } from '../../../../src/contracts/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import {
  widgetsGetByCodeId,
  widgetsInstallId,
  widgetsListId,
  widgetsUninstallId,
  composeWidgets,
} from '../../../../src/operations/integrations/widgets/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { SafeHttpTransport, type FetchImplementation } from '../../../../src/transport/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });

class SyntheticCredentialProvider implements CredentialProvider {
  describe() {
    return {
      providerType: 'out-of-band' as const,
      name: 'widgets-loopback',
      audiences: ['crm-service' as const],
    };
  }

  getCredential(): Promise<CredentialMaterial> {
    return Promise.resolve({
      audience: 'crm-service',
      scheme: 'bearer',
      secret: 'widgets-loopback-token',
    });
  }
}

type CapturedRequest = {
  readonly method: string;
  readonly url: string;
  readonly authorization: string | undefined;
  readonly accept: string | undefined;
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
        authorization: request.headers.authorization,
        accept: request.headers.accept,
        contentType: request.headers['content-type'],
        body: Buffer.concat(chunks).toString('utf8'),
      }),
    );
    request.on('error', reject);
  });
}

function startLoopback(
  captures: CapturedRequest[],
): Promise<{ readonly server: ReturnType<typeof createServer>; readonly port: number }> {
  return new Promise((resolve) => {
    let responseNumber = 0;
    const server = createServer((request, response) => {
      void captureRequest(request).then((captured) => {
        captures.push(captured);
        responseNumber += 1;
        if (responseNumber === 1) {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(
            JSON.stringify({
              _embedded: { widgets: [{ id: 7, code: 'demo_widget', is_active_in_account: true }] },
              _links: {},
              _page: 2,
            }),
          );
          return;
        }
        if (responseNumber === 2) {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ id: 7, code: 'demo_widget', settings: null }));
          return;
        }
        if (responseNumber === 3) {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ id: 7, code: 'demo_widget', is_active_in_account: true }));
          return;
        }
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ _embedded: {}, _links: {} }));
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') throw new Error('loopback bind failed');
      resolve({ server, port: address.port });
    });
  });
}

function fetchThroughLoopback(port: number): FetchImplementation {
  return async (input, init) => {
    const target = new URL(input);
    return fetch(`http://127.0.0.1:${port}${target.pathname}${target.search}`, init);
  };
}

describe('widget production workflow loopback', () => {
  it('dispatches all four routes through SafeHttpTransport and enforces mutation confirmation', async () => {
    const captures: CapturedRequest[] = [];
    const loopback = await startLoopback(captures);
    const transport = new SafeHttpTransport({
      account,
      credentials: new SyntheticCredentialProvider(),
      fetch: fetchThroughLoopback(loopback.port),
      lockDirectory: join(process.cwd(), 'test-output', 't19b-widgets-loopback', randomUUID()),
    });
    const composition = composeWidgets(generatedRegistry, transport);
    const executor = createOperationExecutor({
      account,
      registry: composition.registry,
      mutationFieldExtractors: composition.mutationFieldExtractors,
      transport,
      customWorkflowHandlers: composition.customWorkflowHandlers,
      now: () => 0,
      createCorrelationId: () => 'widgets-loopback-correlation',
    });

    try {
      const list = await executor.execute({
        operationId: widgetsListId,
        arguments: { page: 2, limit: 25 },
      });
      const get = await executor.execute({
        operationId: widgetsGetByCodeId,
        arguments: { widget_code: 'demo_widget' },
      });
      const deniedInstall = await executor.execute({
        operationId: widgetsInstallId,
        arguments: { widget_code: 'demo_widget', body: { enabled: true } },
      });
      const install = await executor.execute({
        operationId: widgetsInstallId,
        confirmationProvided: true,
        arguments: { widget_code: 'demo_widget', body: { enabled: true } },
      });
      const deniedUninstall = await executor.execute({
        operationId: widgetsUninstallId,
        arguments: { widget_code: 'demo_widget' },
      });
      const uninstall = await executor.execute({
        operationId: widgetsUninstallId,
        confirmationProvided: true,
        arguments: { widget_code: 'demo_widget' },
      });

      expect(list.outcome).toBe('success');
      expect(get.outcome).toBe('success');
      expect(deniedInstall).toMatchObject({
        outcome: 'error',
        error: { code: 'POLICY_DENIED' },
      });
      expect(install.outcome).toBe('success');
      expect(deniedUninstall).toMatchObject({
        outcome: 'error',
        error: { code: 'POLICY_DENIED' },
      });
      expect(uninstall.outcome).toBe('success');
      expect(captures).toEqual([
        {
          method: 'GET',
          url: '/api/v4/widgets?page=2&limit=25',
          authorization: 'Bearer widgets-loopback-token',
          accept: 'application/json',
          contentType: undefined,
          body: '',
        },
        {
          method: 'GET',
          url: '/api/v4/widgets/demo_widget',
          authorization: 'Bearer widgets-loopback-token',
          accept: 'application/json',
          contentType: undefined,
          body: '',
        },
        {
          method: 'POST',
          url: '/api/v4/widgets/demo_widget',
          authorization: 'Bearer widgets-loopback-token',
          accept: 'application/json',
          contentType: 'application/json',
          body: '{"enabled":true}',
        },
        {
          method: 'DELETE',
          url: '/api/v4/widgets/demo_widget',
          authorization: 'Bearer widgets-loopback-token',
          accept: 'application/json',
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
