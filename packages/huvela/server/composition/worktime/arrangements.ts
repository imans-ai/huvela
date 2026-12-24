/**
 * Composition registration of operation group `arrangements` of the `worktime` area: the group's
 * own registrations (subject kinds, the `worktime.arrangements` port, the `worktime.*` Rule
 * Parameters), both packs' rules for the parameters with the Brazil dataset `worktime.limits`, both
 * packs' Arrangement checks, the Working-time Arrangement as the people area's
 * `worktime.arrangement` fact group, the Person Record's Time tab, and the Arrangement's time zone
 * as `timeclock`'s punch zone source, and the function bonus of CLT art. 62, II read from
 * `pay.payFacts` (a pack cannot call an area, so composition passes the fact into the pack's
 * `validateArrangement`). Run at boot by `server/composition/worktime.ts`, in the group order.
 */
import { registerDataset, registerPortImplementation } from '../../kernel/country';
import { Id } from '../../kernel/ids';
import { registerRuleImplementation } from '../../kernel/rules';
import { LocalDate } from '../../kernel/time';
import { registerJourneyAction } from '../../areas/journeys/ports';
import { TIME_TAB, arrangement, arrangementGroup, registerArrangements, registerFunctionBonusSource } from '../../areas/worktime';
import { FUNCTION_BONUS_ELEMENT, payFacts } from '../../areas/pay';
import { registerPunchZoneSource } from '../../areas/timeclock';
import { registerFactGroup, registerRecordTabRule } from '../../areas/people/ports';
import { brArrangements, brWorktimeLimits, brWorktimeParameters } from '../../packs/br/worktime';
import { genericArrangements, genericWorktimeParameters } from '../../packs/generic/worktime';

export function register(): void {
  registerArrangements();
  registerJourneyAction({
    key: 'worktime.schedule_assigned', owner: 'worktime', statutory: true, params: {},
    async start(_ctx, { relationshipId, referenceDate }) {
      return `${relationshipId}:${referenceDate ?? ''}`;
    },
    async status(ctx, ref) {
      const [id, on] = ref.split(':');
      const relationshipId = Id.schema.safeParse(id);
      const date = LocalDate.schema.safeParse(on);
      if (!relationshipId.success || !date.success) return 'blocked';
      const fact = await arrangement(ctx, { relationshipId: relationshipId.data, date: date.data });
      return fact?.scheduleVersionId ? 'done' : 'open';
    },
    async reverse() { return 'nothing_to_reverse'; },
  });
  registerDataset(brWorktimeLimits);
  registerRuleImplementation(...brWorktimeParameters, ...genericWorktimeParameters);
  registerPortImplementation(brArrangements, genericArrangements);
  registerFactGroup(arrangementGroup);
  registerRecordTabRule({
    id: TIME_TAB,
    visible: (_ctx, viewer) => viewer.can('huvela.time.view') && (viewer.self || viewer.classes.includes('employment')),
  });
  // The legal zone of a punch: the Arrangement's override for a remote worker, else the employment
  // context's.
  registerPunchZoneSource(async (ctx, input) => (await arrangement(ctx, { relationshipId: input.relationshipId, date: input.date }))?.timeZone ?? null);
  // The function bonus: the fixed Pay Element `function_premium` as a share of base pay on the
  // date; none recorded while base pay is known is a bonus of zero, and nothing is known without
  // it.
  registerFunctionBonusSource(async (ctx, input) => {
    const facts = (await payFacts(ctx, { relationshipIds: [input.relationshipId], from: input.date, to: input.date })).get(input.relationshipId);
    if (!facts || facts.segments.length === 0) return null;
    const bonus = facts.fixedComponents.find(component => component.elementCode === FUNCTION_BONUS_ELEMENT);
    if (bonus) return bonus.fraction === null ? null : { fraction: bonus.fraction };
    return facts.fixedComponentsKnown ? { fraction: '0' } : null;
  });
}
