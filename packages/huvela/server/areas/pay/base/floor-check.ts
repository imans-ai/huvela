/**
 * The floor check of base pay: resolves the Rule Parameter `pay.salary_floor` for the relationship
 * on the date, with its Job, function and weekly-hours band as qualifiers, and hands the answer to
 * the pack's `compareToFloor`. Shared by the fact group's validation, the import sheet's plan and
 * the `floorStatus` read, so that all three say the same thing.
 *
 * - `resolved` and the amount below it: `below`, which blocks a Movement (`floorBlocks`); the
 *   exception that lets one through is not built yet (see the closing comment).
 * - `needs_review`, `conflict`, `stale_dataset`: `needs_review`, which never blocks.
 * - Nothing to compare with (no source sets a floor, the pack does not know the parameter, the
 *   relationship is not in force yet, as in a hire's draft): `not_checked`, saying why.
 */
import { HuvelaError } from '../../../kernel/errors';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type MoneyValue, type Resolution, resolveRuleParameter } from '../../../kernel/rules';
import type { LocalDate } from '../../../kernel/time';
import { facts } from '../../people';
import type { PayUnit } from './domain/base-pay';
import { FULL_TIME_WEEKLY_HOURS, type FloorStatus, hoursBandOf, hoursOfBand, uncheckedFloor } from './domain/floor';
import { salaryFloor } from './ports';
import { statutoryFor } from './statutory';

/** What the check needs of the base pay value. */
export interface FloorSubject {
  readonly amount: string | null;
  readonly currency: string | null;
  readonly payUnit: PayUnit;
}

/** What is known about the relationship that qualifies a floor. */
export interface FloorQualifiers {
  readonly jobId: Id | null;
  readonly functionJobId: Id | null;
  readonly weeklyHours: string | null;
}

/** Whether the employment context refused the relationship: it does not exist or is not in force on the date. */
const notInForce = (error: unknown): boolean =>
  error instanceof HuvelaError && (error.code === 'not_found' || error.i18nKey === 'huvela.structure.errors.not_in_force');

/**
 * The Job, function and contracted hours of a relationship on a date: those a Movement carries
 * (`earlier`, in the order of the groups), else those in force.
 */
export async function floorQualifiersOf(ctx: OperationContext, input: { relationshipId: Id; date: LocalDate; earlier?: Readonly<Record<string, unknown>> }): Promise<FloorQualifiers> {
  const carried = {
    assignment: input.earlier?.assignment as { jobId?: Id | null; functionJobId?: Id | null } | undefined,
    terms: input.earlier?.contract_terms as { weeklyHours?: string | null } | undefined,
  };
  let assignment = carried.assignment ?? null;
  let weeklyHours = carried.terms === undefined ? undefined : carried.terms.weeklyHours ?? null;
  if (assignment === null || weeklyHours === undefined) {
    const view = await facts(ctx, { relationshipId: input.relationshipId, date: input.date, groups: ['assignment', 'contract_terms'] }).catch((error: unknown) => {
      if (error instanceof HuvelaError && error.code === 'not_found') return null;
      throw error;
    });
    const held = view?.groups.assignment;
    if (assignment === null && held?.state === 'known') assignment = held.value as { jobId?: Id | null; functionJobId?: Id | null };
    const terms = view?.groups.contract_terms;
    if (weeklyHours === undefined) weeklyHours = terms?.state === 'known' ? (terms.value as { weeklyHours?: string | null }).weeklyHours ?? null : null;
  }
  return { jobId: assignment?.jobId ?? null, functionJobId: assignment?.functionJobId ?? null, weeklyHours: weeklyHours ?? null };
}

/** The floor status of a base pay value of a relationship on a date. */
export async function floorOf(ctx: OperationContext, input: {
  relationshipId: Id;
  country: string;
  date: LocalDate;
  value: FloorSubject;
  earlier?: Readonly<Record<string, unknown>>;
}): Promise<FloorStatus> {
  const { value } = input;
  if (value.amount === null || value.currency === null) return uncheckedFloor(null);
  const { port } = statutoryFor(input.country, input.date);
  const qualifiers = await floorQualifiersOf(ctx, input);
  const weeklyHours = qualifiers.weeklyHours === null ? null : Number(qualifiers.weeklyHours);
  const band = hoursBandOf(weeklyHours);
  let resolution: Resolution;
  try {
    resolution = await resolveRuleParameter(ctx, {
      parameter: salaryFloor,
      relationshipId: input.relationshipId,
      date: input.date,
      qualifiers: {
        ...(qualifiers.jobId ? { job: qualifiers.jobId } : {}),
        ...(qualifiers.functionJobId ? { function: qualifiers.functionJobId } : {}),
        ...(band ? { hours_band: band } : {}),
      },
    });
  }
  catch (error) {
    // A hire's draft is not in force yet: the employment context the rules read does not exist.
    if (notInForce(error)) return { state: 'not_checked', reason: 'not_in_force' };
    throw error;
  }
  switch (resolution.status) {
    case 'resolved': {
      const floor = resolution.value as MoneyValue;
      const winner = resolution.winner!;
      const rowBand = winner.row?.qualifiers.hours_band;
      const statedFor = typeof rowBand === 'string' ? hoursOfBand(rowBand) : Number(winner.facts.weeklyHours ?? FULL_TIME_WEEKLY_HOURS);
      return port.compareToFloor({
        amount: value.amount,
        currency: value.currency,
        payUnit: value.payUnit,
        weeklyHours,
        floor: { amount: floor.amount, currency: floor.currency, weeklyHours: statedFor ?? FULL_TIME_WEEKLY_HOURS, source: winner.origin.reference ?? winner.origin.label ?? winner.source },
        date: input.date,
      });
    }
    case 'needs_review':
      return resolution.reasonKey === 'huvela.rules.reasons.no_candidate'
        ? { state: 'not_checked', reason: 'no_floor' }
        : { state: 'needs_review', reason: 'needs_review' };
    case 'conflict':
      return { state: 'needs_review', reason: 'conflict' };
    case 'stale_dataset':
      return { state: 'needs_review', reason: 'stale_dataset' };
    default:
      return { state: 'not_checked', reason: 'unsupported' };
  }
}
