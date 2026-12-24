/**
 * After the decision (ADR 0083).
 *
 * - `saveHandover(ctx, { caseId, items })`: the Work Hand-over, filled by the leaver, the line
 *   manager or HR once the case is disclosed (HR alone before): each topic with its successor, its
 *   state and its due day. The list as sent replaces the list held. Nothing is reassigned.
 * - `offerExitConversation` and `recordExitConversation`: the identified Exit Conversation (the
 *   anonymous exit survey is climate's), offered after the Communication for every Modality but a
 *   death, and not for a dismissal for cause (an Organization setting, off by default, is not built
 *   yet). Its notes and Departure Factors are written and read only with
 *   `huvela.exit_interviews.read`; it is voluntary and nothing depends on it.
 * - `setRehireNote` and `confirmRehireNote`: a dated "review advised" note (class `disciplinary`),
 *   set by one holder of `huvela.rehire_notes.manage` and confirmed by another; never "not
 *   eligible".
 * - `closeOffboarding`: HR closes a communicated case when every Statutory Item of its Journey is
 *   done or waived (held outside Huvela, not applicable). Operational Items still open survive in
 *   their owners' queues: closed does not mean nothing is left (ADR 0083).
 */
import { and, eq, inArray, notInArray } from 'drizzle-orm';
import { authorize, linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';
import { scheduleRehireExpiry } from '../alumni/rehire';
import { itemsOf } from '../engine/journeys';
import { SELF_USE, TEAM_USE, journeysToday } from '../engine/kinds';
import { managesOn } from '../onboarding/standing';
import { type CaseChanged, type CaseRow, actorOf, auditSubject, caseChanged, caseForHr, findCase, hrSees, subjectOf, updateCase } from './cases';
import {
  DEPARTURE_FACTORS, EXIT_OUTCOMES, type ExitOutcome, HANDOVER_STATES, type HandoverState, REHIRE_CATEGORIES, REHIRE_NOTE_MONTHS, type RehireCategory, isOpen,
} from './domain/model';
import { offboardingClosed } from './events';
import {
  EXIT_INTERVIEWS_READ, OFFBOARDING_MANAGE, REHIRE_NOTES_MANAGE, exitConversationKind, noPermission, notFound, offboardingCaseKind, refuse, rehireNoteKind,
} from './kinds';
import { latestNotice } from './notice';
import { journeysExitConversation, journeysHandoverItem, journeysOffboardingCase, journeysRehireNote } from './schema';

// --------------------------------------------------------------------------------------------- the
// Work Hand-over

export type HandoverRow = typeof journeysHandoverItem.$inferSelect;

/** Who writes a case's Work Hand-over: HR, and once disclosed the leaver and the line manager. */
async function handoverWriter(ctx: OperationContext, row: CaseRow): Promise<'hr' | 'leaver' | 'manager' | null> {
  if (ctx.can(OFFBOARDING_MANAGE) && await hrSees(ctx, row, OFFBOARDING_MANAGE)) return 'hr';
  if (!row.disclosed) return null;
  const personId = await linkedPersonOf(ctx);
  if (personId === null) return null;
  if (personId === row.personId && ctx.can(SELF_USE)) return 'leaver';
  if (ctx.can(TEAM_USE) && await managesOn(ctx, { personId, relationshipId: row.relationshipId, days: [journeysToday(ctx)] })) return 'manager';
  return null;
}

export async function handoverOf(ctx: OperationContext, caseId: Id): Promise<HandoverRow[]> {
  return ctx.tx.select().from(journeysHandoverItem)
    .where(and(eq(journeysHandoverItem.organizationId, ctx.organization.id), eq(journeysHandoverItem.caseId, caseId)))
    .orderBy(journeysHandoverItem.position);
}

export interface HandoverItemInput {
  /** An item already held, to change; absent for a new one. */
  readonly id?: Id | null;
  readonly topic: string;
  readonly description?: string | null;
  readonly successorPersonId?: Id | null;
  readonly state: HandoverState;
  readonly dueOn?: LocalDate | null;
}

export interface SaveHandoverInput {
  readonly caseId: Id;
  readonly items: readonly HandoverItemInput[];
}

function checkItems(items: readonly HandoverItemInput[]): HandoverItemInput[] {
  if (items.length > 50) throw refuse('invalid_input', 'handover_too_many', ['items'], { max: 50 });
  return items.map((item, index) => {
    const topic = item.topic?.trim() ?? '';
    if (!topic || topic.length > 200) throw refuse('invalid_input', 'handover_topic', ['items', index, 'topic']);
    const description = item.description?.trim() || null;
    if (description && description.length > 2000) throw refuse('invalid_input', 'handover_description', ['items', index, 'description']);
    if (!(HANDOVER_STATES as readonly string[]).includes(item.state)) throw refuse('invalid_input', 'handover_state', ['items', index, 'state']);
    if (item.dueOn != null && !LocalDate.is(item.dueOn)) throw refuse('invalid_input', 'date', ['items', index, 'dueOn']);
    if (item.successorPersonId != null && !Id.is(item.successorPersonId)) throw refuse('invalid_input', 'person', ['items', index, 'successorPersonId']);
    if (item.id != null && !Id.is(item.id)) throw refuse('invalid_input', 'handover_item', ['items', index, 'id']);
    return { ...item, topic, description };
  });
}

/** The leaver, the line manager or HR saves the Work Hand-over as a whole. Send the case's version. */
export const saveHandover = defineCommand('journeys.saveHandover', async (ctx, input: SaveHandoverInput): Promise<CaseChanged> => {
  const row = await findCase(ctx, input.caseId, { lock: true });
  const writer = await handoverWriter(ctx, row);
  if (writer === null) throw notFound('journeys_offboarding_case');
  ctx.expectVersion(row.version);
  if (!isOpen(row.state) || row.state === 'requested') throw refuse('domain_rule_violated', 'case_not_open', null, { state: row.state });
  const items = checkItems(input.items);
  const held = await handoverOf(ctx, row.id);
  const kept = items.flatMap(item => (item.id ? [item.id] : []));
  const unknown = kept.find(id => !held.some(existing => existing.id === id));
  if (unknown) throw notFound('journeys_handover_item');
  const of = ctx.organization.id;
  const itemIds = held.filter(existing => !kept.includes(existing.id)).map(existing => existing.id);
  if (held.length > 0) {
    await ctx.tx.delete(journeysHandoverItem).where(and(
      eq(journeysHandoverItem.organizationId, of),
      eq(journeysHandoverItem.caseId, row.id),
      ...(kept.length > 0 ? [notInArray(journeysHandoverItem.id, kept)] : []),
    ));
  }
  for (const [position, item] of items.entries()) {
    const values = {
      position,
      topic: item.topic,
      description: item.description ?? null,
      successorPersonId: item.successorPersonId ?? null,
      state: item.state,
      dueOn: item.dueOn ?? null,
      updatedBy: actorOf(ctx),
    };
    const existing = item.id ? held.find(entry => entry.id === item.id) : undefined;
    if (existing) {
      itemIds.push(existing.id);
      await ctx.tx.update(journeysHandoverItem).set({ ...values, version: existing.version + 1 })
        .where(and(eq(journeysHandoverItem.organizationId, of), eq(journeysHandoverItem.id, existing.id)));
    }
    else {
      const [added] = await ctx.tx.insert(journeysHandoverItem).values({ organizationId: of, caseId: row.id, ...subjectOf(row), ...values }).returning({ id: journeysHandoverItem.id });
      itemIds.push(added!.id);
    }
  }
  await recordAuditEvent(ctx, {
    action: 'journeys.offboarding.handover_saved',
    subject: auditSubject(row),
    changes: [
      { table: journeysOffboardingCase, id: row.id, fields: [journeysOffboardingCase.version] },
      ...itemIds.map(id => ({ table: journeysHandoverItem, id, fields: [journeysHandoverItem.position, journeysHandoverItem.state, journeysHandoverItem.dueOn] })),
    ],
  });
  return caseChanged(await updateCase(ctx, row, {}));
});

// --------------------------------------------------------------------------------------------- the
// Exit Conversation

export type ExitRow = typeof journeysExitConversation.$inferSelect;

export async function exitOf(ctx: OperationContext, caseId: Id): Promise<ExitRow | null> {
  const [row] = await ctx.tx.select().from(journeysExitConversation)
    .where(and(eq(journeysExitConversation.organizationId, ctx.organization.id), eq(journeysExitConversation.caseId, caseId)));
  return row ?? null;
}

const afterCommunication = (row: CaseRow) => row.state === 'communicated' || row.state === 'closed';

export interface OfferExitInput {
  readonly caseId: Id;
  /** HR's interviewer, never the line manager. */
  readonly interviewerPersonId?: Id | null;
  readonly scheduledOn?: LocalDate | null;
}

export interface ExitChanged {
  readonly id: Id;
  readonly state: ExitRow['state'];
  readonly version: number;
}

/** HR offers the identified Exit Conversation after the Communication. */
export const offerExitConversation = defineCommand('journeys.offerExitConversation', async (ctx, input: OfferExitInput): Promise<ExitChanged> => {
  const row = await caseForHr(ctx, input.caseId);
  if (!afterCommunication(row)) throw refuse('domain_rule_violated', 'exit_before_communication');
  if (row.modality === 'death') throw refuse('domain_rule_violated', 'exit_not_after_death');
  if (row.modality === 'dismissal_for_cause') throw refuse('domain_rule_violated', 'exit_not_for_cause');
  if (await exitOf(ctx, row.id)) throw refuse('domain_rule_violated', 'exit_offered');
  if (input.scheduledOn != null && !LocalDate.is(input.scheduledOn)) throw refuse('invalid_input', 'date', ['scheduledOn']);
  if (input.interviewerPersonId != null && !Id.is(input.interviewerPersonId)) throw refuse('invalid_input', 'person', ['interviewerPersonId']);
  if (input.interviewerPersonId && await managesOn(ctx, { personId: input.interviewerPersonId, relationshipId: row.relationshipId, days: [journeysToday(ctx)] })) {
    throw refuse('invalid_input', 'interviewer_is_manager', ['interviewerPersonId']);
  }
  const [created] = await ctx.tx.insert(journeysExitConversation).values({
    organizationId: ctx.organization.id,
    caseId: row.id,
    ...subjectOf(row),
    state: 'scheduled',
    interviewerPersonId: input.interviewerPersonId ?? null,
    scheduledOn: input.scheduledOn ?? null,
    offeredBy: actorOf(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'journeys.exit_conversation.offered',
    subject: { ...auditSubject(row), kind: exitConversationKind, id: created!.id },
    changes: [{ table: journeysExitConversation, id: created!.id, fields: [journeysExitConversation.state, journeysExitConversation.scheduledOn] }],
  });
  return { id: created!.id, state: created!.state, version: created!.version };
});

export interface RecordExitInput {
  readonly caseId: Id;
  readonly outcome: ExitOutcome;
  readonly heldOn?: LocalDate | null;
  readonly notes?: string | null;
  readonly departureFactors?: readonly string[] | null;
}

/** Whether the viewer reads exit material about a case: the capability through a Grant over its relationship. */
export async function readsExit(ctx: OperationContext, row: CaseRow): Promise<boolean> {
  if (!ctx.can(EXIT_INTERVIEWS_READ)) return false;
  try {
    await authorize(ctx, { capability: EXIT_INTERVIEWS_READ, subject: subjectOf(row), classes: ['employment'] });
    return true;
  }
  catch (error) {
    if (error instanceof HuvelaError && (error.code === 'no_access' || error.code === 'no_permission')) return false;
    throw error;
  }
}

/** HR records the Exit Conversation as held, with its notes and Departure Factors, or declined. Send its version. */
export const recordExitConversation = defineCommand('journeys.recordExitConversation', async (ctx, input: RecordExitInput): Promise<ExitChanged> => {
  const row = await caseForHr(ctx, input.caseId);
  if (!(await readsExit(ctx, row))) throw noPermission(EXIT_INTERVIEWS_READ);
  const exit = await exitOf(ctx, row.id);
  if (!exit) throw refuse('domain_rule_violated', 'exit_not_offered');
  ctx.expectVersion(exit.version);
  if (exit.state !== 'scheduled') throw refuse('domain_rule_violated', 'exit_recorded', null, { state: exit.state });
  if (!(EXIT_OUTCOMES as readonly string[]).includes(input.outcome)) throw refuse('invalid_input', 'exit_outcome', ['outcome']);
  const heldOn = input.outcome === 'held' ? input.heldOn ?? journeysToday(ctx) : null;
  if (heldOn !== null && (!LocalDate.is(heldOn) || LocalDate.compare(heldOn, journeysToday(ctx)) > 0)) throw refuse('invalid_input', 'held_on', ['heldOn']);
  const notes = input.outcome === 'held' ? input.notes?.trim() || null : null;
  if (notes && notes.length > 4000) throw refuse('invalid_input', 'notes_too_long', ['notes'], { max: 4000 });
  const factors = input.outcome === 'held' ? [...new Set(input.departureFactors ?? [])] : [];
  const unknown = factors.findIndex(factor => !(DEPARTURE_FACTORS as readonly string[]).includes(factor));
  if (unknown !== -1) throw refuse('invalid_input', 'departure_factor', ['departureFactors', unknown]);
  const [after] = await ctx.tx.update(journeysExitConversation).set({
    state: input.outcome, heldOn, notes, departureFactors: factors, recordedBy: actorOf(ctx), version: exit.version + 1,
  }).where(and(eq(journeysExitConversation.organizationId, ctx.organization.id), eq(journeysExitConversation.id, exit.id))).returning();
  await recordAuditEvent(ctx, {
    action: `journeys.exit_conversation.${input.outcome}`,
    subject: { ...auditSubject(row), kind: exitConversationKind, id: exit.id },
    changes: [{ table: journeysExitConversation, id: exit.id, fields: [{ column: journeysExitConversation.state, from: exit.state, to: input.outcome }, journeysExitConversation.notes, journeysExitConversation.departureFactors] }],
  });
  return { id: exit.id, state: after!.state, version: after!.version };
});

// ---------------------------------------------------------------------------------------------
// Rehire Notes

export type RehireRow = typeof journeysRehireNote.$inferSelect;

/** Whether the viewer may act on or read Rehire Notes about a case's Person: the capability through a Grant carrying `disciplinary`. */
export async function reachesRehire(ctx: OperationContext, row: CaseRow, capability: typeof REHIRE_NOTES_MANAGE): Promise<boolean> {
  if (!ctx.can(capability)) return false;
  try {
    await authorize(ctx, { capability, subject: subjectOf(row), classes: ['disciplinary'] });
    return true;
  }
  catch (error) {
    if (error instanceof HuvelaError && (error.code === 'no_access' || error.code === 'no_permission')) return false;
    throw error;
  }
}

export async function rehireNotesOf(ctx: OperationContext, caseIds: readonly Id[]): Promise<RehireRow[]> {
  if (caseIds.length === 0) return [];
  return ctx.tx.select().from(journeysRehireNote)
    .where(and(eq(journeysRehireNote.organizationId, ctx.organization.id), inArray(journeysRehireNote.caseId, [...caseIds])))
    .then(rows => rows.filter(row => LocalDate.compare(row.expiresOn, journeysToday(ctx)) > 0));
}

export interface SetRehireNoteInput {
  readonly caseId: Id;
  readonly category: RehireCategory;
  /** A factual note: what is open, never an opinion of the person. */
  readonly note: string;
  /** Default 24 months from today. */
  readonly expiresOn?: LocalDate | null;
}

export interface RehireChanged {
  readonly id: Id;
  readonly state: RehireRow['state'];
  readonly version: number;
}

/** A holder of `huvela.rehire_notes.manage` sets a Rehire Note after the Communication; another confirms it. */
export const setRehireNote = defineCommand('journeys.setRehireNote', async (ctx, input: SetRehireNoteInput): Promise<RehireChanged> => {
  const row = await caseForHr(ctx, input.caseId, REHIRE_NOTES_MANAGE);
  if (!(await reachesRehire(ctx, row, REHIRE_NOTES_MANAGE))) throw notFound('journeys_offboarding_case');
  if (!afterCommunication(row)) throw refuse('domain_rule_violated', 'rehire_before_communication');
  if (!(REHIRE_CATEGORIES as readonly string[]).includes(input.category)) throw refuse('invalid_input', 'rehire_category', ['category']);
  const note = input.note?.trim() ?? '';
  if (!note || note.length > 1000) throw refuse('invalid_input', 'rehire_note', ['note']);
  const today = journeysToday(ctx);
  const expiresOn = input.expiresOn ?? LocalDate.addMonths(today, REHIRE_NOTE_MONTHS);
  if (!LocalDate.is(expiresOn) || LocalDate.compare(expiresOn, today) <= 0) throw refuse('invalid_input', 'rehire_expiry', ['expiresOn']);
  const live = (await rehireNotesOf(ctx, [row.id])).find(item => LocalDate.compare(item.expiresOn, today) > 0);
  if (live) throw refuse('domain_rule_violated', 'rehire_note_exists');
  const [created] = await ctx.tx.insert(journeysRehireNote).values({
    organizationId: ctx.organization.id,
    caseId: row.id,
    ...subjectOf(row),
    category: input.category,
    note,
    state: 'set',
    setBy: actorOf(ctx) ?? 'system',
    setAt: ctx.clock.now(),
    expiresOn,
  }).returning();
  await scheduleRehireExpiry(ctx, created!.id, expiresOn);
  await recordAuditEvent(ctx, {
    action: 'journeys.rehire_note.set',
    subject: { ...auditSubject(row), kind: rehireNoteKind, id: created!.id },
    changes: [{ table: journeysRehireNote, id: created!.id, fields: [journeysRehireNote.category, journeysRehireNote.state, journeysRehireNote.expiresOn] }],
  });
  return { id: created!.id, state: created!.state, version: created!.version };
});

/** A second holder confirms a Rehire Note; whoever set it may not. Send its version. */
export const confirmRehireNote = defineCommand('journeys.confirmRehireNote', async (ctx, input: { noteId: Id }): Promise<RehireChanged> => {
  if (!ctx.can(REHIRE_NOTES_MANAGE)) throw noPermission(REHIRE_NOTES_MANAGE);
  const [note] = await ctx.tx.select().from(journeysRehireNote)
    .where(and(eq(journeysRehireNote.organizationId, ctx.organization.id), eq(journeysRehireNote.id, input.noteId))).for('update');
  if (!note) throw notFound('journeys_rehire_note');
  const row = await findCase(ctx, note.caseId);
  if (!(await reachesRehire(ctx, row, REHIRE_NOTES_MANAGE))) throw notFound('journeys_rehire_note');
  ctx.expectVersion(note.version);
  if (LocalDate.compare(note.expiresOn, journeysToday(ctx)) <= 0) throw notFound('journeys_rehire_note');
  if (note.state === 'confirmed') throw refuse('domain_rule_violated', 'rehire_confirmed');
  if (note.setBy === actorOf(ctx)) throw refuse('no_access', 'confirmer_is_setter');
  const [after] = await ctx.tx.update(journeysRehireNote).set({ state: 'confirmed', confirmedBy: actorOf(ctx), confirmedAt: ctx.clock.now(), version: note.version + 1 })
    .where(and(eq(journeysRehireNote.organizationId, ctx.organization.id), eq(journeysRehireNote.id, note.id))).returning();
  await recordAuditEvent(ctx, {
    action: 'journeys.rehire_note.confirmed',
    subject: { ...auditSubject(row), kind: rehireNoteKind, id: note.id },
    changes: [{ table: journeysRehireNote, id: note.id, fields: [journeysRehireNote.state, journeysRehireNote.confirmedBy] }],
  });
  return { id: note.id, state: after!.state, version: after!.version };
});

// ---------------------------------------------------------------------------------------------
// closing (ADR 0083)

/** The Statutory Items of the case's Journey not done or waived yet. */
export async function openStatutoryItems(ctx: OperationContext, row: CaseRow): Promise<number> {
  if (!row.journeyId) return 0;
  const items = await itemsOf(ctx, row.journeyId);
  return items.filter(item => item.itemClass === 'statutory' && item.taskState === 'open').length;
}

/**
 * HR closes a communicated case: every Statutory Item of its Journey done or waived. The
 * Operational Items still open stay with their owners. Send the case's version.
 */
export const closeOffboarding = defineCommand('journeys.closeOffboarding', async (ctx, input: { caseId: Id }): Promise<CaseChanged> => {
  const row = await caseForHr(ctx, input.caseId);
  ctx.expectVersion(row.version);
  return caseChanged(await closeCase(ctx, row));
});

/** Closes a communicated case, for the command and the demo. */
export async function closeCase(ctx: CommandContext, row: CaseRow): Promise<CaseRow> {
  if (row.state !== 'communicated') throw refuse('domain_rule_violated', 'case_not_communicated', null, { state: row.state });
  const open = await openStatutoryItems(ctx, row);
  if (open > 0) throw refuse('domain_rule_violated', 'statutory_open', null, { count: open });
  const notice = await latestNotice(ctx, row.id);
  const after = await updateCase(ctx, row, { state: 'closed', closedAt: ctx.clock.now(), closedBy: actorOf(ctx) });
  await recordAuditEvent(ctx, {
    action: 'journeys.offboarding.closed',
    subject: auditSubject(row),
    changes: [{ table: journeysOffboardingCase, id: row.id, fields: [{ column: journeysOffboardingCase.state, from: 'communicated', to: 'closed' }] }],
  });
  await publish(ctx, offboardingClosed, {
    subject: { kind: offboardingCaseKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: {
      caseId: row.id,
      relationshipId: row.relationshipId,
      personId: row.personId,
      legalEntityId: row.legalEntityId,
      modality: row.modality,
      lastDayWorked: notice!.lastDayWorked,
      terminationDate: notice!.terminationDate,
    },
  });
  return after;
}
