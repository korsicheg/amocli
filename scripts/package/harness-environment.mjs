const safeEnvironmentKeys = new Set([
  'COREPACK_ENABLE_DOWNLOAD_PROMPT',
  'COREPACK_HOME',
  'HOME',
  'LANG',
  'LC_ALL',
  'PATH',
  'PNPM_HOME',
  'TMPDIR',
]);

const safeOverrideKeys = new Set([
  ...safeEnvironmentKeys,
  'NPM_CONFIG_USERCONFIG',
  'npm_config_audit',
  'npm_config_fund',
  'npm_config_userconfig',
  'NO_PROXY',
  'no_proxy',
  'NODE_OPTIONS',
]);

export function buildHarnessEnvironment(source, networkGuardPath, overrides = {}) {
  const environment = {};
  for (const key of safeEnvironmentKeys) {
    if (typeof source[key] === 'string') environment[key] = source[key];
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (!safeOverrideKeys.has(key)) throw new Error(`unsafe harness environment override: ${key}`);
    if (typeof value === 'string') environment[key] = value;
  }
  environment.NODE_OPTIONS = `--import=${networkGuardPath}`;
  environment.NO_PROXY = 'localhost,127.0.0.1,::1';
  environment.no_proxy = environment.NO_PROXY;
  environment.npm_config_audit = 'false';
  environment.npm_config_fund = 'false';
  return environment;
}
