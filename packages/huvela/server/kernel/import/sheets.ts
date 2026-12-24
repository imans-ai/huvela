/**
 * The sheet registry: what an area registers so that its records can be imported, and nothing more.
 *
 * A sheet declares its columns (stable code, type, Data Class, required, localised header), its
 * match keys, the sheets it depends on, an optional validation of the staged rows in context, a
 * plan that turns rows into the owner's own commands with a create, update or unchanged verdict,
 * and, when a creation can be undone, the command that undoes it. The kernel does the rest: upload,
 * parsing, mapping, typed cells, duplicate keys, staging, preview, the atomic commit, revert, the
 * audit trail and disposal.
 *
 * A plan is made of `CommandStep`s, each one of the owner's commands (`defineCommand`) with its
 * input: there is no way for a sheet to write a table through the kernel.
 */
import { isDataClass } from '../../db/schema/columns';
import { HuvelaError } from '../errors';
import type { Command, CommandOptions, OperationContext } from '../http';
import type { Id } from '../ids';
import { isDemoOrganization } from '../seeding';
import type { LocalDate } from '../time';
import type { PermissionCode } from '@imans/app-kit';
import type { ParsedFile } from './domain/parser';
import { type CellValue, type RowIssue, type SheetColumn, registrationProblem } from './domain/columns';
import type { FieldChange } from './domain/plan';
import type { CreatedRecord, RecordRef, RunMode } from './schema';

/** What a sheet's validation and plan know about the run. */
export interface SheetContext {
  readonly runId: Id;
  readonly mode: RunMode;
  readonly cutoverDate: LocalDate;
  /** The origin every Timeline row the owner writes for this run carries (ADR 0018). */
  readonly origin: { readonly importRunId: Id };
  /**
   * A record an earlier sheet of this run created, by that sheet's match key: its reference at
   * commit, `pending` while validating (the earlier sheet will create it), `null` when the run
   * does not create it.
   */
  fromRun(sheet: string, key: Readonly<Record<string, CellValue>>): RecordRef | 'pending' | null;
  /** Population anchor of a creation from a prior sheet, including during preview. */
  subjectFromRun?(sheet: string, key: Readonly<Record<string, CellValue>>): RowSubject | undefined;
}

/** A staged row as a sheet sees it: typed values by column code, and where it came from. */
export interface StagedRow {
  readonly line: number;
  readonly fileName: string;
  readonly values: Readonly<Record<string, CellValue>>;
}

/** One of the owner's commands, with its input, as a plan's step. */
export interface CommandStep {
  readonly command: Command<never, unknown>;
  readonly input: unknown;
  readonly options?: CommandOptions;
  /** For a creation: the record the command made, read from its result (kept for revert). */
  readonly created?: (result: unknown) => { kind: string; id: Id; version?: number | null };
}

/** A step from a command and its input, typed: `commandStep(createUnit, { … }, { created: unit => … })`. */
export function commandStep<I, O>(
  command: Command<I, O>,
  input: I,
  extra: { options?: CommandOptions; created?: (result: O) => { kind: string; id: Id; version?: number | null } } = {},
): CommandStep {
  if (command?.kind !== 'command') throw new TypeError('A plan step is one of the owner\'s commands (defineCommand)');
  return {
    command: command as unknown as Command<never, unknown>,
    input,
    ...(extra.options ? { options: extra.options } : {}),
    ...(extra.created ? { created: extra.created as (result: unknown) => { kind: string; id: Id; version?: number | null } } : {}),
  };
}

/** Whom a row is about, when the plan knows: the preview shows it only within the viewer's population. */
export interface RowSubject {
  readonly personId?: Id | null;
  readonly legalEntityId?: Id | null;
}

/** What committing one row would do. */
export type RowPlan
  = | { readonly action: 'create'; readonly step: CommandStep; readonly subject?: RowSubject }
    | { readonly action: 'update'; readonly ref: RecordRef; readonly changes: readonly FieldChange[]; readonly step: CommandStep; readonly subject?: RowSubject }
    | { readonly action: 'unchanged'; readonly ref: RecordRef; readonly subject?: RowSubject }
    | { readonly issues: readonly RowIssue[] };

/**
 * Plans rows one by one: a typed refusal the owner's query raises for a row (`invalid_input`,
 * `domain_rule_violated`, `stale_dataset`) becomes that row's error, with the owner's copy key, so
 * one bad row does not stop the others from being planned.
 */
export async function planRows(rows: readonly StagedRow[], plan: (row: StagedRow) => Promise<RowPlan>): Promise<RowPlan[]> {
  const plans: RowPlan[] = [];
  for (const row of rows) {
    try {
      plans.push(await plan(row));
    }
    catch (error) {
      if (!HuvelaError.is(error) || !['invalid_input', 'domain_rule_violated', 'stale_dataset'].includes(error.code)) throw error;
      const params = Object.fromEntries(Object.entries(error.params).filter(([, value]) => typeof value === 'number' || value.length <= 80));
      plans.push({ issues: [{ column: null, code: error.i18nKey, severity: 'error', params }] });
    }
  }
  return plans;
}

export interface SheetDefinition {
  /** `<module>.<name>`, stable: the template's file name. */
  readonly code: string;
  /** The owning module. */
  readonly module: string;
  /** i18n key of the sheet's name. */
  readonly labelKey: string;
  readonly columns: readonly SheetColumn[];
  /** Column codes that identify a record; every one is a required column. */
  readonly matchKeys: readonly string[];
  /** Sheets whose records this one refers to; applied first when they are in the same run. */
  readonly dependsOn?: readonly string[];
  /** The run modes the sheet accepts (default: `initial_load`). */
  readonly modes?: readonly RunMode[];
  /** Offered only on demo Organizations (the demonstration sheet). */
  readonly demoOnly?: boolean;
  /** Require and delegate these Host Permissions to this sheet's worker, as the requesting user. */
  readonly jobPermissions?: readonly PermissionCode[];
  /** Fixed-layout intake: reject unsafe bytes before storage and do not permit remapping. */
  inspectUpload?(file: ParsedFile): void;
  /** Checks across rows or against existing data, beyond each cell's type. */
  validate?(ctx: OperationContext, rows: readonly StagedRow[], context: SheetContext): Promise<readonly { row: StagedRow; issue: RowIssue }[]>;
  /** One plan per row, in the rows' order, through the owner's own queries. */
  plan(ctx: OperationContext, rows: readonly StagedRow[], context: SheetContext): Promise<readonly RowPlan[]>;
  /** The command that undoes a creation; run with the version the commit left, so a later change refuses it. */
  undo?(record: CreatedRecord, context: SheetContext): CommandStep;
}

const sheets = new Map<string, SheetDefinition>();

/**
 * Registers a sheet; called from the owning module's composition file. A sheet with a password or
 * Host User column, a bad code or a match key that is not a required column is refused. Registering
 * a code again replaces it. Returns the unregistration, for tests.
 */
export function registerSheet(sheet: SheetDefinition): () => void {
  const problem = registrationProblem(sheet, isDataClass);
  if (problem) throw new TypeError(problem);
  const frozen = Object.freeze({ ...sheet, columns: Object.freeze(sheet.columns.map(column => Object.freeze({ ...column }))) });
  sheets.set(sheet.code, frozen);
  return () => {
    if (sheets.get(sheet.code) === frozen) sheets.delete(sheet.code);
  };
}

/** The sheets the Organization may use, in registration order. */
export async function availableSheets(ctx: OperationContext): Promise<SheetDefinition[]> {
  const demo = [...sheets.values()].some(sheet => sheet.demoOnly) ? await isDemoOrganization(ctx) : false;
  return [...sheets.values()].filter(sheet => !sheet.demoOnly || demo);
}

/** A registered sheet the Organization may use, or a typed refusal. */
export async function sheetFor(ctx: OperationContext, code: string): Promise<SheetDefinition> {
  const found = (await availableSheets(ctx)).find(sheet => sheet.code === code);
  if (!found) throw new HuvelaError('invalid_input', { i18nKey: 'huvela.import.errors.unknown_sheet', params: { sheet: code }, message: `import: no sheet ${code}` });
  return found;
}

export const modesOf = (sheet: SheetDefinition): readonly RunMode[] => sheet.modes ?? ['initial_load'];
