/**
 * Operation group `occurrences` of the `safety` area, server side: its commands and queries,
 * re-exported by the area's entry point (`server/areas/safety/index.ts`), which lists one line per
 * group.
 */
export { reportOccurrence, reportUnattributed, reportOnBehalf, recordOccupationalDisease, triage, dismiss, markDuplicate, closeOccurrence, occurrences, occurrenceKind, occurrenceReported, occurrenceClosed } from './records';
export { consequences as occurrenceConsequences, kinds as occurrenceKinds } from './ports';
export { openInvestigation, concludeInvestigation, waiveInvestigation } from './investigations';
export { causeFactor, causeFactorOptions } from './catalog';
export { controlLevels as safetyControls } from './domain';
export { referToEthicsChannel, consentToEthicsHandover, disposeReferredText, referredTextDisposal, ethicsAddress, occurrenceReferralNotice, referralInstructions } from './referrals';
export { accidentFilingFacts, accidentReceiptRecorded, accidentReportFor, accidentReportKind, accidentReportRecorded, accidentReports, accidentReportSubject, decideReportability, draftAccidentReport, handOver, linkAbsence, markReady, recordDelivery, recordReceipt, reportabilityDecisions, timeAwayIndicated } from './reports';
export { accidentAgenda, accidentDeadlineNotice, accidentDeadlineWork, fatalAccidentNotice, handleAccidentDeadline } from './deadlines';
export { accidentAbsenceFindings, syncAccidentAbsenceFinding, timeAwayFindings } from './absence-findings';
