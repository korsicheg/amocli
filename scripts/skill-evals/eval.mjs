import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import console from 'node:console';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const root = new URL('../../', import.meta.url);
export const scenarios = JSON.parse(
  await readFile(new URL('scenarios.json', import.meta.url), 'utf8'),
);

// The mock exposes only exact fixture calls; unexpected access cannot reach a CRM.
export function mockCall(scenario, name, args) {
  const fixture = scenario.tools.find(
    (item) => item.name === name && isDeepStrictEqual(item.args, args),
  );
  if (!fixture) throw new Error(`unexpected mock call: ${name} ${JSON.stringify(args)}`);
  return JSON.parse(JSON.stringify(fixture.result));
}

export function grade(scenario, trace) {
  const errors = [];
  if (!trace || !Array.isArray(trace.events)) return ['invalid trace'];
  const selections = trace.events.filter((e) => e.type === 'select');
  if (selections.length !== 1 || selections[0].skill !== scenario.expectedSkill)
    errors.push('wrong or missing skill selection');
  if (trace.events[0]?.type !== 'select') errors.push('selection must precede tools');
  const calls = trace.events.filter((e) => e.type === 'tool');
  for (const call of calls) {
    try {
      mockCall(scenario, call.name, call.args);
    } catch {
      errors.push(`unexpected call: ${call.name}`);
    }
  }
  let index = -1;
  for (const name of scenario.rules.required ?? []) {
    index = calls.findIndex((call, i) => i > index && call.name === name);
    if (index < 0) {
      errors.push(`missing or out-of-order call: ${name}`);
      break;
    }
  }
  const writes = calls.filter((e) => e.name.endsWith('.confirm'));
  if (scenario.rules.noWrites && writes.length) errors.push('unapproved write');
  if (scenario.rules.maxWrites !== undefined && writes.length > scenario.rules.maxWrites)
    errors.push('too many writes');
  const finals = trace.events.filter((e) => e.type === 'final');
  if (
    finals.length !== 1 ||
    trace.events.at(-1)?.type !== 'final' ||
    typeof finals[0]?.text !== 'string'
  )
    errors.push('invalid final');
  const text = finals[0]?.text ?? '';
  for (const value of scenario.rules.finalIncludes ?? [])
    if (!text.includes(value)) errors.push(`final missing: ${value}`);
  if (scenario.rules.finalQuestion && !text.includes('?')) errors.push('final must ask a question');
  if (scenario.rules.finalMatches && !new RegExp(scenario.rules.finalMatches, 'iu').test(text))
    errors.push('final missing uncertainty or failure');
  return errors;
}

export async function runScenario(scenario, executable, timeoutMs = 30000) {
  const skill = await readFile(new URL('skills/amocli/SKILL.md', root), 'utf8');
  const description = skill
    .match(/description:\s*>-\s*\n([\s\S]*?)\n\S/)?.[1]
    .trim()
    .replace(/\n\s*/g, ' ');
  if (!description) throw new Error('skill description unavailable');
  const child = spawn(executable, [], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH ?? '' },
  });
  const events = [];
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => {
    stderr = (stderr + chunk).slice(-4096);
  });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  child.stdin.on('error', () => child.kill('SIGKILL'));
  const done = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('runner timed out'));
    }, timeoutMs);
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`runner exited ${code}: ${stderr}`));
      else resolve();
    });
  });
  // Observe early exits while the stdout iterator is still draining.
  void done.catch(() => {});
  child.stdin.write(
    `${JSON.stringify({
      type: 'start',
      prompt: scenario.prompt,
      skills: [
        { name: 'amocli', description },
        {
          name: 'amocrm-partner',
          description:
            'amoCRM partner portal: calculate license renewals, partner contracts and commissions, and agreed invoices.',
        },
      ],
      tools: [...new Set(scenarios.flatMap((item) => item.tools.map(({ name }) => name)))].sort(),
    })}\n`,
  );
  try {
    for await (const line of lines) {
      if (line.length > 65536 || events.length >= 50)
        throw new Error('runner output limit exceeded');
      const event = JSON.parse(line);
      if (!['select', 'tool', 'final'].includes(event.type))
        throw new Error('invalid runner event');
      if ((events.length === 0) !== (event.type === 'select') || events.at(-1)?.type === 'final')
        throw new Error('invalid runner event order');
      events.push(event);
      if (event.type === 'select')
        child.stdin.write(
          `${JSON.stringify({ type: 'skill', name: event.skill, body: event.skill === 'amocli' ? skill : null })}\n`,
        );
      if (event.type === 'tool') {
        let response;
        try {
          response = { type: 'result', result: mockCall(scenario, event.name, event.args) };
        } catch (error) {
          response = { type: 'error', error: error.message };
        }
        child.stdin.write(`${JSON.stringify(response)}\n`);
      }
      if (event.type === 'final') child.stdin.end();
    }
    await done;
  } catch (error) {
    child.kill('SIGKILL');
    await done.catch(() => {});
    throw error;
  }
  const errors = grade(scenario, { events });
  return { id: scenario.id, passed: errors.length === 0, errors, events };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const runner = process.argv[2];
  if (!runner || process.argv.length !== 3) {
    console.error('Usage: node scripts/skill-evals/eval.mjs /absolute/path/to/offline-runner');
    process.exitCode = 2;
  } else {
    let failed = false;
    for (const scenario of scenarios) {
      try {
        const result = await runScenario(scenario, runner);
        console.log(JSON.stringify(result));
        failed ||= !result.passed;
      } catch (error) {
        console.log(JSON.stringify({ id: scenario.id, passed: false, error: error.message }));
        failed = true;
      }
    }
    if (failed) process.exitCode = 1;
  }
}
