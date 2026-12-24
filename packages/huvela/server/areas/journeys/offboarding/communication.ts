/**
 * The Communication (ADR 0082): the moment the person is told, and the only moment an employer's
 * decided ending becomes known.
 *
 * `recordCommunication(ctx, { caseId, communicatedAt, mode, witnesses, noticeDocumentVersionId,
 * acknowledgement, byPersonId })` writes the immutable Communication, runs the pack's plan again
 * with the real instant (a new Notice Record revision), applies the authorised termination in
 * `people` on the day after the derived termination date (`applyAuthorized`, which notifies the
 * person and publishes `people.movement.applied.v1`), releases the offboarding Journey with the
 * new dates, recomputes the Dismissal Assessment, discloses the case and publishes
 * `journeys.offboarding.communicated.v1`, all in one transaction. A termination applied at
 * approval (a resignation) keeps its date; the Communication records how the decision was told.
 */
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { Instant, LocalDate } from '../../../kernel/time';
import { applyAuthorized } from '../../people';
import { findJourney, releaseRun } from '../engine/journeys';
import { computeAssessment, isCurrent } from './assessment';
import { type CaseChanged, type CaseRow, actorOf, auditSubject, caseChanged, caseForHr, subjectOf, updateCase } from './cases';
import { ACKNOWLEDGEMENTS, type Acknowledgement, COMMUNICATION_MODES, type CommunicationMode, appliedAtCommunication } from './domain/model';
import { offboardingCommunicated } from './events';
import { offboardingCaseKind, refuse } from './kinds';
import { dayOf, latestNotice, writeNotice } from './notice';
import { followDates, movementStateOf, settle } from './planning';
import { journeysCommunication, journeysOffboardingCase } from './schema';

export interface RecordCommunicationInput {
  readonly caseId: Id;
  /** When the person was told; never in the future. */
  readonly communicatedAt: Instant;
  readonly mode: CommunicationMode;
  /** Who told them, when it was someone in the Organization. */
  readonly byPersonId?: Id | null;
  /** The names of the witnesses (required for a refusal witnessed). */
  readonly witnesses?: readonly string[] | null;
  /** The notice letter's Document version, when one was handed over. */
  readonly noticeDocumentVersionId?: Id | null;
  readonly acknowledgement: Acknowledgement;
}

/**
 * HR records the Communication of a decided case. Refused before the decision, twice, in the
 * future, or for a witnessed refusal without witnesses. Send the case's version.
 */
export const recordCommunication = defineCommand('journeys.recordCommunication', async (ctx, input: RecordCommunicationInput): Promise<CaseChanged> => {
  let row = await caseForHr(ctx, input.caseId);
  ctx.expectVersion(row.version);
  if (!Instant.is(input.communicatedAt)) throw refuse('invalid_input', 'instant', ['communicatedAt']);
  if (Instant.compare(input.communicatedAt, ctx.clock.now()) > 0) throw refuse('invalid_input', 'communicated_in_future', ['communicatedAt']);
  if (!(COMMUNICATION_MODES as readonly string[]).includes(input.mode)) throw refuse('invalid_input', 'unknown_mode', ['mode']);
  if (!(ACKNOWLEDGEMENTS as readonly string[]).includes(input.acknowledgement)) throw refuse('invalid_input', 'unknown_acknowledgement', ['acknowledgement']);
  const witnesses = (input.witnesses ?? []).map(name => name.trim()).filter(name => name !== '');
  if (witnesses.length > 5 || witnesses.some(name => name.length > 200)) throw refuse('invalid_input', 'witnesses', ['witnesses']);
  if (input.acknowledgement === 'refused_with_witnesses' && witnesses.length === 0) throw refuse('invalid_input', 'witnesses_required', ['witnesses']);
  if (input.byPersonId != null && !Id.is(input.byPersonId)) throw refuse('invalid_input', 'person', ['byPersonId']);
  if (input.noticeDocumentVersionId != null && !Id.is(input.noticeDocumentVersionId)) throw refuse('invalid_input', 'document', ['noticeDocumentVersionId']);

  row = await settle(ctx, row);
  if (row.state === 'communicated' || row.state === 'closed') throw refuse('domain_rule_violated', 'already_communicated');
  if (row.state !== 'decided') throw refuse('domain_rule_violated', 'case_not_decided', null, { state: row.state });
  const movement = await movementStateOf(ctx, row);
  const authorized = movement?.state === 'authorized';
  if (appliedAtCommunication(row.modality) && !authorized) throw refuse('domain_rule_violated', 'case_not_decided', null, { state: row.state });

  const communication = await writeCommunication(ctx, row, { ...input, witnesses });

  // The plan again with the real instant: an authorised termination takes the dates it derives;
  // one applied at approval keeps its own.
  const previous = await latestNotice(ctx, row.id);
  const communicatedOn = await dayOf(ctx, row, input.communicatedAt);
  const proposed = row.proposedLastDay && LocalDate.compare(row.proposedLastDay, communicatedOn) >= 0 ? row.proposedLastDay : null;
  const notice = await writeNotice(ctx, row, {
    givenAt: input.communicatedAt,
    communicated: true,
    regime: row.regime,
    requestedLastDay: authorized ? proposed : previous?.lastDayWorked ?? proposed,
    reducedHoursOption: previous?.reducedHoursOption ?? null,
  });
  const withRevision = { ...row, noticeRevision: notice.revision };
  const assessment = await computeAssessment(ctx, withRevision);
  if (authorized) {
    if (!isCurrent(withRevision, assessment)) throw refuse('domain_rule_violated', 'assessment_not_current');
    if ((assessment.outcome === 'review' || assessment.outcome === 'block') && assessment.outcome !== movement.protection) {
      throw refuse('domain_rule_violated', 'protection_changed');
    }
    const applied = await applyAuthorized(ctx, { movementId: movement.movementId, effectiveDate: LocalDate.addDays(notice.terminationDate, 1) });
    if (applied.state !== 'applied') throw refuse('domain_rule_violated', 'movement_not_applied');
  }

  const journeyId = await followDates(ctx, withRevision, notice, communicatedOn);
  if (journeyId) {
    const journey = await findJourney(ctx, journeyId, { lock: true });
    if (journey.state === 'proposed') await releaseRun(ctx, journey);
  }
  const after = await updateCase(ctx, row, { state: 'communicated', disclosed: true, communicatedAt: input.communicatedAt, noticeRevision: notice.revision, journeyId });
  await recordAuditEvent(ctx, {
    action: 'journeys.offboarding.communicated',
    subject: auditSubject(row),
    changes: [
      { table: journeysCommunication, id: communication.id, fields: [journeysCommunication.communicatedAt, journeysCommunication.mode, journeysCommunication.acknowledgement] },
      { table: journeysOffboardingCase, id: row.id, fields: [{ column: journeysOffboardingCase.state, from: row.state, to: 'communicated' }, journeysOffboardingCase.disclosed] },
    ],
  });
  await publish(ctx, offboardingCommunicated, {
    subject: { kind: offboardingCaseKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: {
      caseId: row.id,
      relationshipId: row.relationshipId,
      personId: row.personId,
      legalEntityId: row.legalEntityId,
      modality: row.modality,
      lastDayWorked: notice.lastDayWorked,
      terminationDate: notice.terminationDate,
    },
  });
  return caseChanged(after);
});

/** Writes the immutable Communication of a case, for the command and the demo. */
export async function writeCommunication(ctx: CommandContext, row: CaseRow, input: Omit<RecordCommunicationInput, 'caseId'>): Promise<typeof journeysCommunication.$inferSelect> {
  const [communication] = await ctx.tx.insert(journeysCommunication).values({
    organizationId: ctx.organization.id,
    caseId: row.id,
    ...subjectOf(row),
    communicatedAt: input.communicatedAt,
    byPersonId: input.byPersonId ?? null,
    mode: input.mode,
    witnesses: [...(input.witnesses ?? [])],
    noticeDocumentVersionId: input.noticeDocumentVersionId ?? null,
    acknowledgement: input.acknowledgement,
    recordedBy: actorOf(ctx),
  }).returning();
  return communication!;
}
