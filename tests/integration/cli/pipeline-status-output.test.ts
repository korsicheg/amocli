import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CLI_LIMITS, runCli } from '../../../src/cli/index.js';
import { serializeResult, successResult } from '../../../src/contracts/index.js';
import { createRuntime } from '../../../src/runtime/index.js';

const operationId = '["amocrm","crm","GET","/api/v4/leads/pipelines"]';

describe('pipeline status output', () => {
  it('compacts an oversized UTF-8 pipeline list from the real runtime without losing statuses', async () => {
    await mkdir(join(process.cwd(), 'test-output'), { recursive: true });
    const directory = await mkdtemp(join(process.cwd(), 'test-output', 'pipelines-'));
    const pipelines = Array.from({ length: 23 }, (_, p) => ({
      id: p + 1,
      name: `Pipeline № ${p + 1}`,
      sort: p,
      is_main: p === 0,
      account_id: 456,
      _links: { self: { href: `https://example.amocrm.ru/api/v4/leads/pipelines/${p + 1}` } },
      _embedded: {
        statuses: Array.from({ length: 12 }, (_, s) => ({
          id: p * 100 + s + 1,
          pipeline_id: p + 1,
          name: `Stage № ${s + 1}`,
          sort: s,
          color: '#fffeb2',
          type: 0,
          is_editable: true,
          account_id: 456,
          _links: {
            self: {
              href: `https://example.amocrm.ru/api/v4/leads/pipelines/${p + 1}/statuses/${p * 100 + s + 1}`,
            },
          },
        })),
      },
    }));
    try {
      let requests = 0;
      const runtime = await createRuntime({
        environment: {
          AMOCRM_ACCOUNT_ID: '456',
          AMOCRM_SUBDOMAIN: 'example',
          AMOCRM_TOKEN: 'test-token',
        },
        stateDirectory: directory,
        fetch: () => {
          requests++;
          return Promise.resolve(
            new Response(JSON.stringify({ _embedded: { pipelines } }), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            }),
          );
        },
      });
      const result = await runCli(['pipelines', 'list'], { executor: runtime.executor });
      expect(result.exitCode, result.stdout ?? result.stderr).toBe(0);
      expect(requests).toBe(1);
      expect(Buffer.byteLength(result.stdout!, 'utf8')).toBeLessThanOrEqual(
        CLI_LIMITS.maxOutputBytes,
      );
      const output = JSON.parse(result.stdout!) as {
        value: {
          _embedded: {
            pipelines: Array<{
              id: number;
              name: string;
              __truncated: boolean;
              _embedded: {
                statuses: Array<{
                  id: number;
                  name: string;
                  pipeline_id: number;
                  __truncated: boolean;
                }>;
              };
            }>;
          };
        };
      };
      expect(output.value._embedded.pipelines).toHaveLength(23);
      for (let p = 0; p < 23; p++) {
        const pipeline = output.value._embedded.pipelines[p]!;
        expect(pipeline).toMatchObject({
          id: p + 1,
          name: `Pipeline № ${p + 1}`,
          __truncated: true,
        });
        expect(pipeline._embedded.statuses).toHaveLength(12);
        for (let s = 0; s < 12; s++) {
          expect(pipeline._embedded.statuses[s]).toMatchObject({
            id: p * 100 + s + 1,
            name: `Stage № ${s + 1}`,
            pipeline_id: p + 1,
            __truncated: true,
          });
        }
      }
      expect(result.stdout).not.toContain('"_links"');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('preserves nested statuses through the real runtime and CLI while redacting sensitive data', async () => {
    await mkdir(join(process.cwd(), 'test-output'), { recursive: true });
    const directory = await mkdtemp(join(process.cwd(), 'test-output', 'pipelines-'));
    const requests: string[] = [];
    const status = {
      id: 142,
      name: 'Qualified',
      sort: 10,
      is_editable: true,
      pipeline_id: 123,
      color: '#fffeb2',
      type: 0,
      account_id: 456,
      _links: {
        self: { href: 'https://example.amocrm.ru/api/v4/leads/pipelines/123/statuses/142' },
      },
      access_token: 'test-secret',
    };
    try {
      const runtime = await createRuntime({
        environment: {
          AMOCRM_ACCOUNT_ID: '456',
          AMOCRM_SUBDOMAIN: 'example',
          AMOCRM_TOKEN: 'synthetic-runtime-token',
        },
        stateDirectory: directory,
        fetch: (input) => {
          requests.push(new URL(input).pathname);
          return Promise.resolve(
            new Response(
              JSON.stringify({
                _embedded: {
                  pipelines: [
                    {
                      id: 123,
                      name: 'Sales',
                      sort: 1,
                      is_main: true,
                      is_unsorted_on: false,
                      is_archive: false,
                      account_id: 456,
                      _embedded: { statuses: [status] },
                    },
                  ],
                },
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            ),
          );
        },
      });
      const result = await runCli(['pipelines', 'list'], { executor: runtime.executor });
      expect(requests).toEqual(['/api/v4/leads/pipelines']);
      expect(result.exitCode, result.stdout ?? result.stderr).toBe(0);
      const parsed = JSON.parse(result.stdout ?? '') as {
        value: { _embedded: { pipelines: Array<{ _embedded: { statuses: unknown[] } }> } };
      };
      expect(parsed.value._embedded.pipelines[0]?._embedded.statuses[0]).toMatchObject({
        id: 142,
        name: 'Qualified',
        pipeline_id: 123,
        _links: { self: { href: status._links.self.href } },
        access_token: '[REDACTED]',
      });
      expect(result.stdout).not.toContain('test-secret');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('retains depth, entry, string, and total byte limits during serialization', () => {
    const value = {
      deep: {
        a: { b: { c: { d: { e: { f: { g: { retained: 'yes', beyond: { hidden: 'no' } } } } } } } },
      },
      entries: Array.from({ length: 33 }, (_, index) => index),
      properties: Object.fromEntries(
        Array.from({ length: 33 }, (_, index) => [`key${index}`, index]),
      ),
      text: 'x'.repeat(2049),
    };
    const parsed = (
      JSON.parse(serializeResult(successResult(operationId, value))) as { value: typeof value }
    ).value;
    expect(parsed.deep.a.b.c.d.e.f.g).toEqual({ retained: 'yes', beyond: '[TRUNCATED]' });
    expect(parsed.entries).toEqual([
      ...Array.from({ length: 32 }, (_, index) => index),
      '[TRUNCATED]',
    ]);
    expect(parsed.properties).toEqual({
      ...Object.fromEntries(Array.from({ length: 32 }, (_, index) => [`key${index}`, index])),
      __truncated: true,
    });
    expect(parsed.text).toBe(`${'x'.repeat(2048)}[TRUNCATED]`);
    const large = Array.from({ length: 32 }, () => 'x'.repeat(2048));
    expect(() => serializeResult(successResult(operationId, large))).toThrow(
      'serialized result exceeds safe size limit',
    );
  });

  it('marks omitted statuses when even essential fields exceed the byte budget', async () => {
    const pipelines = Array.from({ length: 32 }, (_, p) => ({
      id: p + 1,
      name: `Pipeline ${p}`,
      _embedded: {
        statuses: Array.from({ length: 32 }, (_, s) => ({
          id: p * 100 + s + 1,
          pipeline_id: p + 1,
          name: 'é'.repeat(2048),
        })),
      },
    }));
    const executor = {
      execute: () => Promise.resolve(successResult(operationId, { _embedded: { pipelines } })),
    };
    const result = await runCli(['pipelines', 'list'], { executor });
    expect(result.exitCode).toBe(0);
    expect(Buffer.byteLength(result.stdout!, 'utf8')).toBeLessThanOrEqual(
      CLI_LIMITS.maxOutputBytes,
    );
    const value = (
      JSON.parse(result.stdout!) as {
        value: {
          __truncated: boolean;
          _embedded: {
            __truncated: boolean;
            pipelines: Array<{
              id: number;
              _embedded: {
                __truncated: boolean;
                statuses: Array<{ id: number; pipeline_id: number; name: string }>;
              };
            }>;
          };
        };
      }
    ).value;
    expect(value.__truncated).toBe(true);
    expect(value._embedded.__truncated).toBe(true);
    expect(value._embedded.pipelines).toHaveLength(32);
    expect(value._embedded.pipelines[0]?._embedded.__truncated).toBe(true);
    expect(value._embedded.pipelines[0]!._embedded.statuses.length).toBeLessThan(32);
    expect(value._embedded.pipelines[0]?._embedded.statuses[0]).toMatchObject({
      id: 1,
      pipeline_id: 1,
      name: `${'é'.repeat(128)}[TRUNCATED]`,
    });
  });

  it('first removes links without dropping other fields', async () => {
    const pipelines = Array.from({ length: 20 }, (_, id) => ({
      id: id + 1,
      name: `Pipeline ${id}`,
      sort: id,
      _links: { self: { href: `https://example.amocrm.ru/${'x'.repeat(1900)}` } },
      _embedded: {
        statuses: Array.from({ length: 3 }, (_, s) => ({
          id: id * 10 + s + 1,
          pipeline_id: id + 1,
          name: `Stage ${s}`,
          color: '#ffffff',
          _links: { self: { href: `https://example.amocrm.ru/${'x'.repeat(1900)}` } },
        })),
      },
    }));
    const result = await runCli(['pipelines', 'list'], {
      executor: {
        execute: () => Promise.resolve(successResult(operationId, { _embedded: { pipelines } })),
      },
    });
    expect(result.exitCode).toBe(0);
    const parsed = JSON.parse(result.stdout!) as {
      value: {
        _embedded: {
          pipelines: Array<{
            sort: number;
            __truncated: boolean;
            _embedded: { statuses: Array<{ color: string; __truncated: boolean }> };
          }>;
        };
      };
    };
    expect(parsed.value._embedded.pipelines[0]).toMatchObject({ sort: 0, __truncated: true });
    expect(parsed.value._embedded.pipelines[0]?._embedded.statuses[0]).toMatchObject({
      color: '#ffffff',
      __truncated: true,
    });
    expect(result.stdout).not.toContain('"_links"');
  });

  it('does not compact oversized outputs for other commands', async () => {
    const usersId = '["amocrm","crm","GET","/api/v4/users"]';
    const users = Array.from({ length: 32 }, (_, id) => ({ id, name: 'é'.repeat(2048) }));
    const result = await runCli(['users', 'list'], {
      executor: {
        execute: () => Promise.resolve(successResult(usersId, { _embedded: { users } })),
      },
    });
    expect(result.exitCode).toBe(4);
    expect(result.stderr).toContain('Output exceeds the safe size limit');
  });
});
