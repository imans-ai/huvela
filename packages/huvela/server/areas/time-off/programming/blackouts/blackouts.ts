/**
 * Blackout Periods: Organization settings, kept by holders of `huvela.time_off.configure` (the
 * routes check the Host Permission; a Blackout Period is not about a person).
 *
 * - `saveBlackoutPeriod` (create or change, `If-Match` on a change), `endBlackoutPeriod` (it no
 *   longer applies, `If-Match`), and the read `blackoutPeriods`, with the scope's name and the
 *   exceptions named only for a viewer whose Grant reaches them.
 * - `blackoutCheck(ctx, { relationshipId, typeCode, category, protected, periods, origin })`: what
 *   the Blackout Periods say about some dates of a relationship, for the requests group's route
 *   facts (`crosses_blackout`) and the programming forms; `assertNotBlocked` refuses what a block
 *   refuses, at a request's submission. The rule is `domain/rules.ts`: a block refuses worker
 *   requests of non-protected types only; employer programming is only warned; HR recording and a
 *   protected type are never touched. A Blackout Period's scope is read on the first day it and
 *   the absence share: the relationship's Establishment, or its unit and the units above it.
 */
import { and, asc, eq, gte, lte } from 'drizzle-orm';
import { relationshipsIn } from '../../../people';
import { getUnit } from '../../../org';
import { recordAuditEvent } from '../../../../kernel/audit';
import { HuvelaError } from '../../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { people } from '../../../../kernel/people-port';
import { getEstablishment, getLegalEntity } from '../../../../kernel/structure';
import { LocalDate } from '../../../../kernel/time';
import { notFound, refuse } from '../collective/errors';
import { blackoutKind } from '../collective/kinds';
import { type BlackoutOrigin, type DatedPeriod, effectOf, firstSharedDay, overlapOf } from './domain/rules';
import { type BlackoutEffect, type BlackoutRow, type BlackoutScope, timeOffBlackoutPeriod } from './schema';

const VIEW = 'huvela.time_off.view';

const T = timeOffBlackoutPeriod;

export interface BlackoutInput {
  /** Absent: a new Blackout Period. */
  readonly id?: Id | null;
  readonly legalEntityId: Id;
  readonly scopeKind: BlackoutScope;
  /** The Establishment or unit; for `legal_entity`, the Legal Entity again (or left out). */
  readonly scopeId?: Id | null;
  readonly name: string;
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate;
  readonly effect: BlackoutEffect;
  readonly categories?: readonly string[];
  readonly typeCodes?: readonly string[];
  /** Relationships it never applies to. */
  readonly exceptions?: readonly Id[];
}

/** An exception, named when the viewer may see the person. */
export interface BlackoutException {
  readonly relationshipId: Id;
  /** `null`: outside the viewer's access. */
  readonly personName: string | null;
}

export interface BlackoutView {
  readonly id: Id;
  readonly legalEntityId: Id;
  readonly scopeKind: BlackoutScope;
  readonly scopeId: Id;
  /** The Legal Entity's, Establishment's or unit's name. */
  readonly scopeName: string | null;
  readonly name: string;
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate;
  readonly effect: BlackoutEffect;
  readonly categories: readonly string[];
  readonly typeCodes: readonly string[];
  readonly exceptions: readonly BlackoutException[];
  readonly active: boolean;
  readonly version: number;
}

const whereId = (ctx: OperationContext, id: Id) => and(eq(T.organizationId, ctx.organization.id), eq(T.id, id));

const subjectOf = (row: BlackoutRow) => ({ kind: blackoutKind, id: row.id, legalEntityId: row.legalEntityId });

async function scopeNameOf(ctx: OperationContext, row: Pick<BlackoutRow, 'scopeKind' | 'scopeId' | 'startsOn'>): Promise<string | null> {
  try {
    if (row.scopeKind === 'legal_entity') return (await getLegalEntity(ctx, { id: row.scopeId })).displayName;
    if (row.scopeKind === 'establishment') {
      const establishment = await getEstablishment(ctx, { id: row.scopeId });
      return establishment.attributes?.name ?? establishment.registrationFormatted;
    }
    return (await getUnit(ctx, { id: row.scopeId, on: row.startsOn })).node?.name ?? null;
  }
  catch (error) {
    if (error instanceof HuvelaError && error.code === 'not_found') return null;
    throw error;
  }
}

/** Names the exceptions the viewer reaches under `huvela.time_off.view`; the others stay unnamed. */
async function exceptionsOf(ctx: OperationContext, rows: readonly BlackoutRow[]): Promise<ReadonlyMap<Id, readonly BlackoutException[]>> {
  const ids = [...new Set(rows.flatMap(row => row.exceptions))];
  const facts = new Map<Id, { personId: Id; legalEntityId: Id }>();
  for (const id of ids) {
    const employment = await people(ctx).employment(ctx, { relationshipId: id });
    if (employment) facts.set(id, { personId: employment.personId, legalEntityId: employment.legalEntityId });
  }
  const reached = new Set<Id>();
  if (ctx.can(VIEW)) {
    for (const row of rows) {
      const personIds = row.exceptions.flatMap(id => (facts.get(id) ? [facts.get(id)!.personId] : []));
      if (personIds.length === 0) continue;
      const listed = await relationshipsIn(ctx, { legalEntityIds: [row.legalEntityId], on: row.startsOn, filters: { personIds }, reader: { capability: VIEW } });
      for (const relationship of listed) reached.add(relationship.id);
    }
  }
  const names = await people(ctx).displayNames(ctx, { personIds: [...reached].flatMap(id => (facts.get(id) ? [facts.get(id)!.personId] : [])), purpose: 'everyday' });
  return new Map(rows.map(row => [row.id, row.exceptions.map((id) => {
    const personId = facts.get(id)?.personId;
    return { relationshipId: id, personName: reached.has(id) && personId ? names.get(personId) ?? null : null };
  })]));
}

async function viewsOf(ctx: OperationContext, rows: readonly BlackoutRow[]): Promise<BlackoutView[]> {
  const exceptions = await exceptionsOf(ctx, rows);
  const views: BlackoutView[] = [];
  for (const row of rows) {
    views.push({
      id: row.id,
      legalEntityId: row.legalEntityId,
      scopeKind: row.scopeKind,
      scopeId: row.scopeId,
      scopeName: await scopeNameOf(ctx, row),
      name: row.name,
      startsOn: row.startsOn,
      endsOn: row.endsOn,
      effect: row.effect,
      categories: row.categories,
      typeCodes: row.typeCodes,
      exceptions: exceptions.get(row.id) ?? [],
      active: row.active,
      version: row.version,
    });
  }
  return views;
}

/** The values a Blackout Period is saved with, checked. */
async function valuesOf(ctx: CommandContext, input: BlackoutInput) {
  const name = input.name.trim();
  if (!name) throw refuse('invalid_input', 'name_required', ['name']);
  const startsOn = LocalDate.parse(input.startsOn);
  const endsOn = LocalDate.parse(input.endsOn);
  if (LocalDate.compare(endsOn, startsOn) < 0) throw refuse('invalid_input', 'ends_before_start', ['endsOn']);
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const scopeId = input.scopeKind === 'legal_entity' ? entity.id : input.scopeId ?? null;
  if (!scopeId) throw refuse('invalid_input', 'scope_required', ['scopeId']);
  if (input.scopeKind === 'legal_entity' && input.scopeId && input.scopeId !== entity.id) throw refuse('invalid_input', 'scope_outside_entity', ['scopeId']);
  if (input.scopeKind === 'establishment') {
    const place = await getEstablishment(ctx, { id: scopeId }).catch(() => null);
    if (!place || place.legalEntityId !== entity.id) throw refuse('invalid_input', 'scope_outside_entity', ['scopeId']);
  }
  if (input.scopeKind === 'unit' && (await scopeNameOf(ctx, { scopeKind: 'unit', scopeId, startsOn })) === null) throw refuse('invalid_input', 'scope_unknown', ['scopeId']);
  const exceptions = [...new Set(input.exceptions ?? [])];
  for (const id of exceptions) {
    const employment = await people(ctx).employment(ctx, { relationshipId: id });
    if (!employment || employment.legalEntityId !== entity.id) throw refuse('invalid_input', 'exception_outside_entity', ['exceptions']);
  }
  return {
    legalEntityId: entity.id,
    scopeKind: input.scopeKind,
    scopeId,
    name,
    startsOn,
    endsOn,
    effect: input.effect,
    categories: [...new Set(input.categories ?? [])],
    typeCodes: [...new Set(input.typeCodes ?? [])],
    exceptions,
  };
}

/** Creates or changes a Blackout Period (`If-Match` on a change). */
export const saveBlackoutPeriod = defineCommand('time-off.saveBlackoutPeriod', async (ctx, input: BlackoutInput): Promise<BlackoutView> => {
  const values = await valuesOf(ctx, input);
  let row: BlackoutRow | undefined;
  if (input.id) {
    const [existing] = await ctx.tx.select().from(T).where(whereId(ctx, input.id)).for('update');
    if (!existing) throw notFound('time_off_blackout_period');
    ctx.expectVersion(existing.version);
    if (!existing.active) throw refuse('domain_rule_violated', 'blackout_ended');
    [row] = await ctx.tx.update(T).set({ ...values, version: existing.version + 1 }).where(whereId(ctx, existing.id)).returning();
  }
  else {
    [row] = await ctx.tx.insert(T).values({ ...values, organizationId: ctx.organization.id }).returning();
  }
  if (!row) throw new Error('time-off: the Blackout Period was not written');
  await recordAuditEvent(ctx, {
    action: input.id ? 'time-off.blackout.changed' : 'time-off.blackout.created',
    subject: subjectOf(row),
    changes: [{ table: T, id: row.id, fields: [T.name, T.startsOn, T.endsOn, T.effect, T.scopeKind, T.scopeId, T.categories, T.typeCodes, T.exceptions] }],
  });
  const [view] = await viewsOf(ctx, [row]);
  return view!;
});

/** Ends a Blackout Period: it no longer applies to anything (`If-Match`). */
export const endBlackoutPeriod = defineCommand('time-off.endBlackoutPeriod', async (ctx, input: { id: Id }): Promise<BlackoutView> => {
  const [existing] = await ctx.tx.select().from(T).where(whereId(ctx, input.id)).for('update');
  if (!existing) throw notFound('time_off_blackout_period');
  ctx.expectVersion(existing.version);
  if (!existing.active) throw refuse('domain_rule_violated', 'blackout_ended');
  const [row] = await ctx.tx.update(T).set({ active: false, version: existing.version + 1 }).where(whereId(ctx, existing.id)).returning();
  await recordAuditEvent(ctx, {
    action: 'time-off.blackout.ended',
    subject: subjectOf(existing),
    changes: [{ table: T, id: existing.id, fields: [{ column: T.active, from: true, to: false }] }],
  });
  const [view] = await viewsOf(ctx, [row!]);
  return view!;
});

/** The Organization's Blackout Periods in date order; ended ones only when asked. */
export const blackoutPeriods = defineQuery('time-off.blackoutPeriods', async (ctx, input: { legalEntityId?: Id | null; from?: LocalDate | null; to?: LocalDate | null; includeEnded?: boolean | null }): Promise<{ readonly items: readonly BlackoutView[] }> => {
  const rows = await ctx.tx.select().from(T)
    .where(and(
      eq(T.organizationId, ctx.organization.id),
      input.legalEntityId ? eq(T.legalEntityId, input.legalEntityId) : undefined,
      input.from ? gte(T.endsOn, LocalDate.parse(input.from)) : undefined,
      input.to ? lte(T.startsOn, LocalDate.parse(input.to)) : undefined,
      input.includeEnded ? undefined : eq(T.active, true),
    ))
    .orderBy(asc(T.startsOn), asc(T.createdAt))
    .limit(500);
  return { items: await viewsOf(ctx, rows) };
});

// ---------------------------------------------------------------------------------------------
// The check

export interface BlackoutCheckInput {
  readonly relationshipId: Id;
  readonly typeCode: string;
  readonly category: string;
  /** A protected type: a Blackout Period never denies it. */
  readonly protected: boolean;
  readonly periods: readonly DatedPeriod[];
  readonly origin: BlackoutOrigin;
}

export interface BlackoutMatch {
  readonly id: Id;
  readonly name: string;
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate;
  readonly effect: BlackoutEffect;
}

export interface BlackoutAnswer {
  /** `block` refuses a worker request; `warn` informs; `none`: nothing applies, or nothing may be touched. */
  readonly effect: 'none' | BlackoutEffect;
  /** The Blackout Periods that apply, whatever they do to this origin. */
  readonly matches: readonly BlackoutMatch[];
}

/** Whether a Blackout Period's scope covers the relationship on a date. */
async function covers(ctx: OperationContext, row: BlackoutRow, relationshipId: Id, on: LocalDate): Promise<boolean> {
  const [facts] = await people(ctx).relationshipFacts(ctx, { on, relationshipIds: [relationshipId] });
  if (!facts || facts.legalEntityId !== row.legalEntityId) return false;
  if (row.scopeKind === 'legal_entity') return true;
  if (row.scopeKind === 'establishment') return facts.establishmentId === row.scopeId;
  return facts.unitLine !== 'unknown' && facts.unitLine.includes(row.scopeId);
}

/** What the Blackout Periods say about some dates of a relationship (see the file comment). */
export const blackoutCheck = defineQuery('time-off.blackoutCheck', async (ctx, input: BlackoutCheckInput): Promise<BlackoutAnswer> => {
  if (input.periods.length === 0) return { effect: 'none', matches: [] };
  const periods = input.periods.map(period => ({ startsOn: LocalDate.parse(period.startsOn), endsOn: LocalDate.parse(period.endsOn) }));
  const from = periods.map(period => period.startsOn).reduce((a, b) => LocalDate.min(a, b));
  const to = periods.map(period => period.endsOn).reduce((a, b) => LocalDate.max(a, b));
  const employment = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (!employment) return { effect: 'none', matches: [] };
  const rows = await ctx.tx.select().from(T)
    .where(and(
      eq(T.organizationId, ctx.organization.id),
      eq(T.legalEntityId, employment.legalEntityId),
      eq(T.active, true),
      lte(T.startsOn, to),
      gte(T.endsOn, from),
    ))
    .orderBy(asc(T.startsOn));
  const matches: BlackoutMatch[] = [];
  for (const row of rows) {
    const hit = overlapOf(row, { relationshipId: input.relationshipId, category: input.category, typeCode: input.typeCode, periods });
    if (!hit || !(await covers(ctx, row, input.relationshipId, firstSharedDay(row, hit)))) continue;
    matches.push({ id: row.id, name: row.name, startsOn: row.startsOn, endsOn: row.endsOn, effect: row.effect });
  }
  return { effect: effectOf({ origin: input.origin, protected: input.protected, effects: matches.map(match => match.effect) }), matches };
});

/** Refuses dates a Blackout Period blocks, for a request's submission; returns the answer otherwise. */
export async function assertNotBlocked(ctx: OperationContext, input: BlackoutCheckInput): Promise<BlackoutAnswer> {
  const answer = await blackoutCheck(ctx, input);
  if (answer.effect === 'block') {
    const first = answer.matches.find(match => match.effect === 'block') ?? answer.matches[0];
    throw refuse('domain_rule_violated', 'blackout_blocks', ['periods'], first ? { name: first.name, startsOn: first.startsOn, endsOn: first.endsOn } : {});
  }
  return answer;
}
