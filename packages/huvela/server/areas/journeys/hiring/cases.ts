/**
 * The Hiring Case (ADR 0075).
 *
 * - `openHiringCase(ctx, { personId, relationshipId? | draft?, source?, sourceRef?, … })`: HR
 *   (`huvela.hiring.manage` over the Person) opens the case of one draft relationship. With `draft`
 *   the people area drafts the relationship in the same transaction; with `relationshipId` the case
 *   takes the Person's existing draft; with neither (the new-person page) it takes the Person's only
 *   draft without a case, or stays `drafting` until HR drafts one and calls it again. Idempotent on
 *   the source reference, on the relationship and on the Person's `drafting` case.
 * - `formalize(ctx, caseId)`: confirms the relationship through `people.confirmRelationship`,
 *   which rechecks everything (the sections' check is registered by this group), releases the case
 *   to the manager and opens the onboarding Journey.
 * - `cancelHiring(ctx, { caseId, reason })`: cancels the relationship through
 *   `people.cancelRelationship` (so its event fires), voids the kit and cancels the onboarding
 *   Journey with reversal; a formalized case is past cancelling (a no-show is the people area's).
 *
 * Hidden: which draft a case takes, the sections it starts with (on file or needed), when its
 * state moves, the Journeys it opens and cancels.
 */
import type { PermissionCode } from '@imans/app-kit';
import { and, eq, isNull, ne } from 'drizzle-orm';
import { type DataClass, authorize } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import type { RelationshipKind } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { type DraftRelationshipInput, type PersonRelationship, cancelDraftForHiring, cancelRelationship, completeness, confirmRelationship, draftRelationship, insertDraft, relationshipsOf } from '../../people';
import { type JourneyRow, cancelRun, findJourney, startJourney } from '../engine/journeys';
import { journeysToday } from '../engine/kinds';
import { type CollectionSectionDefinition, collectionSections } from '../engine/ports';
import { type CaseSource, type CaseState, isOpen, openStateOf } from './domain/model';
import { hiringCancelled, hiringFormalized, hiringOpened, hiringReady } from './events';
import { HIRING_MANAGE, collectionSectionKind, hiringCaseKind, noPermission, notFound, refuse } from './kinds';
import { journeysCollectionSection, journeysHiringCase, journeysKitDocument } from './schema';

export type CaseRow = typeof journeysHiringCase.$inferSelect;
export type SectionRow = typeof journeysCollectionSection.$inferSelect;

export const auditSubject = (row: CaseRow) => ({
  kind: hiringCaseKind,
  id: row.id,
  personId: row.personId,
  ...(row.relationshipId ? { employmentRelationshipId: row.relationshipId } : {}),
  ...(row.legalEntityId ? { legalEntityId: row.legalEntityId } : {}),
});

const actorOf = (ctx: OperationContext): string | null => (ctx.actor.kind === 'user' ? ctx.actor.userId : null);

export async function findCase(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<CaseRow> {
  const query = ctx.tx.select().from(journeysHiringCase).where(and(eq(journeysHiringCase.organizationId, ctx.organization.id), eq(journeysHiringCase.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound('journeys_hiring_case');
  return row;
}

/** The case of a relationship, if any (a cancelled one included). */
export async function caseOfRelationship(ctx: OperationContext, relationshipId: Id): Promise<CaseRow | null> {
  const [row] = await ctx.tx.select().from(journeysHiringCase)
    .where(and(eq(journeysHiringCase.organizationId, ctx.organization.id), eq(journeysHiringCase.relationshipId, relationshipId)));
  return row ?? null;
}

async function caseOfSource(ctx: OperationContext, source: CaseSource, sourceRef: string): Promise<CaseRow | null> {
  const [row] = await ctx.tx.select().from(journeysHiringCase)
    .where(and(eq(journeysHiringCase.organizationId, ctx.organization.id), eq(journeysHiringCase.source, source), eq(journeysHiringCase.sourceRef, sourceRef)));
  return row ?? null;
}

async function draftingCaseOf(ctx: OperationContext, personId: Id): Promise<CaseRow | null> {
  const [row] = await ctx.tx.select().from(journeysHiringCase)
    .where(and(eq(journeysHiringCase.organizationId, ctx.organization.id), eq(journeysHiringCase.personId, personId), eq(journeysHiringCase.state, 'drafting')))
    .for('update');
  return row ?? null;
}

export async function updateCase(ctx: CommandContext, row: CaseRow, values: Partial<CaseRow>): Promise<CaseRow> {
  const [after] = await ctx.tx.update(journeysHiringCase).set({ ...values, version: row.version + 1 })
    .where(and(eq(journeysHiringCase.organizationId, ctx.organization.id), eq(journeysHiringCase.id, row.id))).returning();
  return after!;
}

/** HR's write about a case's Person (and relationship when there is one), with the Host check first. */
export async function authorizeHr(ctx: OperationContext, row: Pick<CaseRow, 'personId' | 'relationshipId' | 'legalEntityId'>, capability: PermissionCode = HIRING_MANAGE, classes: readonly DataClass[] = ['employment']): Promise<void> {
  if (!ctx.can(capability)) throw noPermission(capability);
  await authorize(ctx, { capability, subject: { personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId }, classes });
}

/** The draft relationships of a Person that no case has taken. */
async function freeDrafts(ctx: OperationContext, personId: Id): Promise<PersonRelationship[]> {
  const drafts = (await relationshipsOf(ctx, { personId })).filter(item => item.recordState === 'draft');
  const free: PersonRelationship[] = [];
  for (const draft of drafts) {
    if (!(await caseOfRelationship(ctx, draft.id))) free.push(draft);
  }
  return free;
}

async function draftOf(ctx: OperationContext, personId: Id, relationshipId: Id): Promise<PersonRelationship> {
  const found = (await relationshipsOf(ctx, { personId })).find(item => item.id === relationshipId);
  if (!found) throw notFound('employment_relationship');
  if (found.recordState !== 'draft') throw refuse('domain_rule_violated', 'relationship_not_draft', ['relationshipId']);
  return found;
}

/** The sections a relationship of the kind is asked, in order. */
export const sectionsFor = (kind: RelationshipKind | null): readonly CollectionSectionDefinition[] =>
  collectionSections().filter(section => !section.kinds || (kind !== null && section.kinds.includes(kind)));

/** What the owner holds for a section, read leniently: a reader who may not see it learns nothing. */
async function onFile(ctx: OperationContext, section: CollectionSectionDefinition, subject: { personId: Id; relationshipId: Id | null; legalEntityId: Id | null }): Promise<boolean> {
  if (!section.load) return false;
  try {
    return (await section.load(ctx, subject)).onFile;
  }
  catch (error) {
    if (error instanceof HuvelaError) return false;
    throw error;
  }
}

/** Starts the sections a case asks of its kind: on file when the owner already holds them, needed otherwise. */
async function startSections(ctx: CommandContext, row: CaseRow): Promise<void> {
  const existing = await sectionRowsOf(ctx, row.id);
  for (const section of sectionsFor(row.kind)) {
    if (existing.some(item => item.sectionKey === section.key)) continue;
    const state = (await onFile(ctx, section, row)) ? 'on_file' as const : 'needed' as const;
    const [created] = await ctx.tx.insert(journeysCollectionSection).values({
      organizationId: ctx.organization.id,
      caseId: row.id,
      personId: row.personId,
      relationshipId: row.relationshipId,
      legalEntityId: row.legalEntityId,
      sectionKey: section.key,
      state,
    }).returning();
    await recordAuditEvent(ctx, {
      action: 'journeys.collection_section.started',
      subject: { ...auditSubject(row), kind: collectionSectionKind, id: created!.id },
      changes: [{ table: journeysCollectionSection, id: created!.id, fields: [{ column: journeysCollectionSection.state, to: state }] }],
    });
  }
  await ctx.tx.update(journeysCollectionSection).set({ relationshipId: row.relationshipId, legalEntityId: row.legalEntityId })
    .where(and(eq(journeysCollectionSection.organizationId, ctx.organization.id), eq(journeysCollectionSection.caseId, row.id)));
}

export async function sectionRowsOf(ctx: OperationContext, caseId: Id, options: { lock?: boolean } = {}): Promise<SectionRow[]> {
  const query = ctx.tx.select().from(journeysCollectionSection)
    .where(and(eq(journeysCollectionSection.organizationId, ctx.organization.id), eq(journeysCollectionSection.caseId, caseId)));
  return options.lock ? query.for('update') : query;
}

/** The start of a case's relationship, as the people area holds it. */
export async function startOf(ctx: OperationContext, row: CaseRow): Promise<LocalDate | null> {
  if (!row.relationshipId) return null;
  const found = (await relationshipsOf(ctx, { personId: row.personId })).find(item => item.id === row.relationshipId);
  return found?.start ?? null;
}

/** Whether a `block` finding of the people area's confirmation set still stands (documents, the primary Identifier). */
export async function confirmationBlocked(ctx: OperationContext, row: CaseRow): Promise<boolean> {
  if (!row.relationshipId) return true;
  const start = await startOf(ctx, row);
  const today = journeysToday(ctx);
  const date = start && LocalDate.compare(start, today) > 0 ? start : today;
  const findings = (await completeness(ctx, { relationshipIds: [row.relationshipId], purpose: 'confirmation', date })).get(row.relationshipId) ?? [];
  return findings.some(finding => finding.severity === 'block');
}

/** The state an open case is in now, from its sections and the confirmation set. */
export async function currentOpenState(ctx: OperationContext, row: CaseRow, sections?: readonly SectionRow[]): Promise<CaseState> {
  if (!isOpen(row.state)) return row.state;
  const rows = sections ?? await sectionRowsOf(ctx, row.id);
  const asked = new Set(sectionsFor(row.kind).map(section => section.key));
  return openStateOf({ sections: rows.filter(item => asked.has(item.sectionKey)).map(item => item.state), confirmationBlocked: await confirmationBlocked(ctx, row) });
}

const eventData = (row: CaseRow, relationshipId: Id) => ({ caseId: row.id, personId: row.personId, relationshipId, source: row.source });

/** Moves an open case to the state its sections say, and tells who listens when it becomes ready. */
export async function refreshState(ctx: CommandContext, row: CaseRow): Promise<CaseRow> {
  const next = await currentOpenState(ctx, row);
  if (next === row.state) return row;
  const after = await updateCase(ctx, row, { state: next, ...(next === 'ready' ? { readyAt: ctx.clock.now() } : {}) });
  await recordAuditEvent(ctx, {
    action: 'journeys.hiring_case.state_changed',
    subject: auditSubject(row),
    changes: [{ table: journeysHiringCase, id: row.id, fields: [{ column: journeysHiringCase.state, from: row.state, to: next }] }],
  });
  if (next === 'ready') await publish(ctx, hiringReady, { subject: { kind: hiringCaseKind, id: row.id }, legalEntityId: row.legalEntityId, data: eventData(row, row.relationshipId!) });
  return after;
}

/** Gives a `drafting` case (or a new one) its draft relationship and starts collecting. */
async function begin(ctx: CommandContext, row: CaseRow, draft: PersonRelationship): Promise<CaseRow> {
  const attached = await updateCase(ctx, row, {
    relationshipId: draft.id,
    legalEntityId: draft.legalEntityId,
    kind: draft.kind,
    originalStart: row.originalStart ?? draft.start,
    state: 'collecting',
  });
  await startSections(ctx, attached);
  await ctx.tx.update(journeysKitDocument).set({ relationshipId: draft.id, legalEntityId: draft.legalEntityId })
    .where(and(eq(journeysKitDocument.organizationId, ctx.organization.id), eq(journeysKitDocument.caseId, row.id)));
  await recordAuditEvent(ctx, {
    action: 'journeys.hiring_case.drafted',
    subject: auditSubject(attached),
    changes: [{ table: journeysHiringCase, id: row.id, fields: [{ column: journeysHiringCase.relationshipId, to: draft.id }, { column: journeysHiringCase.state, from: row.state, to: 'collecting' }] }],
  });
  await publish(ctx, hiringOpened, { subject: { kind: hiringCaseKind, id: row.id }, legalEntityId: draft.legalEntityId, data: eventData(attached, draft.id) });
  return refreshState(ctx, attached);
}

export interface OpenHiringCaseInput {
  readonly personId: Id;
  /** The Person's draft relationship the case is for. */
  readonly relationshipId?: Id | null;
  /** The relationship to draft at once, as the people area's draft takes it (without the Person). */
  readonly draft?: Omit<DraftRelationshipInput, 'personId'> | null;
  /** Default `manual`. */
  readonly source?: CaseSource;
  /** The offer, for `offer`: the case is idempotent on it. */
  readonly sourceRef?: string | null;
  readonly sourceRevision?: number | null;
  readonly hiringManagerPersonId?: Id | null;
  /** Documents the candidate already supplied. */
  readonly documentIds?: readonly Id[];
  /** A deterministic id, for demo data. */
  readonly id?: Id;
}

export interface OpenedCase {
  readonly caseId: Id;
  readonly relationshipId: Id | null;
  readonly state: CaseState;
  /** `false` when the case existed already. */
  readonly created: boolean;
  readonly version: number;
}

const opened = (row: CaseRow, created: boolean): OpenedCase => ({ caseId: row.id, relationshipId: row.relationshipId, state: row.state, created, version: row.version });

async function repeated(ctx: CommandContext, row: CaseRow): Promise<OpenedCase> {
  await recordAuditEvent(ctx, { action: 'journeys.hiring_case.open_repeated', subject: auditSubject(row) });
  return opened(row, false);
}

/**
 * Opens (or finds) the case, for the command and for the recruiting hand-over, which authorized its
 * own command. The draft, when asked for, goes through the people area's own command.
 */
export async function openCase(ctx: CommandContext, input: OpenHiringCaseInput, authorizedOffer = false): Promise<OpenedCase> {
  const source = input.source ?? 'manual';
  const sourceRef = input.sourceRef?.trim() || null;
  if (source === 'offer' && !sourceRef) throw refuse('invalid_input', 'source_ref_required', ['sourceRef']);
  if (sourceRef && sourceRef.length > 200) throw refuse('invalid_input', 'source_ref', ['sourceRef']);
  if (input.relationshipId && input.draft) throw refuse('invalid_input', 'draft_or_relationship', ['draft']);
  if (sourceRef) {
    const found = await caseOfSource(ctx, source, sourceRef);
    if (found) return repeated(ctx, found);
  }
  if (input.relationshipId) {
    const found = await caseOfRelationship(ctx, input.relationshipId);
    if (found) return repeated(ctx, found);
  }
  let draft: PersonRelationship | null = null;
  if (input.draft) {
    const result = await (authorizedOffer ? insertDraft : draftRelationship)(ctx, { ...input.draft, personId: input.personId });
    draft = await draftOf(ctx, input.personId, result.relationship.id);
  }
  else if (input.relationshipId) {
    draft = await draftOf(ctx, input.personId, input.relationshipId);
  }
  else {
    const free = await freeDrafts(ctx, input.personId);
    if (free.length > 1) throw refuse('domain_rule_violated', 'several_drafts', ['relationshipId']);
    draft = free[0] ?? null;
  }
  const drafting = await draftingCaseOf(ctx, input.personId);
  if (drafting) {
    if (!draft) return repeated(ctx, drafting);
    return opened(await begin(ctx, drafting, draft), false);
  }
  const [row] = await ctx.tx.insert(journeysHiringCase).values({
    id: input.id ?? newId(),
    organizationId: ctx.organization.id,
    personId: input.personId,
    source,
    sourceRef,
    sourceRevision: input.sourceRevision ?? null,
    state: 'drafting',
    hiringManagerPersonId: input.hiringManagerPersonId ?? null,
    suppliedDocumentIds: [...new Set(input.documentIds ?? [])],
    openedBy: actorOf(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'journeys.hiring_case.opened',
    subject: auditSubject(row!),
    changes: [{ table: journeysHiringCase, id: row!.id, fields: [journeysHiringCase.source, journeysHiringCase.sourceRef, journeysHiringCase.state] }],
  });
  return opened(draft ? await begin(ctx, row!, draft) : row!, true);
}

export const openHiringCase = defineCommand('journeys.openHiringCase', async (ctx, input: OpenHiringCaseInput): Promise<OpenedCase> => {
  await authorizeHr(ctx, { personId: input.personId, relationshipId: null, legalEntityId: null });
  return openCase(ctx, input);
});

export interface CaseChanged {
  readonly caseId: Id;
  readonly state: CaseState;
  readonly version: number;
}

export const caseChanged = (row: CaseRow): CaseChanged => ({ caseId: row.id, state: row.state, version: row.version });

/** The onboarding Journey a formalized case opens; `null` when no template gives it anything to do. */
async function openOnboarding(ctx: CommandContext, row: CaseRow, start: LocalDate): Promise<Id | null> {
  try {
    const journey = await startJourney(ctx, {
      kind: 'onboarding',
      relationshipId: row.relationshipId!,
      trigger: { kind: 'hiring_case', ref: row.id },
      referenceDates: { start_date: start, case_opened: LocalDate.parse(String(row.createdAt).slice(0, 10)) },
    });
    return journey.journeyId;
  }
  catch (error) {
    if (HuvelaError.is(error, 'domain_rule_violated') && (error.toJSON().details as { rule?: string } | undefined)?.rule === 'nothing_to_do') return null;
    throw error;
  }
}

/**
 * Confirms a ready case's relationship, releases it to the manager and opens the onboarding Journey,
 * for the command and the demo (which formalizes a relationship the people area confirmed itself).
 */
export async function completeFormalization(ctx: CommandContext, row: CaseRow, options: { confirm: boolean }): Promise<CaseRow> {
  if (options.confirm) await confirmRelationship(ctx, { relationshipId: row.relationshipId! });
  const start = (await startOf(ctx, row))!;
  const journeyId = await openOnboarding(ctx, row, start);
  const now = ctx.clock.now();
  const after = await updateCase(ctx, row, { state: 'formalized', formalizedAt: now, releasedAt: now, onboardingJourneyId: journeyId });
  await recordAuditEvent(ctx, {
    action: 'journeys.hiring_case.formalized',
    subject: auditSubject(row),
    changes: [{ table: journeysHiringCase, id: row.id, fields: [{ column: journeysHiringCase.state, from: row.state, to: 'formalized' }, journeysHiringCase.onboardingJourneyId] }],
  });
  await publish(ctx, hiringFormalized, { subject: { kind: hiringCaseKind, id: row.id }, legalEntityId: row.legalEntityId, data: eventData(row, row.relationshipId!) });
  return after;
}

export const formalize = defineCommand('journeys.formalizeHiring', async (ctx, caseId: Id): Promise<CaseChanged> => {
  const row = await findCase(ctx, caseId, { lock: true });
  await authorizeHr(ctx, row);
  ctx.expectVersion(row.version);
  if (row.state === 'formalized') throw refuse('domain_rule_violated', 'case_formalized');
  if (row.state === 'cancelled') throw refuse('domain_rule_violated', 'case_cancelled');
  if (row.state === 'drafting' || !row.relationshipId) throw refuse('domain_rule_violated', 'case_not_drafted');
  const current = await refreshState(ctx, row);
  if (current.state !== 'ready') throw refuse('domain_rule_violated', 'case_not_ready', null, { state: current.state });
  return caseChanged(await completeFormalization(ctx, current, { confirm: true }));
});

export interface CancelHiringInput {
  readonly caseId: Id;
  readonly reason: string;
}

/** Cancels a case and what hangs on it, for the command and the recruiting hand-over. */
export async function cancelCase(ctx: CommandContext, row: CaseRow, reason: string, authorizedOffer = false): Promise<CaseRow> {
  const text = reason.trim();
  if (!text) throw refuse('invalid_input', 'reason_required', ['reason']);
  if (text.length > 1000) throw refuse('invalid_input', 'reason_too_long', ['reason']);
  if (row.state === 'cancelled') throw refuse('domain_rule_violated', 'case_cancelled');
  if (row.state === 'formalized') throw refuse('domain_rule_violated', 'case_formalized');
  if (row.relationshipId) {
    const found = (await relationshipsOf(ctx, { personId: row.personId })).find(item => item.id === row.relationshipId);
    if (found && found.recordState !== 'cancelled') {
      await (authorizedOffer ? cancelDraftForHiring : cancelRelationship)(ctx, { relationshipId: row.relationshipId, reason: text });
    }
  }
  await ctx.tx.update(journeysKitDocument).set({ state: 'void' })
    .where(and(eq(journeysKitDocument.organizationId, ctx.organization.id), eq(journeysKitDocument.caseId, row.id), ne(journeysKitDocument.state, 'superseded')));
  await ctx.tx.update(journeysCollectionSection).set({ draft: null })
    .where(and(eq(journeysCollectionSection.organizationId, ctx.organization.id), eq(journeysCollectionSection.caseId, row.id)));
  const journey: JourneyRow | null = row.onboardingJourneyId ? await findJourney(ctx, row.onboardingJourneyId, { lock: true }) : null;
  if (journey && (journey.state === 'proposed' || journey.state === 'open')) await cancelRun(ctx, journey, text);
  const after = await updateCase(ctx, row, { state: 'cancelled', cancelledAt: ctx.clock.now(), cancelledBy: actorOf(ctx), cancelReason: text });
  await recordAuditEvent(ctx, {
    action: 'journeys.hiring_case.cancelled',
    subject: auditSubject(row),
    reason: text,
    changes: [{ table: journeysHiringCase, id: row.id, fields: [{ column: journeysHiringCase.state, from: row.state, to: 'cancelled' }] }],
  });
  await publish(ctx, hiringCancelled, { subject: { kind: hiringCaseKind, id: row.id }, legalEntityId: row.legalEntityId, data: { caseId: row.id, personId: row.personId, relationshipId: row.relationshipId, source: row.source } });
  return after;
}

export const cancelHiring = defineCommand('journeys.cancelHiring', async (ctx, input: CancelHiringInput): Promise<CaseChanged> => {
  const row = await findCase(ctx, input.caseId, { lock: true });
  await authorizeHr(ctx, row);
  ctx.expectVersion(row.version);
  return caseChanged(await cancelCase(ctx, row, input.reason));
});

/** A case that is still collecting or reviewing, locked, for the section and kit commands. */
export async function openCaseRow(ctx: CommandContext, caseId: Id): Promise<CaseRow> {
  const row = await findCase(ctx, caseId, { lock: true });
  if (row.state === 'cancelled') throw refuse('domain_rule_violated', 'case_cancelled');
  if (row.state === 'formalized') throw refuse('domain_rule_violated', 'case_formalized');
  if (row.state === 'drafting' || !row.relationshipId) throw refuse('domain_rule_violated', 'case_not_drafted');
  return row;
}

/**
 * The case of a relationship the people area confirmed itself before its first day (the demo
 * story's developer, whose hire predates the case), collecting until the caller formalizes it with
 * `completeFormalization(…, { confirm: false })`.
 */
export async function adoptConfirmed(ctx: CommandContext, input: { id: Id; personId: Id; relationshipId: Id }): Promise<CaseRow> {
  const relationship = (await relationshipsOf(ctx, { personId: input.personId })).find(item => item.id === input.relationshipId);
  if (!relationship || relationship.recordState !== 'confirmed') throw notFound('employment_relationship');
  const [row] = await ctx.tx.insert(journeysHiringCase).values({
    id: input.id,
    organizationId: ctx.organization.id,
    personId: input.personId,
    relationshipId: relationship.id,
    legalEntityId: relationship.legalEntityId,
    kind: relationship.kind,
    source: 'manual',
    state: 'collecting',
    originalStart: relationship.start,
    openedBy: actorOf(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'journeys.hiring_case.opened',
    subject: auditSubject(row!),
    changes: [{ table: journeysHiringCase, id: row!.id, fields: [journeysHiringCase.source, journeysHiringCase.state] }],
  });
  await startSections(ctx, row!);
  return row!;
}

/** The open case of a Person (not cancelled, not past formalization's start), if any. */
export async function activeCaseOfPerson(ctx: OperationContext, personId: Id): Promise<CaseRow | null> {
  const rows = await ctx.tx.select().from(journeysHiringCase)
    .where(and(eq(journeysHiringCase.organizationId, ctx.organization.id), eq(journeysHiringCase.personId, personId), ne(journeysHiringCase.state, 'cancelled'), isNull(journeysHiringCase.cancelledAt)))
    .orderBy(journeysHiringCase.createdAt);
  return rows.at(-1) ?? null;
}

/**
 * The relationship of an open case was confirmed outside `formalize` (from the Employment tab,
 * which passed the same checks): the case is formalized with it. Idempotent, for the outbox.
 */
export async function onRelationshipConfirmed(ctx: CommandContext, relationshipId: Id): Promise<void> {
  const found = await caseOfRelationship(ctx, relationshipId);
  if (!found || !isOpen(found.state)) return;
  await completeFormalization(ctx, await findCase(ctx, found.id, { lock: true }), { confirm: false });
}

/** The relationship of an open case was cancelled outside `cancelHiring`: the case follows. Idempotent, for the outbox. */
export async function onRelationshipCancelled(ctx: CommandContext, relationshipId: Id): Promise<void> {
  const found = await caseOfRelationship(ctx, relationshipId);
  if (!found || found.state === 'cancelled' || found.state === 'formalized') return;
  await cancelCase(ctx, await findCase(ctx, found.id, { lock: true }), 'The relationship was cancelled.');
}
