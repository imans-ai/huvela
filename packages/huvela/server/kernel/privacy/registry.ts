/**
 * The Processing Registry (ADR 0011): every module's declarations, read from its seeded
 * `privacy.ts` by the composition root and registered here once at boot. Nothing else registers a
 * declaration, so the registry is always what the code declares.
 *
 * Also the check CI runs over it (`registryGaps`): a table with a column tagged with a Data Class
 * must be covered by a declaration of its own module naming those classes, every legal basis must
 * be a known code, and an activity is declared once.
 */
import { getTableName } from 'drizzle-orm';
import { type AnyTenantTable, type DataClass, type ProcessingDeclaration, dataClassesOf } from '../../db/schema/columns';
import type { OperationContext } from '../http';
import { isLegalBasis } from './ports';

export type Declaration = ProcessingDeclaration<OperationContext>;

/** A declaration with the module that made it, as the composition root lists them. */
export interface RegisteredDeclaration {
  readonly module: string;
  readonly declaration: Declaration;
}

const ACTIVITY = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;
const registered = new Map<string, RegisteredDeclaration>();

/**
 * Registers the composition root's declarations. Registering an activity again from the same
 * module replaces it (the root may run more than once); from another module it is refused.
 * Returns the unregistration, for tests.
 */
export function registerProcessingDeclarations(entries: readonly RegisteredDeclaration[]): () => void {
  for (const entry of entries) {
    const { activity } = entry.declaration;
    if (!ACTIVITY.test(activity)) throw new TypeError(`A processing activity is <module>.<activity>, not "${activity}"`);
    const existing = registered.get(activity);
    if (existing && existing.module !== entry.module) throw new TypeError(`Processing activity ${activity} is declared by ${existing.module} and ${entry.module}`);
  }
  for (const entry of entries) registered.set(entry.declaration.activity, entry);
  return () => {
    for (const entry of entries) {
      if (registered.get(entry.declaration.activity) === entry) registered.delete(entry.declaration.activity);
    }
  };
}

/** Every registered declaration, in registration order. */
export function declarations(): readonly RegisteredDeclaration[] {
  return [...registered.values()];
}

/** The declaration of an activity, or `undefined`. */
export function declarationOf(activity: string): RegisteredDeclaration | undefined {
  return registered.get(activity);
}

// ---------------------------------------------------------------------------------------------
// The CI check

export interface RegistryGap {
  readonly module: string;
  readonly problem: 'undeclared_table' | 'undeclared_classes' | 'unknown_legal_basis' | 'duplicate_activity';
  /** The table concerned, for the two table problems. */
  readonly table?: string;
  /** The classes no declaration names, for `undeclared_classes`. */
  readonly classes?: readonly DataClass[];
  /** The activity concerned, for the two declaration problems. */
  readonly activity?: string;
}

/**
 * What the Processing Registry fails to cover: for each module's tables, a classified table no
 * declaration of the module lists, or classes its declarations leave out; and declarations with an
 * unknown legal basis or an activity declared twice. Empty when the registry is complete.
 */
export function registryGaps(
  tablesByModule: readonly { readonly module: string; readonly tables: readonly AnyTenantTable[] }[],
  entries: readonly RegisteredDeclaration[],
): RegistryGap[] {
  const gaps: RegistryGap[] = [];
  for (const { module, tables } of tablesByModule) {
    const own = entries.filter(entry => entry.module === module).map(entry => entry.declaration);
    for (const table of tables) {
      const classes = [...new Set(Object.values(dataClassesOf(table)).flat())];
      if (classes.length === 0) continue;
      const covering = own.filter(declaration => declaration.tables.includes(table));
      if (covering.length === 0) {
        gaps.push({ module, problem: 'undeclared_table', table: getTableName(table) });
        continue;
      }
      const named = new Set(covering.flatMap(declaration => declaration.dataClasses));
      const missing = classes.filter(item => !named.has(item));
      if (missing.length > 0) gaps.push({ module, problem: 'undeclared_classes', table: getTableName(table), classes: missing });
    }
  }
  const seen = new Set<string>();
  for (const { module, declaration } of entries) {
    if (!isLegalBasis(declaration.legalBasis)) gaps.push({ module, problem: 'unknown_legal_basis', activity: declaration.activity });
    if (seen.has(declaration.activity)) gaps.push({ module, problem: 'duplicate_activity', activity: declaration.activity });
    seen.add(declaration.activity);
  }
  return gaps;
}
