/**
 * Collection Sections.
 *
 * - `submitSection(ctx, { caseId, section, values })`: the hire sends a section of their own case
 *   (`huvela.hiring.participate`, the one capability the `pre_hire` Actor Stage opens, under the
 *   self rule), or HR enters it for them (assisted entry: `huvela.hiring.manage` and a Grant with
 *   the section's Data Class), recorded as such. A section already accepted is not sent again; a
 *   returned one is sent again. The values wait here for review.
 * - `reviewSection(ctx, { caseId, section, outcome, reason? })`: HR accepts a sent section (its
 *   owner applies the values through its own command, in the same transaction, and they are
 *   cleared here) or confirms one on file, or returns it with a reason, which reopens only that
 *   section and tells the hire. Never by the hire's line manager, never by the hire.
 *
 * Every write moves the case's state: `in_review` once nothing is asked of the hire, `ready` once
 * nothing blocks the confirmation.
 */
import { and, eq } from 'drizzle-orm';
import { authorize, linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { journeysToday } from '../engine/kinds';
import type { CollectionSectionDefinition } from '../engine/ports';
import { managesOn } from '../onboarding/standing';
import {
  type CaseRow, type SectionRow, auditSubject, authorizeHr, openCaseRow, refreshState, sectionRowsOf, sectionsFor, startOf,
} from './cases';
import { type CaseState, type EntryKind, type SectionOutcome, type SectionState, reviewProblem, shapeValues, submitProblem } from './domain/model';
import { HIRING_MANAGE, HIRING_PARTICIPATE, collectionSectionKind, noPermission, refuse } from './kinds';
import { sectionReturnedType } from './notices';
import { journeysCollectionSection } from './schema';

export interface SectionChanged {
  readonly caseId: Id;
  readonly section: string;
  readonly state: SectionState;
  readonly caseState: CaseState;
  readonly version: number;
}

const changed = (row: CaseRow, section: SectionRow): SectionChanged => ({ caseId: row.id, section: section.sectionKey, state: section.state, caseState: row.state, version: section.version });

const sectionSubject = (row: CaseRow, section: SectionRow) => ({ ...auditSubject(row), kind: collectionSectionKind, id: section.id });

/** The definition of a section the case asks. */
export function definitionOf(row: CaseRow, key: string): CollectionSectionDefinition {
  const found = sectionsFor(row.kind).find(section => section.key === key);
  if (!found) throw refuse('invalid_input', 'section_unknown', ['section']);
  return found;
}

/** The section's row, locked; created `needed` when the section was registered after the case opened. */
async function sectionRow(ctx: CommandContext, row: CaseRow, key: string): Promise<SectionRow> {
  const [existing] = (await sectionRowsOf(ctx, row.id, { lock: true })).filter(item => item.sectionKey === key);
  if (existing) return existing;
  const [created] = await ctx.tx.insert(journeysCollectionSection).values({
    organizationId: ctx.organization.id,
    caseId: row.id,
    personId: row.personId,
    relationshipId: row.relationshipId,
    legalEntityId: row.legalEntityId,
    sectionKey: key,
    state: 'needed',
  }).returning();
  return created!;
}

async function updateSection(ctx: CommandContext, section: SectionRow, values: Partial<SectionRow>): Promise<SectionRow> {
  const [after] = await ctx.tx.update(journeysCollectionSection).set({ ...values, version: section.version + 1 })
    .where(and(eq(journeysCollectionSection.organizationId, ctx.organization.id), eq(journeysCollectionSection.id, section.id))).returning();
  return after!;
}

const subjectOf = (row: CaseRow) => ({ personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId });

/** Who sends: the hire about their own case, or HR entering it for them. */
async function senderOf(ctx: CommandContext, row: CaseRow, section: CollectionSectionDefinition): Promise<EntryKind> {
  const viewer = await linkedPersonOf(ctx);
  if (viewer !== null && viewer === row.personId) {
    if (!ctx.can(HIRING_PARTICIPATE)) throw noPermission(HIRING_PARTICIPATE);
    await authorize(ctx, { capability: HIRING_PARTICIPATE, subject: subjectOf(row), classes: [section.dataClass], selfOnly: true });
    return 'subject';
  }
  await authorizeHr(ctx, row, HIRING_MANAGE, [section.dataClass]);
  return 'staff';
}

export interface SubmitSectionInput {
  readonly caseId: Id;
  readonly section: string;
  readonly values: Readonly<Record<string, unknown>>;
}

/** Records a section as sent, for the command and the demo. */
export async function writeSubmission(ctx: CommandContext, row: CaseRow, section: SectionRow, definition: CollectionSectionDefinition, input: { values: Readonly<Record<string, unknown>>; by: EntryKind }): Promise<SectionRow> {
  const problem = submitProblem(section.state);
  if (problem) throw refuse('domain_rule_violated', problem, ['section']);
  const shaped = shapeValues(definition.fields ?? [], input.values);
  if (shaped.problem) throw refuse('invalid_input', shaped.problem.rule, ['values', shaped.problem.field]);
  const after = await updateSection(ctx, section, {
    state: 'submitted',
    revision: section.revision + 1,
    enteredBy: input.by,
    submittedAt: ctx.clock.now(),
    submittedBy: ctx.actor.kind === 'user' ? ctx.actor.userId : null,
    draft: shaped.values,
  });
  await recordAuditEvent(ctx, {
    action: input.by === 'staff' ? 'journeys.collection_section.entered_by_staff' : 'journeys.collection_section.submitted',
    subject: sectionSubject(row, section),
    changes: [{
      table: journeysCollectionSection,
      id: section.id,
      fields: [{ column: journeysCollectionSection.state, from: section.state, to: 'submitted' }, journeysCollectionSection.draft, { column: journeysCollectionSection.enteredBy, to: input.by }],
    }],
  });
  return after;
}

export const submitSection = defineCommand('journeys.submitSection', async (ctx, input: SubmitSectionInput): Promise<SectionChanged> => {
  const row = await openCaseRow(ctx, input.caseId);
  const definition = definitionOf(row, input.section);
  const by = await senderOf(ctx, row, definition);
  const section = await sectionRow(ctx, row, definition.key);
  ctx.expectVersion(section.version);
  const after = await writeSubmission(ctx, row, section, definition, { values: input.values, by });
  return changed(await refreshState(ctx, row), after);
});

export interface ReviewSectionInput {
  readonly caseId: Id;
  readonly section: string;
  readonly outcome: SectionOutcome;
  readonly reason?: string | null;
}

/** Refuses the hire and their line manager (on today or on the first day) as reviewers. */
async function assertReviewer(ctx: CommandContext, row: CaseRow): Promise<void> {
  const viewer = await linkedPersonOf(ctx);
  if (viewer === null) return;
  if (viewer === row.personId) throw refuse('no_access', 'review_own');
  const start = await startOf(ctx, row);
  const days = [journeysToday(ctx), ...(start ? [start] : [])];
  if (row.relationshipId && await managesOn(ctx, { personId: viewer, relationshipId: row.relationshipId, days })) throw refuse('no_access', 'reviewer_is_manager');
}

/** Records a review, for the command and the demo. */
export async function writeReview(ctx: CommandContext, row: CaseRow, section: SectionRow, definition: CollectionSectionDefinition, input: { outcome: SectionOutcome; reason: string | null }): Promise<SectionRow> {
  const reason = input.reason?.trim() || null;
  const problem = reviewProblem(section.state, input.outcome, reason);
  if (problem) throw refuse(problem === 'return_reason_required' ? 'invalid_input' : 'domain_rule_violated', problem, [problem === 'return_reason_required' ? 'reason' : 'section']);
  if (reason && reason.length > 1000) throw refuse('invalid_input', 'reason_too_long', ['reason']);
  const reviewed = { reviewedAt: ctx.clock.now(), reviewedBy: ctx.actor.kind === 'user' ? ctx.actor.userId : null };
  if (input.outcome === 'accept') {
    if (section.state === 'submitted' && section.draft && definition.accept) await definition.accept(ctx, { ...subjectOf(row), values: section.draft });
    const after = await updateSection(ctx, section, { ...reviewed, state: 'accepted', returnReason: null, draft: null });
    await recordAuditEvent(ctx, {
      action: 'journeys.collection_section.accepted',
      subject: sectionSubject(row, section),
      changes: [{ table: journeysCollectionSection, id: section.id, fields: [{ column: journeysCollectionSection.state, from: section.state, to: 'accepted' }, journeysCollectionSection.draft] }],
    });
    return after;
  }
  const after = await updateSection(ctx, section, { ...reviewed, state: 'returned', returnReason: reason });
  await emit(ctx, {
    type: sectionReturnedType,
    recipients: [{ personId: row.personId }],
    subject: { kind: collectionSectionKind, id: section.id, personId: row.personId, ...(row.relationshipId ? { relationshipId: row.relationshipId } : {}), ...(row.legalEntityId ? { legalEntityId: row.legalEntityId } : {}) },
    params: { startOn: (await startOf(ctx, row)) ?? '' },
    key: `hiring-section-returned:${section.id}:${section.revision}`,
  });
  await recordAuditEvent(ctx, {
    action: 'journeys.collection_section.returned',
    subject: sectionSubject(row, section),
    reason: reason!,
    changes: [{ table: journeysCollectionSection, id: section.id, fields: [{ column: journeysCollectionSection.state, from: section.state, to: 'returned' }, journeysCollectionSection.returnReason] }],
  });
  return after;
}

export const reviewSection = defineCommand('journeys.reviewSection', async (ctx, input: ReviewSectionInput): Promise<SectionChanged> => {
  const row = await openCaseRow(ctx, input.caseId);
  const definition = definitionOf(row, input.section);
  await authorizeHr(ctx, row, HIRING_MANAGE, [definition.dataClass]);
  await assertReviewer(ctx, row);
  const section = await sectionRow(ctx, row, definition.key);
  ctx.expectVersion(section.version);
  const after = await writeReview(ctx, row, section, definition, { outcome: input.outcome, reason: input.reason ?? null });
  return changed(await refreshState(ctx, row), after);
});
