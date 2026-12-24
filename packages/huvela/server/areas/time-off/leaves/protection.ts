/**
 * Leave-derived Protection Facts: a pregnancy notice, an accident benefit with its end, a paternity
 * leave. The pack proposes them and computes their windows; HR confirms. Time off owns only these;
 * the dismissal assessment that consolidates every protection belongs to whichever area makes it,
 * which reads `protections` as one source.
 *
 * - `recordPregnancyNotice`: HR, or the worker for themself, before any leave exists. HR's notice is
 *   confirmed at once; the worker's is proposed and HR confirms it.
 * - `confirmProtectionFact`, `dismissProtectionFact`: HR's decision on a proposed fact.
 * - `protections(ctx, { relationshipId, date })`: the facts whose window covers the date (or every
 *   confirmed one when no date is given). A reader without `health_occupational` sees "protected"
 *   and the window, never the basis.
 * - `protectionFacts(ctx, { relationshipId, date })`: the same facts for occupational health, read
 *   under its own capability.
 */
import { and, desc, eq, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { authorize, linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { todayIn } from '../absences/kinds';
import type { LeaveContext } from './core';
import type { ProtectionSource, ProtectionState } from './domain/vocabulary';
import { notFound, refuse } from './errors';
import { protectionFactChanged } from './events';
import { MANAGE, OCCUPATIONAL_HEALTH_VIEW, SELF, VIEW, protectionFactKind } from './kinds';
import { protectionOf } from './pack';
import type { LeaveIssue, ProtectionBasis, ProtectionEvent } from './ports';
import { type ProtectionFactRow, timeOffProtectionFact } from './schema';

const subjectOf = (row: Pick<ProtectionFactRow, 'id' | 'personId' | 'legalEntityId' | 'relationshipId'>) => ({
  kind: protectionFactKind,
  id: row.id,
  personId: row.personId,
  legalEntityId: row.legalEntityId,
  employmentRelationshipId: row.relationshipId,
});

async function announce(ctx: CommandContext, row: ProtectionFactRow): Promise<void> {
  await publish(ctx, protectionFactChanged, {
    subject: { kind: protectionFactKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: { protectionFactId: row.id, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
  });
}

/**
 * Writes what the pack proposes for a leave event on the absence's relationship: a new proposed
 * fact, or the window of the same basis's proposed or confirmed fact for this absence updated.
 * Nothing on a pack without protection rules.
 */
export async function proposeProtection(ctx: CommandContext, context: LeaveContext, event: ProtectionEvent): Promise<void> {
  const port = protectionOf(context.entity, context.absence.startsOn);
  if (!port) return;
  const { absence } = context;
  for (const proposal of port.protectionFacts(event)) {
    const [existing] = await ctx.tx.select().from(timeOffProtectionFact).where(and(
      eq(timeOffProtectionFact.organizationId, ctx.organization.id),
      eq(timeOffProtectionFact.absenceId, absence.id),
      eq(timeOffProtectionFact.basis, proposal.basis),
      inArray(timeOffProtectionFact.state, ['proposed', 'confirmed']),
    )).for('update');
    if (existing) {
      if (existing.windowFrom === proposal.windowFrom && existing.windowTo === proposal.windowTo) continue;
      const [updated] = await ctx.tx.update(timeOffProtectionFact).set({
        windowFrom: proposal.windowFrom,
        windowTo: proposal.windowTo,
        ruleKey: proposal.ruleKey,
        issues: [...proposal.issues],
        pins: [...proposal.pins],
        version: existing.version + 1,
      }).where(eq(timeOffProtectionFact.id, existing.id)).returning();
      await recordAuditEvent(ctx, {
        action: 'time-off.protection_fact.redated',
        subject: subjectOf(existing),
        changes: [{ table: timeOffProtectionFact, id: existing.id, fields: [timeOffProtectionFact.windowFrom, timeOffProtectionFact.windowTo] }],
      });
      await announce(ctx, updated!);
      continue;
    }
    const [row] = await ctx.tx.insert(timeOffProtectionFact).values({
      organizationId: ctx.organization.id,
      personId: absence.personId,
      relationshipId: absence.relationshipId,
      legalEntityId: absence.legalEntityId,
      absenceId: absence.id,
      basis: proposal.basis,
      ruleKey: proposal.ruleKey,
      issues: [...proposal.issues],
      windowFrom: proposal.windowFrom,
      windowTo: proposal.windowTo,
      state: 'proposed',
      source: 'pack',
      pins: [...proposal.pins],
    }).returning();
    await recordAuditEvent(ctx, {
      action: 'time-off.protection_fact.proposed',
      subject: subjectOf(row!),
      changes: [{ table: timeOffProtectionFact, id: row!.id, fields: [timeOffProtectionFact.basis, timeOffProtectionFact.windowFrom, timeOffProtectionFact.windowTo] }],
    });
    await announce(ctx, row!);
  }
}

export interface PregnancyNoticeInput {
  /** The relationship (HR); the worker's own when left out. */
  readonly relationshipId?: Id | null;
  readonly confirmedOn: LocalDate;
  readonly expectedOn?: LocalDate | null;
  readonly note?: string | null;
}

export interface ProtectionFactResult {
  readonly id: Id;
  readonly state: ProtectionState;
  readonly windowFrom: LocalDate;
  readonly windowTo: LocalDate | null;
  readonly version: number;
}

const resultOf = (row: ProtectionFactRow): ProtectionFactResult => ({ id: row.id, state: row.state, windowFrom: row.windowFrom, windowTo: row.windowTo, version: row.version });

/** Records a pregnancy notice: confirmed at once when HR records it, proposed when the worker does. */
export const recordPregnancyNotice = defineCommand('time-off.recordPregnancyNotice', async (ctx, input: PregnancyNoticeInput): Promise<ProtectionFactResult> => {
  const confirmedOn = LocalDate.parse(input.confirmedOn);
  const expectedOn = input.expectedOn ? LocalDate.parse(input.expectedOn) : null;
  let facts: { relationshipId: Id; personId: Id; legalEntityId: Id };
  let source: ProtectionSource;
  if (input.relationshipId) {
    const found = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
    if (!found) throw notFound('time_off_absence');
    facts = found;
    source = 'hr';
    await authorize(ctx, { capability: MANAGE, subject: facts, classes: ['health_occupational'] });
  }
  else {
    const personId = await linkedPersonOf(ctx);
    if (personId === null) throw refuse('domain_rule_violated', 'not_linked');
    const [own] = await people(ctx).relationshipsOf(ctx, { personId, on: confirmedOn });
    if (!own) throw refuse('invalid_input', 'no_relationship', ['confirmedOn']);
    facts = own;
    source = 'self';
    // The person tells of their own health fact: decided on `time`, as their certificate is (`./certificates.ts`).
    await authorize(ctx, { capability: SELF, subject: facts, classes: ['time'], selfOnly: true });
  }
  const entity = await getLegalEntity(ctx, { id: facts.legalEntityId });
  if (confirmedOn > todayIn(ctx, entity.timeZone)) throw refuse('invalid_input', 'confirmed_in_future', ['confirmedOn']);
  return resultOf(await writePregnancyNotice(ctx, { facts, entity, confirmedOn, expectedOn, note: input.note ?? null, source }));
});

/** Writes a pregnancy notice with the pack's window (the command's write path, also the demo's); access is the caller's. */
export async function writePregnancyNotice(ctx: CommandContext, input: {
  facts: { relationshipId: Id; personId: Id; legalEntityId: Id };
  entity: { country: string };
  confirmedOn: LocalDate;
  expectedOn: LocalDate | null;
  note: string | null;
  source: ProtectionSource;
}): Promise<ProtectionFactRow> {
  const { facts, entity, confirmedOn, expectedOn, source } = input;
  const port = protectionOf(entity, confirmedOn);
  const [proposal] = port ? port.protectionFacts({ kind: 'pregnancy_notice', confirmedOn, expectedOn, birthOn: null }) : [];
  const [row] = await ctx.tx.insert(timeOffProtectionFact).values({
    organizationId: ctx.organization.id,
    personId: facts.personId,
    relationshipId: facts.relationshipId,
    legalEntityId: facts.legalEntityId,
    absenceId: null,
    basis: 'pregnancy',
    confirmedOn,
    expectedOn,
    ruleKey: proposal?.ruleKey ?? null,
    issues: proposal ? [...proposal.issues] : [],
    note: input.note?.trim().slice(0, 1000) || null,
    windowFrom: proposal?.windowFrom ?? confirmedOn,
    windowTo: proposal?.windowTo ?? null,
    state: source === 'self' ? 'proposed' : 'confirmed',
    source,
    pins: proposal ? [...proposal.pins] : [],
    ...(source === 'self' ? {} : { confirmedAt: ctx.clock.now(), confirmedBy: ctx.actor.kind === 'user' ? ctx.actor.userId : null }),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'time-off.protection_fact.pregnancy_notice',
    subject: subjectOf(row!),
    changes: [{ table: timeOffProtectionFact, id: row!.id, fields: [timeOffProtectionFact.basis, timeOffProtectionFact.state, timeOffProtectionFact.windowFrom] }],
  });
  await announce(ctx, row!);
  return row!;
}

/** Pregnancy notices of a relationship whose window is still open: a birth closes them (the parental leave command calls it). */
export async function closePregnancyWindows(ctx: CommandContext, context: LeaveContext, birthOn: LocalDate): Promise<void> {
  const port = protectionOf(context.entity, birthOn);
  if (!port) return;
  const open = await ctx.tx.select().from(timeOffProtectionFact).where(and(
    eq(timeOffProtectionFact.organizationId, ctx.organization.id),
    eq(timeOffProtectionFact.relationshipId, context.absence.relationshipId),
    eq(timeOffProtectionFact.basis, 'pregnancy'),
    inArray(timeOffProtectionFact.state, ['proposed', 'confirmed']),
    sql`${timeOffProtectionFact.windowTo} is null`,
  )).for('update');
  for (const fact of open) {
    const [proposal] = port.protectionFacts({ kind: 'pregnancy_notice', confirmedOn: fact.confirmedOn ?? fact.windowFrom, expectedOn: fact.expectedOn, birthOn });
    if (!proposal) continue;
    const [updated] = await ctx.tx.update(timeOffProtectionFact).set({
      windowTo: proposal.windowTo,
      absenceId: fact.absenceId ?? context.absence.id,
      pins: [...proposal.pins],
      version: fact.version + 1,
    }).where(eq(timeOffProtectionFact.id, fact.id)).returning();
    await recordAuditEvent(ctx, {
      action: 'time-off.protection_fact.redated',
      subject: subjectOf(fact),
      changes: [{ table: timeOffProtectionFact, id: fact.id, fields: [timeOffProtectionFact.windowTo] }],
    });
    await announce(ctx, updated!);
  }
}

async function decide(ctx: CommandContext, input: { protectionFactId: Id; outcome: 'confirmed' | 'dismissed'; note?: string | null }): Promise<ProtectionFactResult> {
  const [row] = await ctx.tx.select().from(timeOffProtectionFact)
    .where(and(eq(timeOffProtectionFact.organizationId, ctx.organization.id), eq(timeOffProtectionFact.id, input.protectionFactId)))
    .for('update');
  if (!row) throw notFound('time_off_protection_fact');
  ctx.expectVersion(row.version);
  await authorize(ctx, { capability: MANAGE, subject: { personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId }, classes: ['health_occupational'] });
  if (row.state !== 'proposed') throw refuse('domain_rule_violated', 'not_proposed');
  const note = input.note?.trim().slice(0, 1000) || null;
  if (input.outcome === 'dismissed' && !note) throw refuse('invalid_input', 'note_required', ['note']);
  const [updated] = await ctx.tx.update(timeOffProtectionFact).set({
    state: input.outcome,
    ...(note ? { note } : {}),
    confirmedAt: ctx.clock.now(),
    confirmedBy: ctx.actor.kind === 'user' ? ctx.actor.userId : null,
    version: row.version + 1,
  }).where(eq(timeOffProtectionFact.id, row.id)).returning();
  await recordAuditEvent(ctx, {
    action: `time-off.protection_fact.${input.outcome}`,
    subject: subjectOf(row),
    changes: [{ table: timeOffProtectionFact, id: row.id, fields: [{ column: timeOffProtectionFact.state, from: row.state, to: input.outcome }] }],
  });
  await announce(ctx, updated!);
  return resultOf(updated!);
}

/** HR confirms a proposed Protection Fact (send its version). */
export const confirmProtectionFact = defineCommand('time-off.confirmProtectionFact', async (ctx, input: { protectionFactId: Id; note?: string | null }): Promise<ProtectionFactResult> =>
  decide(ctx, { ...input, outcome: 'confirmed' }));

/** HR sets a proposed Protection Fact aside, with the reason (send its version). */
export const dismissProtectionFact = defineCommand('time-off.dismissProtectionFact', async (ctx, input: { protectionFactId: Id; note: string }): Promise<ProtectionFactResult> =>
  decide(ctx, { ...input, outcome: 'dismissed' }));

// ---------------------------------------------------------------------------------------------
// The source

export interface ProtectionView {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly absenceId: Id | null;
  /** `null` when the reader may not see `health_occupational`: "protected", and the window only. */
  readonly basis: ProtectionBasis | null;
  readonly windowFrom: LocalDate;
  readonly windowTo: LocalDate | null;
  readonly ruleKey: string | null;
  readonly state: ProtectionState;
  readonly source: ProtectionSource;
  readonly confirmedOn: LocalDate | null;
  readonly expectedOn: LocalDate | null;
  readonly issues: readonly LeaveIssue[];
  readonly note: string | null;
  readonly version: number;
}

type Row = {
  id: Id;
  relationshipId: Id;
  absenceId: Id | null;
  basis: ProtectionBasis;
  windowFrom: LocalDate;
  windowTo: LocalDate | null;
  ruleKey: string | null;
  state: ProtectionState;
  source: ProtectionSource;
  confirmedOn: LocalDate | null;
  expectedOn: LocalDate | null;
  issues: LeaveIssue[];
  note: string | null;
  version: number;
};

/** The Protection Facts of some relationships as the reader may see them (a date narrows to the windows that cover it). */
export async function readProtections(ctx: OperationContext, input: {
  relationshipIds: readonly Id[];
  date?: LocalDate | null;
  states?: readonly ProtectionState[];
  self?: boolean;
  /** Another area's read capability (`protectionFacts`); time off's own by default. */
  capability?: typeof OCCUPATIONAL_HEALTH_VIEW;
}): Promise<ProtectionView[]> {
  if (input.relationshipIds.length === 0) return [];
  const date = input.date ?? null;
  const states = input.states ?? ['proposed', 'confirmed'];
  const rows = await readWithAccess<Row>(ctx, {
    capability: input.self ? SELF : input.capability ?? VIEW,
    subjectKind: protectionFactKind,
    subject: { person: timeOffProtectionFact.personId, relationship: timeOffProtectionFact.relationshipId, legalEntity: timeOffProtectionFact.legalEntityId },
    tables: timeOffProtectionFact,
    ...(input.self ? { selfOnly: true } : {}),
    query: ({ where, select }) => ctx.tx.select({
      id: timeOffProtectionFact.id,
      relationshipId: timeOffProtectionFact.relationshipId,
      absenceId: timeOffProtectionFact.absenceId,
      basis: timeOffProtectionFact.basis,
      windowFrom: timeOffProtectionFact.windowFrom,
      windowTo: timeOffProtectionFact.windowTo,
      ruleKey: timeOffProtectionFact.ruleKey,
      state: timeOffProtectionFact.state,
      source: timeOffProtectionFact.source,
      confirmedOn: timeOffProtectionFact.confirmedOn,
      expectedOn: timeOffProtectionFact.expectedOn,
      issues: timeOffProtectionFact.issues,
      note: timeOffProtectionFact.note,
      version: timeOffProtectionFact.version,
      ...select,
    }).from(timeOffProtectionFact).where(and(
      eq(timeOffProtectionFact.organizationId, ctx.organization.id),
      inArray(timeOffProtectionFact.relationshipId, [...input.relationshipIds]),
      inArray(timeOffProtectionFact.state, [...states]),
      ...(date === null ? [] : [sql`${timeOffProtectionFact.windowFrom} <= ${date}`, or(sql`${timeOffProtectionFact.windowTo} is null`, sql`${timeOffProtectionFact.windowTo} >= ${date}`)!]),
      where,
    )).orderBy(desc(timeOffProtectionFact.windowFrom)) as unknown as Promise<Row[]>,
  });
  return rows.filter(row => !row.accessHidden.includes('windowFrom')).map(row => ({
    id: row.id,
    relationshipId: row.relationshipId!,
    absenceId: row.absenceId ?? null,
    basis: row.accessHidden.includes('basis') ? null : row.basis ?? null,
    windowFrom: row.windowFrom!,
    windowTo: row.windowTo ?? null,
    ruleKey: row.accessHidden.includes('ruleKey') ? null : row.ruleKey ?? null,
    state: row.state!,
    source: row.source!,
    confirmedOn: row.confirmedOn ?? null,
    expectedOn: row.expectedOn ?? null,
    issues: row.issues ?? [],
    note: row.note ?? null,
    version: row.version!,
  }));
}

/**
 * The leave-derived protections of a relationship on a date (every confirmed and proposed one when
 * no date is given): the source the dismissal assessment reads. Proposed facts are returned so the
 * assessment can ask HR to decide them; a reader without the class sees no basis.
 */
export const protections = defineQuery('time-off.protections', async (ctx, input: { relationshipId: Id; date?: LocalDate | null }): Promise<readonly ProtectionView[]> =>
  readProtections(ctx, { relationshipIds: [input.relationshipId], date: input.date ? LocalDate.parse(input.date) : null }));

/**
 * The leave-derived Protection Facts of a relationship on a date, for occupational health: its
 * conflict check reads a pregnancy notice or an
 * accident's protection against an exposure. Read under occupational health's own capability
 * (`huvela.occupational_health.view`, through a Grant), so time off's capabilities are not needed;
 * the basis is returned only to a reader whose Grant carries `health_occupational`, else the fact
 * reads "protected" with its window. Proposed facts are included: a notice the worker gave counts
 * before HR confirms it.
 */
export const protectionFacts = defineQuery('time-off.protectionFacts', async (ctx, input: { relationshipId: Id; date: LocalDate }): Promise<readonly ProtectionView[]> =>
  readProtections(ctx, { relationshipIds: [input.relationshipId], date: LocalDate.parse(input.date), capability: OCCUPATIONAL_HEALTH_VIEW }));

/** The background adaptation check uses only the confirmed pregnancy window. */
export async function occupationalProtectionWindow(ctx: OperationContext, input: { relationshipId: Id; date: LocalDate }) {
  if (ctx.actor.kind !== 'machine' || ctx.actor.actsAsUserId) return null;
  const t = timeOffProtectionFact;
  const [row] = await ctx.tx.select({ until: t.windowTo }).from(t).where(and(
    eq(t.organizationId, ctx.organization.id), eq(t.relationshipId, input.relationshipId), eq(t.basis, 'pregnancy'), eq(t.state, 'confirmed'),
    lte(t.windowFrom, input.date), or(isNull(t.windowTo), gt(t.windowTo, input.date)),
  )).limit(1);
  return row ?? null;
}
