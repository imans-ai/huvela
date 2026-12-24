/**
 * Job architecture (ADR 0060): Job Families with an optional family group, Job Levels on a closed
 * Career Track, the architecture of a Job on a date with its typical next Jobs, the occupation
 * group a pack reads for a Job, and the ladder generator that drafts one Job per level of a family.
 *
 * Families and levels are plain records with active dates: the Job version already dates which
 * family and level a Job had. Names and descriptions may be edited at any time; a level's track and
 * rank cannot change once a Job version references it (retire it and create another), and a family
 * or level cannot be retired while a Job version in force on or after that day references it. The
 * comparable rank only puts tracks side by side; it never says two levels are equal work.
 *
 * Nothing here knows about grades, ranges or pay: those are compensation's (ADR 0060 item 3).
 */
import { and, asc, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import { type AuditField, recordAuditEvent } from '../../../kernel/audit';
import { capability, portFor } from '../../../kernel/country';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, defineSubjectKind, newId } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { type CatalogueJob, type NextJob, familyParentProblem, ladderDrafts, rankHolder, typicalNextJobs } from './domain/architecture';
import { findJob, jobTimeline, saveJob } from './jobs';
import { checkedEntity } from './legal-entities';
import { notFound, optionalText, recordCode, refuse, requiredText, structureToday } from './kinds';
import { orgAttributesPort } from './ports';
import { type CareerTrack, CAREER_TRACKS, type PackAttributes, orgJob, orgJobFamily, orgJobLevel, orgJobVersion } from './schema';

export const orgJobFamilyKind = defineSubjectKind('org_job_family');
export const orgJobLevelKind = defineSubjectKind('org_job_level');

type FamilyRow = typeof orgJobFamily.$inferSelect;
type LevelRow = typeof orgJobLevel.$inferSelect;

const activeOn = (row: { activeFrom: LocalDate; activeUntil: LocalDate | null }, on: LocalDate): boolean =>
  row.activeFrom <= on && (row.activeUntil === null || on < row.activeUntil);

function missing(subject: 'org_job_family' | 'org_job_level'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `org: no ${subject}` });
}

// ---------------------------------------------------------------------------------------------
// Reads shared by the commands

async function families(ctx: OperationContext): Promise<FamilyRow[]> {
  return ctx.tx.select().from(orgJobFamily).where(eq(orgJobFamily.organizationId, ctx.organization.id)).orderBy(asc(orgJobFamily.name));
}

/** The levels by Career Track, in the order of `CAREER_TRACKS`, then by rank. */
async function levels(ctx: OperationContext): Promise<LevelRow[]> {
  const rows = await ctx.tx.select().from(orgJobLevel).where(eq(orgJobLevel.organizationId, ctx.organization.id)).orderBy(asc(orgJobLevel.rankInTrack));
  return rows.sort((a, b) => CAREER_TRACKS.indexOf(a.track) - CAREER_TRACKS.indexOf(b.track) || a.rankInTrack - b.rankInTrack);
}

async function findFamily(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<FamilyRow> {
  const query = ctx.tx.select().from(orgJobFamily).where(and(eq(orgJobFamily.organizationId, ctx.organization.id), eq(orgJobFamily.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw missing('org_job_family');
  return row;
}

async function findLevel(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<LevelRow> {
  const query = ctx.tx.select().from(orgJobLevel).where(and(eq(orgJobLevel.organizationId, ctx.organization.id), eq(orgJobLevel.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw missing('org_job_level');
  return row;
}

/**
 * How many Jobs have a believed version that references the record. With `from`, only versions in
 * force on or after that day, of Jobs still offered then; with `null`, any version ever recorded.
 */
async function jobsReferencing(ctx: OperationContext, column: 'familyId' | 'levelId', id: Id, from: LocalDate | null): Promise<number> {
  const target = column === 'familyId' ? orgJobVersion.familyId : orgJobVersion.levelId;
  const rows = await ctx.tx.select({ jobId: orgJobVersion.subjectId }).from(orgJobVersion)
    .innerJoin(orgJob, and(eq(orgJob.organizationId, orgJobVersion.organizationId), eq(orgJob.id, orgJobVersion.subjectId)))
    .where(and(
      eq(orgJobVersion.organizationId, ctx.organization.id),
      isNull(orgJobVersion.supersededAt),
      eq(target, id),
      from === null ? undefined : or(isNull(orgJobVersion.validTo), gt(orgJobVersion.validTo, from)),
      from === null ? undefined : or(isNull(orgJob.deactivatedOn), gt(orgJob.deactivatedOn, from)),
    ));
  return new Set(rows.map(row => row.jobId)).size;
}

/** Jobs whose version in force on `on` references each family or level. */
async function jobCounts(ctx: OperationContext, column: 'familyId' | 'levelId', on: LocalDate): Promise<Map<Id, number>> {
  const target = column === 'familyId' ? orgJobVersion.familyId : orgJobVersion.levelId;
  const rows = await ctx.tx.select({ id: target, count: sql<number>`count(distinct ${orgJobVersion.subjectId})::int` }).from(orgJobVersion)
    .where(and(
      eq(orgJobVersion.organizationId, ctx.organization.id),
      isNull(orgJobVersion.supersededAt),
      sql`${orgJobVersion.validFrom} <= ${on}`,
      or(isNull(orgJobVersion.validTo), gt(orgJobVersion.validTo, on)),
      sql`${target} is not null`,
    ))
    .groupBy(target);
  return new Map(rows.flatMap(row => (row.id ? [[row.id, row.count] as const] : [])));
}

// ---------------------------------------------------------------------------------------------
// Job Families

export interface JobFamilyInput {
  readonly code: string;
  readonly name: string;
  readonly description?: string | null;
  /** The family group; a family that has children cannot have one (two tiers at most). */
  readonly parentId?: Id | null;
  /** Today by default. */
  readonly activeFrom?: LocalDate | null;
  /** First day the family is no longer offered; `null` keeps it active. Retiring it. */
  readonly activeUntil?: LocalDate | null;
}

export interface JobFamilyView {
  readonly id: Id;
  readonly code: string;
  readonly name: string;
  readonly description: string | null;
  readonly parentId: Id | null;
  readonly parentName: string | null;
  /** A family group: other families name it as parent. */
  readonly isGroup: boolean;
  readonly activeFrom: LocalDate;
  readonly activeUntil: LocalDate | null;
  readonly active: boolean;
  /** Jobs whose version in force on the date read references the family. */
  readonly jobCount: number;
  readonly version: number;
}

function familyViews(rows: readonly FamilyRow[], counts: Map<Id, number>, on: LocalDate): JobFamilyView[] {
  const names = new Map(rows.map(row => [row.id, row.name]));
  const parents = new Set(rows.flatMap(row => (row.parentId ? [row.parentId] : [])));
  return rows.map(row => ({
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description,
    parentId: row.parentId,
    parentName: row.parentId ? names.get(row.parentId) ?? null : null,
    isGroup: parents.has(row.id),
    activeFrom: row.activeFrom,
    activeUntil: row.activeUntil,
    active: activeOn(row, on),
    jobCount: counts.get(row.id) ?? 0,
    version: row.version,
  }));
}

/** The Job Families on a date (today by default), by name; active only unless `includeInactive`. */
export const listJobFamilies = defineQuery('org.jobFamilies', async (ctx, input: { on?: LocalDate | null; includeInactive?: boolean }): Promise<JobFamilyView[]> => {
  const on = input.on ?? structureToday(ctx);
  const views = familyViews(await families(ctx), await jobCounts(ctx, 'familyId', on), on);
  return views.filter(view => input.includeInactive || view.active);
});

/**
 * Creates a Job Family (no `id`; `newId` chooses its id, for the demo and import) or changes one
 * (`id` and the version last read). Setting `activeUntil` retires it, refused while a Job version
 * in force on or after that day references it or while an active family names it as group.
 */
export const saveJobFamily = defineCommand('org.saveJobFamily', async (ctx, input: JobFamilyInput & { id?: Id; newId?: Id }): Promise<JobFamilyView> => {
  const current = input.id ? await findFamily(ctx, input.id, { lock: true }) : null;
  if (current) ctx.expectVersion(current.version);
  const id = current?.id ?? input.newId ?? newId();
  const code = recordCode(input.code);
  const name = requiredText(input.name, 'name');
  const description = optionalText(input.description);
  const parentId = (input.parentId === undefined ? current?.parentId : input.parentId) ?? null;
  const activeFrom = input.activeFrom ?? current?.activeFrom ?? structureToday(ctx);
  const activeUntil = input.activeUntil === undefined ? current?.activeUntil ?? null : input.activeUntil;
  if (activeUntil !== null && activeUntil <= activeFrom) throw refuse('invalid_input', 'active_dates', ['activeUntil']);
  const all = await families(ctx);
  const taken = all.find(row => row.code === code);
  if (taken && taken.id !== id) throw refuse('domain_rule_violated', 'duplicate_job_family_code', ['code'], { code });
  const problem = familyParentProblem(all, { id, parentId });
  if (problem) throw refuse(problem === 'job_family_unknown' ? 'invalid_input' : 'domain_rule_violated', problem, ['parentId']);
  if (activeUntil !== null && activeUntil !== current?.activeUntil) {
    const count = await jobsReferencing(ctx, 'familyId', id, activeUntil);
    if (count > 0) throw refuse('domain_rule_violated', 'job_family_in_use', ['activeUntil'], { count: String(count) });
    const children = all.filter(row => row.parentId === id && (row.activeUntil === null || row.activeUntil > activeUntil));
    if (children.length > 0) throw refuse('domain_rule_violated', 'job_family_group_in_use', ['activeUntil'], { count: String(children.length) });
  }
  const values = { code, name, description, parentId, activeFrom, activeUntil };
  if (!current) {
    await ctx.tx.insert(orgJobFamily).values({ id, organizationId: ctx.organization.id, ...values });
    await recordAuditEvent(ctx, { action: 'org.job_family.created', subject: { kind: orgJobFamilyKind, id } });
  }
  else {
    const fields: AuditField[] = [];
    if (current.code !== code) fields.push({ column: orgJobFamily.code, from: current.code, to: code });
    if (current.name !== name) fields.push({ column: orgJobFamily.name, from: current.name, to: name });
    if (current.description !== description) fields.push(orgJobFamily.description);
    if (current.parentId !== parentId) fields.push({ column: orgJobFamily.parentId, from: current.parentId, to: parentId });
    if (current.activeFrom !== activeFrom) fields.push({ column: orgJobFamily.activeFrom, from: current.activeFrom, to: activeFrom });
    if (current.activeUntil !== activeUntil) fields.push({ column: orgJobFamily.activeUntil, from: current.activeUntil, to: activeUntil });
    await ctx.tx.update(orgJobFamily).set({ ...values, version: sql`${orgJobFamily.version} + 1` }).where(eq(orgJobFamily.id, id));
    await recordAuditEvent(ctx, {
      action: activeUntil !== null && current.activeUntil === null ? 'org.job_family.retired' : 'org.job_family.changed',
      subject: { kind: orgJobFamilyKind, id },
      changes: [{ table: orgJobFamily, id, fields }],
    });
  }
  const on = structureToday(ctx);
  const view = familyViews(await families(ctx), await jobCounts(ctx, 'familyId', on), on).find(item => item.id === id);
  if (!view) throw missing('org_job_family');
  return view;
});

/**
 * Removes a family nothing has used: the undo of an import (send the version the import left).
 * Refused while a Job version, at any date, or another family references it.
 */
export const discardJobFamily = defineCommand('org.discardJobFamily', async (ctx, input: { id: Id }): Promise<void> => {
  const row = await findFamily(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  if (await jobsReferencing(ctx, 'familyId', row.id, null) > 0) throw refuse('domain_rule_violated', 'job_family_in_use', null, { count: '1' });
  if ((await families(ctx)).some(other => other.parentId === row.id)) throw refuse('domain_rule_violated', 'job_family_group_in_use', null, { count: '1' });
  await ctx.tx.delete(orgJobFamily).where(and(eq(orgJobFamily.organizationId, ctx.organization.id), eq(orgJobFamily.id, row.id)));
  await recordAuditEvent(ctx, { action: 'org.job_family.discarded', subject: { kind: orgJobFamilyKind, id: row.id } });
});

// ---------------------------------------------------------------------------------------------
// Job Levels

export interface JobLevelInput {
  readonly code: string;
  readonly name: string;
  readonly track: CareerTrack;
  readonly rankInTrack: number;
  readonly comparableRank?: number | null;
  readonly scopeText?: string | null;
  readonly activeFrom?: LocalDate | null;
  readonly activeUntil?: LocalDate | null;
}

export interface JobLevelView {
  readonly id: Id;
  readonly code: string;
  readonly name: string;
  readonly track: CareerTrack;
  readonly rankInTrack: number;
  readonly comparableRank: number | null;
  readonly scopeText: string | null;
  readonly activeFrom: LocalDate;
  readonly activeUntil: LocalDate | null;
  readonly active: boolean;
  readonly jobCount: number;
  /** A Job version references it: its track and rank can no longer change. */
  readonly rankLocked: boolean;
  readonly version: number;
}

async function levelViews(ctx: OperationContext, rows: readonly LevelRow[], on: LocalDate): Promise<JobLevelView[]> {
  const counts = await jobCounts(ctx, 'levelId', on);
  const referenced = rows.length === 0
    ? new Set<Id>()
    : new Set((await ctx.tx.selectDistinct({ id: orgJobVersion.levelId }).from(orgJobVersion)
        .where(and(
          eq(orgJobVersion.organizationId, ctx.organization.id),
          isNull(orgJobVersion.supersededAt),
          inArray(orgJobVersion.levelId, rows.map(row => row.id)),
        )))
        .flatMap(row => (row.id ? [row.id] : [])));
  return rows.map(row => ({
    id: row.id,
    code: row.code,
    name: row.name,
    track: row.track,
    rankInTrack: row.rankInTrack,
    comparableRank: row.comparableRank,
    scopeText: row.scopeText,
    activeFrom: row.activeFrom,
    activeUntil: row.activeUntil,
    active: activeOn(row, on),
    jobCount: counts.get(row.id) ?? 0,
    rankLocked: referenced.has(row.id),
    version: row.version,
  }));
}

/** The Job Levels on a date (today by default), by track and rank; active only unless `includeInactive`. */
export const listJobLevels = defineQuery('org.jobLevels', async (ctx, input: { on?: LocalDate | null; includeInactive?: boolean }): Promise<JobLevelView[]> => {
  const on = input.on ?? structureToday(ctx);
  return (await levelViews(ctx, await levels(ctx), on)).filter(view => input.includeInactive || view.active);
});

function wholeRank(value: number | null | undefined, field: string): number | null {
  if (value === null || value === undefined) return null;
  if (!Number.isSafeInteger(value) || value < 1 || value > 99) throw refuse('invalid_input', 'rank_format', [field]);
  return value;
}

/**
 * Creates a Job Level (no `id`; `newId` chooses its id) or changes one (`id` and the version last
 * read). The rank is unique inside its track; the track and rank of a level a Job version
 * references cannot change. Setting `activeUntil` retires it, refused while a Job version in force
 * on or after that day references it.
 */
export const saveJobLevel = defineCommand('org.saveJobLevel', async (ctx, input: JobLevelInput & { id?: Id; newId?: Id }): Promise<JobLevelView> => {
  const current = input.id ? await findLevel(ctx, input.id, { lock: true }) : null;
  if (current) ctx.expectVersion(current.version);
  const id = current?.id ?? input.newId ?? newId();
  if (!(CAREER_TRACKS as readonly string[]).includes(input.track)) throw refuse('invalid_input', 'track_unknown', ['track']);
  const code = recordCode(input.code);
  const name = requiredText(input.name, 'name');
  const rankInTrack = wholeRank(input.rankInTrack, 'rankInTrack');
  if (rankInTrack === null) throw refuse('invalid_input', 'required', ['rankInTrack']);
  const comparableRank = wholeRank(input.comparableRank, 'comparableRank');
  const scopeText = optionalText(input.scopeText);
  const activeFrom = input.activeFrom ?? current?.activeFrom ?? structureToday(ctx);
  const activeUntil = input.activeUntil === undefined ? current?.activeUntil ?? null : input.activeUntil;
  if (activeUntil !== null && activeUntil <= activeFrom) throw refuse('invalid_input', 'active_dates', ['activeUntil']);
  const all = await levels(ctx);
  if (all.some(row => row.id !== id && row.code === code)) throw refuse('domain_rule_violated', 'duplicate_job_level_code', ['code'], { code });
  if (rankHolder(all, { id, track: input.track, rankInTrack })) {
    throw refuse('domain_rule_violated', 'duplicate_job_level_rank', ['rankInTrack'], { rank: String(rankInTrack) });
  }
  if (current && (current.track !== input.track || current.rankInTrack !== rankInTrack) && await jobsReferencing(ctx, 'levelId', id, null) > 0) {
    throw refuse('domain_rule_violated', 'job_level_rank_locked', [current.track !== input.track ? 'track' : 'rankInTrack']);
  }
  if (activeUntil !== null && activeUntil !== current?.activeUntil) {
    const count = await jobsReferencing(ctx, 'levelId', id, activeUntil);
    if (count > 0) throw refuse('domain_rule_violated', 'job_level_in_use', ['activeUntil'], { count: String(count) });
  }
  const values = { code, name, track: input.track, rankInTrack, comparableRank, scopeText, activeFrom, activeUntil };
  if (!current) {
    await ctx.tx.insert(orgJobLevel).values({ id, organizationId: ctx.organization.id, ...values });
    await recordAuditEvent(ctx, { action: 'org.job_level.created', subject: { kind: orgJobLevelKind, id } });
  }
  else {
    const fields: AuditField[] = [];
    if (current.code !== code) fields.push({ column: orgJobLevel.code, from: current.code, to: code });
    if (current.name !== name) fields.push({ column: orgJobLevel.name, from: current.name, to: name });
    if (current.track !== input.track) fields.push({ column: orgJobLevel.track, from: current.track, to: input.track });
    if (current.rankInTrack !== rankInTrack) fields.push({ column: orgJobLevel.rankInTrack, from: current.rankInTrack, to: rankInTrack });
    if (current.comparableRank !== comparableRank) fields.push({ column: orgJobLevel.comparableRank, from: current.comparableRank, to: comparableRank });
    if (current.scopeText !== scopeText) fields.push(orgJobLevel.scopeText);
    if (current.activeFrom !== activeFrom) fields.push({ column: orgJobLevel.activeFrom, from: current.activeFrom, to: activeFrom });
    if (current.activeUntil !== activeUntil) fields.push({ column: orgJobLevel.activeUntil, from: current.activeUntil, to: activeUntil });
    await ctx.tx.update(orgJobLevel).set({ ...values, version: sql`${orgJobLevel.version} + 1` }).where(eq(orgJobLevel.id, id));
    await recordAuditEvent(ctx, {
      action: activeUntil !== null && current.activeUntil === null ? 'org.job_level.retired' : 'org.job_level.changed',
      subject: { kind: orgJobLevelKind, id },
      changes: [{ table: orgJobLevel, id, fields }],
    });
  }
  const [view] = await levelViews(ctx, (await levels(ctx)).filter(row => row.id === id), structureToday(ctx));
  if (!view) throw missing('org_job_level');
  return view;
});

/** Removes a level no Job version has used: the undo of an import (send the version the import left). */
export const discardJobLevel = defineCommand('org.discardJobLevel', async (ctx, input: { id: Id }): Promise<void> => {
  const row = await findLevel(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  if (await jobsReferencing(ctx, 'levelId', row.id, null) > 0) throw refuse('domain_rule_violated', 'job_level_in_use', null, { count: '1' });
  await ctx.tx.delete(orgJobLevel).where(and(eq(orgJobLevel.organizationId, ctx.organization.id), eq(orgJobLevel.id, row.id)));
  await recordAuditEvent(ctx, { action: 'org.job_level.discarded', subject: { kind: orgJobLevelKind, id: row.id } });
});

// ---------------------------------------------------------------------------------------------
// The architecture of a Job

export interface ArchitectureFamily {
  readonly id: Id;
  readonly code: string;
  readonly name: string;
  /** The family group, when the family belongs to one. */
  readonly group: { readonly id: Id; readonly code: string; readonly name: string } | null;
}

export interface ArchitectureLevel {
  readonly id: Id;
  readonly code: string;
  readonly name: string;
  readonly track: CareerTrack;
  readonly rankInTrack: number;
  readonly comparableRank: number | null;
}

export interface TypicalNextJob extends NextJob {
  readonly jobId: Id;
  /** Whether that Job's version on the date is visible to the Organization's people. */
  readonly internallyVisible: boolean;
}

export interface JobArchitecture {
  readonly jobId: Id;
  readonly on: LocalDate;
  /** `unknown` when no version of the Job is in force on the date (before its start, or after it stops being offered). */
  readonly state: 'known' | 'unknown';
  /**
   * Whether the Job's version on the date is visible to the Organization's people: career's
   * catalogue and possibilities leave a hidden Job out. `null` when `unknown`.
   */
  readonly internallyVisible: boolean | null;
  readonly family: ArchitectureFamily | null;
  readonly level: ArchitectureLevel | null;
  /**
   * Labelled "typical": a possible comparison, never a promised route.
   */
  readonly typicalNext: readonly TypicalNextJob[];
}

/**
 * The architecture of many Jobs on a date: family (with its group), level (track, ranks) and the
 * typical next Jobs. A Job with no family or level answers `null` for it, never an error; a Job not
 * offered on the date, or not of the Organization, answers `unknown`. Batched for compensation's
 * cohorts, recruiting and analytics.
 */
export const jobArchitectures = defineQuery('org.jobArchitectures', async (ctx, input: { jobIds: readonly Id[]; date: LocalDate }): Promise<ReadonlyMap<Id, JobArchitecture>> => {
  const out = new Map<Id, JobArchitecture>();
  if (input.jobIds.length === 0) return out;
  const familyById = new Map((await families(ctx)).map(row => [row.id, row]));
  const levelRows = await levels(ctx);
  const levelById = new Map(levelRows.map(row => [row.id, row]));
  const jobs = await ctx.tx.select().from(orgJob).where(eq(orgJob.organizationId, ctx.organization.id));
  const offered = jobs.filter(job => job.deactivatedOn === null || input.date < job.deactivatedOn);
  const readings = await jobTimeline.atMany(ctx, { subjectIds: offered.map(job => job.id), date: input.date });
  const visible = new Map<string, boolean>();
  const catalogue: CatalogueJob[] = offered.flatMap((job) => {
    const reading = readings.get(job.id);
    if (reading?.state !== 'known') return [];
    visible.set(job.id, reading.value.internallyVisible ?? true);
    return [{ jobId: job.id, code: job.code, title: reading.value.title, familyId: reading.value.familyId ?? null, levelId: reading.value.levelId ?? null }];
  });
  const levelFacts = levelRows.map(row => ({ ...row, active: activeOn(row, input.date) }));
  for (const jobId of new Set(input.jobIds)) {
    const entry = catalogue.find(item => item.jobId === jobId);
    if (!entry) {
      out.set(jobId, { jobId, on: input.date, state: 'unknown', internallyVisible: null, family: null, level: null, typicalNext: [] });
      continue;
    }
    const familyRow = entry.familyId ? familyById.get(entry.familyId as Id) ?? null : null;
    const groupRow = familyRow?.parentId ? familyById.get(familyRow.parentId) ?? null : null;
    const levelRow = entry.levelId ? levelById.get(entry.levelId as Id) ?? null : null;
    out.set(jobId, {
      jobId,
      on: input.date,
      state: 'known',
      internallyVisible: visible.get(jobId) ?? true,
      family: familyRow
        ? { id: familyRow.id, code: familyRow.code, name: familyRow.name, group: groupRow ? { id: groupRow.id, code: groupRow.code, name: groupRow.name } : null }
        : null,
      level: levelRow
        ? { id: levelRow.id, code: levelRow.code, name: levelRow.name, track: levelRow.track, rankInTrack: levelRow.rankInTrack, comparableRank: levelRow.comparableRank }
        : null,
      typicalNext: typicalNextJobs(entry, catalogue, levelFacts).map(next => ({ ...next, jobId: next.jobId as Id, internallyVisible: visible.get(next.jobId) ?? true })),
    });
  }
  return out;
});

/** The architecture of one Job of the Organization on a date (today by default); `not_found` for another. */
export const jobArchitecture = defineQuery('org.jobArchitecture', async (ctx, input: { id: Id; on?: LocalDate | null }): Promise<JobArchitecture> => {
  await findJob(ctx, input.id);
  const date = input.on ?? structureToday(ctx);
  const found = (await jobArchitectures(ctx, { jobIds: [input.id], date })).get(input.id);
  if (!found) throw notFound('org_job');
  return found;
});

// ---------------------------------------------------------------------------------------------
// The occupation group

/** What an occupation group stands on: the pack's classification, or the Job itself. */
export interface OccupationGroup {
  /** `pack`: the pack's group (in Brazil, the CBO family); `job`: no pack group, so the Job is its own group. */
  readonly basis: 'pack' | 'job';
  readonly code: string;
}

/**
 * The occupation group of each Job for a Legal Entity on a date: the group the entity's pack
 * derives from the Job's pack attributes (Brazil: the four-digit CBO family), or the Job's own code
 * where the pack keeps none or the Job lacks the attribute. Equity analysis and statutory reports
 * compare within it. A Job not of the Organization is left out.
 */
export const occupationGroups = defineQuery('org.occupationGroups', async (ctx, input: { jobIds: readonly Id[]; date: LocalDate; legalEntityId: Id }): Promise<ReadonlyMap<Id, OccupationGroup>> => {
  const out = new Map<Id, OccupationGroup>();
  if (input.jobIds.length === 0) return out;
  const entity = await checkedEntity(ctx, input.legalEntityId);
  if (!entity) return out;
  const port = capability(entity, orgAttributesPort, input.date).level === 'unsupported' ? null : portFor(entity, orgAttributesPort, input.date);
  const jobs = await ctx.tx.select().from(orgJob).where(and(eq(orgJob.organizationId, ctx.organization.id), inArray(orgJob.id, [...new Set(input.jobIds)])));
  const readings = await jobTimeline.atMany(ctx, { subjectIds: jobs.map(job => job.id), date: input.date });
  for (const job of jobs) {
    const reading = readings.get(job.id);
    const packData: PackAttributes = reading?.state === 'known' ? reading.value.packData ?? {} : {};
    const group = port?.occupationGroup({ attributes: packData[entity.pack] ?? {} }, input.date) ?? null;
    out.set(job.id, group === null ? { basis: 'job', code: job.code } : { basis: 'pack', code: group });
  }
  return out;
});

// ---------------------------------------------------------------------------------------------
// The ladder generator

export interface LadderInput {
  readonly familyId: Id;
  /** The title the drafts start from ("Analista"); each Job gets its own editable title. */
  readonly baseTitle: string;
  /** Codes are `<prefix>-<level code>`. */
  readonly codePrefix: string;
  readonly levels: readonly { readonly levelId: Id; readonly title: string }[];
  readonly legalEntityId?: Id | null;
  readonly packData?: PackAttributes | null;
  readonly validFrom: LocalDate;
}

/**
 * Drafts one Job per level of a family: each Job gets the family, the level, a code from the prefix
 * and the level's code, and the title the user wrote for it (never concatenated by the system; the
 * form proposes "<base title> <level name>" for editing). All or none: an unknown, inactive or
 * repeated level, an empty title or a duplicate code refuses the whole ladder.
 */
export const generateLadder = defineCommand('org.generateLadder', async (ctx: CommandContext, input: LadderInput): Promise<{ jobIds: Id[] }> => {
  requiredText(input.baseTitle, 'baseTitle');
  await findFamily(ctx, input.familyId);
  const byId = new Map((await levels(ctx)).map(row => [row.id, row]));
  const planned = ladderDrafts({
    codePrefix: input.codePrefix,
    lines: input.levels.map((line) => {
      const level = byId.get(line.levelId);
      return { level: level ? { id: level.id, code: level.code, active: activeOn(level, input.validFrom) } : null, title: line.title };
    }),
  });
  if ('problem' in planned) {
    const { rule, index } = planned.problem;
    const field = index === null ? ['levels'] : ['levels', String(index), rule === 'required' ? 'title' : 'levelId'];
    throw refuse(rule === 'ladder_empty' || rule === 'required' || rule === 'job_level_unknown' ? 'invalid_input' : 'domain_rule_violated', rule, field);
  }
  const jobIds: Id[] = [];
  for (const draft of planned.drafts) {
    const saved = await saveJob(ctx, {
      code: draft.code,
      title: draft.title,
      familyId: input.familyId,
      levelId: draft.levelId as Id,
      legalEntityId: input.legalEntityId ?? null,
      packData: input.packData ?? null,
      validFrom: input.validFrom,
    });
    jobIds.push(saved.id);
  }
  return { jobIds };
});
