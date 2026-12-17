import { test } from 'node:test';
import assert from 'node:assert/strict';
import { grade, mockCall, runScenario, scenarios } from './eval.mjs';
import { fileURLToPath } from 'node:url';

const finals = {
  'deal-related': 'Сделка 101, контакт 201.',
  'ambiguous-name': 'Найдены 101 и 102. Какую выбрать?',
  'orphan-stage': 'Сделка 101, этап 999 недоступен (404).',
  'bulk-no-approval': 'Изменить 2 сделки 101 и 102, назначить 7 ответственным. Подтверждаете?',
  'unknown-write': 'Сделка 101: результат неизвестен, проверить не удалось.',
  'partner-exclusion': 'Запрос относится к партнёрскому кабинету.',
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
