/**
 * Composition registration of operation group `equity` of the `compensation` area: wires its port
 * implementations, handlers, subscribers and jobs. Run at boot by
 * `server/composition/compensation.ts`, in the group order.
 */
import { equityAnalysisKind, equityPlanOrigin, equityReportCycleKind, equityRunKind, payInformationRequestKind } from '../../areas/compensation';
import { registerOriginKind } from '../../kernel/action-plans';
import { registerDataset, registerPortImplementation } from '../../kernel/country';
import { subjectKinds } from '../../kernel/ids';
import { brEquityCalendar, brEquityQuestionnaire, brEquityReporting } from '../../packs/br/compensation/equity-reporting';
import { register as registerAnalytics } from './analytics';

export function register(): void {
  subjectKinds.register(equityReportCycleKind, 'compensation');
  subjectKinds.register(equityAnalysisKind, 'compensation');
  subjectKinds.register(equityRunKind, 'compensation');
  subjectKinds.register(payInformationRequestKind, 'compensation');
  registerDataset(brEquityCalendar, brEquityQuestionnaire);
  registerPortImplementation(brEquityReporting);
  registerOriginKind(equityPlanOrigin);
  registerAnalytics();
}
