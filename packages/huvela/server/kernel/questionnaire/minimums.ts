/**
 * The Organization minimum of each anonymous family (ADR 0171): one for surveys
 * (default 5) and one for rater groups (default 3), each a dated setting kept as insert-only rows
 * (value, from, reason, by) that never goes below the code floor of 3. Changing one never changes
 * the other, and a change applies only to collections opened afterwards: a collection stores the
 * minimum it opened with.
 *
 * Raising a minimum needs `huvela.questionnaire.configure`; lowering it needs
 * `huvela.questionnaire.minimum_lower` (the privacy officer). Both need a reason.
 */
import type { PermissionCode } from '@imans/app-kit';
import { and, desc, eq, lte } from 'drizzle-orm';
import { recordAuditEvent } from '../audit';
import { MINIMUM_FLOOR } from '../disclosure';
import { HuvelaError } from '../errors';
import { type OperationContext, defineCommand, defineQuery } from '../http';
import type { Id } from '../ids';
import type { Instant } from '../time';
import { minimumKind } from './kinds';
import { MINIMUM_FAMILIES, type MinimumFamily, questionnaireMinimum } from './schema';

/** The family minimums when the Organization set none (ADR 0131, ADR 0101). */
export const DEFAULT_FAMILY_MINIMUMS: Readonly<Record<MinimumFamily, number>> = { survey: 5, rater_group: 3 };

export const CONFIGURE_PERMISSION = 'huvela.questionnaire.configure' as PermissionCode;
export const LOWER_MINIMUM_PERMISSION = 'huvela.questionnaire.minimum_lower' as PermissionCode;

const MAX_MINIMUM = 1000;
const MAX_REASON_LENGTH = 1000;

/** A family's minimum as it stands, and where it comes from. */
export interface OrganizationMinimum {
  readonly family: MinimumFamily;
  readonly minGroupSize: number;
  /** When it took effect; `null` while the code default applies. */
  readonly effectiveFrom: Instant | null;
  readonly reason: string | null;
  readonly setBy: string | null;
}

function invalid(path: string, message: string): never {
  throw new HuvelaError('invalid_input', { message, details: { issues: [{ path: [path], message }] } });
}

/** A family's Organization minimum in effect at `at` (default now). */
export async function familyMinimum(ctx: OperationContext, family: MinimumFamily, at: Instant = ctx.clock.now()): Promise<OrganizationMinimum> {
  const [row] = await ctx.tx.select().from(questionnaireMinimum)
    .where(and(
      eq(questionnaireMinimum.organizationId, ctx.organization.id),
      eq(questionnaireMinimum.family, family),
      lte(questionnaireMinimum.effectiveFrom, at),
    ))
    .orderBy(desc(questionnaireMinimum.effectiveFrom), desc(questionnaireMinimum.id))
    .limit(1);
  if (!row) return { family, minGroupSize: DEFAULT_FAMILY_MINIMUMS[family], effectiveFrom: null, reason: null, setBy: null };
  return { family, minGroupSize: row.minGroupSize, effectiveFrom: row.effectiveFrom, reason: row.reason, setBy: row.setBy };
}

/** A family's Organization minimum as it stands now, with when, why and by whom it was set (`null` while the default applies). */
export const organizationMinimum = defineQuery('questionnaire.organizationMinimum', async (ctx, input: { family: MinimumFamily }): Promise<OrganizationMinimum> => {
  if (!(MINIMUM_FAMILIES as readonly string[]).includes(input.family)) invalid('family', `One of ${MINIMUM_FAMILIES.join(', ')}`);
  return familyMinimum(ctx, input.family);
});

/**
 * Sets a family's Organization minimum from now on, with a reason: a whole number of at least 3.
 * Raising it needs `huvela.questionnaire.configure`, lowering it `huvela.questionnaire.minimum_lower`;
 * setting the value it already has is refused. Collections already open keep theirs.
 */
export const setOrganizationMinimum = defineCommand('questionnaire.setOrganizationMinimum', async (ctx, input: {
  family: MinimumFamily;
  minGroupSize: number;
  reason: string;
}): Promise<OrganizationMinimum & { readonly id: Id }> => {
  if (!(MINIMUM_FAMILIES as readonly string[]).includes(input.family)) invalid('family', `One of ${MINIMUM_FAMILIES.join(', ')}`);
  if (!Number.isInteger(input.minGroupSize) || input.minGroupSize > MAX_MINIMUM) invalid('minGroupSize', 'A whole number');
  if (input.minGroupSize < MINIMUM_FLOOR) {
    throw new HuvelaError('domain_rule_violated', {
      i18nKey: 'huvela.questionnaire.errors.min_group_size',
      params: { floor: MINIMUM_FLOOR },
      message: `The minimum group size is a whole number of at least ${MINIMUM_FLOOR}`,
    });
  }
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (reason.length === 0 || reason.length > MAX_REASON_LENGTH) invalid('reason', `A reason of 1 to ${MAX_REASON_LENGTH} characters`);
  const current = await familyMinimum(ctx, input.family);
  if (input.minGroupSize === current.minGroupSize) {
    throw new HuvelaError('domain_rule_violated', {
      i18nKey: 'huvela.questionnaire.errors.minimum_unchanged',
      params: { minimum: current.minGroupSize },
      message: 'The minimum already has this value',
    });
  }
  const permission = input.minGroupSize > current.minGroupSize ? CONFIGURE_PERMISSION : LOWER_MINIMUM_PERMISSION;
  if (!ctx.can(permission)) throw new HuvelaError('no_permission', { params: { permission }, message: `questionnaire: needs ${permission}` });
  const setBy = ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId;
  const effectiveFrom = ctx.clock.now();
  const [row] = await ctx.tx.insert(questionnaireMinimum)
    .values({ organizationId: ctx.organization.id, family: input.family, minGroupSize: input.minGroupSize, effectiveFrom, reason, setBy })
    .returning();
  await recordAuditEvent(ctx, {
    action: input.minGroupSize > current.minGroupSize ? 'questionnaire.minimum.raised' : 'questionnaire.minimum.lowered',
    subject: { kind: minimumKind, id: row!.id },
    changes: [{ table: questionnaireMinimum, id: row!.id, fields: [{ column: questionnaireMinimum.minGroupSize, from: current.minGroupSize, to: input.minGroupSize }] }],
    reason,
  });
  return { id: row!.id, family: input.family, minGroupSize: row!.minGroupSize, effectiveFrom: row!.effectiveFrom, reason: row!.reason, setBy: row!.setBy };
});
