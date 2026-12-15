import childProcess from 'node:child_process';
import dns from 'node:dns';
import dnsPromises from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';

const guardPath = fileURLToPath(import.meta.url);
const guardFlag = `--import=${guardPath}`;
const blockedCode = 'NETWORK_BLOCKED';

function blocked(host) {
  const error = new Error(`NETWORK_BLOCKED: ${host || 'non-loopback network access'}`);
  error.code = blockedCode;
  throw error;
}

function normalizedHost(host) {
  return String(host ?? '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
}

function isLoopback(host) {
  const value = normalizedHost(host);
  return (
    value === '' ||
    value === 'localhost' ||
    /^127(?:\.\d{1,3}){3}$/.test(value) ||
    value === '::1' ||
    value === '0:0:0:0:0:0:0:1' ||
    /^::ffff:127(?:\.\d{1,3}){3}$/.test(value)
  );
}

function assertHost(host) {
  if (!isLoopback(host)) {
    blocked(host);
  }
}

function hostFromValue(value) {
  if (value instanceof URL) {
    return value.hostname;
  }
  if (typeof value === 'string') {
    if (value.startsWith('http://') || value.startsWith('https://')) {
      return new URL(value).hostname;
    }
    return value;
  }
  if (value && typeof value === 'object') {
    return value.hostname ?? value.host ?? '';
  }
  return '';
}

function assertConnectionArgs(args) {
  const first = args[0];
  const second = args[1];
  if (typeof first === 'string' && first.startsWith('/')) {
    return;
  }
  if (typeof first === 'number' || typeof first === 'undefined') {
    assertHost(typeof second === 'string' ? second : first?.host);
    return;
  }
  assertHost(hostFromValue(first));
}

function assertRequestArgs(args) {
  for (const value of args.slice(0, 2)) {
    const host = hostFromValue(value);
    if (host) {
      assertHost(host);
      return;
    }
  }
}

function withGuardEnvironment(options) {
  const next = { ...(options ?? {}) };
  const current = next.env ?? process.env;
  const values = current.NODE_OPTIONS?.split(' ').filter(Boolean) ?? [];
  if (!values.includes(guardFlag)) {
    values.push(guardFlag);
  }
  next.env = { ...current, NODE_OPTIONS: values.join(' ') };
  return next;
}

const originalFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const target = typeof input === 'string' || input instanceof URL ? input : input.url;
  assertHost(new URL(target).hostname);
  return originalFetch(input, init);
};

for (const name of [
  'lookup',
  'lookupService',
  'resolve',
  'resolve4',
  'resolve6',
  'resolveAny',
  'resolveCaa',
  'resolveCname',
  'resolveMx',
  'resolveNaptr',
  'resolveNs',
  'resolvePtr',
  'resolveSoa',
  'resolveSrv',
  'resolveTxt',
  'reverse',
]) {
  const original = dns[name];
  if (typeof original === 'function') {
    dns[name] = (...args) => {
      assertHost(args[0]);
      return original(...args);
    };
  }
  const promiseOriginal = dnsPromises[name];
  if (typeof promiseOriginal === 'function') {
    dnsPromises[name] = (...args) => {
      assertHost(args[0]);
      return promiseOriginal(...args);
    };
  }
}

const originalNetConnect = net.connect;
net.connect = (...args) => {
  assertConnectionArgs(args);
  return originalNetConnect(...args);
};
net.createConnection = net.connect;

const originalSocketConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function connect(...args) {
  assertConnectionArgs(args);
  return originalSocketConnect.apply(this, args);
};

const originalTlsConnect = tls.connect;
tls.connect = (...args) => {
  assertConnectionArgs(args);
  return originalTlsConnect(...args);
};

const originalHttpRequest = http.request;
http.request = (...args) => {
  assertRequestArgs(args);
  return originalHttpRequest(...args);
};
http.get = (...args) => {
  assertRequestArgs(args);
  return http.request(...args);
};

const originalHttpsRequest = https.request;
https.request = (...args) => {
  assertRequestArgs(args);
  return originalHttpsRequest(...args);
};
https.get = (...args) => {
  assertRequestArgs(args);
  return https.request(...args);
};

const originalSpawn = childProcess.spawn;
childProcess.spawn = (command, args, options) =>
  originalSpawn.call(childProcess, command, args, withGuardEnvironment(options));

const originalSpawnSync = childProcess.spawnSync;
childProcess.spawnSync = (command, args, options) =>
  originalSpawnSync.call(childProcess, command, args, withGuardEnvironment(options));

const originalFork = childProcess.fork;
childProcess.fork = (modulePath, args, options) =>
  originalFork.call(childProcess, modulePath, args, withGuardEnvironment(options));

const originalExecFile = childProcess.execFile;
childProcess.execFile = (file, args, options, callback) => {
  if (!Array.isArray(args)) {
    callback = options;
    options = args;
    args = [];
  }
  if (typeof options === 'function') {
    callback = options;
    options = {};
  }
  return originalExecFile.call(childProcess, file, args, withGuardEnvironment(options), callback);
};

const originalExecFileSync = childProcess.execFileSync;
childProcess.execFileSync = (file, args, options) =>
  originalExecFileSync.call(childProcess, file, args, withGuardEnvironment(options));
