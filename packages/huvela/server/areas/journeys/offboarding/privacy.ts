/**
 * Processing Registry declarations of operation group `offboarding` of the `journeys` area. Spread
 * into the area's `privacy.ts`.
 *
 * - `journeys.offboarding_cases`: Offboarding Cases, their Need-to-know Lists, Notice Record
 *   revisions, the Communication and the Dismissal Assessment (class `employment`; basis the
 *   contract and the legal obligation). Kept with the personnel record under the pack's
 *   `labour.records` rule and never disposed while a claim period runs: no erase handler, so the
 *   records are never proposed for disposal on their own. The export returns the Person's cases
 *   with the notice, the Communication without the witnesses' names, and the assessment's outcome.
 * - `journeys.work_handover`: the Work Hand-over (class `employment`; legitimate interest). The
 *   successors are third parties: the export names none.
 * - `journeys.exit_conversations`: the identified Exit Conversation, its notes and Departure Factors
 *   (class `employment`, read only with `huvela.exit_interviews.read`; legitimate interest). The
 *   intended period is 24 months after the end, pending validation; until a pack rule exists it
 *   follows `labour.records`, and its erase handler removes the Person's conversations.
 * - `journeys.rehire_notes`: Rehire Notes (class `disciplinary`; legitimate interest), in the
 *   Person's own export; the erase handler removes them.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import {
  journeysAssessment, journeysCommunication, journeysExitConversation, journeysHandoverItem, journeysNeedToKnow, journeysNotice, journeysOffboardingCase, journeysRehireNote,
} from './schema';

async function casesOf(ctx: OperationContext, personId: Id) {
  return ctx.tx.select().from(journeysOffboardingCase)
    .where(and(eq(journeysOffboardingCase.organizationId, ctx.organization.id), eq(journeysOffboardingCase.personId, personId)));
}

async function exportCases(ctx: OperationContext, personId: Id) {
  const rows = await casesOf(ctx, personId);
  const ids = rows.map(row => row.id);
  if (ids.length === 0) return [];
  const of = ctx.organization.id;
  const notices = await ctx.tx.select().from(journeysNotice).where(and(eq(journeysNotice.organizationId, of), inArray(journeysNotice.caseId, ids)));
  const communications = await ctx.tx.select().from(journeysCommunication).where(and(eq(journeysCommunication.organizationId, of), inArray(journeysCommunication.caseId, ids)));
  const assessments = await ctx.tx.select().from(journeysAssessment).where(and(eq(journeysAssessment.organizationId, of), inArray(journeysAssessment.caseId, ids)));
  return rows.map(row => ({
    id: row.id,
    relationshipId: row.relationshipId,
    modality: row.modality,
    initiator: row.initiator,
    state: row.state,
    requestedAt: row.requestedAt,
    communicatedAt: row.communicatedAt,
    closedAt: row.closedAt,
    notices: notices.filter(item => item.caseId === row.id).map(item => ({
      revision: item.revision, givenAt: item.givenAt, regime: item.regime, baseDays: item.baseDays, lastDayWorked: item.lastDayWorked, terminationDate: item.terminationDate, projectedEnd: item.projectedEnd,
    })),
    communication: communications.filter(item => item.caseId === row.id).map(item => ({ communicatedAt: item.communicatedAt, mode: item.mode, acknowledgement: item.acknowledgement })),
    assessments: assessments.filter(item => item.caseId === row.id).map(item => ({ revision: item.revision, outcome: item.outcome, computedAt: item.computedAt })),
  }));
}

async function exportHandover(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select().from(journeysHandoverItem)
    .where(and(eq(journeysHandoverItem.organizationId, ctx.organization.id), eq(journeysHandoverItem.personId, personId)));
  return rows.map(row => ({ caseId: row.caseId, topic: row.topic, description: row.description, state: row.state, dueOn: row.dueOn }));
}

async function eraseHandover(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  await ctx.tx.delete(journeysHandoverItem).where(and(
    eq(journeysHandoverItem.organizationId, ctx.organization.id),
    eq(journeysHandoverItem.personId, personId),
    ...(scope.legalEntityId ? [eq(journeysHandoverItem.legalEntityId, scope.legalEntityId)] : []),
  ));
}

async function exportExits(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select().from(journeysExitConversation)
    .where(and(eq(journeysExitConversation.organizationId, ctx.organization.id), eq(journeysExitConversation.personId, personId)));
  return rows.map(row => ({ caseId: row.caseId, state: row.state, scheduledOn: row.scheduledOn, heldOn: row.heldOn, notes: row.notes, departureFactors: row.departureFactors }));
}

async function eraseExits(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  await ctx.tx.delete(journeysExitConversation).where(and(
    eq(journeysExitConversation.organizationId, ctx.organization.id),
    eq(journeysExitConversation.personId, personId),
    ...(scope.legalEntityId ? [eq(journeysExitConversation.legalEntityId, scope.legalEntityId)] : []),
  ));
}

async function exportRehireNotes(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select().from(journeysRehireNote)
    .where(and(eq(journeysRehireNote.organizationId, ctx.organization.id), eq(journeysRehireNote.personId, personId)));
  return rows.map(row => ({ category: row.category, note: row.note, state: row.state, setAt: row.setAt, expiresOn: row.expiresOn }));
}

async function eraseRehireNotes(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  await ctx.tx.delete(journeysRehireNote).where(and(
    eq(journeysRehireNote.organizationId, ctx.organization.id),
    eq(journeysRehireNote.personId, personId),
    ...(scope.legalEntityId ? [eq(journeysRehireNote.legalEntityId, scope.legalEntityId)] : []),
  ));
}

export const privacy = [
  {
    activity: 'journeys.offboarding_cases',
    purposeKey: 'huvela.journeys.offboarding.privacy.offboarding_cases',
    dataClasses: ['employment'],
    tables: [journeysOffboardingCase, journeysNeedToKnow, journeysNotice, journeysCommunication, journeysAssessment],
    legalBasis: 'legal_obligation',
    retention: 'labour.records',
    export: exportCases,
  },
  {
    activity: 'journeys.work_handover',
    purposeKey: 'huvela.journeys.offboarding.privacy.work_handover',
    dataClasses: ['employment'],
    tables: [journeysHandoverItem],
    legalBasis: 'legitimate_interest',
    retention: 'labour.records',
    export: exportHandover,
    erase: eraseHandover,
  },
  {
    activity: 'journeys.exit_conversations',
    purposeKey: 'huvela.journeys.offboarding.privacy.exit_conversations',
    dataClasses: ['employment'],
    tables: [journeysExitConversation],
    legalBasis: 'legitimate_interest',
    retention: 'labour.records',
    export: exportExits,
    erase: eraseExits,
  },
  {
    activity: 'journeys.rehire_notes',
    purposeKey: 'huvela.journeys.offboarding.privacy.rehire_notes',
    dataClasses: ['disciplinary'],
    tables: [journeysRehireNote],
    legalBasis: 'legitimate_interest',
    retention: 'labour.records',
    export: exportRehireNotes,
    erase: eraseRehireNotes,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
