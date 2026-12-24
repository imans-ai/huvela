/**
 * The return check: occupational health's answer about a person's return after an absence, through
 * the port `occupationalHealth.fitnessForReturn` that area registers (`registerFitnessForReturn`).
 * `pending` means a return exam is scheduled and its result is not in; `unknown` means nothing is
 * scheduled, or no area answers yet. The two are never merged: the leave panel and a Return Case
 * say which one holds.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type FitnessAnswer, fitnessForReturnPort } from './ports';

/** Occupational health's answer about the return from an absence, or `unknown` while no area answers it. */
export async function fitnessForReturn(ctx: OperationContext, absence: { readonly id: Id; readonly relationshipId: Id }): Promise<FitnessAnswer> {
  const port = fitnessForReturnPort();
  if (!port) return 'unknown';
  return port(ctx, { relationshipId: absence.relationshipId, absenceId: absence.id });
}
