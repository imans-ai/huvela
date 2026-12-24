/**
 * Competency Assessments and Standing (ADR 0103).
 *
 * - `recordAssessments`: the write the `performance` area calls when a review result is released,
 *   with the Reviewing Manager's ratings on a proficiency scale. Idempotent per source version; a
 *   newer version of the same source (an Amendment) supersedes the older one competency by
 *   competency inside this module. `withdrawAssessments` withdraws what a source recorded.
 *   Both are server operations for another area's command, which has decided access for its own
 *   subject (the review) already; no route serves them.
 * - `standing`: per competency, the expected level of the resolved profile against the latest
 *   assessed level in force, with the gap when the scales are comparable. Assessed levels are read
 *   through the access module (Data Class `performance`, relationship-level): a viewer who may not
 *   read them gets the expected levels only, and `assessedHidden` says so.
 * - `standingHistory`: the assessed levels of one competency over time, each marked comparable or
 *   not with the latest one, so a trend is drawn only where the scales allow it.
 */
import { and, asc, eq, inArray, isNull, type SQL } from 'drizzle-orm';
import { readWithAccess } from '../../kernel/access';
import { recordAuditEvent } from '../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../kernel/http';
import { type Id, newId } from '../../kernel/ids';
import { publish } from '../../kernel/outbox';
import { people } from '../../kernel/people-port';
import { type Instant, LocalDate } from '../../kernel/time';
import { employmentOf } from '../people';
import { type ActiveAssessment, standingOf, supersessionPlan } from './domain/standing';
import { assessmentRecorded, assessmentWithdrawn } from './events';
import { STANDING_CAPABILITY, actorLabel, competenciesToday, competencyAssessmentKind, notFound, refuse } from './kinds';
import { competencyVersionsById, currentVersions } from './library';
import { type ResolvedEntry, resolveProfile } from './profiles';
import { scaleComparator, scaleVersionsById } from './scales';
import { type DirectAssessmentInput, recordDirect } from './observations/direct';
import { type AssessmentSourceKind, type LocalizedText, competenciesAssessment } from './schema';

export { STANDING_CAPABILITY } from './kinds';

export interface AssessmentSource {
  readonly kind: AssessmentSourceKind;
  readonly id: Id;
  /** The source's version (a review's result version number); a newer one supersedes. */
  readonly version: number;
}

/** A released review result's levels, from `performance`. */
export interface ReleasedAssessmentsInput {
  readonly source: AssessmentSource & { readonly kind: 'review_result' };
  readonly relationshipId: Id;
  readonly assessedOn: LocalDate;
  readonly levels: readonly { readonly competencyVersionId: Id; readonly scaleVersionId: Id; readonly level: number }[];
}

/**
 * Either source: a released review result, or a direct assessment (ADR 0120; the `observations`
 * group decides who may record one and on which competencies).
 */
export type RecordAssessmentsInput
  = | ReleasedAssessmentsInput
    | DirectAssessmentInput;

export interface RecordedAssessments {
  readonly source: AssessmentSource;
  readonly relationshipId: Id;
  readonly assessmentIds: readonly Id[];
  /** `false` when the same source version had already been recorded and nothing was written. */
  readonly written: boolean;
}

export interface AssessedLevel {
  readonly id: Id;
  readonly level: number;
  readonly levelName: LocalizedText | null;
  readonly assessedOn: LocalDate;
  readonly scaleVersionId: Id;
  readonly competencyVersionId: Id;
  readonly source: { readonly kind: string; readonly id: Id; readonly version: number };
  /** A direct assessment's note, its author's name, and the person's response; `null` for a review result. */
  readonly note: string | null;
  readonly author: string | null;
  readonly response: string | null;
  readonly respondedAt: Instant | null;
}

export interface StandingEntryView {
  readonly competencyId: Id;
  readonly code: string;
  readonly name: LocalizedText;
  readonly levelCount: number;
  readonly expected: { readonly level: number; readonly levelName: LocalizedText | null; readonly source: ResolvedEntry['source'] } | null;
  readonly assessed: AssessedLevel | null;
  readonly gap: number | null;
  readonly incomparable: boolean;
}

export interface StandingView {
  readonly relationshipId: Id;
  readonly on: LocalDate;
  readonly entries: readonly StandingEntryView[];
  /** Assessed levels exist that the viewer may not read; only expected levels are shown. */
  readonly assessedHidden: boolean;
}

export interface StandingHistoryEntry extends AssessedLevel {
  /** Whether this level's scale is comparable with the latest entry's, so a trend may join them. */
  readonly comparableWithLatest: boolean;
}

export interface PersonStandingView {
  readonly personId: Id;
  readonly on: LocalDate;
  readonly relationships: readonly { readonly relationshipId: Id; readonly legalEntityName: string; readonly standing: StandingView }[];
}

type AssessmentRow = typeof competenciesAssessment.$inferSelect;

// ---------------------------------------------------------------------------------------------
// Commands

/** The Person and Legal Entity of a relationship, through the people port. */
async function relationshipOwner(ctx: OperationContext, relationshipId: Id): Promise<{ personId: Id; legalEntityId: Id }> {
  const employment = await people(ctx).employment(ctx, { relationshipId });
  if (!employment) throw notFound('employment_relationship');
  return { personId: employment.personId, legalEntityId: employment.legalEntityId };
}

async function rowsOfSource(ctx: OperationContext, kind: AssessmentSourceKind, id: Id): Promise<AssessmentRow[]> {
  return ctx.tx.select().from(competenciesAssessment)
    .where(and(
      eq(competenciesAssessment.organizationId, ctx.organization.id),
      eq(competenciesAssessment.sourceKind, kind),
      eq(competenciesAssessment.sourceId, id),
    ))
    .for('update');
}

/**
 * Records the assessed levels a source decided for one relationship. Called by `performance` at
 * release with the Reviewing Manager's ratings in `proficiency` mode (rounded to a level when
 * Behaviours were rated). Recording the same source version again writes nothing; an older version
 * than one already recorded is refused.
 */
export const recordAssessments = defineCommand('competencies.recordAssessments', async (ctx, input: RecordAssessmentsInput): Promise<RecordedAssessments> => {
  if (input.source.kind === 'direct') return recordDirect(ctx, input as DirectAssessmentInput);
  return recordReleased(ctx, input as ReleasedAssessmentsInput);
});

async function recordReleased(ctx: CommandContext, input: ReleasedAssessmentsInput): Promise<RecordedAssessments> {
  const assessedOn = LocalDate.parse(input.assessedOn);
  const source = input.source;
  if (!Number.isInteger(source.version) || source.version < 1) throw refuse('invalid_input', 'source_version_invalid', ['source', 'version']);
  const existing = await rowsOfSource(ctx, source.kind, source.id);
  const live = existing.filter(row => row.withdrawnAt === null);
  if (live.some(row => row.relationshipId !== input.relationshipId)) throw refuse('domain_rule_violated', 'source_of_another_relationship', ['relationshipId']);
  const latest = Math.max(0, ...live.map(row => row.sourceVersion));
  if (source.version < latest) throw refuse('domain_rule_violated', 'source_version_outdated', ['source', 'version']);
  if (source.version === latest) {
    const same = live.filter(row => row.sourceVersion === latest);
    return { source, relationshipId: input.relationshipId, assessmentIds: same.map(row => row.id), written: false };
  }

  const { personId, legalEntityId } = await relationshipOwner(ctx, input.relationshipId);
  const versions = await competencyVersionsById(ctx, input.levels.map(level => level.competencyVersionId));
  const scales = await scaleVersionsById(ctx, input.levels.map(level => level.scaleVersionId));
  const seen = new Set<Id>();
  const now = ctx.clock.now();
  const inserted: { id: Id; competencyId: Id }[] = [];
  const values = input.levels.map((entry, index) => {
    const version = versions.get(entry.competencyVersionId);
    if (!version) throw refuse('invalid_input', 'competency_version_unknown', ['levels', index, 'competencyVersionId']);
    const scale = scales.get(entry.scaleVersionId);
    if (!scale) throw refuse('invalid_input', 'scale_unknown', ['levels', index, 'scaleVersionId']);
    if (!Number.isInteger(entry.level) || entry.level < 1 || entry.level > scale.levels.length) {
      throw refuse('invalid_input', 'level_beyond_scale', ['levels', index, 'level'], { max: String(scale.levels.length) });
    }
    if (seen.has(version.competencyId)) throw refuse('invalid_input', 'duplicate_competency', ['levels', index, 'competencyVersionId']);
    seen.add(version.competencyId);
    const id = newId();
    inserted.push({ id, competencyId: version.competencyId });
    return {
      id,
      organizationId: ctx.organization.id,
      personId,
      relationshipId: input.relationshipId,
      legalEntityId,
      competencyId: version.competencyId,
      competencyVersionId: version.id,
      scaleVersionId: scale.id,
      level: entry.level,
      assessedOn,
      sourceKind: source.kind,
      sourceId: source.id,
      sourceVersion: source.version,
      recordedAt: now,
      recordedBy: actorLabel(ctx),
    };
  });
  if (values.length > 0) await ctx.tx.insert(competenciesAssessment).values(values);

  const plan = supersessionPlan(live.filter(row => row.supersededAt === null), source.version, seen);
  const replacement = new Map(inserted.map(row => [row.competencyId, row.id]));
  for (const [oldId, competencyId] of plan.replaced) {
    await ctx.tx.update(competenciesAssessment)
      .set({ supersededAt: now, supersededBy: replacement.get(competencyId) ?? null })
      .where(eq(competenciesAssessment.id, oldId));
  }
  if (plan.dropped.length > 0) {
    await ctx.tx.update(competenciesAssessment).set({ supersededAt: now }).where(inArray(competenciesAssessment.id, [...plan.dropped]));
  }

  const subject = { kind: competencyAssessmentKind, id: inserted[0]?.id ?? source.id, legalEntityId, personId, employmentRelationshipId: input.relationshipId };
  await recordAuditEvent(ctx, { action: 'competencies.assessment.recorded', subject });
  await publish(ctx, assessmentRecorded, {
    subject: { kind: competencyAssessmentKind, id: subject.id },
    legalEntityId,
    data: { relationshipId: input.relationshipId, personId, legalEntityId, sourceKind: source.kind, sourceId: source.id, sourceVersion: source.version, assessedOn },
  });
  return { source, relationshipId: input.relationshipId, assessmentIds: inserted.map(row => row.id), written: true };
}

/**
 * Withdraws every assessed level a source recorded (a review cancelled after release by a
 * reassessment, say), superseded ones included; returns how many were in force. Withdrawing a
 * source with nothing in force writes nothing.
 */
export const withdrawAssessments = defineCommand('competencies.withdrawAssessments', async (ctx, input: { source: { kind: AssessmentSourceKind; id: Id }; reason?: string | null }): Promise<{ withdrawn: number }> => {
  const live = (await rowsOfSource(ctx, input.source.kind, input.source.id)).filter(row => row.withdrawnAt === null);
  const inForce = live.filter(row => row.supersededAt === null);
  const first = inForce[0];
  if (!first) return { withdrawn: 0 };
  await ctx.tx.update(competenciesAssessment)
    .set({ withdrawnAt: ctx.clock.now() })
    .where(inArray(competenciesAssessment.id, live.map(row => row.id)));
  const reason = input.reason?.trim();
  const subject = { kind: competencyAssessmentKind, id: first.id, legalEntityId: first.legalEntityId, personId: first.personId, employmentRelationshipId: first.relationshipId };
  await recordAuditEvent(ctx, { action: 'competencies.assessment.withdrawn', subject, ...(reason ? { reason } : {}) });
  await publish(ctx, assessmentWithdrawn, {
    subject: { kind: competencyAssessmentKind, id: first.id },
    legalEntityId: first.legalEntityId,
    data: { relationshipId: first.relationshipId, personId: first.personId, legalEntityId: first.legalEntityId, sourceKind: input.source.kind, sourceId: input.source.id },
  });
  return { withdrawn: inForce.length };
});

// ---------------------------------------------------------------------------------------------
// Reads through the access module

interface ReadableAssessment {
  readonly id: Id;
  readonly competencyId: Id;
  readonly competencyVersionId: Id;
  readonly scaleVersionId: Id;
  readonly level?: number;
  readonly assessedOn?: LocalDate;
  readonly sourceKind?: AssessmentSourceKind;
  readonly sourceId?: Id;
  readonly sourceVersion?: number;
  readonly note?: string | null;
  readonly authorPersonId?: Id | null;
  readonly response?: string | null;
  readonly respondedAt?: Instant | null;
  readonly recordedAt: Instant;
}

/** What a direct assessment carries beside its level, by assessment id. */
interface DirectFacts {
  readonly note: string | null;
  readonly authorPersonId: Id | null;
  readonly response: string | null;
  readonly respondedAt: Instant | null;
}

/** The in-force assessments of one relationship the viewer may read, and whether any level was hidden. */
async function readableAssessments(ctx: OperationContext, relationshipId: Id, extra: SQL | undefined = undefined): Promise<{ rows: ActiveAssessment[]; hidden: boolean; direct: Map<Id, DirectFacts> }> {
  const projected = await readWithAccess(ctx, {
    capability: STANDING_CAPABILITY,
    subjectKind: competencyAssessmentKind,
    subject: { person: competenciesAssessment.personId, relationship: competenciesAssessment.relationshipId, legalEntity: competenciesAssessment.legalEntityId },
    tables: competenciesAssessment,
    query: async ({ where, select }) => ctx.tx.select({
      id: competenciesAssessment.id,
      competencyId: competenciesAssessment.competencyId,
      competencyVersionId: competenciesAssessment.competencyVersionId,
      scaleVersionId: competenciesAssessment.scaleVersionId,
      level: competenciesAssessment.level,
      assessedOn: competenciesAssessment.assessedOn,
      sourceKind: competenciesAssessment.sourceKind,
      sourceId: competenciesAssessment.sourceId,
      sourceVersion: competenciesAssessment.sourceVersion,
      note: competenciesAssessment.note,
      authorPersonId: competenciesAssessment.authorPersonId,
      response: competenciesAssessment.response,
      respondedAt: competenciesAssessment.respondedAt,
      recordedAt: competenciesAssessment.recordedAt,
      ...select,
    }).from(competenciesAssessment).where(and(
      eq(competenciesAssessment.organizationId, ctx.organization.id),
      eq(competenciesAssessment.relationshipId, relationshipId),
      isNull(competenciesAssessment.withdrawnAt),
      isNull(competenciesAssessment.supersededAt),
      extra,
      where,
    )).orderBy(asc(competenciesAssessment.assessedOn), asc(competenciesAssessment.recordedAt)),
  });
  let hidden = false;
  const rows: ActiveAssessment[] = [];
  const direct = new Map<Id, DirectFacts>();
  for (const row of projected as unknown as (Partial<ReadableAssessment> & { id: Id; accessHidden: readonly string[] })[]) {
    if (row.level === undefined || row.assessedOn === undefined || row.sourceId === undefined || row.sourceVersion === undefined || row.sourceKind === undefined) {
      hidden = true;
      continue;
    }
    rows.push({
      id: row.id,
      competencyId: row.competencyId!,
      competencyVersionId: row.competencyVersionId!,
      scaleVersionId: row.scaleVersionId!,
      level: row.level,
      assessedOn: row.assessedOn,
      sourceKind: row.sourceKind,
      sourceId: row.sourceId,
      sourceVersion: row.sourceVersion,
      recordedAt: String(row.recordedAt ?? ''),
    });
    if (row.sourceKind === 'direct') {
      direct.set(row.id, { note: row.note ?? null, authorPersonId: row.authorPersonId ?? null, response: row.response ?? null, respondedAt: row.respondedAt ?? null });
    }
  }
  return { rows, hidden, direct };
}

/** The names of the authors of direct assessments, for the views. */
async function authorNames(ctx: OperationContext, direct: ReadonlyMap<Id, DirectFacts>): Promise<ReadonlyMap<Id, string>> {
  const ids = [...new Set([...direct.values()].flatMap(facts => (facts.authorPersonId ? [facts.authorPersonId] : [])))];
  return ids.length === 0 ? new Map() : people(ctx).displayNames(ctx, { personIds: ids, purpose: 'everyday' });
}

/** Everything `assessedView` needs besides the row. */
interface ViewContext {
  readonly names: ReadonlyMap<Id, readonly { level: number; name: LocalizedText }[]>;
  readonly direct: ReadonlyMap<Id, DirectFacts>;
  readonly authors: ReadonlyMap<Id, string>;
}

async function viewContext(ctx: OperationContext, rows: readonly ActiveAssessment[], direct: ReadonlyMap<Id, DirectFacts>): Promise<ViewContext> {
  return { names: await levelNames(ctx, rows), direct, authors: await authorNames(ctx, direct) };
}

async function levelNames(ctx: OperationContext, rows: readonly ActiveAssessment[]): Promise<Map<Id, readonly { level: number; name: LocalizedText }[]>> {
  const scales = await scaleVersionsById(ctx, rows.map(row => row.scaleVersionId));
  return new Map([...scales].map(([id, scale]) => [id, scale.levels.map(level => ({ level: level.level, name: level.name }))]));
}

function assessedView(row: ActiveAssessment, view: ViewContext): AssessedLevel {
  const direct = view.direct.get(row.id);
  return {
    id: row.id,
    level: row.level,
    levelName: view.names.get(row.scaleVersionId)?.find(level => level.level === row.level)?.name ?? null,
    assessedOn: row.assessedOn,
    scaleVersionId: row.scaleVersionId,
    competencyVersionId: row.competencyVersionId,
    source: { kind: row.sourceKind, id: row.sourceId, version: row.sourceVersion },
    note: direct?.note ?? null,
    author: direct?.authorPersonId ? view.authors.get(direct.authorPersonId) ?? null : null,
    response: direct?.response ?? null,
    respondedAt: direct?.respondedAt ?? null,
  };
}

/**
 * The Competency Standing of a relationship on a date: expected against assessed, per competency.
 * Expected levels come from the resolved profile; assessed levels only as far as the viewer may read
 * them.
 */
export const standing = defineQuery('competencies.standing', async (ctx, input: { relationshipId: Id; date?: LocalDate | null }): Promise<StandingView> => {
  const on = input.date ? LocalDate.parse(input.date) : competenciesToday(ctx);
  const profile = await resolveProfile(ctx, { relationshipId: input.relationshipId, date: on });
  const { rows, hidden, direct } = await readableAssessments(ctx, input.relationshipId);
  const comparable = await scaleComparator(ctx);
  const entries = standingOf(
    profile.entries.map(entry => ({ competencyId: entry.competencyId, expectedLevel: entry.expectedLevel, scaleVersionId: entry.scaleVersionId })),
    rows,
    on,
    comparable,
  );
  const byCompetency = new Map(profile.entries.map(entry => [entry.competencyId, entry]));
  const others = await currentVersions(ctx, entries.filter(entry => !byCompetency.has(entry.competencyId)).map(entry => entry.competencyId));
  const view = await viewContext(ctx, rows, direct);
  const views: StandingEntryView[] = [];
  for (const entry of entries) {
    const expected = byCompetency.get(entry.competencyId);
    const other = others.get(entry.competencyId);
    const code = expected?.code ?? other?.competency.code;
    const name = expected?.name ?? other?.version.name;
    if (code === undefined || name === undefined) continue;
    views.push({
      competencyId: entry.competencyId,
      code,
      name,
      levelCount: expected?.levelCount ?? other?.version.levels.length ?? 0,
      expected: expected ? { level: expected.expectedLevel, levelName: expected.levelName, source: expected.source } : null,
      assessed: entry.assessed ? assessedView(entry.assessed, view) : null,
      gap: entry.gap,
      incomparable: entry.incomparable,
    });
  }
  return { relationshipId: input.relationshipId, on, entries: views, assessedHidden: hidden };
});

/** The assessed levels of one competency of a relationship over time, oldest first. */
export const standingHistory = defineQuery('competencies.standingHistory', async (ctx, input: { relationshipId: Id; competencyId: Id }): Promise<StandingHistoryEntry[]> => {
  const { rows, direct } = await readableAssessments(ctx, input.relationshipId, eq(competenciesAssessment.competencyId, input.competencyId));
  const comparable = await scaleComparator(ctx);
  const view = await viewContext(ctx, rows, direct);
  const latest = rows.at(-1);
  return rows.map(row => ({
    ...assessedView(row, view),
    comparableWithLatest: latest ? comparable(row.scaleVersionId, latest.scaleVersionId) : false,
  }));
});

/**
 * The standing of each relationship of a Person the viewer may see (the people area's access
 * decision), for the Person Record's Competencies tab.
 */
export const standingOfPerson = defineQuery('competencies.standingOfPerson', async (ctx, input: { personId: Id; on?: LocalDate | null }): Promise<PersonStandingView> => {
  const on = input.on ? LocalDate.parse(input.on) : competenciesToday(ctx);
  const employment = await employmentOf(ctx, { personId: input.personId, on });
  const relationships: PersonStandingView['relationships'][number][] = [];
  for (const relationship of employment.relationships) {
    if (!relationship.employment) continue;
    relationships.push({
      relationshipId: relationship.id,
      legalEntityName: relationship.legalEntity.name,
      standing: await standing(ctx, { relationshipId: relationship.id, date: on }),
    });
  }
  return { personId: input.personId, on, relationships };
});

// ---------------------------------------------------------------------------------------------
// Privacy handlers

/** Every assessed level recorded about a Person, withdrawn and superseded ones included, for an access request. */
export async function exportAssessments(ctx: OperationContext, personId: Id): Promise<unknown> {
  const rows = await ctx.tx.select().from(competenciesAssessment)
    .where(and(eq(competenciesAssessment.organizationId, ctx.organization.id), eq(competenciesAssessment.personId, personId)))
    .orderBy(asc(competenciesAssessment.assessedOn));
  const versions = await competencyVersionsById(ctx, rows.map(row => row.competencyVersionId));
  return rows.map(row => ({
    relationshipId: row.relationshipId,
    competency: versions.get(row.competencyVersionId)?.name ?? null,
    competencyVersion: versions.get(row.competencyVersionId)?.number ?? null,
    level: row.level,
    levelName: versions.get(row.competencyVersionId)?.levels.find(level => level.level === row.level)?.name ?? null,
    assessedOn: row.assessedOn,
    source: { kind: row.sourceKind, id: row.sourceId, version: row.sourceVersion },
    note: row.note,
    response: row.response,
    respondedAt: row.respondedAt,
    supersededAt: row.supersededAt,
    withdrawnAt: row.withdrawnAt,
  }));
}

/** Deletes the assessed levels of a Person under one Legal Entity, on the disposal path. */
export async function eraseAssessments(ctx: OperationContext, personId: Id, scope: { legalEntityId: Id }): Promise<void> {
  await ctx.tx.delete(competenciesAssessment).where(and(
    eq(competenciesAssessment.organizationId, ctx.organization.id),
    eq(competenciesAssessment.personId, personId),
    eq(competenciesAssessment.legalEntityId, scope.legalEntityId),
  ));
}
