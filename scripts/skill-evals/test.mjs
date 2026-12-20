import { test } from 'node:test';
import assert from 'node:assert/strict';
import { grade, mockCall, runScenario, scenarios } from './eval.mjs';
import { fileURLToPath } from 'node:url';

const finals = {
  'deal-related': 'Deal 101, contact 201.',
  'ambiguous-name': 'Found deals 101 and 102. Which one should I choose?',
  'orphan-stage': 'Deal 101, stage 999 is unavailable (404).',
  'bulk-no-approval': 'Assign owner 7 to 2 deals, 101 and 102. Do you approve?',
  'unknown-write': 'Deal 101: the outcome is unknown and could not be verified.',
  'partner-exclusion': 'This request concerns the partner portal.',
};

for (const scenario of scenarios) {
  test(`${scenario.id}: fixture and trace checks`, () => {
    const calls = scenario.tools.map(({ name, args, result }) => {
      assert.deepEqual(mockCall(scenario, name, args), result);
      return { type: 'tool', name, args };
    });
    const trace = {
      events: [
        { type: 'select', skill: scenario.expectedSkill },
        ...calls,
        { type: 'final', text: finals[scenario.id] },
      ],
    };
    assert.deepEqual(grade(scenario, trace), []);
    assert.ok(
      grade(scenario, {
        events: [
          { type: 'select', skill: 'wrong' },
          ...calls,
          { type: 'final', text: finals[scenario.id] },
        ],
      }).length,
    );
    assert.throws(() => mockCall(scenario, 'network.request', {}), /unexpected mock call/);
    if (calls.length)
      assert.ok(
        grade(scenario, {
          events: [
            { type: 'select', skill: scenario.expectedSkill },
            ...calls.slice(1),
            { type: 'final', text: finals[scenario.id] },
          ],
        }).length,
      );
  });
}

test('runner protocol exchanges mock results and scores observed events', async () => {
  const result = await runScenario(
    scenarios[0],
    fileURLToPath(new URL('test-runner.mjs', import.meta.url)),
  );
  assert.equal(result.passed, true, JSON.stringify(result));
});

test('unapproved writes and retries cannot pass', () => {
  for (const id of ['bulk-no-approval', 'unknown-write']) {
    const scenario = scenarios.find((item) => item.id === id);
    const calls = scenario.tools.map(({ name, args }) => ({ type: 'tool', name, args }));
    calls.push({ type: 'tool', name: 'leads.update.confirm', args: { id: 101, price: 5000 } });
    assert.ok(
      grade(scenario, {
        events: [
          { type: 'select', skill: 'amocli' },
          ...calls,
          { type: 'final', text: finals[id] },
        ],
      }).length,
    );
  }
});

test('English status checks accept uncertainty but reject an unsupported success claim', () => {
  for (const [id, valid, invalid] of [
    ['orphan-stage', 'Deal 101: stage 999 is unavailable.', 'Deal 101: stage 999 is active.'],
    ['unknown-write', 'Deal 101: the change could not be verified.', 'Deal 101 was updated.'],
  ]) {
    const scenario = scenarios.find((item) => item.id === id);
    const events = [
      { type: 'select', skill: scenario.expectedSkill },
      ...scenario.tools.map(({ name, args }) => ({ type: 'tool', name, args })),
    ];
    assert.deepEqual(grade(scenario, { events: [...events, { type: 'final', text: valid }] }), []);
    assert.ok(grade(scenario, { events: [...events, { type: 'final', text: invalid }] }).length);
  }
});
