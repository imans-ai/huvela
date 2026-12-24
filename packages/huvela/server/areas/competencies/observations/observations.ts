/**
 * Competency Observations, Reference Person labels and the tag mappings of the hiring hand-over
 * (ADR 0120).
 *
 * - `observe`: the write another area's command calls (learning on a completed item, career on a
 *   confirmed participation, the mentoring pair on a closed relationship), idempotent on the
 *   Person, competency, source and record. The calling area has decided access for its own
 *   subject; no route serves it. Recording the same record again writes nothing, so the caller's
 *   command records its own audit event.
 * - `declare`: the person's own Observation (`self_declared`), about their linked Person only.
 * - `adoptFromHiring`: recruiting's hand-over turns the tags the recruiter confirmed into
 *   `selection` Observations, for the tags the Organization mapped (`saveTagMapping`).
 * - `setReferencePerson` / `referencePeople`: the opt-in label on a knowledge or skill competency,
 *   alphabetical, stale a year after its last confirmation, revocable; nobody assigns it.
 * - `observations`: what a Person's Observations and labels the viewer may read (Data Class
 *   `development`, through the Person's relationships).
 *
 * An Observation has no level and never changes the standing: nothing here writes an assessment.
 */
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { authorize, linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { type Instant, LocalDate } from '../../../kernel/time';
import { personNames } from '../../people';
import { STANDING_CAPABILITY, actorLabel, competenciesToday, notFound, refuse } from '../kinds';
import { competencyVersionsById, currentVersions } from '../library';
import type { CompetencyKind, LocalizedText } from '../schema';
import { observationRecorded } from './events';
import { DIRECT_KINDS, NOTE_MAX, REFERENCE_STALE_DAYS, competencyObservationKind, competencyReferencePersonKind, competencyTagMappingKind } from './kinds';
import { readAboutPersons } from './reach';
import { type ObservationSource, competenciesObservation, competenciesReferencePerson, competenciesTagMapping } from './schema';

/** The sources another area writes; `self_declared` is written by `declare` only. */
export type ObservedSource = Exclude<ObservationSource, 'self_declared'>;

export interface ObservationRef {
  /** `<module folder>.<snake_case>`: `learning.training_record`, `recruiting.handover`. */
  readonly kind: string;
  readonly id: string;
}

export interface ObserveInput {
  readonly personId: Id;
  readonly competencyVersionId: Id;
  readonly source: ObservedSource;
  readonly ref: ObservationRef;
  readonly note?: string | null;
  readonly observedOn: LocalDate;
}

export interface ObserveResult {
  readonly observationId: Id;
  /** `false` when the same record had already been observed and nothing was written. */
  readonly written: boolean;
}

export interface ObservationView {
  readonly id: Id;
  readonly personId: Id;
  readonly competencyId: Id;
  readonly competencyVersionId: Id;
  readonly code: string;
  readonly name: LocalizedText;
  readonly kind: CompetencyKind | null;
  readonly source: ObservationSource;
  /** The record it came from; `null` for a self-declaration. */
  readonly ref: ObservationRef | null;
  readonly note: string | null;
  readonly observedOn: LocalDate;
  readonly recordedAt: Instant;
}

export interface ReferenceLabelView {
  readonly competencyId: Id;
  readonly code: string;
  readonly name: LocalizedText;
  readonly since: LocalDate;
  readonly confirmedOn: LocalDate;
  /** A year or more since the person last confirmed it. */
  readonly stale: boolean;
}

export interface PersonObservationsView {
  readonly personId: Id;
  /** Newest first. */
  readonly observations: readonly ObservationView[];
  readonly references: readonly ReferenceLabelView[];
  /** Observations exist that the viewer may not read. */
  readonly hidden: boolean;
}

export interface ReferencePersonView {
  readonly personId: Id;
  readonly name: string;
  readonly since: LocalDate;
  readonly confirmedOn: LocalDate;
  readonly stale: boolean;
}

export interface TagMappingView {
  readonly tag: string;
  readonly competencyId: Id;
  readonly code: string;
  readonly name: LocalizedText;
}

const REF_KIND = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*\.[a-z][a-z0-9_]*$/;
/** The record kind of a self-declaration; its id is the Observation's own. */
const DECLARATION_REF = 'competencies.declaration';

const isStale = (confirmedOn: LocalDate, today: LocalDate) => LocalDate.daysBetween(confirmedOn, today) >= REFERENCE_STALE_DAYS;

function cleanNote(value: string | null | undefined, field: string): string | null {
  const note = value?.trim() ?? '';
  if (note.length > NOTE_MAX) throw refuse('invalid_input', 'note_too_long', [field], { max: String(NOTE_MAX) });
  return note === '' ? null : note;
}

function notAfterToday(ctx: OperationContext, value: LocalDate | null | undefined, field: string): LocalDate {
  const today = competenciesToday(ctx);
  const date = value ? LocalDate.parse(value) : today;
  if (LocalDate.isAfter(date, today)) throw refuse('invalid_input', 'date_in_future', [field]);
  return date;
}

/** The actor's linked Person, allowed to write `classes` about themself under the library's Permission. */
export async function ownPerson(ctx: OperationContext, classes: readonly ('development' | 'directory' | 'performance')[]): Promise<Id> {
  const personId = await linkedPersonOf(ctx);
  if (!personId) {
    throw new HuvelaError('no_access', { i18nKey: 'huvela.competencies.errors.not_linked', message: 'competencies: the actor is linked to no Person', details: { rule: 'competencies.not_linked' } });
  }
  await authorize(ctx, { capability: STANDING_CAPABILITY, subject: { personId }, classes: [...classes], selfOnly: true });
  return personId;
}

/** An active competency and its current version, else `not_found` or `competency_retired`. */
async function activeCompetency(ctx: OperationContext, competencyId: Id, field: string) {
  const found = (await currentVersions(ctx, [competencyId])).get(competencyId);
  if (!found) throw notFound('competency');
  if (found.competency.state !== 'active') throw refuse('domain_rule_violated', 'competency_retired', [field]);
  return found;
}

async function insertObservation(
  ctx: CommandContext,
  values: { personId: Id; competencyId: Id; competencyVersionId: Id; source: ObservationSource; refKind: string; refId: string; note: string | null; observedOn: LocalDate; id?: Id },
): Promise<Id> {
  const id = values.id ?? newId();
  await ctx.tx.insert(competenciesObservation).values({
    id,
    organizationId: ctx.organization.id,
    personId: values.personId,
    competencyId: values.competencyId,
    competencyVersionId: values.competencyVersionId,
    source: values.source,
    refKind: values.refKind,
    refId: values.refId,
    note: values.note,
    observedOn: values.observedOn,
    recordedAt: ctx.clock.now(),
    recordedBy: actorLabel(ctx),
  });
  await recordAuditEvent(ctx, { action: 'competencies.observation.recorded', subject: { kind: competencyObservationKind, id, personId: values.personId } });
  await publish(ctx, observationRecorded, {
    subject: { kind: competencyObservationKind, id },
    data: { personId: values.personId, competencyId: values.competencyId, source: values.source, observedOn: values.observedOn },
  });
  return id;
}

/** Records an Observation from another area's record, once per Person, competency, source and record. */
async function observeOnce(ctx: CommandContext, input: ObserveInput): Promise<ObserveResult> {
  if (!(['learning_completed', 'experience', 'selection'] as readonly string[]).includes(input.source)) {
    throw refuse('invalid_input', 'observation_source_not_allowed', ['source']);
  }
  const refKind = input.ref.kind.trim();
  const refId = String(input.ref.id).trim();
  if (!REF_KIND.test(refKind)) throw refuse('invalid_input', 'observation_ref_invalid', ['ref', 'kind']);
  if (refId === '' || refId.length > 200) throw refuse('invalid_input', 'observation_ref_invalid', ['ref', 'id']);
  const version = (await competencyVersionsById(ctx, [input.competencyVersionId])).get(input.competencyVersionId);
  if (!version) throw refuse('invalid_input', 'competency_version_unknown', ['competencyVersionId']);
  if (input.source !== 'learning_completed') await activeCompetency(ctx, version.competencyId, 'competencyVersionId');
  const [existing] = await ctx.tx.select({ id: competenciesObservation.id }).from(competenciesObservation).where(and(
    eq(competenciesObservation.organizationId, ctx.organization.id),
    eq(competenciesObservation.personId, input.personId),
    eq(competenciesObservation.competencyId, version.competencyId),
    eq(competenciesObservation.source, input.source),
    eq(competenciesObservation.refKind, refKind),
    eq(competenciesObservation.refId, refId),
  ));
  if (existing) return { observationId: existing.id, written: false };
  const observationId = await insertObservation(ctx, {
    personId: input.personId,
    competencyId: version.competencyId,
    competencyVersionId: version.id,
    source: input.source,
    refKind,
    refId,
    note: cleanNote(input.note, 'note'),
    observedOn: LocalDate.parse(input.observedOn),
  });
  return { observationId, written: true };
}

/** An Observation another area's command records (server only; see the module's comment). */
export const observe = defineCommand('competencies.observe', async (ctx, input: ObserveInput): Promise<ObserveResult> => observeOnce(ctx, input));

/** The person's own Observation of a competency, with an optional note; never a level. */
export const declare = defineCommand('competencies.declare', async (ctx, input: { competencyId: Id; note?: string | null; observedOn?: LocalDate | null }): Promise<ObservationView> => {
  const personId = await ownPerson(ctx, ['development']);
  const { competency, version } = await activeCompetency(ctx, input.competencyId, 'competencyId');
  const observedOn = notAfterToday(ctx, input.observedOn, 'observedOn');
  const note = cleanNote(input.note, 'note');
  const id = newId();
  await insertObservation(ctx, { id, personId, competencyId: competency.id, competencyVersionId: version.id, source: 'self_declared', refKind: DECLARATION_REF, refId: id, note, observedOn });
  return {
    id,
    personId,
    competencyId: competency.id,
    competencyVersionId: version.id,
    code: competency.code,
    name: version.name,
    kind: version.kind,
    source: 'self_declared',
    ref: null,
    note,
    observedOn,
    recordedAt: ctx.clock.now(),
  };
});

/**
 * The hiring hand-over's tags as `selection` Observations: each tag the Organization mapped to a
 * competency, once per hand-over. Tags nobody mapped are returned and recorded nowhere.
 */
export const adoptFromHiring = defineCommand('competencies.adoptFromHiring', async (ctx, input: { personId: Id; tags: readonly string[]; ref: ObservationRef; observedOn: LocalDate }): Promise<{ observationIds: readonly Id[]; unmapped: readonly string[] }> => {
  const tags = [...new Set(input.tags.map(tag => tag.trim().toLowerCase()).filter(tag => tag !== ''))];
  const mappings = tags.length === 0
    ? []
    : await ctx.tx.select().from(competenciesTagMapping).where(and(eq(competenciesTagMapping.organizationId, ctx.organization.id), inArray(competenciesTagMapping.tag, tags)));
  const byTag = new Map(mappings.map(row => [row.tag, row.competencyId]));
  const current = await currentVersions(ctx, [...byTag.values()]);
  const observationIds: Id[] = [];
  for (const tag of tags) {
    const competencyId = byTag.get(tag);
    const found = competencyId ? current.get(competencyId) : undefined;
    if (!found || found.competency.state !== 'active') continue;
    const result = await observeOnce(ctx, { personId: input.personId, competencyVersionId: found.version.id, source: 'selection', ref: input.ref, observedOn: input.observedOn, note: null });
    observationIds.push(result.observationId);
  }
  return { observationIds, unmapped: tags.filter(tag => !byTag.has(tag)) };
});

/** Maps a recruiting tag to a competency, or removes the mapping (`competencyId: null`). */
export const saveTagMapping = defineCommand('competencies.saveTagMapping', async (ctx, input: { tag: string; competencyId: Id | null }): Promise<TagMappingView | null> => {
  const tag = input.tag.trim().toLowerCase();
  if (tag === '' || tag.length > 64) throw refuse('invalid_input', 'tag_invalid', ['tag']);
  const [existing] = await ctx.tx.select().from(competenciesTagMapping)
    .where(and(eq(competenciesTagMapping.organizationId, ctx.organization.id), eq(competenciesTagMapping.tag, tag)));
  if (input.competencyId === null) {
    if (!existing) throw refuse('domain_rule_violated', 'tag_not_mapped', ['tag']);
    await ctx.tx.delete(competenciesTagMapping).where(eq(competenciesTagMapping.id, existing.id));
    await recordAuditEvent(ctx, { action: 'competencies.tag_mapping.removed', subject: { kind: competencyTagMappingKind, id: existing.id } });
    return null;
  }
  const { competency, version } = await activeCompetency(ctx, input.competencyId, 'competencyId');
  if (existing?.competencyId === competency.id) throw refuse('domain_rule_violated', 'nothing_changed', null);
  const id = existing?.id ?? newId();
  if (existing) await ctx.tx.update(competenciesTagMapping).set({ competencyId: competency.id }).where(eq(competenciesTagMapping.id, existing.id));
  else await ctx.tx.insert(competenciesTagMapping).values({ id, organizationId: ctx.organization.id, tag, competencyId: competency.id });
  await recordAuditEvent(ctx, { action: existing ? 'competencies.tag_mapping.changed' : 'competencies.tag_mapping.created', subject: { kind: competencyTagMappingKind, id } });
  return { tag, competencyId: competency.id, code: competency.code, name: version.name };
});

/** Every tag mapping, by tag. */
export const tagMappings = defineQuery('competencies.tagMappings', async (ctx, _input: Record<string, never>): Promise<TagMappingView[]> => {
  const rows = await ctx.tx.select().from(competenciesTagMapping)
    .where(eq(competenciesTagMapping.organizationId, ctx.organization.id))
    .orderBy(asc(competenciesTagMapping.tag));
  const current = await currentVersions(ctx, rows.map(row => row.competencyId));
  return rows.flatMap((row) => {
    const found = current.get(row.competencyId);
    return found ? [{ tag: row.tag, competencyId: row.competencyId, code: found.competency.code, name: found.version.name }] : [];
  });
});

/**
 * Sets or revokes the actor's own Reference Person label on a knowledge or skill competency.
 * Setting it again confirms it (it is stale a year after the last confirmation).
 */
export const setReferencePerson = defineCommand('competencies.setReferencePerson', async (ctx, input: { competencyId: Id; reference: boolean }): Promise<ReferenceLabelView | null> => {
  const personId = await ownPerson(ctx, ['directory']);
  const { competency, version } = await activeCompetency(ctx, input.competencyId, 'competencyId');
  if (!version.kind || !DIRECT_KINDS.includes(version.kind)) throw refuse('domain_rule_violated', 'reference_kind_not_allowed', ['competencyId']);
  const today = competenciesToday(ctx);
  const [existing] = await ctx.tx.select().from(competenciesReferencePerson).where(and(
    eq(competenciesReferencePerson.organizationId, ctx.organization.id),
    eq(competenciesReferencePerson.personId, personId),
    eq(competenciesReferencePerson.competencyId, competency.id),
    isNull(competenciesReferencePerson.revokedAt),
  ));
  const subject = (id: Id) => ({ kind: competencyReferencePersonKind, id, personId });
  if (!input.reference) {
    if (!existing) throw refuse('domain_rule_violated', 'reference_not_set', ['competencyId']);
    await ctx.tx.update(competenciesReferencePerson).set({ revokedAt: ctx.clock.now() }).where(eq(competenciesReferencePerson.id, existing.id));
    await recordAuditEvent(ctx, { action: 'competencies.reference_person.revoked', subject: subject(existing.id) });
    return null;
  }
  if (existing) {
    if (existing.confirmedOn === today) throw refuse('domain_rule_violated', 'nothing_changed', null);
    await ctx.tx.update(competenciesReferencePerson).set({ confirmedOn: today }).where(eq(competenciesReferencePerson.id, existing.id));
    await recordAuditEvent(ctx, { action: 'competencies.reference_person.confirmed', subject: subject(existing.id) });
    return { competencyId: competency.id, code: competency.code, name: version.name, since: existing.since, confirmedOn: today, stale: false };
  }
  const id = newId();
  await ctx.tx.insert(competenciesReferencePerson).values({ id, organizationId: ctx.organization.id, personId, competencyId: competency.id, since: today, confirmedOn: today });
  await recordAuditEvent(ctx, { action: 'competencies.reference_person.set', subject: subject(id) });
  return { competencyId: competency.id, code: competency.code, name: version.name, since: today, confirmedOn: today, stale: false };
});

/**
 * The Reference People of a competency, alphabetical: Persons with a relationship in force today
 * who set the label. A Person whose name the viewer may not see (a Visibility Restriction) is not
 * listed.
 */
export const referencePeople = defineQuery('competencies.referencePeople', async (ctx, input: { competencyId: Id }): Promise<ReferencePersonView[]> => {
  if (!(await currentVersions(ctx, [input.competencyId])).has(input.competencyId)) throw notFound('competency');
  const today = competenciesToday(ctx);
  const rows = await ctx.tx.select().from(competenciesReferencePerson).where(and(
    eq(competenciesReferencePerson.organizationId, ctx.organization.id),
    eq(competenciesReferencePerson.competencyId, input.competencyId),
    isNull(competenciesReferencePerson.revokedAt),
  ));
  const working: typeof rows = [];
  for (const row of rows) {
    if ((await people(ctx).relationshipsOf(ctx, { personId: row.personId, on: today })).length > 0) working.push(row);
  }
  const ids = working.map(row => row.personId);
  const veiled = new Set(ids.length === 0 ? [] : (await personNames(ctx, { ids, purpose: 'everyday' })).restricted);
  const names = await people(ctx).displayNames(ctx, { personIds: ids.filter(id => !veiled.has(id)), purpose: 'everyday' });
  return working
    .flatMap((row) => {
      const name = names.get(row.personId);
      return name === undefined ? [] : [{ personId: row.personId, name, since: row.since, confirmedOn: row.confirmedOn, stale: isStale(row.confirmedOn, today) }];
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
});

interface ObservationRead {
  readonly id: Id;
  readonly personId: Id;
  readonly competencyId: Id;
  readonly competencyVersionId: Id;
  readonly source: ObservationSource;
  readonly refKind: string;
  readonly refId: string;
  readonly note: string | null;
  readonly observedOn: LocalDate;
  readonly recordedAt: Instant;
}

/** The Observations of Persons the viewer may read, newest first, and whether any was hidden. Internal to the area. */
export async function readObservations(ctx: OperationContext, personIds: readonly Id[]): Promise<{ rows: ObservationView[]; hidden: boolean }> {
  const projected = await readAboutPersons<ObservationRead>(ctx, {
    capability: STANDING_CAPABILITY,
    subjectKind: competencyObservationKind,
    personIds,
    tables: competenciesObservation,
    personColumn: competenciesObservation.personId,
    query: async ({ reached, access }) => ctx.tx.select({
      id: competenciesObservation.id,
      personId: competenciesObservation.personId,
      competencyId: competenciesObservation.competencyId,
      competencyVersionId: competenciesObservation.competencyVersionId,
      source: competenciesObservation.source,
      refKind: competenciesObservation.refKind,
      refId: competenciesObservation.refId,
      note: competenciesObservation.note,
      observedOn: competenciesObservation.observedOn,
      recordedAt: competenciesObservation.recordedAt,
      ...access,
    }).from(competenciesObservation).where(and(
      eq(competenciesObservation.organizationId, ctx.organization.id),
      inArray(competenciesObservation.personId, [...new Set(personIds)]),
      reached,
    )),
  });
  const versions = await competencyVersionsById(ctx, projected.flatMap(row => (row.competencyVersionId ? [row.competencyVersionId] : [])));
  const current = await currentVersions(ctx, projected.flatMap(row => (row.competencyId ? [row.competencyId] : [])));
  let hidden = false;
  const rows: ObservationView[] = [];
  for (const row of projected) {
    if (row.source === undefined || row.observedOn === undefined || row.refKind === undefined || row.refId === undefined || row.recordedAt === undefined || !row.personId || !row.competencyId || !row.competencyVersionId) {
      hidden = true;
      continue;
    }
    const version = versions.get(row.competencyVersionId);
    const competency = current.get(row.competencyId);
    if (!version || !competency) continue;
    rows.push({
      id: row.id,
      personId: row.personId,
      competencyId: row.competencyId,
      competencyVersionId: row.competencyVersionId,
      code: competency.competency.code,
      name: version.name,
      kind: competency.version.kind,
      source: row.source,
      ref: row.refKind === DECLARATION_REF ? null : { kind: row.refKind, id: row.refId },
      note: row.note ?? null,
      observedOn: row.observedOn,
      recordedAt: row.recordedAt,
    });
  }
  rows.sort((a, b) => (a.observedOn === b.observedOn ? b.recordedAt.localeCompare(a.recordedAt) : b.observedOn.localeCompare(a.observedOn)));
  return { rows, hidden };
}

interface ReferenceRead {
  readonly id: Id;
  readonly personId: Id;
  readonly competencyId: Id;
  readonly since: LocalDate;
  readonly confirmedOn: LocalDate;
}

/** The labels a Person holds that the viewer may read. Internal to the group. */
async function readReferenceLabels(ctx: OperationContext, personId: Id): Promise<ReferenceLabelView[]> {
  const projected = await readAboutPersons<ReferenceRead>(ctx, {
    capability: STANDING_CAPABILITY,
    subjectKind: competencyReferencePersonKind,
    personIds: [personId],
    tables: competenciesReferencePerson,
    personColumn: competenciesReferencePerson.personId,
    query: async ({ reached, access }) => ctx.tx.select({
      id: competenciesReferencePerson.id,
      personId: competenciesReferencePerson.personId,
      competencyId: competenciesReferencePerson.competencyId,
      since: competenciesReferencePerson.since,
      confirmedOn: competenciesReferencePerson.confirmedOn,
      ...access,
    }).from(competenciesReferencePerson).where(and(
      eq(competenciesReferencePerson.organizationId, ctx.organization.id),
      eq(competenciesReferencePerson.personId, personId),
      isNull(competenciesReferencePerson.revokedAt),
      reached,
    )),
  });
  const today = competenciesToday(ctx);
  const current = await currentVersions(ctx, projected.flatMap(row => (row.competencyId ? [row.competencyId] : [])));
  return projected.flatMap((row) => {
    const found = row.competencyId ? current.get(row.competencyId) : undefined;
    if (!found || row.since === undefined || row.confirmedOn === undefined) return [];
    return [{ competencyId: found.competency.id, code: found.competency.code, name: found.version.name, since: row.since, confirmedOn: row.confirmedOn, stale: isStale(row.confirmedOn, today) }];
  });
}

/** A Person's Observations and Reference Person labels, as far as the viewer may read them. */
export const observations = defineQuery('competencies.observations', async (ctx, input: { personId: Id }): Promise<PersonObservationsView> => {
  const { rows, hidden } = await readObservations(ctx, [input.personId]);
  return {
    personId: input.personId,
    observations: rows,
    references: await readReferenceLabels(ctx, input.personId),
    hidden,
  };
});

// ---------------------------------------------------------------------------------------------
// Privacy handlers

/** Every Observation and label recorded about a Person, for an access request. */
export async function exportObservations(ctx: OperationContext, personId: Id): Promise<unknown> {
  const rows = await ctx.tx.select().from(competenciesObservation)
    .where(and(eq(competenciesObservation.organizationId, ctx.organization.id), eq(competenciesObservation.personId, personId)))
    .orderBy(asc(competenciesObservation.observedOn));
  const versions = await competencyVersionsById(ctx, rows.map(row => row.competencyVersionId));
  const labels = await ctx.tx.select().from(competenciesReferencePerson)
    .where(and(eq(competenciesReferencePerson.organizationId, ctx.organization.id), eq(competenciesReferencePerson.personId, personId)));
  const current = await currentVersions(ctx, labels.map(row => row.competencyId));
  return {
    observations: rows.map(row => ({
      competency: versions.get(row.competencyVersionId)?.name ?? null,
      source: row.source,
      ref: row.refKind === DECLARATION_REF ? null : { kind: row.refKind, id: row.refId },
      note: row.note,
      observedOn: row.observedOn,
    })),
    referenceLabels: labels.map(row => ({
      competency: current.get(row.competencyId)?.version.name ?? null,
      since: row.since,
      confirmedOn: row.confirmedOn,
      revokedAt: row.revokedAt,
    })),
  };
}

/**
 * Deletes a Person's Observations and labels on the disposal path. They are Person-level and kept
 * until two years after the end of the last relationship, so nothing is deleted while the Person
 * still has a relationship in force.
 */
export async function eraseObservations(ctx: OperationContext, personId: Id, _scope: { legalEntityId: Id }): Promise<void> {
  if ((await people(ctx).relationshipsOf(ctx, { personId, on: competenciesToday(ctx) })).length > 0) return;
  await ctx.tx.delete(competenciesObservation)
    .where(and(eq(competenciesObservation.organizationId, ctx.organization.id), eq(competenciesObservation.personId, personId)));
  await ctx.tx.delete(competenciesReferencePerson)
    .where(and(eq(competenciesReferencePerson.organizationId, ctx.organization.id), eq(competenciesReferencePerson.personId, personId)));
}
