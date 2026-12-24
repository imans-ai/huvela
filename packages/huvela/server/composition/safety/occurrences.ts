/**
 * Composition registration of operation group `occurrences` of the `safety` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/safety.ts`, in the group order.
 */
import { ethicsChannelStatus, referToEthics } from '../../areas/governance';
import { accidentDeadlineNotice, accidentDeadlineWork, accidentReportKind, causeFactor, disposeReferredText, fatalAccidentNotice, handleAccidentDeadline, occurrenceKind, occurrenceReferralNotice, referredTextDisposal, reportUnattributed } from '../../areas/safety';
import { registerOccurrenceEthics } from '../../areas/safety/ports';
import { registerUnattributedSource } from '../../kernel/audit';
import { registerCatalogKind } from '../../kernel/catalog';
import { registerPortImplementation } from '../../kernel/country';
import { subjectKinds } from '../../kernel/ids';
import { registerNotificationType } from '../../kernel/notifications';
import { registerWorkHandler } from '../../kernel/scheduler';
import { brSafetyOccurrences } from '../../packs/br/safety/occurrences';
import { genericSafetyOccurrences } from '../../packs/generic/safety/occurrences';
import { register as registerFilings } from './filings';

export function register(): void {
  registerCatalogKind(causeFactor);
  subjectKinds.register(occurrenceKind, 'safety');
  subjectKinds.register(accidentReportKind, 'safety');
  registerUnattributedSource(reportUnattributed);
  registerPortImplementation(brSafetyOccurrences, genericSafetyOccurrences);
  registerWorkHandler(referredTextDisposal, disposeReferredText);
  registerNotificationType(occurrenceReferralNotice);
  registerWorkHandler(accidentDeadlineWork, handleAccidentDeadline);
  registerNotificationType(accidentDeadlineNotice);
  registerNotificationType(fatalAccidentNotice);
  registerFilings();
  registerOccurrenceEthics({
    channel: ethicsChannelStatus,
    intake: (ctx, { id, text, reporterPersonId }) => referToEthics(ctx, { source: { area: 'safety', ref: { kind: occurrenceKind, id } }, text, shareReporter: reporterPersonId !== null, reporterPersonId }),
  });
}
