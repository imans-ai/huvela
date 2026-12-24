/**
 * Cleared to Start (ADR 0083).
 *
 * - `clearance(ctx, { relationshipId, date })`: whether everything the law requires before the
 *   first working day stands for a relationship: `cleared`, or `not_cleared` with its reasons (the
 *   relationship not formalized, a kit document unsigned, the admission exam not fit, pending or
 *   unknown, and what other areas' start checks report). It stops no date; it warns, and it holds
 *   back the activation of Work Access. HR reads every reason (the exam's only with
 *   `health_occupational`); the line manager reads the state alone ("HR is handling it"); the hire
 *   reads their own.
 * - `clearanceFacts(ctx, { relationshipId, date })`: the same answer without access checks, for
 *   another area's command (assets before activating Work Access) and the `start` completeness
 *   purpose this group registers.
 *
 * Equipment, interviews and every Operational Item are never read here (ADR 0083). An answer
 * nobody can give is a reason, never a clearance.
 */
import { linkedPersonOf } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import type { LocalDate } from '../../../kernel/time';
import { relationshipsOf } from '../../people';
import { SELF_USE, TEAM_USE, journeysToday } from '../engine/kinds';
import { hrReaches, managesOn } from '../onboarding/standing';
import { caseOfRelationship } from './cases';
import { type ClearanceReason, type ClearanceState, clearanceOf, examReason } from './domain/model';
import { HIRING_PARTICIPATE, HIRING_VIEW, notFound } from './kinds';
import { kitItemsFor, kitRowsOf, kitStateOf, liveKit, signersOf } from './kit';
import { type StartSubject, admissionExamOf, registeredStartChecks } from './ports';

export interface ClearanceFacts {
  readonly relationshipId: Id;
  readonly date: LocalDate;
  readonly start: LocalDate;
  readonly state: ClearanceState;
  readonly reasons: readonly ClearanceReason[];
}

export interface ClearanceView {
  readonly relationshipId: Id;
  readonly date: LocalDate;
  readonly start: LocalDate;
  readonly state: ClearanceState;
  /** `null` for a reader who sees the state alone (the line manager). */
  readonly reasons: readonly ClearanceReason[] | null;
  /** Reasons the reader may not see (the exam's, without `health_occupational`): shown as a count. */
  readonly hidden: number;
}

const reason = (code: string, topic: ClearanceReason['topic']): ClearanceReason => ({ code, topic, labelKey: `huvela.journeys.hiring.clearance.reasons.${code}` });

/** The relationship as the clearance reads it: its Person, Legal Entity, kind, start and whether it is confirmed. */
async function subjectOf(ctx: OperationContext, relationshipId: Id): Promise<(StartSubject & { confirmed: boolean }) | null> {
  const found = await caseOfRelationship(ctx, relationshipId);
  if (found) {
    const relationship = (await relationshipsOf(ctx, { personId: found.personId })).find(item => item.id === relationshipId);
    if (!relationship || relationship.recordState === 'cancelled') return null;
    return { relationshipId, personId: found.personId, legalEntityId: relationship.legalEntityId, kind: relationship.kind, start: relationship.start, confirmed: relationship.recordState === 'confirmed' };
  }
  const employment = await people(ctx).employment(ctx, { relationshipId });
  if (!employment) return null;
  const [facts] = await people(ctx).relationshipFacts(ctx, { on: employment.start, relationshipIds: [relationshipId] });
  if (!facts) return null;
  return { relationshipId, personId: employment.personId, legalEntityId: employment.legalEntityId, kind: facts.kind, start: employment.start, confirmed: true };
}

/** Cleared to Start without access checks, for another area's command; `null` for an unknown or cancelled relationship. */
export async function clearanceFacts(ctx: OperationContext, input: { relationshipId: Id; date: LocalDate }): Promise<ClearanceFacts | null> {
  const subject = await subjectOf(ctx, input.relationshipId);
  if (!subject) return null;
  const reasons: ClearanceReason[] = [];
  if (!subject.confirmed) reasons.push(reason('not_formalized', 'formalization'));
  const found = await caseOfRelationship(ctx, input.relationshipId);
  if (found) {
    const kit = liveKit(await kitRowsOf(ctx, [found.id]));
    const signers = await signersOf(ctx, kit);
    for (const item of kit) {
      if (kitStateOf(item, signers) !== 'complete') reasons.push(reason('kit_unsigned', 'contract'));
    }
    for (const item of await kitItemsFor(ctx, found)) {
      if (!kit.some(document => document.itemKey === item.key)) reasons.push(reason('kit_missing', 'contract'));
    }
  }
  const exam = examReason(await admissionExamOf(ctx, subject));
  if (exam) reasons.push(exam);
  for (const check of registeredStartChecks()) reasons.push(...await check.check(ctx, subject));
  return { relationshipId: input.relationshipId, date: input.date, start: subject.start, state: clearanceOf(reasons), reasons };
}

export const clearance = defineQuery('journeys.clearance', async (ctx, input: { relationshipId: Id; date: LocalDate }): Promise<ClearanceView> => {
  const facts = await clearanceFacts(ctx, input);
  if (!facts) throw notFound('employment_relationship');
  const subject = (await subjectOf(ctx, input.relationshipId))!;
  const anchors = { personId: subject.personId, relationshipId: subject.relationshipId, legalEntityId: subject.legalEntityId };
  const viewer = await linkedPersonOf(ctx);
  if (viewer !== null && viewer === subject.personId && (ctx.can(HIRING_PARTICIPATE) || ctx.can(SELF_USE))) {
    return { ...facts, reasons: facts.reasons, hidden: 0 };
  }
  if (await hrReaches(ctx, { capability: HIRING_VIEW, subject: anchors, classes: ['employment'] })) {
    const health = await hrReaches(ctx, { capability: HIRING_VIEW, subject: anchors, classes: ['health_occupational'] });
    const shown = health ? facts.reasons : facts.reasons.filter(item => item.topic !== 'exam');
    return { ...facts, reasons: shown, hidden: facts.reasons.length - shown.length };
  }
  if (viewer !== null && ctx.can(TEAM_USE) && await managesOn(ctx, { personId: viewer, relationshipId: subject.relationshipId, days: [journeysToday(ctx), subject.start] })) {
    return { ...facts, reasons: null, hidden: 0 };
  }
  throw notFound('employment_relationship');
});
