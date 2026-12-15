import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const defaultHexletSource = resolve(root, 'specs/upstream/hexlet-openapi.yaml');
const expectedHexletRevision = '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3';
const expectedHexletSha256 = '38abf5ba8a9c79b5decb5d26a667e6b8a958cb6d1fb691632c0b20bf7f398d58';
const { generateRegistry, serializeRegistry } = await import('../../dist/registry/build.js');
const { parseJsonDocument } = await import('../../dist/registry/json.js');
const { yamlToJson } = await import('../../dist/registry/yaml.js');
const { format } = await import('prettier');

function argumentValues(argv) {
  const values = {
    inventory: resolve(root, 'specs/inventory/operations.json'),
    sources: [defaultHexletSource],
    sourceOverride: false,
    overlays: [],
    jsonOut: resolve(root, 'src/registry/generated/registry.json'),
    tsOut: resolve(root, 'src/registry/generated/registry.ts'),
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (
      argument === '--inventory' ||
      argument === '--source' ||
      argument === '--overlay' ||
      argument === '--json-out' ||
      argument === '--ts-out'
    ) {
      const value = argv[index + 1];
      if (value === undefined) {
        throw new Error(`${argument} requires a value`);
      }
      if (argument === '--inventory') values.inventory = resolve(root, value);
      if (argument === '--source') {
        if (!values.sourceOverride) {
          values.sources = [];
          values.sourceOverride = true;
        }
        values.sources.push(resolve(root, value));
      }
      if (argument === '--overlay') values.overlays.push(resolve(root, value));
      if (argument === '--json-out') values.jsonOut = resolve(root, value);
      if (argument === '--ts-out') values.tsOut = resolve(root, value);
      index += 1;
      continue;
    }
    throw new Error(`unknown argument ${argument}`);
  }
  return values;
}

async function readJson(path) {
  return parseJsonDocument(await readFile(path), path);
}

function relativeSourcePath(path) {
  return path === defaultHexletSource ? 'specs/upstream/hexlet-openapi.yaml' : basename(path);
}

async function readSource(path) {
  const bytes = await readFile(path);
  const contentSha256 = createHash('sha256').update(bytes).digest('hex');
  if (path === defaultHexletSource && contentSha256 !== expectedHexletSha256) {
    throw new Error(
      `Hexlet source SHA-256 ${contentSha256} does not match ${expectedHexletSha256}`,
    );
  }
  const extension = extname(path).toLowerCase();
  const document =
    extension === '.json'
      ? parseJsonDocument(bytes, path)
      : extension === '.yaml' || extension === '.yml'
        ? parseJsonDocument(yamlToJson(path), `${path} converted to JSON`)
        : (() => {
            throw new Error(`unsupported schema source extension ${extension}`);
          })();
  const id = path === defaultHexletSource ? 'hexlet-amocrm-openapi' : basename(path, extension);
  const revision = path === defaultHexletSource ? expectedHexletRevision : undefined;
  return {
    id,
    document,
    path: relativeSourcePath(path),
    contentSha256,
    ...(revision === undefined ? {} : { revision }),
  };
}

const values = argumentValues(process.argv.slice(2));
if (values.sources.length === 0) {
  throw new Error(`no pinned local schema source found at ${defaultHexletSource}`);
}
const inventory = await readJson(values.inventory);
const sources = [];
for (const path of values.sources) {
  sources.push(await readSource(path));
}
const overlays = [];
for (const path of values.overlays) {
  overlays.push(await readJson(path));
}
const registry = generateRegistry({ inventory, sources, overlays });
const json = serializeRegistry(registry);
const formatOptions = { printWidth: 100, semi: true, singleQuote: true, trailingComma: 'all' };
const formattedJson = await format(json, { ...formatOptions, parser: 'json' });
const typescript = await format(
  `import type { RegistryDocument } from '../types.js';\n\nexport const generatedRegistry: RegistryDocument = ${formattedJson.trimEnd()} as unknown as RegistryDocument;\n`,
  { ...formatOptions, parser: 'typescript' },
);
await mkdir(dirname(values.jsonOut), { recursive: true });
await mkdir(dirname(values.tsOut), { recursive: true });
await writeFile(values.jsonOut, formattedJson, 'utf8');
await writeFile(values.tsOut, typescript, 'utf8');
process.stdout.write(
  `generated ${Object.keys(registry.operations).length} operations and ${registry.families.length} family summaries\n`,
);
process.stdout.write(`json ${values.jsonOut}\n`);
process.stdout.write(`typescript ${values.tsOut}\n`);
