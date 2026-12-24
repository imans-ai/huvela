/**
 * What the commands and reads of the `closing` group share: refusals with their copy keys, the
 * audit subject of a sheet, the access checks of a sheet's writes, and the sheet rows themselves.
 * Internal to the group.
 */
import { and, eq } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { authorize } from '../../../kernel/access';
import { HuvelaError } from '../../../kernel/errors';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { timeSheetKind } from './kinds';
import { worktimeTimeSheet } from './schema';

export type SheetRow = typeof worktimeTimeSheet.$inferSelect;

/** A refusal with its copy key under `huvela.worktime.closing.errors`, naming the field when there is one. */
export function refuse(code: 'invalid_input' | 'domain_rule_violated' | 'no_access' | 'not_found', rule: string, field: string | null = null): HuvelaError {
  const i18nKey = `huvela.worktime.closing.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    message: `worktime closing: ${rule}`,
    details: field ? { rule, issues: [{ path: [field], code: rule, message: i18nKey }] } : { rule },
  });
}

/** The audit subject of a sheet: the sheet, with its Person, relationship and Legal Entity. */
export const sheetSubject = (sheet: Pick<SheetRow, 'id' | 'personId' | 'relationshipId' | 'legalEntityId'>) => ({
  kind: timeSheetKind,
  id: sheet.id,
  personId: sheet.personId,
  employmentRelationshipId: sheet.relationshipId,
  legalEntityId: sheet.legalEntityId,
});

/** Checks a write about a sheet's relationship under a capability, with the `time` class. */
export async function authorizeSheet(ctx: OperationContext, sheet: Pick<SheetRow, 'personId' | 'relationshipId' | 'legalEntityId'>, capability: PermissionCode): Promise<void> {
  await authorize(ctx, {
    capability,
    subject: { personId: sheet.personId, relationshipId: sheet.relationshipId, legalEntityId: sheet.legalEntityId },
    classes: ['time'],
  });
}

/** Whether the viewer may write about a sheet under a capability, without throwing. */
export async function maySheet(ctx: OperationContext, sheet: Pick<SheetRow, 'personId' | 'relationshipId' | 'legalEntityId'>, capability: PermissionCode): Promise<boolean> {
  if (!ctx.can(capability)) return false;
  try {
    await authorizeSheet(ctx, sheet, capability);
    return true;
  }
  catch (error) {
    if (HuvelaError.is(error, 'no_access') || HuvelaError.is(error, 'no_permission')) return false;
    throw error;
  }
}

/** A sheet row by id, locked for the command, or `not_found`. */
export async function lockSheet(ctx: CommandContext, id: Id): Promise<SheetRow> {
  const [row] = await ctx.tx.select().from(worktimeTimeSheet)
    .where(and(eq(worktimeTimeSheet.organizationId, ctx.organization.id), eq(worktimeTimeSheet.id, id)))
    .for('update');
  if (!row) throw refuse('not_found', 'sheet_not_found', 'sheetId');
  return row;
}

/** A sheet row by id, or `not_found`. */
export async function findSheet(ctx: OperationContext, id: Id): Promise<SheetRow> {
  const [row] = await ctx.tx.select().from(worktimeTimeSheet)
    .where(and(eq(worktimeTimeSheet.organizationId, ctx.organization.id), eq(worktimeTimeSheet.id, id)));
  if (!row) throw refuse('not_found', 'sheet_not_found', 'sheetId');
  return row;
}

/** Whether a sheet can still change: the current version, open or reviewed. */
export const isOpen = (sheet: Pick<SheetRow, 'isCurrent' | 'state'>): boolean => sheet.isCurrent && (sheet.state === 'open' || sheet.state === 'reviewed');
