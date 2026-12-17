import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createJiti } from 'jiti';
import { guardedFetch, runAccount, runSequential, validateConfig } from './readonly.mjs';

const { Response } = globalThis;
const jiti = createJiti(import.meta.url);
const { runCliAsync } = await jiti.import('../../src/cli/index.ts');
const { createRuntime } = await jiti.import('../../src/runtime/index.ts');

test('real CLI and runtime with synthetic responses, including missing stages', async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'amocli-readonly-test-')));
  try {
    const tokenFile = join(dir, 'token');
    await writeFile(tokenFile, 'synthetic-token', { mode: 0o600 });
    const account = { name: 'Synthetic', accountId: '123', subdomain: 'synthetic', tokenFile };
    const paths = [];
    const fetch = async (input, init) => {
      assert.equal(init.redirect, 'error');
      const url = new URL(input);
      paths.push(url.pathname);
      const values = {
        '/api/v4/account': { id: 123, name: 'Different remote name', subdomain: 'synthetic' },
        '/api/v4/leads/pipelines': {
          _embedded: {
            pipelines: [
              { id: 5, _embedded: { statuses: [{ id: 6 }] } },
              { id: 7, _embedded: { statuses: [{ id: 9 }] } },
            ],
          },
        },
        '/api/v4/leads': { _embedded: { leads: [{ id: 8 }] } },
        '/api/v4/leads/8': { id: 8, account_id: 123, pipeline_id: 7, status_id: 9 },
        '/api/v4/tasks': { _embedded: { tasks: [{ id: 10, account_id: 123 }] } },
        '/api/v4/leads/pipelines/7/statuses': { _embedded: { statuses: [] } },
      };
      if (url.pathname === '/api/v4/leads/pipelines/7/statuses/9')
        return new Response(null, { status: 404 });
      assert.ok(Object.hasOwn(values, url.pathname));
      return Response.json(values[url.pathname]);
    };
    const checks = await runAccount(account, {
      runCliAsync,
      createRuntime,
      stateDirectory: dir,
      fetch,
    });
    assert.ok(checks.includes('statuses-get:missing-reference'));
    assert.ok(checks.includes('leads-get'));
    assert.ok(checks.includes('status-in-list:missing-reference'));
    assert.equal(paths.length, 7);
    const outcome = await runSequential([account, account], async () => checks);
    assert.equal(outcome.status, 'incomplete');
    assert.equal(outcome.accounts.length, 2);
    const fetchWithStage = async (input, init) => {
      const path = new URL(input).pathname;
      if (path === '/api/v4/leads/pipelines/7/statuses')
        return Response.json({ _embedded: { statuses: [{ id: 9 }] } });
      if (path === '/api/v4/leads/pipelines/7/statuses/9') return Response.json({ id: 9 });
      return fetch(input, init);
    };
    const complete = await runAccount(account, {
      runCliAsync,
      createRuntime,
      stateDirectory: dir,
      fetch: fetchWithStage,
    });
    assert.ok(complete.includes('statuses-get'));
    const compact = await runAccount(account, {
      runCliAsync,
      createRuntime,
      stateDirectory: dir,
      fetch: (input, init) =>
        new URL(input).pathname === '/api/v4/leads/pipelines'
          ? Response.json({
              _embedded: {
                pipelines: [{ id: 7, _embedded: { statuses: [{ id: 9, __truncated: true }] } }],
              },
            })
          : fetchWithStage(input, init),
    });
    assert.ok(compact.includes('pipelines:compact'));
    assert.ok(compact.includes('statuses-get'));
    for (const [path, body, expectedStep] of [
      [
        '/api/v4/leads/pipelines',
        { _embedded: { pipelines: [{ id: 7, _embedded: { statuses: ['[TRUNCATED]'] } }] } },
        'pipelines-list',
      ],
      [
        '/api/v4/leads/pipelines',
        {
          _embedded: {
            pipelines: [{ id: 7, _embedded: { statuses: [{ __truncated: true }] } }],
          },
        },
        'pipelines-list',
      ],
      ['/api/v4/leads/8', { id: 8, account_id: 999, pipeline_id: 7, status_id: 9 }, 'leads-get'],
      ['/api/v4/tasks', { _embedded: { tasks: [{ id: 10, account_id: 999 }] } }, 'tasks-list'],
    ]) {
      const result = await runSequential([account], (item) =>
        runAccount(item, {
          runCliAsync,
          createRuntime,
          stateDirectory: dir,
          fetch: (input, init) =>
            new URL(input).pathname === path ? Response.json(body) : fetchWithStage(input, init),
        }),
      );
      assert.equal(result.status, 'failed');
      assert.equal(result.failedStep, expectedStep);
    }
    let upstreamCalls = 0;
    const failed = await runSequential([account], (item) =>
      runAccount(item, {
        runCliAsync,
        createRuntime,
        stateDirectory: dir,
        fetch: (input, init) => {
          if (new URL(input).pathname === '/api/v4/leads/pipelines/7/statuses/9') {
            upstreamCalls++;
            return new Response(null, { status: 500 });
          }
          return fetchWithStage(input, init);
        },
      }),
    );
    assert.equal(failed.status, 'failed');
    assert.equal(failed.failedStep, 'statuses-get');
    assert.equal(upstreamCalls, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('guard blocks methods, hosts, paths, query bypasses and redirects', async () => {
  const origin = 'https://synthetic.amocrm.ru';
  let count = 0;
  const delegate = async () => {
    count++;
    return new Response(null, { status: 204 });
  };
  for (const [url, init] of [
    [`${origin}/api/v4/leads?limit=1`, { method: 'POST', redirect: 'manual' }],
    ['https://evil.example/api/v4/leads?limit=1', { method: 'GET', redirect: 'manual' }],
    [`${origin}/api/v4/tasks?limit=1`, { method: 'GET', redirect: 'manual' }],
    [`${origin}/api/v4/leads?limit=2`, { method: 'GET', redirect: 'manual' }],
    [`${origin}/api/v4/leads?limit=1&limit=1`, { method: 'GET', redirect: 'manual' }],
    [`${origin}/api/v4/leads?limit=1`, { method: 'GET', redirect: 'follow' }],
  ]) {
    const guard = guardedFetch(origin, '/api/v4/leads', delegate);
    await assert.rejects(guard.fetch(url, init));
    assert.equal(guard.violated(), true);
  }
  assert.equal(count, 0);
  const once = guardedFetch(origin, '/api/v4/account', delegate);
  await once.fetch(`${origin}/api/v4/account`, { method: 'GET', redirect: 'manual' });
  await assert.rejects(
    once.fetch(`${origin}/api/v4/account`, { method: 'GET', redirect: 'manual' }),
  );
  assert.equal(count, 1);
  assert.equal(once.violated(), true);
  const redirect = guardedFetch(
    origin,
    '/api/v4/account',
    async () => new Response(null, { status: 302, headers: { location: '/api/v4/account' } }),
  );
  await assert.rejects(
    redirect.fetch(`${origin}/api/v4/account`, { method: 'GET', redirect: 'manual' }),
  );
  assert.equal(redirect.violated(), true);
});

test('pilot failure stops remaining accounts and output does not contain errors', async () => {
  let calls = 0;
  const result = await runSequential([{}, {}, {}], async () => {
    calls++;
    throw new Error('private data');
  });
  assert.equal(calls, 1);
  assert.deepEqual(result, {
    status: 'failed',
    accounts: [],
    failedAccount: 1,
    failedStep: 'unknown',
  });
});

test('config rejects invalid and duplicate bindings', () => {
  const item = {
    name: 'Synthetic',
    accountId: '123',
    subdomain: 'synthetic',
    tokenFile: '/outside/token',
  };
  assert.equal(validateConfig([item]).length, 1);
  assert.throws(() => validateConfig([item, item]));
  assert.throws(() => validateConfig([{ ...item, subdomain: 'evil.example' }]));
  assert.throws(() => validateConfig([{ ...item, token: 'secret' }]));
});
