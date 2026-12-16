import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';

const execFileAsync = promisify(execFile);

const help = await execFileAsync(process.execPath, ['dist/cli/main.js', '--help']);
if (!help.stdout.includes('Usage: amocli')) {
  throw new Error('CLI help smoke check failed');
}

const version = await execFileAsync(process.execPath, ['dist/cli/main.js', '--version']);
if (version.stdout.trim() !== 'amocli 0.2.0') {
  throw new Error('CLI version smoke check failed');
}

async function optionalShell(shell, args, options = {}) {
  try {
    return await execFileAsync(shell, args, options);
  } catch (error) {
    if (error.code === 'ENOENT') {
      process.stdout.write(`CLI completion smoke: ${shell} not available; skipped\n`);
      return undefined;
    }
    throw error;
  }
}

const bashScript = (
  await execFileAsync(process.execPath, ['dist/cli/main.js', 'completion', 'bash'])
).stdout;
const bashCases = [
  ['amocli call lea', 2, 'leads.get'],
  ['amocli operations search --', 3, '--query'],
  ['amocli operations ""', 2, 'describe'],
  ['amocli ops se', 2, 'search'],
  ['amocli ops list --', 3, '--dispatchable'],
  ['amocli leads g', 2, 'get'],
  ['amocli leads get 123 --', 4, '--with'],
];
for (const [words, index, expected] of bashCases) {
  const result = await optionalShell('bash', [
    '-c',
    `${bashScript}\nCOMP_WORDS=(${words}); COMP_CWORD=${index}; _amocli_complete; printf '%s\\n' "\${COMPREPLY[@]}"`,
  ]);
  if (result === undefined) break;
  const candidates = result.stdout.split('\n');
  assert.ok(candidates.includes(expected), `Bash completion missing ${expected} for ${words}`);
  if (words === 'amocli operations search --')
    assert.ok(!candidates.includes('--confirm'), 'Bash search completion suggested --confirm');
}

for (const shell of ['zsh', 'fish']) {
  const completion = await execFileAsync(process.execPath, [
    'dist/cli/main.js',
    'completion',
    shell,
  ]);
  await optionalShell(shell, ['-n', '-c', completion.stdout]);
}
