/**
 * Processing Registry declarations of operation group `capture` of the `timeclock` area (ADR 0045).
 * Spread into the area's `privacy.ts`.
 *
 * - `timeclock.capture_evidence`: coordinates, photo reference and IP address taken at a punch
 *   (`protected`), only where an Establishment's policy asks. Default basis: legitimate interest,
 *   documented by the impact assessment the policy requires. Retention code
 *   `timeclock.capture_evidence`: an Organization setting between four and 60 months,
 *   default 12 months (the row carries its own `dispose_on`); no pack entry yet, so the privacy
 *   module retains it until one declares the period. Disposal deletes the rows; the punch keeps its
 *   commitment and both chains still verify.
 * - `timeclock.punch_policies`: who recorded a policy and its impact assessment (`directory`).
 *
 * Not legal advice.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { eraseEvidence, exportEvidence } from './privacy-handlers';
import { timeclockCaptureEvidence, timeclockPunchPolicy } from './schema';

export const privacy = [
  {
    activity: 'timeclock.capture_evidence',
    purposeKey: 'huvela.timeclock.capture.purposes.capture_evidence',
    dataClasses: ['protected'],
    tables: [timeclockCaptureEvidence],
    legalBasis: 'legitimate_interest',
    retention: 'timeclock.capture_evidence',
    export: exportEvidence,
    erase: eraseEvidence,
  },
  {
    activity: 'timeclock.punch_policies',
    purposeKey: 'huvela.timeclock.capture.purposes.punch_policies',
    dataClasses: ['directory'],
    tables: [timeclockPunchPolicy],
    legalBasis: 'legitimate_interest',
    retention: 'labour.records',
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
