import {
  chmod,
  lstat,
  mkdir,
  readFile,
  rename,
  stat,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { AuditMetadataSchema, serializeAuditMetadata } from '../../../src/contracts/index.js';
import { auditMetadata } from '../../contracts/fixtures/contracts.fixture.js';
import {
  AuditValidationError,
  appendAuditEvent,
  createFileAuditSink,
  createMemoryAuditSink,
  redactAuditText,
  sanitizeAuditMetadata,
  serializeAuditEvent,
} from '../../../src/audit/index.js';
import { describe, expect, it } from 'vitest';

const auditSecret = 'audit-secret-123456789';

function symlinkBlocked(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.message.includes('fs.symlink API requires full fs.read and fs.write permissions')
  );
}

describe('metadata-only audit events and sinks', () => {
  it('accepts only the frozen audit allowlist', () => {
    const safe = sanitizeAuditMetadata(auditMetadata);
    expect(AuditMetadataSchema.safeParse(safe).success).toBe(true);
    expect(serializeAuditEvent(safe)).toBe(serializeAuditMetadata(auditMetadata));
    expect(() =>
      sanitizeAuditMetadata({ ...auditMetadata, args: { secret: auditSecret } }),
    ).toThrow(AuditValidationError);
    expect(() => sanitizeAuditMetadata({ ...auditMetadata, request: auditSecret })).toThrow(
      AuditValidationError,
    );
    expect(() => sanitizeAuditMetadata({ ...auditMetadata, response: auditSecret })).toThrow(
      AuditValidationError,
    );
  });

  it('redacts recognized and secret-shaped metadata without storing raw secrets', () => {
    const bearer = 'bearer-token-that-must-not-appear-123456789';
    const metadata = {
      ...auditMetadata,
      correlationId: `operation complete; Authorization: Bearer ${bearer}; secret=${auditSecret}`,
    };
    const serialized = serializeAuditEvent(metadata, {
      recognizedSecrets: [auditSecret, bearer],
    });
    expect(serialized).not.toContain(auditSecret);
    expect(serialized).not.toContain(bearer);
    expect(serialized).toContain('[REDACTED]');
    const sink = createMemoryAuditSink({ recognizedSecrets: [auditSecret, bearer] });
    sink.append(metadata);
    expect(JSON.stringify(sink.events())).not.toContain(auditSecret);
    expect(JSON.stringify(sink.events())).not.toContain(bearer);
    expect(Object.isFrozen(sink.events()[0])).toBe(true);
  });

  it('redacts overlapping values longest-first without prefix or suffix leakage', () => {
    const first = 'abcSECRET123456';
    const second = 'SECRET123456xyz';
    const text = `${first}${second.slice(12)}|${first}`;
    const redacted = redactAuditText(text, [second, first, second, first]);
    expect(redacted).toBe('[REDACTED]|[REDACTED]');
    expect(redacted).not.toContain(first);
    expect(redacted).not.toContain(second);
    expect(redacted).not.toContain('abc');
    expect(redacted).not.toContain('xyz');
  });

  it('rejects prototype pollution, accessors, and oversized events', () => {
    const polluted = JSON.parse(JSON.stringify(auditMetadata)) as Record<string, unknown>;
    polluted['__proto__'] = { polluted: true };
    expect(() => sanitizeAuditMetadata(polluted)).toThrow(AuditValidationError);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    const accessor = { ...auditMetadata } as Record<string, unknown>;
    Object.defineProperty(accessor, 'correlationId', {
      configurable: true,
      enumerable: true,
      get: () => 'not-safe',
    });
    expect(() => sanitizeAuditMetadata(accessor)).toThrow(AuditValidationError);
    const longOperationId = JSON.stringify(['amocrm', 'crm', 'GET', `/${'x'.repeat(20_000)}`]);
    expect(() => serializeAuditEvent({ ...auditMetadata, operationId: longOperationId })).toThrow(
      AuditValidationError,
    );
  });

  it('bounds an in-memory sink and emits sanitized events through callbacks', async () => {
    const sink = createMemoryAuditSink({ maxEvents: 1, recognizedSecrets: [auditSecret] });
    let received = '';
    await appendAuditEvent(
      (event) => {
        received = JSON.stringify(event);
      },
      { ...auditMetadata, correlationId: auditSecret },
      { recognizedSecrets: [auditSecret] },
    );
    expect(received).not.toContain(auditSecret);
    await appendAuditEvent(sink, auditMetadata);
    await expect(appendAuditEvent(sink, auditMetadata)).rejects.toThrow(AuditValidationError);
  });

  it('uses owner-only append-only file semantics', async () => {
    const testOutput = join(process.cwd(), 'test-output');
    await mkdir(testOutput, { recursive: true, mode: 0o700 });
    await chmod(testOutput, 0o700);
    const directory = await mkdtemp(join(testOutput, 'amocli-audit-'));
    const filePath = join(directory, 'events.ndjson');
    try {
      const sink = createFileAuditSink(filePath, { recognizedSecrets: [auditSecret] });
      await sink.append({ ...auditMetadata, correlationId: auditSecret });
      await sink.append(auditMetadata);
      const contents = await readFile(filePath, 'utf8');
      const lines = contents.trimEnd().split('\n');
      expect(lines).toHaveLength(2);
      expect(contents).not.toContain(auditSecret);
      expect(lines.map((line) => JSON.parse(line) as unknown)).toHaveLength(2);
      const fileStats = await stat(filePath);
      expect(fileStats.mode & 0o077).toBe(0);
      await chmod(filePath, 0o644);
      await writeFile(filePath, `${contents}extra`);
      await expect(sink.append(auditMetadata)).rejects.toThrow(AuditValidationError);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('rejects ancestor and final path replacement', async () => {
    const testOutput = join(process.cwd(), 'test-output');
    await mkdir(testOutput, { recursive: true, mode: 0o700 });
    await chmod(testOutput, 0o700);
    const directory = await mkdtemp(join(testOutput, 'amocli-audit-replacement-'));
    const parent = join(directory, 'logs');
    const parentReal = join(directory, 'logs-real');
    const target = join(directory, 'target');
    const filePath = join(parent, 'events.ndjson');
    try {
      await mkdir(parent, { mode: 0o700 });
      await mkdir(target, { mode: 0o700 });
      const sink = createFileAuditSink(filePath);
      await sink.append(auditMetadata);
      await rename(parent, parentReal);
      let ancestorSymlink = false;
      try {
        await symlink(target, parent, 'dir');
        ancestorSymlink = true;
      } catch (error) {
        if (!symlinkBlocked(error)) throw error;
        await mkdir(parent, { mode: 0o700 });
      }
      await expect(sink.append(auditMetadata)).rejects.toThrow(AuditValidationError);
      if (ancestorSymlink) {
        await unlink(parent);
      } else {
        await rm(parent, { recursive: true, force: true });
      }
      await rename(parentReal, parent);
      const replacement = join(directory, 'replacement.ndjson');
      await writeFile(replacement, '', { mode: 0o600 });
      await rename(filePath, `${filePath}.real`);
      let finalSymlink = false;
      try {
        await symlink(replacement, filePath, 'file');
        finalSymlink = true;
      } catch (error) {
        if (!symlinkBlocked(error)) throw error;
        await writeFile(filePath, '', { mode: 0o600 });
      }
      await expect(sink.append(auditMetadata)).rejects.toThrow(AuditValidationError);
      if (finalSymlink) await unlink(filePath);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('enforces maxBytes across concurrent sink instances', async () => {
    const testOutput = join(process.cwd(), 'test-output');
    await mkdir(testOutput, { recursive: true, mode: 0o700 });
    await chmod(testOutput, 0o700);
    const directory = await mkdtemp(join(testOutput, 'amocli-audit-concurrency-'));
    const filePath = join(directory, 'events.ndjson');
    try {
      const eventBytes = Buffer.byteLength(`${serializeAuditEvent(auditMetadata)}\n`, 'utf8');
      const sinks = Array.from({ length: 12 }, () =>
        createFileAuditSink(filePath, { maxBytes: eventBytes * 3 }),
      );
      const results = await Promise.allSettled(sinks.map((sink) => sink.append(auditMetadata)));
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(3);
      expect(results.filter((result) => result.status === 'rejected')).toHaveLength(9);
      const contents = await readFile(filePath, 'utf8');
      expect(contents.split('\n').filter(Boolean)).toHaveLength(3);
      expect(Buffer.byteLength(contents, 'utf8')).toBeLessThanOrEqual(eventBytes * 3);
      await expect(lstat(`${filePath}.lock`)).rejects.toThrow();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('rejects non-owner-controlled paths before writing', async () => {
    const testOutput = join(process.cwd(), 'test-output');
    await mkdir(testOutput, { recursive: true, mode: 0o700 });
    await chmod(testOutput, 0o700);
    const directory = await mkdtemp(join(testOutput, 'amocli-audit-'));
    const filePath = join(directory, 'events.ndjson');
    try {
      const sink = createFileAuditSink(filePath);
      await expect(sink.append(auditMetadata)).resolves.toBeUndefined();
      await mkdir(join(directory, 'nested'));
      expect(() => createFileAuditSink('relative-events.ndjson')).toThrow(AuditValidationError);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
