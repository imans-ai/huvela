/**
 * Table prefixes (ADR 0176): every table carries its module's prefix, the folder name with underscores
 * (`time_off_`, `timeclock_`), with one short form, `ohealth_` for `occupational-health`. No built
 * table is renamed: the kernel modules that predate the rule keep their naming for their tables,
 * and the three built `governance` tables keep theirs.
 */
import { readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { is } from 'drizzle-orm';
import { PgTable, getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

const SERVER = fileURLToPath(new URL('../../server/', import.meta.url));

/** The one documented short form of a prefix. */
const SHORT_PREFIXES: Record<string, string> = { 'occupational-health': 'ohealth_' };

/**
 * The kernel modules that predate the prefix rule. Their tables were named before it
 * (`period_lock`, `approval_case`, `document`) and keep those names, as do later tables of the
 * same modules, which follow their module's built naming.
 */
const BUILT_KERNEL = [
  'access', 'approvals', 'audit', 'calendar', 'catalog', 'country', 'custom-fields', 'documents', 'errors',
  'http', 'ids', 'import', 'inbox', 'nav', 'notifications', 'numbering', 'outbox', 'people-port', 'periods',
  'privacy', 'quantities', 'questionnaire', 'rules', 'scheduler', 'seeding', 'structure', 'tasks', 'time', 'timeline',
];

/** Built area tables named before the prefix rule. */
const BUILT_UNPREFIXED: Record<string, readonly string[]> = {
  governance: ['consent', 'data_subject_request', 'incident_record'],
};

type Family = 'kernel' | 'areas';

/** The prefix a module's tables carry. */
function expectedPrefix(module: string): string {
  return SHORT_PREFIXES[module] ?? `${module.replaceAll('-', '_')}_`;
}

/** Why a table of a module breaks the prefix rule, or `null` when its name is right. */
function prefixProblem(family: Family, module: string, table: string): string | null {
  if (family === 'kernel' && BUILT_KERNEL.includes(module)) return null;
  if (BUILT_UNPREFIXED[module]?.includes(table)) return null;
  const prefix = expectedPrefix(module);
  return table.startsWith(prefix) ? null : `${family}/${module}: table "${table}" does not start with "${prefix}"`;
}

/** Every `schema.ts` under a module folder of the server, with the module it belongs to. */
function schemaFiles(): { family: Family; module: string; file: string }[] {
  const found: { family: Family; module: string; file: string }[] = [];
  const walk = (dir: string, family: Family, module: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path, family, module);
      else if (name === 'schema.ts') found.push({ family, module, file: path });
    }
  };
  for (const family of ['kernel', 'areas'] as const) {
    for (const module of readdirSync(join(SERVER, family))) {
      const dir = join(SERVER, family, module);
      if (statSync(dir).isDirectory()) walk(dir, family, module);
    }
  }
  return found;
}

describe('table prefixes', () => {
  it('derives the prefix from the folder name, with one short form', () => {
    expect(expectedPrefix('time-off')).toBe('time_off_');
    expect(expectedPrefix('timeclock')).toBe('timeclock_');
    expect(expectedPrefix('occupational-health')).toBe('ohealth_');
  });

  it('refuses a table without its module\'s prefix, and accepts the built names', () => {
    expect(prefixProblem('areas', 'time-off', 'absence')).toMatch(/does not start with "time_off_"/);
    expect(prefixProblem('areas', 'competencies', 'competency_library')).toMatch(/"competencies_"/);
    expect(prefixProblem('areas', 'occupational-health', 'occupational_health_exam')).toMatch(/"ohealth_"/);
    expect(prefixProblem('kernel', 'agenda', 'agenda_item')).toBeNull();
    expect(prefixProblem('kernel', 'agenda', 'calendar_item')).toMatch(/"agenda_"/);
    expect(prefixProblem('areas', 'time-off', 'time_off_absence')).toBeNull();
    expect(prefixProblem('kernel', 'periods', 'period_lock')).toBeNull();
    expect(prefixProblem('areas', 'governance', 'consent')).toBeNull();
    expect(prefixProblem('areas', 'governance', 'ethics_report')).toMatch(/"governance_"/);
  });

  it('holds for every table declared in a module\'s schema.ts', async () => {
    const problems = new Set<string>();
    let tables = 0;
    for (const { family, module, file } of schemaFiles()) {
      const exports = await import(pathToFileURL(file).href) as Record<string, unknown>;
      for (const value of Object.values(exports)) {
        if (!is(value, PgTable)) continue;
        tables += 1;
        const problem = prefixProblem(family, module, getTableConfig(value).name);
        if (problem) problems.add(`${problem} (${relative(SERVER, file).split(sep).join('/')})`);
      }
    }
    expect(tables).toBeGreaterThan(50);
    expect([...problems]).toEqual([]);
  }, 60_000);
});
