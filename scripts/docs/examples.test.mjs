import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { runCli } from '../../dist/cli/command.js';
import { createRuntimeFactory } from '../../dist/runtime/index.js';

const root = resolve(import.meta.dirname, '../..');
const pages = [
  'README.md',
  'CONTRIBUTING.md',
  ...(await readdir(join(root, 'docs'), { recursive: true }))
    .filter((name) => name.endsWith('.md'))
    .map((name) => join('docs', name)),
];
const text = (page) => readFile(join(root, page), 'utf8');

test('documentation links resolve in the checkout', async () => {
  for (const page of pages) {
    for (const [, href] of (await text(page)).matchAll(/\]\(([^)\s]+)\)/gu)) {
      const local = href.replace('https://github.com/mxl/amocli/blob/main/', '/');
      if (/^[a-z]+:/iu.test(local)) continue;
      const [path, anchor] = local.split('#');
      const target = !path
        ? page
        : path.startsWith('/')
          ? path.slice(1)
          : join(dirname(page), path);
      assert.ok(!relative(root, resolve(root, target)).startsWith('..'), page);
      const content = await text(target);
      if (anchor) {
        const headings = [...content.matchAll(/^#+ (.+)$/gmu)].map(([, name]) =>
          name
            .toLowerCase()
            .replace(/[^\p{L}\p{N} _-]/gu, '')
            .replaceAll(' ', '-'),
        );
        assert.ok(headings.includes(anchor), `${page}: ${href}`);
      }
    }
  }
});

test('quick start and CLI examples run against synthetic read-only responses', async (t) => {
  const stateDirectory = await realpath(await mkdtemp(join(tmpdir(), 'amocli-docs-')));
  t.after(() => rm(stateDirectory, { recursive: true, force: true }));
  const environment = {
    AMOCRM_ACCOUNT_ID: '12345678',
    AMOCRM_SUBDOMAIN: 'example',
    AMOCRM_TOKEN: 'fixture',
  };
  const lead = { id: 123, name: 'Acme', _embedded: { contacts: [] } };
  const fixtures = new Map([
    ['/account', { id: 12345678, name: 'Fixture', subdomain: 'example' }],
    ['/leads', { _embedded: { leads: [lead] } }],
    ['/leads/123', lead],
    ['/leads/pipelines', { _embedded: { pipelines: [{ id: 456 }] } }],
    ['/leads/pipelines/456/statuses', { _embedded: { statuses: [{ id: 789 }] } }],
    ['/leads/pipelines/456/statuses/789', { id: 789 }],
    ['/users', { _embedded: { users: [] } }],
    ['/tasks', { _embedded: { tasks: [] } }],
    ['/leads/123/notes', { _embedded: { notes: [] } }],
    ['/leads/notes', { _embedded: { notes: [] } }],
  ]);
  const requests = [];
  const runtimeFactory = createRuntimeFactory({
    environment,
    stateDirectory,
    fetch: async (input, init) => {
      const url = new URL(input);
      requests.push([init.method, url.pathname]);
      assert.equal(url.origin, 'https://example.amocrm.ru');
      assert.equal(init.method, 'GET');
      const key = url.pathname.replace(/^\/api\/v4/u, '');
      assert.ok(fixtures.has(key), key);
      return globalThis.Response.json(fixtures.get(key));
    },
  });
  const examples = new Set();
  for (const page of pages.filter(
    (p) => p === 'README.md' || p === 'docs/getting-started.md' || p.startsWith('docs/cli/'),
  )) {
    for (const [, block] of (await text(page)).matchAll(/^ *```sh\n([\s\S]*?)^ *```/gmu)) {
      for (const line of block.split(/\n| && /u).map((s) => s.trim())) {
        if (line.startsWith('amocli ') || line.includes('| amocli ')) examples.add(line);
      }
    }
  }
  assert.ok(examples.has('amocli doctor --live'));
  assert.ok(examples.size >= 15);
  for (const line of examples) {
    // Parse the documented subset as data. Never execute shell text from Markdown.
    const match = /^(?:printf '%s\\n' '([^']+)' \| )?amocli (.+)$/u.exec(line);
    assert.ok(match, line);
    const args = match[2]
      .match(/"[^"]*"|\S+/gu)
      .map((s) => (s.startsWith('"') ? JSON.parse(s) : s));
    assert.ok(!args.includes('--confirm'), line);
    requests.length = 0;
    const result = await runCli(args, {
      environment,
      runtimeFactory,
      stdin: Readable.from([match[1] ?? '']),
    });
    assert.equal(
      result.exitCode,
      0,
      `${line}: ${result.stderr ?? result.stdout} ${JSON.stringify(requests)}`,
    );
    if (args.includes('--dry-run')) {
      assert.deepEqual(requests, []);
      assert.equal(JSON.parse(result.stdout).value.dryRun, true);
    } else if (args.includes('--help') || line === 'amocli doctor') assert.deepEqual(requests, []);
    else if (line === 'amocli doctor --live')
      assert.deepEqual(requests, [['GET', '/api/v4/account']]);
    else assert.ok(requests.length > 0 && requests.every(([method]) => method === 'GET'), line);
  }
});
