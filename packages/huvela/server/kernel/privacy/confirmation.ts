/**
 * The confirmation of retention periods (ADR 0072): a pack's default period is policy, not law, so
 * an administrator confirms, per Legal Entity and activity, the period in force (the
 * Organization's, else the pack's default, never below the legal minimum) before relying on it.
 * Until the period in force is confirmed, every disposal proposal relying on a pack default carries
 * the validation flag. A confirmation names the period it confirmed: when the period later changes
 * (a new Organization period, a dataset upgrade), it no longer counts until confirmed again.
 */
import { and, eq } from 'drizzle-orm';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import type { LegalEntityView } from '../structure';
import type { Instant, LocalDate } from '../time';
import { awaitsConfirmation, retentionMonths } from './domain/retention';
import { refuse } from './errors';
import { legalMinimum } from './minima';
import { declarationOf } from './registry';
import { retentionConfirmation } from './schema';

export interface RetentionConfirmationView {
  /** The period confirmed, in months from the anchor. */
  readonly months: number;
  readonly confirmedAt: Instant;
  /** The Host User who confirmed. */
  readonly confirmedBy: string;
  /** It confirmed the period now in force. */
  readonly current: boolean;
  readonly version: number;
}

export interface RetentionPeriodView {
  readonly legalEntityId: Id;
  readonly activity: string;
  /** The date the period is read on. */
  readonly on: LocalDate;
  /** The legal minimum in months; `null`: the pack lists none and records are retained without end. */
  readonly minimumMonths: number | null;
  /** The pack's default period; `null`: it proposes none. */
  readonly defaultMonths: number | null;
  /** The period the Organization chose in the processing overlay; `null`: none. */
  readonly organizationMonths: number | null;
  /** The period in force, `max(minimum, organization ?? default ?? 0)`; `null`: retained without end. */
  readonly months: number | null;
  /** The pack's entry awaits a specialist's validation. */
  readonly awaitingValidation: boolean;
  /** The pack proposes a default and the period in force is not confirmed: proposals carry the validation flag. */
  readonly awaitingConfirmation: boolean;
  readonly confirmation: RetentionConfirmationView | null;
}

export type ConfirmationRow = typeof retentionConfirmation.$inferSelect;

export function registered(activity: string) {
  const entry = declarationOf(activity);
  if (!entry) throw refuse('invalid_input', 'unknown_activity', ['activity']);
  return entry;
}

export async function findConfirmation(ctx: OperationContext, input: { legalEntityId: Id; activity: string }, options: { lock?: boolean } = {}): Promise<ConfirmationRow | null> {
  const query = ctx.tx.select().from(retentionConfirmation).where(and(
    eq(retentionConfirmation.organizationId, ctx.organization.id),
    eq(retentionConfirmation.legalEntityId, input.legalEntityId),
    eq(retentionConfirmation.activity, input.activity),
  ));
  const [row] = await (options.lock ? query.for('update') : query);
  return row ?? null;
}

/** The period last confirmed for an activity at a Legal Entity; `undefined` when nobody confirmed one. */
export async function confirmedMonths(ctx: OperationContext, input: { legalEntityId: Id; activity: string }): Promise<number | undefined> {
  return (await findConfirmation(ctx, input))?.months;
}

/** Every confirmation of the Organization, keyed `<legalEntityId>:<activity>`, for the processing record. */
export async function confirmationsOf(ctx: OperationContext): Promise<Map<string, ConfirmationRow>> {
  const rows = await ctx.tx.select().from(retentionConfirmation).where(eq(retentionConfirmation.organizationId, ctx.organization.id));
  return new Map(rows.map(row => [`${row.legalEntityId}:${row.activity}`, row]));
}

/** The period of an activity at a Legal Entity on a date, from the pack, the overlay and the confirmation given. */
export function periodView(entity: LegalEntityView, activity: string, on: LocalDate, organization: number | null, confirmation: ConfirmationRow | null): RetentionPeriodView {
  const { declaration } = registered(activity);
  const minimum = legalMinimum(entity, declaration.retention, on)?.minimum ?? null;
  const months = retentionMonths(minimum, organization);
  return {
    legalEntityId: entity.id,
    activity,
    on,
    minimumMonths: minimum?.months ?? null,
    defaultMonths: minimum?.defaultMonths ?? null,
    organizationMonths: organization,
    months,
    awaitingValidation: minimum?.awaitingValidation ?? false,
    awaitingConfirmation: awaitsConfirmation(minimum, organization, confirmation?.months),
    confirmation: confirmation
      ? { months: confirmation.months, confirmedAt: confirmation.confirmedAt, confirmedBy: confirmation.confirmedBy, current: confirmation.months === months, version: confirmation.version }
      : null,
  };
}
