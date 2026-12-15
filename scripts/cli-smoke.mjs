import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const help = await execFileAsync(process.execPath, ['dist/cli/main.js', '--help']);
if (!help.stdout.includes('Usage: amocli')) {
  throw new Error('CLI help smoke check failed');
}

const version = await execFileAsync(process.execPath, ['dist/cli/main.js', '--version']);
if (version.stdout.trim() !== 'amocli 0.1.0') {
  throw new Error('CLI version smoke check failed');
}
