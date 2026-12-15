const expectedNode = '24.21.0';
const expectedPnpm = '12.3.4';
const userAgent = process.env.npm_config_user_agent ?? '';
const pnpmVersion = /^pnpm\/([^\s]+)/.exec(userAgent)?.[1];

const [major, minor] = process.versions.node.split('.').map(Number);
if (!((major === 24 && minor >= 21) || major === 26)) {
  throw new Error(
    `Node >=${expectedNode} <25 or >=26 <27 is required; found ${process.versions.node}`,
  );
}

if (pnpmVersion !== expectedPnpm) {
  throw new Error(`pnpm ${expectedPnpm} is required; found ${pnpmVersion ?? 'unknown'}`);
}

process.stdout.write(`runtime ${process.versions.node} pnpm ${pnpmVersion}\n`);
