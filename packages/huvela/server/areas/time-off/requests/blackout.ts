/**
 * The requests group's seam to the Blackout Periods of the `programming` group: at sending, a
 * request whose dates a Blackout Period blocks is refused (`blackout_blocks`), and one it only
 * warns about is sent with the route fact `crosses_blackout`. A protected type is never touched; a
 * notice is never checked.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { assertNotBlocked } from '../programming/blackouts';
import type { CheckedPeriods } from './common';

/** Refuses dates a Blackout Period blocks; answers whether one applies to them. */
export async function crossesBlackout(ctx: OperationContext, input: { relationshipId: Id; checked: CheckedPeriods }): Promise<boolean> {
  const answer = await assertNotBlocked(ctx, {
    relationshipId: input.relationshipId,
    typeCode: input.checked.type.code,
    category: input.checked.type.category,
    protected: input.checked.type.protected,
    periods: input.checked.periods.map(period => ({ startsOn: period.startsOn, endsOn: period.endsOn })),
    origin: 'request',
  });
  return answer.effect !== 'none';
}
