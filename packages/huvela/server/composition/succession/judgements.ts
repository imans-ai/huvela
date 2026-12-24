/**
 * Composition registration of operation group `judgements` of the `succession` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/succession.ts`, in the group order.
 */
import { riskClock, riskKind } from '../../areas/succession';
import { registerTalentPlacements } from '../../areas/succession/ports';
import { talentPlacements } from '../../areas/performance';
import { registerItemClock } from '../../kernel/privacy';
import { subjectKinds } from '../../kernel/ids';
import { LocalDate, TimeZone, today } from '../../kernel/time';

export function register(): void {
  subjectKinds.register(riskKind, 'succession');
  registerItemClock(riskClock);
  registerTalentPlacements(async (ctx, input) => {
    const placements = await talentPlacements(ctx, input);
    const on = today(ctx.clock, TimeZone.utc);
    return [...placements].flatMap(([relationshipId, result]) => result.placement.state === 'placed'
      ? [{
          relationshipId, label: `${result.placement.row} / ${result.placement.column}`, placedOn: result.asOf,
          stale: LocalDate.addMonths(result.asOf, 18) < on,
        }]
      : []);
  });
}
