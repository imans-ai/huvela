/**
 * Composition registration of operation group `programming` of the `time-off` area: wires its port
 * implementations, handlers, subscribers and jobs. Run at boot by `server/composition/time-off.ts`,
 * in the group order.
 *
 * Brazilian vacation: the subject kinds, the Request Type of a vacation proposal, the
 * notification types, the due work of vacation-at-risk alerts, the import sheet of the opening
 * state, the vacation Rule Parameters with the `br` pack's precedence, and the `br` pack's regimes
 * (`time-off.regimes`), vacation rules (`time-off.vacation`) and Statutory Datasets. A
 * recomputed lot (`time-off.entitlement.changed.v1`, entitlements group) reschedules its alerts.
 * Collective programming: the subject kinds of Collective Absences and Blackout Periods, the
 * Request Type `time-off.collective_absence`, the notification of an applied one, and the `br`
 * pack's `time-off.collective` review (the `generic` pack has none: a plain shutdown).
 */
import { registerRequestType } from '../../kernel/approvals';
import { registerDataset, registerPortImplementation } from '../../kernel/country';
import { subjectKinds } from '../../kernel/ids';
import { registerSheet } from '../../kernel/import';
import { registerNotificationType } from '../../kernel/notifications';
import { subscribe } from '../../kernel/outbox';
import { registerRuleImplementation, registerRuleParameter } from '../../kernel/rules';
import { registerWorkHandler } from '../../kernel/scheduler';
import {
  electionKind, entitlementChanged, openingKind, programmingKind, programmingNotificationTypes, registerCollectiveAbsences, runVacationRisk, scheduleRiskAlertsFor,
  vacationOpeningSheet, vacationProposalType, vacationRiskWork,
} from '../../areas/time-off';
import {
  vacationAlertLeadDaysParameter, vacationExtraDaysParameter, vacationNoticeDaysParameter, vacationStartRestrictedDaysParameter,
} from '../../areas/time-off/ports';
import { brCollectiveAbsence, brEntitlementRegimes, brVacationDatasets, brVacationParameters, brVacationRules } from '../../packs/br/time-off';

export function register(): void {
  subjectKinds.register(programmingKind, 'time-off');
  subjectKinds.register(electionKind, 'time-off');
  subjectKinds.register(openingKind, 'time-off');

  registerDataset(...brVacationDatasets);
  registerPortImplementation(brEntitlementRegimes, brVacationRules);
  registerRuleParameter(vacationNoticeDaysParameter, vacationExtraDaysParameter, vacationStartRestrictedDaysParameter, vacationAlertLeadDaysParameter);
  registerRuleImplementation(...brVacationParameters);

  registerRequestType(vacationProposalType);
  for (const type of programmingNotificationTypes) registerNotificationType(type);
  registerWorkHandler(vacationRiskWork, async (ctx, work) => runVacationRisk(ctx, work.payload));
  registerSheet(vacationOpeningSheet);

  // Collective Absences and Blackout Periods, and the `br` pack's collective review.
  registerCollectiveAbsences();
  registerPortImplementation(brCollectiveAbsence);

  subscribe(entitlementChanged, {
    name: 'time-off.vacationRiskAfterLot',
    handle: async (ctx, event) => {
      await scheduleRiskAlertsFor(ctx, event.data.relationshipId);
    },
  });
}
