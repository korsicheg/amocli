import { execFile as execFileCallback } from 'node:child_process';
import { once } from 'node:events';
import { promisify } from 'node:util';
import {
  chmod,
  mkdtemp,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../src/account/index.js';
import type {
  CredentialMaterial,
  CredentialProvider,
  CredentialRequest,
} from '../../../src/contracts/index.js';
import {
  createFilesServiceClientFromAccount,
  createFilesServiceClient,
  discoverDriveUrl,
  createFilesCredentialProvider,
  validateFilesContinuationUrl,
  validateFilesOrigin,
  validateFilesUrl,
} from '../../../src/files/client/index.js';
import { parseGetfaclProbeOutput, parseMacAclProbeOutput } from '../../../src/files/client/acl.js';
import { SafeHttpTransport, type FetchImplementation } from '../../../src/transport/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const driveUrl = 'https://drive.example.amocrm.ru';
const execFileAsync = promisify(execFileCallback);

class LoopbackCredentialProvider implements CredentialProvider {
  readonly audiences: string[] = [];

  describe() {
    return {
      providerType: 'out-of-band' as const,
      name: 'files-loopback',
      audiences: ['crm-service' as const],
    };
  }

  getCredential(request: CredentialRequest): Promise<CredentialMaterial> {
    this.audiences.push(request.audience);
    return Promise.resolve({
      audience: request.audience,
      scheme: 'bearer',
      secret: 'loopback-files-secret',
    });
  }
}

function startServer(
  handler: (request: IncomingMessage, response: ServerResponse) => void | Promise<void>,
): Promise<{ readonly server: ReturnType<typeof createServer>; readonly port: number }> {
  return new Promise((resolve) => {
    const server = createServer((request, response) => {
      void handler(request, response);
    });
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') throw new Error('loopback bind failed');
      resolve({ server, port: address.port });
    });
  });
}

function localFetch(
  port: number,
  seen: Array<{ readonly url: string; readonly init: RequestInit | undefined }>,
): FetchImplementation {
  return async (input, init) => {
    const target = new URL(input);
    seen.push({ url: target.toString(), init });
    return fetch(`http://127.0.0.1:${port}${target.pathname}${target.search}`, init);
  };
}

async function closeServer(server: ReturnType<typeof createServer>): Promise<void> {
  server.close();
  await once(server, 'close');
}

async function makeRoot(prefix: string): Promise<string> {
  const base = join(process.cwd(), 'test-output', 'files-client');
  await mkdir(base, { recursive: true, mode: 0o700 });
  await chmod(base, 0o700);
  const root = await mkdtemp(join(base, `${prefix}-`));
  await chmod(root, 0o700);
  return root;
}

async function collectBody(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    if (!(chunk instanceof Uint8Array)) throw new Error('unexpected request chunk');
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

describe('Files service client loopback transport', () => {
  it('discovers a distinct drive origin, reconstructs the Files credential, and uploads bounded parts', async () => {
    const seen: Array<{ readonly url: string; readonly init: RequestInit | undefined }> = [];
    const parts: Buffer[] = [];
    let sessionBody = '';
    const server = await startServer(async (request, response) => {
      const body = await collectBody(request);
      if (request.url?.startsWith('/api/v4/account')) {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ id: 12345, drive_url: driveUrl }));
        return;
      }
      if (request.url === '/v1.0/sessions') {
        sessionBody = body.toString('utf8');
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ upload_url: `${driveUrl}/upload/1`, max_part_size: 3 }));
        return;
      }
      if (request.url?.startsWith('/upload/')) {
        parts.push(body);
        const index = parts.length;
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(
          JSON.stringify(
            index < 3
              ? { next_url: `${driveUrl}/upload/${index + 1}?part=${index + 1}` }
              : { uuid: 'file-uuid', version_uuid: 'file-version-uuid' },
          ),
        );
        return;
      }
      response.writeHead(404);
      response.end();
    });
    const credentials = new LoopbackCredentialProvider();
    const root = await makeRoot('upload');
    const sourcePath = join(root, 'payload.bin');
    await writeFile(sourcePath, Buffer.from('abcdefgh'));
    const fetchImplementation = localFetch(server.port, seen);
    const accountTransport = new SafeHttpTransport({
      account,
      credentials,
      fetch: fetchImplementation,
      lockDirectory: root,
    });
    const client = await createFilesServiceClientFromAccount({
      account,
      credentials,
      accountTransport,
      fetch: fetchImplementation,
      allowedLocalRoot: root,
      maxPartSize: 4,
      maxUploadBytes: 100,
      lockDirectory: root,
    });

    try {
      const result = await client.uploadFile({
        sourcePath,
        name: 'payload.bin',
        contentType: 'application/octet-stream',
      });
      expect(result.bytesUploaded).toBe(8);
      expect(result.parts).toBe(3);
      expect(Buffer.concat(parts)).toEqual(Buffer.from('abcdefgh'));
      expect(parts.map((part) => part.byteLength)).toEqual([3, 3, 2]);
      expect(JSON.parse(sessionBody)).toEqual({
        file_name: 'payload.bin',
        file_size: 8,
        content_type: 'application/octet-stream',
      });
      expect(
        seen.every(
          (entry) =>
            new Headers(entry.init?.headers).get('authorization') ===
            'Bearer loopback-files-secret',
        ),
      ).toBe(true);
      expect(credentials.audiences.every((audience) => audience === 'crm-service')).toBe(true);
      expect(client.credentialProvider).not.toBe(credentials);
      expect(
        await client.credentialProvider.getCredential({ audience: 'files-service' }),
      ).toMatchObject({ audience: 'files-service' });
    } finally {
      await closeServer(server.server);
      await rm(root, { recursive: true, force: true });
    }
  });

  it('binds discovery to the configured transport and immutable account ID, and requests drive_url', async () => {
    const root = await makeRoot('discovery');
    let requestedUrl = '';
    const credentials = new LoopbackCredentialProvider();
    const transport = new SafeHttpTransport({
      account,
      credentials,
      fetch: (input) => {
        requestedUrl = String(input);
        return Promise.resolve(
          new Response(JSON.stringify({ id: 99999, drive_url: driveUrl }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        );
      },
      lockDirectory: root,
    });
    try {
      await expect(discoverDriveUrl(transport, { account })).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
      });
      expect(new URL(requestedUrl).searchParams.get('with')).toBe('drive_url');
      const filesClient = createFilesServiceClient({
        account,
        credentials,
        driveUrl,
        fetch: () => Promise.resolve(new Response(null, { status: 204 })),
        lockDirectory: root,
      });
      await expect(discoverDriveUrl(filesClient.transport, { account })).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('fails closed for ACL capabilities and detects macOS ACL adversaries', async () => {
    const cleanGetfacl = [
      '# file: /safe/root',
      '# owner: owner',
      '# group: group',
      'user::rwx',
      'group::---',
      'other::---',
      '',
    ].join('\n');
    expect(() => parseGetfaclProbeOutput(cleanGetfacl, '/safe/root')).not.toThrow();
    const safeDefaultWithoutMask = [
      '# file: /safe/root',
      '# owner: owner',
      '# group: group',
      'user::rwx',
      'group::---',
      'other::---',
      'default:user::rwx',
      'default:group::r-x',
      'default:other::---',
      '',
    ].join('\n');
    expect(() => parseGetfaclProbeOutput(safeDefaultWithoutMask, '/safe/root')).not.toThrow();
    const safeDefaultWithMask = safeDefaultWithoutMask.replace(
      'default:other::---',
      'default:mask::r-x\ndefault:other::---',
    );
    expect(() => parseGetfaclProbeOutput(safeDefaultWithMask, '/safe/root')).not.toThrow();
    expect(() =>
      parseGetfaclProbeOutput(
        safeDefaultWithoutMask.replace('default:group::r-x', 'default:group::rwx'),
        '/safe/root',
      ),
    ).toThrow(/non-owner write/u);
    expect(() =>
      parseGetfaclProbeOutput(
        safeDefaultWithoutMask.replace('default:group::r-x', 'default:group::rwx'),
        '/safe/root',
        false,
      ),
    ).not.toThrow();
    expect(() =>
      parseGetfaclProbeOutput(
        cleanGetfacl.replace('group::---', 'group::rwx'),
        '/safe/root',
        false,
      ),
    ).toThrow(/non-owner write/u);
    const namedDefaultWithoutMask = safeDefaultWithoutMask.replace(
      'default:group::r-x',
      'default:group::r-x\ndefault:group:staff:r-x',
    );
    expect(() => parseGetfaclProbeOutput(namedDefaultWithoutMask, '/safe/root')).toThrow(
      /default mask/u,
    );
    expect(() => parseGetfaclProbeOutput(namedDefaultWithoutMask, '/safe/root', false)).toThrow(
      /default mask/u,
    );
    const namedDefaultWithMask = namedDefaultWithoutMask.replace(
      'default:other::---',
      'default:mask::r-x\ndefault:other::---',
    );
    expect(() => parseGetfaclProbeOutput(namedDefaultWithMask, '/safe/root')).not.toThrow();
    expect(() =>
      parseGetfaclProbeOutput(cleanGetfacl.replace('group::---', 'group::rwx'), '/safe/root'),
    ).toThrow(/non-owner write/u);
    expect(() =>
      parseGetfaclProbeOutput(cleanGetfacl.replace('group::---', 'group::future'), '/safe/root'),
    ).toThrow(/unknown ACL entry/u);
    expect(() =>
      parseMacAclProbeOutput(
        'drwx------@ 2 owner group 64 Jan 1 00:00 path\n 0: group:everyone allow chown\n',
      ),
    ).toThrow(/non-owner write ACL/u);

    const root = await makeRoot('acl');
    let dispatches = 0;
    let aclApplied = false;
    try {
      if (process.platform === 'darwin') {
        await execFileAsync('/bin/chmod', [
          '+a',
          'everyone allow add_file,add_subdirectory,delete_child,search',
          root,
        ]);
        await execFileAsync('/bin/chmod', ['+a', 'everyone allow chown', root]);
        aclApplied = true;
        const client = createFilesServiceClient({
          account,
          credentials: new LoopbackCredentialProvider(),
          driveUrl,
          allowedLocalRoot: root,
          fetch: () => {
            dispatches += 1;
            return Promise.resolve(new Response('unexpected'));
          },
          lockDirectory: root,
        });
        await expect(
          client.downloadToFile({
            url: `${driveUrl}/download`,
            destinationPath: join(root, 'output'),
          }),
        ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
        expect(dispatches).toBe(0);
      }
      expect(aclApplied || process.platform === 'linux').toBe(true);
    } finally {
      if (aclApplied) await execFileAsync('/bin/chmod', ['-N', root]);
      await rm(root, { recursive: true, force: true });
    }
  });

  it('validates download bounds before opening directory handles', async () => {
    const root = await makeRoot('invalid-bounds');
    let dispatches = 0;
    const client = createFilesServiceClient({
      account,
      credentials: new LoopbackCredentialProvider(),
      driveUrl,
      allowedLocalRoot: root,
      fetch: () => {
        dispatches += 1;
        return Promise.resolve(new Response('unexpected'));
      },
      lockDirectory: root,
    });
    try {
      const before = (await readdir('/dev/fd')).length;
      for (let attempt = 0; attempt < 20; attempt += 1) {
        await expect(
          client.downloadToFile({
            url: `${driveUrl}/download`,
            destinationPath: join(root, `invalid-${attempt}`),
            maxBytes: 0,
          }),
        ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
      }
      const after = (await readdir('/dev/fd')).length;
      expect(after).toBe(before);
      expect(dispatches).toBe(0);
      expect((await readdir(root)).filter((name) => name.endsWith('.part'))).toHaveLength(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('returns promptly on credential cancellation without dispatching', async () => {
    const root = await makeRoot('credential-cancel');
    let resolveCredential: ((value: CredentialMaterial) => void) | undefined;
    const credentialPromise = new Promise<CredentialMaterial>((resolve) => {
      resolveCredential = resolve;
    });
    const credentials: CredentialProvider = {
      describe: () => ({
        providerType: 'out-of-band',
        name: 'delayed',
        audiences: ['crm-service'],
      }),
      getCredential: () => credentialPromise,
    };
    let dispatches = 0;
    const client = createFilesServiceClient({
      account,
      credentials,
      driveUrl,
      fetch: () => {
        dispatches += 1;
        return Promise.resolve(new Response('unexpected'));
      },
      lockDirectory: root,
    });
    const controller = new AbortController();
    const pending = client.downloadBytes({
      url: `${driveUrl}/download`,
      signal: controller.signal,
    });
    controller.abort();
    try {
      await expect(
        Promise.race([
          pending.then(
            () => 'resolved',
            () => 'rejected',
          ),
          new Promise((resolve) => setTimeout(() => resolve('still-pending'), 50)),
        ]),
      ).resolves.toBe('rejected');
      expect(dispatches).toBe(0);
    } finally {
      resolveCredential?.({
        audience: 'crm-service',
        scheme: 'bearer',
        secret: 'delayed-review-token',
      });
      await pending.catch(() => undefined);
      await rm(root, { recursive: true, force: true });
    }
  });

  it('reserves the shared account lease and rate slot for every streaming redirect dispatch', async () => {
    let acquisitions = 0;
    let reservations = 0;
    let releases = 0;
    let requests = 0;
    const accountLock = {
      acquire: () => {
        acquisitions += 1;
        return Promise.resolve({
          path: 'loopback-lock',
          reserveDispatch: () => {
            reservations += 1;
            return Promise.resolve();
          },
          release: () => {
            releases += 1;
            return Promise.resolve();
          },
        });
      },
    };
    const client = createFilesServiceClient({
      account,
      credentials: new LoopbackCredentialProvider(),
      driveUrl,
      accountLock,
      fetch: () => {
        requests += 1;
        return Promise.resolve(
          requests === 1
            ? new Response(null, { status: 302, headers: { location: '/download-next' } })
            : new Response('ok', { status: 200 }),
        );
      },
    });
    await expect(client.downloadBytes({ url: `${driveUrl}/download` })).resolves.toMatchObject({
      bytes: new Uint8Array([111, 107]),
    });
    expect({ acquisitions, reservations, releases, requests }).toEqual({
      acquisitions: 2,
      reservations: 2,
      releases: 2,
      requests: 2,
    });
  });

  it('fails closed on parent swaps, temporary inode replacement, invalid completion, and extra continuations', async () => {
    const root = await makeRoot('race');
    const outside = await makeRoot('race-outside');
    const child = join(root, 'child');
    await mkdir(child, { mode: 0o700 });
    await chmod(child, 0o700);
    const moved = join(outside, 'moved');
    let swapped = false;
    const parentClient = createFilesServiceClient({
      account,
      credentials: new LoopbackCredentialProvider(),
      driveUrl,
      allowedLocalRoot: root,
      fetch: () => {
        if (swapped) return Promise.resolve(new Response('downloaded'));
        swapped = true;
        return rename(child, moved)
          .then(() => symlink(moved, child))
          .then(() => new Response('downloaded'));
      },
      lockDirectory: root,
    });
    try {
      await expect(
        parentClient.downloadToFile({
          url: `${driveUrl}/download`,
          destinationPath: join(child, 'output'),
        }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
      await expect(readFile(join(moved, 'output'))).rejects.toBeDefined();
      expect(await readdir(root)).not.toContain('output');
    } finally {
      await rm(root, { recursive: true, force: true });
      await rm(outside, { recursive: true, force: true });
    }

    const replacementRoot = await makeRoot('inode-replacement');
    const replacementPath = join(replacementRoot, 'output');
    let replacedTemporaryPath = '';
    const replacementClient = createFilesServiceClient({
      account,
      credentials: new LoopbackCredentialProvider(),
      driveUrl,
      allowedLocalRoot: replacementRoot,
      fetch: () =>
        readdir(replacementRoot)
          .then((entries) => {
            const name = entries.find((entry) => entry.endsWith('.part'));
            if (name === undefined) throw new Error('temporary file was not created');
            replacedTemporaryPath = join(replacementRoot, name);
            return unlink(replacedTemporaryPath);
          })
          .then(() => writeFile(replacedTemporaryPath, 'replacement-not-download'))
          .then(() => new Response('downloaded')),
      lockDirectory: replacementRoot,
    });
    try {
      await expect(
        replacementClient.downloadToFile({
          url: `${driveUrl}/download`,
          destinationPath: replacementPath,
        }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
      expect(await readFile(replacedTemporaryPath, 'utf8')).toBe('replacement-not-download');
      await expect(readFile(replacementPath)).rejects.toBeDefined();
    } finally {
      await rm(replacementRoot, { recursive: true, force: true });
    }

    const uploadRoot = await makeRoot('upload-protocol');
    const sourcePath = join(uploadRoot, 'source.bin');
    await writeFile(sourcePath, 'abc');
    let mode: 'identity' | 'continuation' = 'identity';
    let partRequests = 0;
    const uploadClient = createFilesServiceClient({
      account,
      credentials: new LoopbackCredentialProvider(),
      driveUrl,
      allowedLocalRoot: uploadRoot,
      fetch: (input) => {
        if (String(input).endsWith('/sessions')) {
          return Promise.resolve(
            new Response(JSON.stringify({ upload_url: `${driveUrl}/upload`, max_part_size: 3 })),
          );
        }
        partRequests += 1;
        return Promise.resolve(
          new Response(
            JSON.stringify(mode === 'identity' ? {} : { next_url: `${driveUrl}/upload/next` }),
          ),
        );
      },
      lockDirectory: uploadRoot,
    });
    try {
      await expect(uploadClient.uploadFile({ sourcePath })).rejects.toMatchObject({
        code: 'UNKNOWN_OUTCOME',
        retryability: 'after-reconciliation',
      });
      mode = 'continuation';
      await expect(uploadClient.uploadFile({ sourcePath })).rejects.toMatchObject({
        code: 'UNKNOWN_OUTCOME',
      });
      expect(partRequests).toBe(2);
    } finally {
      await rm(uploadRoot, { recursive: true, force: true });
    }
  });

  it('classifies post-dispatch upload protocol failures as unknown without changing predispatch validation', async () => {
    const root = await makeRoot('post-dispatch');
    const sourcePath = join(root, 'source.bin');
    await writeFile(sourcePath, 'abc');
    const createClient = (fetchImplementation: FetchImplementation) =>
      createFilesServiceClient({
        account,
        credentials: new LoopbackCredentialProvider(),
        driveUrl,
        allowedLocalRoot: root,
        fetch: fetchImplementation,
        lockDirectory: root,
      });
    try {
      const unsupportedSession = createClient((input) => {
        if (String(input).endsWith('/sessions')) {
          return Promise.resolve(new Response('{}', { status: 201 }));
        }
        return Promise.resolve(new Response('{}', { status: 200 }));
      });
      await expect(unsupportedSession.uploadFile({ sourcePath })).rejects.toMatchObject({
        code: 'UNKNOWN_OUTCOME',
        retryability: 'after-reconciliation',
        status: 201,
      });

      const unsupportedPart = createClient((input) =>
        Promise.resolve(
          String(input).endsWith('/sessions')
            ? new Response(JSON.stringify({ upload_url: `${driveUrl}/upload`, max_part_size: 3 }), {
                status: 200,
              })
            : new Response('{}', { status: 201 }),
        ),
      );
      await expect(unsupportedPart.uploadFile({ sourcePath })).rejects.toMatchObject({
        code: 'UNKNOWN_OUTCOME',
        retryability: 'after-reconciliation',
        status: 201,
      });

      const malformedTerminal = createClient((input) =>
        Promise.resolve(
          String(input).endsWith('/sessions')
            ? new Response(JSON.stringify({ upload_url: `${driveUrl}/upload`, max_part_size: 3 }), {
                status: 200,
              })
            : new Response(JSON.stringify({ uuid: 'file-uuid' }), { status: 200 }),
        ),
      );
      await expect(malformedTerminal.uploadFile({ sourcePath })).rejects.toMatchObject({
        code: 'UNKNOWN_OUTCOME',
        retryability: 'after-reconciliation',
      });

      let dispatches = 0;
      const invalidSource = createClient(() => {
        dispatches += 1;
        return Promise.resolve(new Response('unexpected'));
      });
      await expect(
        invalidSource.uploadFile({ sourcePath: join(root, 'missing.bin') }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', retryability: 'never' });
      expect(dispatches).toBe(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('rejects hostile drive, upload, continuation, and local file paths before dispatch', async () => {
    for (const value of [
      'http://drive.example.amocrm.ru',
      'https://drive.example.amocrm.ru:443',
      'https://user:pass@drive.example.amocrm.ru',
      'https://drive.example.amocrm.ru.evil.test',
      'https://amocrm.ru',
    ]) {
      expect(() => validateFilesOrigin(value, account)).toThrow(/Files/u);
    }
    for (const value of [
      'http://drive.example.amocrm.ru/download',
      'https://drive.example.amocrm.ru:443/download',
      'https://user:pass@drive.example.amocrm.ru/download',
      'https://drive.example.amocrm.ru.evil.test/download',
      '//evil.test/download',
      '/download\\escape',
      '/download#fragment',
    ]) {
      expect(() => validateFilesUrl(value, driveUrl)).toThrow(/Files/u);
    }
    expect(validateFilesContinuationUrl(null, driveUrl)).toBeNull();
    expect(() => validateFilesContinuationUrl('https://evil.test/next', driveUrl)).toThrow(
      /Files/u,
    );

    const root = await makeRoot('hostile');
    const outside = await makeRoot('outside');
    const client = createFilesServiceClient({
      account,
      credentials: new LoopbackCredentialProvider(),
      driveUrl,
      allowedLocalRoot: root,
      fetch: () => Promise.resolve(new Response(null, { status: 500 })),
      lockDirectory: root,
    });
    const linkPath = join(root, 'link.bin');
    await writeFile(join(outside, 'secret.bin'), 'secret');
    await symlink(join(outside, 'secret.bin'), linkPath);
    try {
      await expect(client.uploadFile({ sourcePath: linkPath })).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
      });
      await expect(
        client.uploadFile({ sourcePath: join(root, '..', 'escape.bin') }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    } finally {
      await rm(root, { recursive: true, force: true });
      await rm(outside, { recursive: true, force: true });
    }
  });

  it('streams bounded downloads, refuses overwrite, and removes incomplete temporary files on cancellation', async () => {
    let slowResponse: ServerResponse | undefined;
    const server = await startServer((request, response) => {
      if (request.url === '/download') {
        response.writeHead(200, {
          'content-length': '8',
          'content-type': 'application/octet-stream',
        });
        response.write('abcd');
        response.end('efgh');
        return;
      }
      if (request.url === '/slow') {
        slowResponse = response;
        response.writeHead(200, { 'content-type': 'application/octet-stream' });
        response.write('abcd');
        return;
      }
      response.writeHead(404);
      response.end();
    });
    const root = await makeRoot('download');
    const client = createFilesServiceClient({
      account,
      credentials: new LoopbackCredentialProvider(),
      driveUrl,
      fetch: localFetch(server.port, []),
      allowedLocalRoot: root,
      maxDownloadBytes: 8,
      lockDirectory: root,
    });
    const destination = join(root, 'download.bin');
    try {
      await expect(
        client.downloadToFile({ url: `${driveUrl}/download`, destinationPath: destination }),
      ).resolves.toMatchObject({ bytesDownloaded: 8 });
      expect(await readFile(destination)).toEqual(Buffer.from('abcdefgh'));
      await expect(
        client.downloadToFile({ url: `${driveUrl}/download`, destinationPath: destination }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
      const controller = new AbortController();
      const pending = client.downloadToFile({
        url: `${driveUrl}/slow`,
        destinationPath: join(root, 'cancelled.bin'),
        signal: controller.signal,
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      controller.abort();
      await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
      slowResponse?.end('efgh');
      expect(await readdir(root)).not.toContain('cancelled.bin');
      expect(
        (await readdir(root)).filter((name) => name.includes('.amocli-') && name.endsWith('.part')),
      ).toHaveLength(0);
    } finally {
      slowResponse?.end();
      await closeServer(server.server);
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('Files credential adapter', () => {
  it('does not expose the CRM audience or reuse source material', async () => {
    const source = new LoopbackCredentialProvider();
    const provider = createFilesCredentialProvider(source);
    const first = await provider.getCredential({ audience: 'files-service' });
    const second = await provider.getCredential({ audience: 'files-service' });
    expect(first).toEqual(second);
    expect(first).toMatchObject({ audience: 'files-service', scheme: 'bearer' });
    expect(source.audiences).toEqual(['crm-service', 'crm-service']);
  });
});
