/**
 * Composition registration of operation group `rosters` of the `worktime` area: the group's own
 * registrations (the subject kind, the `worktime.rosters` port, the planning and publishing
 * capabilities, the publication's notification, the Planned Shift source of the Expected Day and
 * the `late_roster_change` finding) and both packs' roster checks. Run at boot by
 * `server/composition/worktime.ts`, in the group order.
 *
 * The reason-free roster constraints have no source yet: `occupational-health` answers
 * `registerRosterConstraintSource` once it exposes its restrictions;
 * until then a publication reads none.
 */
import { registerPortImplementation } from '../../kernel/country';
import { registerRosters } from '../../areas/worktime';
import { brRosters } from '../../packs/br/worktime';
import { genericRosters } from '../../packs/generic/worktime';

export function register(): void {
  registerRosters();
  registerPortImplementation(brRosters, genericRosters);
}
