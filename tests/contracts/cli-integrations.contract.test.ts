import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';
import { INTEGRATION_ROUTES } from '../../src/cli/route-families/integrations.js';
import { composeOperationRegistry } from '../../src/operations/index.js';
import { generatedRegistry } from '../../src/registry/index.js';
import { validateJsonValue } from '../../src/registry/validator.js';
import { OperationIdSchema, errorResult, ERROR_CODES } from '../../src/contracts/index.js';
import { executorError } from '../../src/executor/index.js';
import { isDispatchableOperation } from '../../src/contracts/operation.js';

const uuid = '12345678-1234-1234-1234-123456789abc';
const samples: Record<string, unknown> = {
  'webhooks.list': {},
  'webhooks.subscribe': {
    body: { destination: 'https://example.test/hook', settings: ['add_lead'] },
  },
  'webhooks.unsubscribe': { body: { destination: 'https://example.test/hook' } },
  'widgets.list': {},
  'widgets.get': { widget_code: 'example' },
  'widgets.install': { widget_code: 'example', body: {} },
  'widgets.uninstall': { widget_code: 'example' },
  'ai-agents.list': {},
  'ai-agents.get': { id: uuid },
  'ai-agents.create': {
    body: [
      {
        name: 'Example',
        description: 'Example',
        system_prompt: 'Example',
        mcp: { url: 'https://example.test/mcp' },
      },
    ],
  },
  'ai-agents.update': { id: uuid, body: { name: 'Example' } },
  'ai-agents.delete': { id: uuid },
  'talks.get': { id: 123 },
  'talks.close': { id: 123, body: {} },
  'calls.create': {
    body: [{ direction: 'inbound', duration: 10, source: 'example', phone: '123' }],
  },
  'short-links.create': {
    body: [{ url: 'https://example.test/', metadata: { entity_type: 'contacts', entity_id: 123 } }],
  },
  'salesbot.continue': { bot_type: 'salesbot', bot_id: 123, continue_id: 456, body: {} },
};

describe('integration and communication routes', () => {
  it('covers exactly the callable operations in all seven families', () => {
    const registry = composeOperationRegistry(generatedRegistry);
    const families = new Set(INTEGRATION_ROUTES.map(([group]) => group));
    const effective = Object.values(registry.operations)
      .filter(
        ({ metadata, dispatchable }) =>
          families.has(metadata.family as (typeof INTEGRATION_ROUTES)[number][0]) &&
          metadata.scope === 'included' &&
          dispatchable &&
          ['implemented', 'custom-workflow'].includes(metadata.implementation) &&
          isDispatchableOperation(metadata),
      )
      .map(({ metadata }) => metadata.id)
      .sort();
    expect(INTEGRATION_ROUTES.map(([, , id]) => id).sort()).toEqual(effective);
  });
  it('discovers the seven resource families', () => {
    const root = JSON.parse(runCli(['--help', '--json']).stdout ?? '') as {
      commands: { name: string }[];
    };
    for (const name of [
      'webhooks',
      'widgets',
      'ai-agents',
      'talks',
      'calls',
      'short-links',
      'salesbot',
    ]) {
      expect(root.commands.map((command) => command.name)).toContain(name);
    }
  });
  it('passes schema-valid complete inputs and policy identically to canonical calls', async () => {
    const registry = composeOperationRegistry(generatedRegistry);
    for (const [group, action, id] of INTEGRATION_ROUTES) {
      const input = samples[`${group}.${action}`];
      expect(
        validateJsonValue(input, registry.operations[id]!.request.inputSchema).success,
        `${group} ${action}`,
      ).toBe(true);
      const calls: unknown[] = [];
      const executor = {
        execute: (request: unknown) => {
          calls.push(request);
          return Promise.resolve({
            version: 1 as const,
            operationId: OperationIdSchema.parse(id),
            outcome: 'success' as const,
            value: {},
          });
        },
      };
      const readFile = () => Promise.resolve(JSON.stringify(input));
      for (const policy of [[], ['--confirm'], ['--dry-run']]) {
        const canonical = await runCli(['call', id, '--input', 'synthetic.json', ...policy], {
          executor,
          readFile,
        });
        const preferred = await runCli([group, action, '--input', 'synthetic.json', ...policy], {
          executor,
          readFile,
        });
        expect(preferred, `${group} ${action}`).toEqual(canonical);
        expect(preferred.exitCode, `${group} ${action}`).toBe(0);
        expect(calls.at(-1), `${group} ${action}`).toEqual(calls.at(-2));
        expect(calls.at(-1)).toMatchObject({ operationId: id, arguments: input });
      }
    }
  });
  it('describes feature prerequisites and protected effects without invented positional arguments', () => {
    for (const [group, action, id] of INTEGRATION_ROUTES) {
      const help = runCli([group, action, '--help', '--json']);
      const document = JSON.parse(help.stdout ?? '') as {
        arguments: unknown[];
        summary: string;
        effects: { type: string; confirmationRequired: boolean }[];
      };
      expect(document.arguments, `${group} ${action}`).toEqual([]);
      const operation = composeOperationRegistry(generatedRegistry).operations[id]!;
      expect(document.effects[0]?.confirmationRequired, `${group} ${action}`).toBe(
        operation.metadata.risk.effect !== 'read' || group === 'salesbot',
      );
      if (group === 'ai-agents') expect(document.summary).toMatch(/feature/i);
      expect(runCli([group, action, '--help']).stdout).toContain(document.summary);
    }
  });
  it('preserves capability and confirmation denials', async () => {
    for (const [group, action] of [
      ['ai-agents', 'get'],
      ['webhooks', 'subscribe'],
    ] as const) {
      const id = INTEGRATION_ROUTES.find(([g, a]) => g === group && a === action)![2];
      const executor = {
        execute: () =>
          Promise.resolve(
            errorResult(
              OperationIdSchema.parse(id),
              executorError(ERROR_CODES.POLICY_DENIED, 'never'),
            ),
          ),
      };
      const readFile = () => Promise.resolve(JSON.stringify(samples[`${group}.${action}`]));
      const preferred = await runCli([group, action, '--input', 'synthetic.json'], {
        executor,
        readFile,
      });
      const canonical = await runCli(['call', id, '--input', 'synthetic.json'], {
        executor,
        readFile,
      });
      expect(preferred).toEqual(canonical);
      expect(preferred.exitCode).toBe(1);
      expect(preferred.stdout).toContain('POLICY_DENIED');
    }
  });
  it('advertises actions in help and completion without reading input or creating a runtime', async () => {
    const runtimeFactory = () => {
      throw new Error('unexpected runtime');
    };
    for (const [group, action] of INTEGRATION_ROUTES) {
      const help = await runCli([group, '--help', '--json'], { runtimeFactory });
      const document = JSON.parse(help.stdout ?? '') as { commands: { name: string }[] };
      expect(document.commands.map(({ name }) => name)).toContain(action);
      for (const shell of ['bash', 'zsh', 'fish']) {
        const completion = runCli(['completion', shell]).stdout ?? '';
        expect(completion).toContain(group);
        expect(completion).toContain(action);
      }
    }
  });
  it('rejects malformed or mixed input without exposing supplied values or dispatching', async () => {
    let calls = 0;
    const runtimeFactory = () => {
      calls++;
      throw new Error('unexpected runtime');
    };
    const bad = await runCli(['webhooks', 'subscribe', '--stdin'], {
      runtimeFactory,
      stdin: (async function* () {
        yield await Promise.resolve('{"token":"synthetic-secret"');
      })(),
    });
    expect(bad.exitCode).toBe(2);
    expect(`${bad.stdout ?? ''}${bad.stderr ?? ''}`).not.toContain('synthetic-secret');
    const mixed = await runCli(['widgets', 'install', '--stdin', '--input', 'synthetic.json'], {
      runtimeFactory,
    });
    expect(mixed.exitCode).toBe(2);
    expect(calls).toBe(0);
  });
});
