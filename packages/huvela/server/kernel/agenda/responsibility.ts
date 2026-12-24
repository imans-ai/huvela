/**
 * The Responsibility Matrix (ADR 0033): who answers for each obligation family at each Legal Entity,
 * from a date. A cell is a Timeline: the holders of an Access Profile there, a named Person, an
 * external party named in text (shown as "nobody in Huvela" and never notified) or explicitly nobody.
 * An empty cell is a visible warning on the calendar; it never hides an item.
 *
 * Also here: resolving a holder to the people to tell, and to names for the screens.
 */
import { and, eq, sql } from 'drizzle-orm';
import { profileHolders } from '../access';
import { recordAuditEvent } from '../audit';
import { HuvelaError } from '../errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../http';
import type { Id } from '../ids';
import type { Recipient } from '../notifications';
import { people } from '../people-port';
import { getLegalEntity } from '../structure';
import { type LocalDate, today } from '../time';
import { defineTimeline } from '../timeline';
import { ensureDigest } from './digest-schedule';
import { type Holder, holderProblem } from './domain/agenda';
import { allFamilies, isKnownFamily } from './families';
import { AGENDA_MANAGE, AGENDA_VIEW, agendaResponsibilityKind, refuse, requirePermission } from './kinds';
import { agendaResponsibility, agendaResponsibilityVersion } from './schema';

async function anchorsOf(ctx: OperationContext, id: Id): Promise<{ legalEntityId?: Id }> {
  const [row] = await ctx.tx.select({ legalEntityId: agendaResponsibility.legalEntityId }).from(agendaResponsibility)
    .where(and(eq(agendaResponsibility.organizationId, ctx.organization.id), eq(agendaResponsibility.id, id)));
  return row ? { legalEntityId: row.legalEntityId } : {};
}

/** A cell of the matrix over time. Audit actions `agenda.responsibility.changed` and `.corrected`. */
const responsibilityTimeline = defineTimeline({
  name: 'agenda.responsibility',
  table: agendaResponsibilityVersion,
  subject: agendaResponsibilityKind,
  anchors: anchorsOf,
});

/** The cell key of a Legal Entity and a family. */
export const cellKey = (legalEntityId: Id, family: string) => `${legalEntityId}:${family}`;

/** Internal routing read for an owning area's deadline workflow. */
export async function responsibilityFor(ctx: OperationContext, input: { legalEntityId: Id; family: string; on: LocalDate }) {
  const holder = (await holdersOn(ctx, input.on)).get(cellKey(input.legalEntityId, input.family)) ?? null;
  return { holder, recipients: await recipientsOf(ctx, holder, input.legalEntityId) };
}

/** Every holder in force on a date, keyed by `cellKey`. A cell with no row, or before its first row, is absent. */
export async function holdersOn(ctx: OperationContext, on: LocalDate): Promise<Map<string, Holder>> {
  const rows = await ctx.tx.select().from(agendaResponsibility).where(eq(agendaResponsibility.organizationId, ctx.organization.id));
  if (rows.length === 0) return new Map();
  const readings = await responsibilityTimeline.atMany(ctx, { subjectIds: rows.map(row => row.id), date: on });
  const holders = new Map<string, Holder>();
  for (const row of rows) {
    const reading = readings.get(row.id);
    if (reading?.state === 'known') holders.set(cellKey(row.legalEntityId, row.family), reading.value.holder);
  }
  return holders;
}

export interface ResponsibilityInput {
  readonly legalEntityId: Id;
  readonly family: string;
  /** The day the holder answers from. */
  readonly from: LocalDate;
  readonly holder: Holder;
  readonly reason?: string | null;
}

export interface ResponsibilityRow {
  readonly family: string;
  readonly labelKey: string;
  /** The holder on the date asked; `null` when the cell is empty. */
  readonly holder: Holder | null;
  /** A named Person's name, for the screens. */
  readonly personName: string | null;
  readonly from: LocalDate | null;
  readonly to: LocalDate | null;
  /** The next holder already set for a later date, if any. */
  readonly next: { readonly holder: Holder; readonly personName: string | null; readonly from: LocalDate } | null;
  /** The cell's version, to send as `If-Match` when changing it; 0 while it has none. */
  readonly version: number;
}

export interface ResponsibilitiesView {
  readonly legalEntityId: Id;
  readonly on: LocalDate;
  readonly rows: readonly ResponsibilityRow[];
}

/** Names of named Persons, for the screens; empty when the people port cannot answer. */
export async function personNames(ctx: OperationContext, personIds: readonly Id[]): Promise<ReadonlyMap<Id, string>> {
  if (personIds.length === 0) return new Map();
  try {
    return await people(ctx).displayNames(ctx, { personIds: [...new Set(personIds)], purpose: 'everyday' });
  }
  catch (error) {
    if (HuvelaError.is(error, 'unsupported')) return new Map();
    throw error;
  }
}

/**
 * Sets who answers for a family at a Legal Entity from a date (a Change on the cell's Timeline). Send
 * the cell's `version` as the expected version (0 for a new cell). Refuses a family no source
 * declares, a profile without a key, an external party without a name. Starts the Legal Entity's
 * daily digest if it is not running.
 */
export const setResponsibility = defineCommand('agenda.setResponsibility', async (ctx, input: ResponsibilityInput): Promise<ResponsibilitiesView> => {
  if (!isKnownFamily(input.family)) throw refuse('invalid_input', 'unknown_family', 'family', { family: input.family });
  const problem = holderProblem(input.holder);
  if (problem) throw refuse('invalid_input', problem, 'holder');
  const holder = normalised(input.holder);
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const [existing] = await ctx.tx.select().from(agendaResponsibility)
    .where(and(eq(agendaResponsibility.organizationId, ctx.organization.id), eq(agendaResponsibility.legalEntityId, entity.id), eq(agendaResponsibility.family, input.family)))
    .for('update');
  ctx.expectVersion(existing?.version ?? 0);
  let row = existing;
  if (!row) {
    [row] = await ctx.tx.insert(agendaResponsibility).values({ organizationId: ctx.organization.id, legalEntityId: entity.id, family: input.family }).returning();
    await recordAuditEvent(ctx, {
      action: 'agenda.responsibility.created',
      subject: { kind: agendaResponsibilityKind, id: row!.id, legalEntityId: entity.id },
      changes: [{ table: agendaResponsibility, id: row!.id, fields: [{ column: agendaResponsibility.family, to: input.family }] }],
    });
  }
  else {
    await ctx.tx.update(agendaResponsibility).set({ version: sql`${agendaResponsibility.version} + 1` }).where(eq(agendaResponsibility.id, row.id));
  }
  await responsibilityTimeline.change(ctx, {
    subjectId: row!.id,
    from: input.from,
    value: { holder },
    reason: input.reason?.trim() || undefined,
  });
  if (holder.kind === 'profile' || holder.kind === 'person') await ensureDigest(ctx, entity.id);
  return readCells(ctx, entity.id, today(ctx.clock, entity.timeZone));
});

function normalised(holder: Holder): Holder {
  if (holder.kind === 'profile') return { kind: 'profile', profile: holder.profile.trim() };
  if (holder.kind === 'external') return { kind: 'external', name: holder.name.trim() };
  return holder;
}

async function readCells(ctx: OperationContext, legalEntityId: Id, on: LocalDate): Promise<ResponsibilitiesView> {
  const rows = await ctx.tx.select().from(agendaResponsibility)
    .where(and(eq(agendaResponsibility.organizationId, ctx.organization.id), eq(agendaResponsibility.legalEntityId, legalEntityId)));
  const byFamily = new Map(rows.map(row => [row.family, row]));
  const cells: { family: string; labelKey: string; current: { holder: Holder; from: LocalDate; to: LocalDate | null } | null; next: { holder: Holder; from: LocalDate } | null; version: number }[] = [];
  for (const family of allFamilies()) {
    const row = byFamily.get(family.code);
    if (!row) {
      cells.push({ family: family.code, labelKey: family.labelKey, current: null, next: null, version: 0 });
      continue;
    }
    const history = await responsibilityTimeline.history(ctx, { subjectId: row.id });
    const current = history.rows.find(entry => entry.from <= on && (entry.to === null || on < entry.to)) ?? null;
    const next = history.rows.find(entry => entry.from > on) ?? null;
    cells.push({
      family: family.code,
      labelKey: family.labelKey,
      current: current ? { holder: current.value.holder, from: current.from, to: current.to } : null,
      next: next ? { holder: next.value.holder, from: next.from } : null,
      version: row.version,
    });
  }
  const named = cells.flatMap(cell => [cell.current?.holder, cell.next?.holder]).flatMap(holder => (holder?.kind === 'person' ? [holder.personId] : []));
  const names = await personNames(ctx, named);
  const nameOf = (holder: Holder | null | undefined) => (holder?.kind === 'person' ? names.get(holder.personId) ?? null : null);
  return {
    legalEntityId,
    on,
    rows: cells.map(cell => ({
      family: cell.family,
      labelKey: cell.labelKey,
      holder: cell.current?.holder ?? null,
      personName: nameOf(cell.current?.holder),
      from: cell.current?.from ?? null,
      to: cell.current?.to ?? null,
      next: cell.next ? { holder: cell.next.holder, personName: nameOf(cell.next.holder), from: cell.next.from } : null,
      version: cell.version,
    })),
  };
}

/** The Responsibility Matrix of a Legal Entity on a date (today in its zone by default): one row per family. */
export const responsibilities = defineQuery('agenda.responsibilities', async (ctx, input: { legalEntityId: Id; on?: LocalDate | null }): Promise<ResponsibilitiesView> => {
  if (!ctx.can(AGENDA_MANAGE)) requirePermission(ctx, AGENDA_VIEW);
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  return readCells(ctx, entity.id, input.on ?? today(ctx.clock, entity.timeZone));
});

/**
 * The people a holder reaches at a Legal Entity now: the holders of the Access Profile whose Grant
 * covers the Legal Entity, or the named Person. An external party and nobody reach no one.
 */
export async function recipientsOf(ctx: CommandContext | OperationContext, holder: Holder | null, legalEntityId: Id): Promise<Recipient[]> {
  if (holder === null) return [];
  if (holder.kind === 'person') return [{ personId: holder.personId }];
  if (holder.kind !== 'profile') return [];
  const found = await profileHolders(ctx, { profile: holder.profile, subjects: [{ legalEntityId }] });
  return found.map((entry): Recipient => (entry.personId ? { personId: entry.personId } : { userId: entry.userId }));
}
