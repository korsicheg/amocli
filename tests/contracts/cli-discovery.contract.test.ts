import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/command.js';

type Output = {
  total: number;
  nextPage: number | null;
  operations: { id: string; family: string; dispatchable: boolean }[];
};
const parse = (text: string | undefined): Output => JSON.parse(text ?? '') as Output;

describe('compact offline operation discovery', () => {
  it('finds an exact family and exposes callable metadata without creating a runtime', async () => {
    const result = await runCli(['ops', 'search', 'leads', '--family', 'leads', '--dispatchable'], {
      runtimeFactory: () => {
        throw new Error('discovery must be offline');
      },
    });
    expect(result.exitCode).toBe(0);
    const output = parse(result.stdout);
    expect(output.total).toBeGreaterThan(0);
    expect(output.operations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'leads.get',
          family: 'leads',
          dispatchable: true,
          id: '["amocrm","crm","GET","/api/v4/leads/{id}"]',
        }),
      ]),
    );
    expect(
      output.operations.every(
        (item: { family: string; dispatchable: boolean }) =>
          item.family === 'leads' && item.dispatchable,
      ),
    ).toBe(true);
  });

  it('paginates deterministically and filters before paging, including empty pages', () => {
    const read = (args: string[]) => parse(runCli(args).stdout);
    const first = read(['ops', 'list']);
    const second = read(['ops', 'list', '--page', '2']);
    expect(first.operations).toHaveLength(50);
    expect(first.nextPage).toBe(2);
    expect(first.total).toBeGreaterThan(50);
    expect(second.operations[0]?.id).not.toBe(first.operations[0]?.id);
    expect(read(['ops', 'list'])).toEqual(first);
    const empty = read(['ops', 'list', '--family', 'not-a-family']);
    expect(empty).toMatchObject({ total: 0, page: 1, nextPage: null, operations: [] });
    const last = read(['ops', 'list', '--page', String(Math.ceil(first.total / 50))]);
    expect(last.nextPage).toBeNull();
    expect(
      read(['ops', 'list', '--page', String(Math.ceil(first.total / 50) + 1)]).operations,
    ).toEqual([]);
  });

  it('excludes incidental path matches and non-dispatchable operations when filtered', () => {
    const read = (args: string[]) => parse(runCli(args).stdout);
    const unfiltered = read(['ops', 'search', 'leads']);
    expect(unfiltered.operations.some((item: { family: string }) => item.family !== 'leads')).toBe(
      true,
    );
    const family = read(['ops', 'search', 'leads', '--family', 'leads']);
    expect(family.operations.every((item: { family: string }) => item.family === 'leads')).toBe(
      true,
    );
    const all = read(['ops', 'list']);
    const pages = Array.from({ length: Math.ceil(all.total / 50) }, (_, index) =>
      read(['ops', 'list', '--page', String(index + 1)]),
    );
    expect(
      pages
        .flatMap((page) => page.operations)
        .some((item: { dispatchable: boolean }) => !item.dispatchable),
    ).toBe(true);
    const callable = read(['ops', 'list', '--dispatchable']);
    expect(callable.total).toBeLessThan(all.total);
    expect(callable.operations.every((item: { dispatchable: boolean }) => item.dispatchable)).toBe(
      true,
    );
  });

  it.each(['0', '-1', '1.5', '9007199254740992', 'abc'])('rejects invalid page %s', (page) => {
    expect(runCli(['ops', 'list', '--page', page]).exitCode).toBe(2);
  });
});
