import { readdir } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import ts from 'typescript';

// Derive the allowlist from the actual compiler configuration, not from dist.
export function expectedBuildOutputs(root) {
  const configPath = resolve(root, 'tsconfig.build.json');
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  if (config.error)
    throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, '\n'));
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root, undefined, configPath);
  if (parsed.errors.length) {
    throw new Error(
      ts.formatDiagnosticsWithColorAndContext(parsed.errors, {
        getCurrentDirectory: () => root,
        getCanonicalFileName: (name) => name,
        getNewLine: () => '\n',
      }),
    );
  }
  const options = parsed.options;
  if (
    options.noEmit ||
    options.emitDeclarationOnly ||
    !options.declaration ||
    options.outFile ||
    resolve(options.rootDir ?? '') !== resolve(root, 'src') ||
    resolve(options.outDir ?? '') !== resolve(root, 'dist')
  ) {
    throw new Error('build configuration must emit JavaScript and declarations from src to dist');
  }
  const outputs = new Set();
  for (const file of parsed.fileNames) {
    if (/\.d\.[cm]?ts$/u.test(file)) continue;
    for (const output of ts.getOutputFileNames(parsed, file, !ts.sys.useCaseSensitiveFileNames)) {
      if (!/\.(?:js|d\.ts)$/u.test(output)) continue;
      const path = relative(root, output);
      if (isAbsolute(path) || !path.startsWith(`dist${sep}`) || path.split(sep).includes('..')) {
        throw new Error(`compiler output outside dist: ${output}`);
      }
      outputs.add(path.split(sep).join('/'));
    }
  }
  if (outputs.size === 0) throw new Error('build configuration has no runtime outputs');
  return outputs;
}

export function assertBuildOutputs(actual, expected) {
  const found = new Set(actual);
  const missing = [...expected].filter((path) => !found.has(path)).sort();
  const unexpected = [...found].filter((path) => !expected.has(path)).sort();
  if (missing.length || unexpected.length) {
    throw new Error(
      `build outputs differ from TypeScript project; missing: ${missing.join(', ') || '(none)'}; unexpected: ${unexpected.join(', ') || '(none)'}`,
    );
  }
}

export async function assertDistOutputs(root) {
  const paths = [];
  async function visit(directory, prefix) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = `${prefix}/${entry.name}`;
      if (entry.isSymbolicLink()) throw new Error(`symlink in build output: ${path}`);
      if (entry.isDirectory()) await visit(resolve(directory, entry.name), path);
      else if (entry.isFile() && /\.(?:js|d\.ts)$/u.test(path)) paths.push(path);
      else if (!entry.isFile()) throw new Error(`unsupported build output: ${path}`);
    }
  }
  await visit(resolve(root, 'dist'), 'dist');
  assertBuildOutputs(paths, expectedBuildOutputs(root));
}
