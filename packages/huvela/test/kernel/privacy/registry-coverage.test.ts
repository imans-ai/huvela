/**
 * The Processing Registry covers every classified column (ADR 0011): a module whose table has a
 * column tagged with a Data Class must declare that table, with those classes, in its own
 * `privacy.ts`. Runs in CI with the rest of the suite.
 */
import { describe, expect, it } from 'vitest';
import { privacyDeclarations } from '../../../server/composition';
import { type AnyTenantTable, dataClassesOf, isTenantTable } from '../../../server/db/schema/columns';
import { registryGaps } from '../../../server/kernel/privacy';

/** Every module's `schema.ts`, keyed by the module's folder name (`custom-fields`, `people`). */
const schemas = import.meta.glob<Record<string, unknown>>('../../../server/{kernel,areas}/*/schema.ts', { eager: true });

const tablesByModule = Object.entries(schemas).map(([path, exports]) => ({
  module: /\/([^/]+)\/schema\.ts$/.exec(path)![1]!,
  tables: Object.values(exports).filter(isTenantTable) as AnyTenantTable[],
}));

describe('the Processing Registry check', () => {
  it('finds a declaration covering every classified column of every module', () => {
    const gaps = registryGaps(tablesByModule, privacyDeclarations);
    expect(gaps).toEqual([]);
  });

  it('reports a table nobody declared and a class the declaration leaves out', () => {
    const [classified] = tablesByModule.flatMap(entry => entry.tables).filter(table => Object.keys(dataClassesOf(table)).length > 0);
    expect(classified).toBeDefined();
    const table = classified!;
    const classes = [...new Set(Object.values(dataClassesOf(table)).flat())];
    expect(registryGaps([{ module: 'fixture', tables: [table] }], [])).toEqual([
      expect.objectContaining({ module: 'fixture', problem: 'undeclared_table' }),
    ]);
    const partial = { activity: 'fixture.partial', purposeKey: 'x', dataClasses: [], tables: [table], legalBasis: 'contract', retention: 'fixture.partial' };
    expect(registryGaps([{ module: 'fixture', tables: [table] }], [{ module: 'fixture', declaration: partial }])).toEqual([
      expect.objectContaining({ module: 'fixture', problem: 'undeclared_classes', classes }),
    ]);
  });
});
