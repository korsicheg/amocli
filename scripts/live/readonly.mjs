#!/usr/bin/env node
import { constants } from 'node:fs';
import { mkdtemp, open, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createJiti } from 'jiti';

const root = resolve(import.meta.dirname, '../..');
const within = (path, directory) => {
  const rel = relative(directory, path);
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
};
const id = (value) => {
  const n = typeof value === 'string' && /^[1-9]\d*$/u.test(value) ? Number(value) : value;
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
};
const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = () => {
  throw new Error('harness error');
};

export function validateConfig(value) {
  if (!Array.isArray(value) || value.length === 0) fail();
  const domains = new Set();
  return value.map((item) => {
    if (
      !record(item) ||
      Object.keys(item).sort().join(',') !== 'accountId,name,subdomain,tokenFile' ||
      typeof item.name !== 'string' ||
      !item.name.trim() ||
      id(item.accountId) === undefined ||
      typeof item.subdomain !== 'string' ||
      !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(item.subdomain) ||
      typeof item.tokenFile !== 'string' ||
      !isAbsolute(item.tokenFile) ||
      domains.has(item.subdomain)
    )
      fail();
    domains.add(item.subdomain);
    return { ...item, accountId: String(item.accountId) };
  });
}

async function assertExternalPath(path) {
  if (!isAbsolute(path)) fail();
  const canonical = await realpath(path);
  if (within(canonical, await realpath(root))) fail();
}

async function readPrivateConfig(path) {
  await assertExternalPath(path);
  const handle = await open(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  try {
    const stat = await handle.stat();
    if (
      !stat.isFile() ||
      (stat.mode & 0o077) !== 0 ||
      (typeof process.getuid === 'function' && stat.uid !== process.getuid())
    )
      fail();
    return await handle.readFile('utf8');
  } finally {
    await handle.close();
  }
}

// Every CLI invocation receives exactly one authorised concrete endpoint.
export function guardedFetch(origin, expectedPath, delegate = globalThis.fetch) {
  let violated = false;
  let count = 0;
  let status;
  const fetch = async (input, init = {}) => {
    try {
      const url = new URL(String(input));
      if (
        url.origin !== origin ||
        url.username ||
        url.password ||
        url.hash ||
        url.pathname !== expectedPath ||
        init.method !== 'GET' ||
        init.body != null ||
        !['manual', 'error'].includes(init.redirect)
      )
        fail();
      const keys = [...url.searchParams.keys()];
      if (expectedPath === '/api/v4/leads' || expectedPath === '/api/v4/tasks') {
        if (keys.length !== 1 || url.searchParams.getAll('limit').join() !== '1') fail();
      } else if (keys.length !== 0) fail();
      if (count !== 0) fail();
      count += 1;
      const response = await delegate(input, { ...init, redirect: 'error' });
      status = response.status;
      if (response.status >= 300 && response.status < 400) fail();
      return response;
    } catch (error) {
      // Network failures are operation failures, not boundary violations.
      if (error?.message === 'harness error') violated = true;
      throw error;
    }
  };
  return { fetch, violated: () => violated, count: () => count, status: () => status };
}

function valueOf(result) {
  if (result.exitCode !== 0 || typeof result.stdout !== 'string') fail();
  let parsed;
  try {
    parsed = JSON.parse(result.stdout);
  } catch {
    fail();
  }
  if (parsed?.outcome !== 'success') fail();
  return parsed.value;
}

function collection(value, name, checks) {
  if (value === null || value === undefined) return [];
  if (!record(value) || !record(value._embedded) || !Array.isArray(value._embedded[name])) fail();
  const rows = value._embedded[name];
  const clipped = rows.at(-1) === '[TRUNCATED]';
  const records = clipped ? rows.slice(0, -1) : rows;
  if (records.some((item) => !record(item))) fail();
  if (
    clipped ||
    value.__truncated ||
    value._embedded.__truncated ||
    records.some((item) => item.__truncated)
  ) {
    if (!checks) fail();
    checks.push(`${name}:compact`);
  }
  return records;
}

export async function runAccount(account, deps) {
  let step = 'help';
  try {
    const { runCliAsync, createRuntime, stateDirectory, fetch: delegate } = deps;
    const checks = [];
    for (const [resource, action, scope] of [
      ['account', 'get', 'single'],
      ['pipelines', 'list', 'multiple'],
      ['leads', 'list', 'multiple'],
      ['leads', 'get', 'single'],
      ['tasks', 'list', 'multiple'],
      ['statuses', 'list', 'multiple'],
      ['statuses', 'get', 'single'],
    ]) {
      const help = await runCliAsync([resource, action, '--help', '--json'], {
        runtimeFactory: () => fail(),
      });
      let data;
      try {
        data = JSON.parse(help.stdout);
      } catch {
        fail();
      }
      if (
        help.exitCode !== 0 ||
        data.effectScope !== scope ||
        data.effects?.length !== 1 ||
        data.effects[0].type !== 'read' ||
        data.effects[0].confirmationRequired !== false
      )
        fail();
    }
    const call = async (args, path) => {
      step = `${args[0]}-${args[1]}`;
      const guard = guardedFetch(`https://${account.subdomain}.amocrm.ru`, path, delegate);
      let invoked = false;
      const result = await runCliAsync(args, {
        runtimeFactory: async ({ signal }) => {
          invoked = true;
          return createRuntime({
            environment: {
              AMOCRM_ACCOUNT_ID: account.accountId,
              AMOCRM_SUBDOMAIN: account.subdomain,
              AMOCRM_TOKEN_FILE: account.tokenFile,
            },
            stateDirectory,
            fetch: guard.fetch,
            signal,
          });
        },
      });
      if (!invoked || guard.violated() || guard.count() !== 1) fail();
      if (
        args[0] === 'statuses' &&
        args[1] === 'get' &&
        guard.status() === 404 &&
        result.exitCode !== 0
      )
        return undefined;
      return valueOf(result);
    };
    const binding = await call(['account', 'get'], '/api/v4/account');
    if (
      !record(binding) ||
      String(binding.id) !== account.accountId ||
      binding.subdomain !== account.subdomain
    )
      fail();
    checks.push('binding');
    const pipelines = collection(
      await call(['pipelines', 'list'], '/api/v4/leads/pipelines'),
      'pipelines',
      checks,
    );
    for (const pipeline of pipelines) {
      if (
        !record(pipeline) ||
        !id(pipeline.id) ||
        !record(pipeline._embedded) ||
        !Array.isArray(pipeline._embedded.statuses)
      )
        fail();
      const nested = pipeline._embedded.statuses;
      if (nested.length > 1 && nested.at(-1) === '[TRUNCATED]') {
        nested.pop();
        if (!checks.includes('pipelines:compact')) checks.push('pipelines:compact');
      }
      for (const status of nested) {
        if (!record(status) || !id(status.id)) fail();
        if (status.__truncated || pipeline._embedded.__truncated) {
          if (!checks.includes('pipelines:compact')) checks.push('pipelines:compact');
        }
      }
    }
    checks.push('pipelines');
    const leads = collection(
      await call(['leads', 'list', '--limit', '1'], '/api/v4/leads'),
      'leads',
    );
    if (leads.length > 1) fail();
    checks.push('leads-list');
    let lead;
    if (leads.length) {
      const leadId = id(leads[0]?.id);
      if (!leadId) fail();
      lead = await call(['leads', 'get', String(leadId)], `/api/v4/leads/${leadId}`);
      if (
        id(lead?.id) !== leadId ||
        id(lead?.account_id) !== id(account.accountId) ||
        !id(lead?.pipeline_id) ||
        !id(lead?.status_id)
      )
        fail();
      checks.push('leads-get');
    } else checks.push('leads-get:missing-reference');
    const tasks = collection(
      await call(['tasks', 'list', '--limit', '1'], '/api/v4/tasks'),
      'tasks',
    );
    if (tasks.length > 1) fail();
    if (tasks.length && id(tasks[0]?.account_id) !== id(account.accountId)) fail();
    checks.push('tasks-list');
    if (!lead) {
      checks.push('statuses-list:missing-reference', 'statuses-get:missing-reference');
    } else {
      const pipeline = id(lead.pipeline_id);
      const stage = id(lead.status_id);
      const path = `/api/v4/leads/pipelines/${pipeline}/statuses`;
      const statuses = collection(
        await call(['statuses', 'list', String(pipeline)], path),
        'statuses',
        checks,
      );
      checks.push('statuses-list');
      if (
        !checks.includes('statuses:compact') &&
        !statuses.some((status) => id(status?.id) === stage)
      )
        checks.push('status-in-list:missing-reference');
      const value = await call(
        ['statuses', 'get', String(pipeline), String(stage)],
        `${path}/${stage}`,
      );
      if (value === undefined) checks.push('statuses-get:missing-reference');
      else {
        if (id(value?.id) !== stage) fail();
        checks.push('statuses-get');
      }
    }
    return checks;
  } catch {
    const error = new Error('harness error');
    error.step = step;
    throw error;
  }
}

export async function runSequential(accounts, run) {
  const summaries = [];
  for (let index = 0; index < accounts.length; index += 1) {
    try {
      summaries.push({ account: index + 1, checks: await run(accounts[index]) });
    } catch (error) {
      const allowed = [
        'help',
        'account-get',
        'pipelines-list',
        'leads-list',
        'leads-get',
        'tasks-list',
        'statuses-list',
        'statuses-get',
      ];
      return {
        status: 'failed',
        accounts: summaries,
        failedAccount: index + 1,
        failedStep: allowed.includes(error?.step) ? error.step : 'unknown',
      };
    }
  }
  return {
    status: summaries.some((s) => s.checks.some((c) => c.endsWith(':missing-reference')))
      ? 'incomplete'
      : 'passed',
    accounts: summaries,
  };
}

export async function main() {
  let directory;
  try {
    if (process.argv.length !== 2) fail();
    const configPath = process.env.AMOCLI_READONLY_CONFIG;
    if (typeof configPath !== 'string') fail();
    const accounts = validateConfig(JSON.parse(await readPrivateConfig(configPath)));
    const jiti = createJiti(import.meta.url);
    const { readBoundedSecureTokenFile } = await jiti.import(
      '../../src/secrets/secure-token-file.ts',
    );
    for (const account of accounts) {
      await assertExternalPath(account.tokenFile);
      await readBoundedSecureTokenFile(account.tokenFile);
    }
    directory = await realpath(await mkdtemp(resolve(tmpdir(), 'amocli-readonly-')));
    const [{ runCliAsync }, { createRuntime }] = await Promise.all([
      jiti.import('../../src/cli/index.ts'),
      jiti.import('../../src/runtime/index.ts'),
    ]);
    const result = await runSequential(accounts, (account) =>
      runAccount(account, { runCliAsync, createRuntime, stateDirectory: directory }),
    );
    process.stdout.write(`${JSON.stringify(result)}\n`);
    process.exitCode = result.status === 'passed' ? 0 : result.status === 'incomplete' ? 2 : 1;
  } catch {
    process.stderr.write('read-only harness error; no further accounts attempted\n');
    process.exitCode = 1;
  } finally {
    if (directory) {
      try {
        await rm(directory, { recursive: true, force: true });
      } catch {
        process.stderr.write('read-only harness temporary cleanup failed\n');
        process.exitCode = 1;
      }
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
