import { describe, expect, it } from 'vitest';
import { SeedOrderError, orderSeeds } from './order';

const seed = (module: string, ...dependsOn: string[]) => ({ module, dependsOn });

describe('the order of demo seeds', () => {
  it('runs every seed after the seeds it depends on', () => {
    const ordered = orderSeeds([seed('access', 'structure', 'catalog'), seed('catalog'), seed('structure', 'country'), seed('country')]);
    expect(ordered.map(node => node.module)).toEqual(['country', 'structure', 'catalog', 'access']);
  });

  it('keeps the list order where dependencies leave a choice', () => {
    expect(orderSeeds([seed('b'), seed('a'), seed('c')]).map(node => node.module)).toEqual(['b', 'a', 'c']);
  });

  it('reports a cycle with the modules in it', () => {
    const error = (() => {
      try {
        orderSeeds([seed('approvals', 'tasks'), seed('tasks', 'inbox'), seed('inbox', 'approvals')]);
      }
      catch (caught) {
        return caught;
      }
    })();
    expect(error).toBeInstanceOf(SeedOrderError);
    expect((error as SeedOrderError).modules).toEqual(['approvals', 'tasks', 'inbox', 'approvals']);
    expect((error as Error).message).toMatch(/cycle: approvals → tasks → inbox → approvals/);
  });

  it('reports a dependency on a module with no seed', () => {
    expect(() => orderSeeds([seed('access', 'people')])).toThrow(/access depends on people, which has no demo seed/);
  });
});
