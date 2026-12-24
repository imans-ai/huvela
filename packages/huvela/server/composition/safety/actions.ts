/**
 * Composition registration of operation group `actions` of the `safety` area: wires its registries,
 * port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/safety.ts`, in the group order.
 */
import { actionKind, actionSummaries, inspectionKind, noticeKind, safetyOccurrenceMerge } from '../../areas/safety';
import { registerActionSummarySource } from '../../kernel/action-plans';
import { subjectKinds } from '../../kernel/ids';
import { registerMergeRepoint } from '../../kernel/people-port';

export function register(): void {
  subjectKinds.register(actionKind, 'safety');
  subjectKinds.register(inspectionKind, 'safety');
  subjectKinds.register(noticeKind, 'safety');
  registerMergeRepoint(safetyOccurrenceMerge);
  registerActionSummarySource({ key: 'safety.actions', labelKey: 'huvela.safety.nav.actions', summaries: actionSummaries });
}
