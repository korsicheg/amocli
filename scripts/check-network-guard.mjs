import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import dns from 'node:dns/promises';
import http from 'node:http';

async function expectBlocked(action) {
  try {
    await action();
  } catch (error) {
    assert.equal(error?.code, 'NETWORK_BLOCKED');
    return;
  }
  throw new Error('Expected non-loopback network access to be blocked');
}

await expectBlocked(() => fetch('http://example.com'));
await expectBlocked(() => fetch('https://example.com'));
await expectBlocked(() => dns.lookup('example.com'));

const child = childProcess.spawnSync(
  process.execPath,
  ['--input-type=module', '-e', "await fetch('https://example.com')"],
  { encoding: 'utf8' },
);
assert.notEqual(child.status, 0);
assert.match(`${child.stdout}${child.stderr}`, /NETWORK_BLOCKED/);

const server = http.createServer((_request, response) => {
  response.end('loopback-ok');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const address = server.address();
assert.equal(typeof address, 'object');
const response = await fetch(`http://127.0.0.1:${address.port}`);
assert.equal(await response.text(), 'loopback-ok');
assert.ok(['127.0.0.1', '::1'].includes((await dns.lookup('localhost')).address));
await new Promise((resolve, reject) =>
  server.close((error) => (error ? reject(error) : resolve())),
);

process.stdout.write(
  'network guard blocked remote HTTP/DNS/Node child access and allowed loopback\n',
);
