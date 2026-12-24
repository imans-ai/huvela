/**
 * Pay Grades and Job Grade Mappings (ADR 0060 item 3). A grade is Organization-wide; a mapping is a
 * Timeline per Job, for the whole Organization or for one Legal Entity (which wins), carrying the
 * job-evaluation evidence. A Job with no mapping has no grade, which is "no range", never an error.
 * Changing a mapping changes comparisons and worklists, never anyone's pay.
 *
 * Shortcuts for a first run: "one grade per level, map every Job by its level" and "one grade per
 * Job". Both create only what is missing and map only Jobs that have no mapping yet.
 */
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { type AuditField, recordAuditEvent } from '../../../kernel/audit';
import { getDocument } from '../../../kernel/documents';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { getLegalEntity } from '../../../kernel/structure';
import type { LocalDate } from '../../../kernel/time';
import { defineTimeline } from '../../../kernel/timeline';
import { getJob, jobArchitectures, listJobLevels, listJobs } from '../../org';
import {
  activeOn, compensationToday, jobGradeMappingKind, notFound, optionalText, payGradeKind, recordCode, refuse, requiredText,
} from './kinds';
import { gradeMappingChanged } from './ports';
import {
  type EvaluationMethod, EVALUATION_METHODS, compensationJobGradeMapping, compensationJobGradeMappingVersion, compensationPayGrade,
} from './schema';

export const mappingTimeline = defineTimeline({
  name: 'compensation.job_grade_mapping',
  table: compensationJobGradeMappingVersion,
  subject: jobGradeMappingKind,
});

type GradeRow = typeof compensationPayGrade.$inferSelect;
type MappingRow = typeof compensationJobGradeMapping.$inferSelect;

// ---------------------------------------------------------------------------------------------
// Grades

export interface GradeInput {
  readonly code: string;
  readonly name: string;
  /** Lowest first; unique. */
  readonly sort: number;
  readonly activeFrom?: LocalDate | null;
  readonly activeUntil?: LocalDate | null;
}

export interface GradeView {
  readonly id: Id;
  readonly code: string;
  readonly name: string;
  readonly sort: number;
  readonly activeFrom: LocalDate;
  readonly activeUntil: LocalDate | null;
  readonly active: boolean;
  /** Jobs mapped to it on the date read. */
  readonly jobCount: number;
  readonly version: number;
}

export async function allGrades(ctx: OperationContext): Promise<GradeRow[]> {
  return ctx.tx.select().from(compensationPayGrade).where(eq(compensationPayGrade.organizationId, ctx.organization.id)).orderBy(asc(compensationPayGrade.sort));
}

async function findGrade(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<GradeRow> {
  const query = ctx.tx.select().from(compensationPayGrade)
    .where(and(eq(compensationPayGrade.organizationId, ctx.organization.id), eq(compensationPayGrade.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound('compensation_pay_grade');
  return row;
}

async function gradeViews(ctx: OperationContext, rows: readonly GradeRow[], on: LocalDate): Promise<GradeView[]> {
  const mapped = await mappingsOn(ctx, on);
  const counts = new Map<Id, number>();
  for (const mapping of mapped) if (mapping.gradeId) counts.set(mapping.gradeId, (counts.get(mapping.gradeId) ?? 0) + 1);
  return rows.map(row => ({
    id: row.id,
    code: row.code,
    name: row.name,
    sort: row.sort,
    activeFrom: row.activeFrom,
    activeUntil: row.activeUntil,
    active: activeOn(row, on),
    jobCount: counts.get(row.id) ?? 0,
    version: row.version,
  }));
}

/** The Pay Grades on a date (today by default), lowest first; active only unless `includeInactive`. */
export const listGrades = defineQuery('compensation.grades', async (ctx, input: { on?: LocalDate | null; includeInactive?: boolean }): Promise<GradeView[]> => {
  const on = input.on ?? compensationToday(ctx);
  return (await gradeViews(ctx, await allGrades(ctx), on)).filter(view => input.includeInactive || view.active);
});

/**
 * Creates a Pay Grade (no `id`) or changes one (`id` and the version last read). Retiring it
 * (`activeUntil`) is refused while a mapping in force on or after that day points at it.
 */
export const saveGrade = defineCommand('compensation.saveGrade', async (ctx, input: GradeInput & { id?: Id; newId?: Id }): Promise<GradeView> => {
  const current = input.id ? await findGrade(ctx, input.id, { lock: true }) : null;
  if (current) ctx.expectVersion(current.version);
  const id = current?.id ?? input.newId ?? newId();
  const code = recordCode(input.code);
  const name = requiredText(input.name, 'name');
  if (!Number.isSafeInteger(input.sort) || input.sort < 1 || input.sort > 999) throw refuse('invalid_input', 'grade_sort', ['sort']);
  const activeFrom = input.activeFrom ?? current?.activeFrom ?? compensationToday(ctx);
  const activeUntil = input.activeUntil === undefined ? current?.activeUntil ?? null : input.activeUntil;
  if (activeUntil !== null && activeUntil <= activeFrom) throw refuse('invalid_input', 'active_dates', ['activeUntil']);
  const all = await allGrades(ctx);
  if (all.some(row => row.id !== id && row.code === code)) throw refuse('domain_rule_violated', 'duplicate_grade_code', ['code'], { code });
  if (all.some(row => row.id !== id && row.sort === input.sort)) throw refuse('domain_rule_violated', 'duplicate_grade_sort', ['sort']);
  if (activeUntil !== null && activeUntil !== current?.activeUntil) {
    const inUse = (await mappingsOn(ctx, activeUntil)).filter(mapping => mapping.gradeId === id).length;
    if (inUse > 0) throw refuse('domain_rule_violated', 'grade_in_use', ['activeUntil'], { count: String(inUse) });
  }
  const values = { code, name, sort: input.sort, activeFrom, activeUntil };
  if (!current) {
    await ctx.tx.insert(compensationPayGrade).values({ id, organizationId: ctx.organization.id, ...values });
    await recordAuditEvent(ctx, { action: 'compensation.pay_grade.created', subject: { kind: payGradeKind, id } });
  }
  else {
    const fields: AuditField[] = [];
    if (current.code !== code) fields.push({ column: compensationPayGrade.code, from: current.code, to: code });
    if (current.name !== name) fields.push({ column: compensationPayGrade.name, from: current.name, to: name });
    if (current.sort !== input.sort) fields.push({ column: compensationPayGrade.sort, from: current.sort, to: input.sort });
    if (current.activeFrom !== activeFrom) fields.push({ column: compensationPayGrade.activeFrom, from: current.activeFrom, to: activeFrom });
    if (current.activeUntil !== activeUntil) fields.push({ column: compensationPayGrade.activeUntil, from: current.activeUntil, to: activeUntil });
    await ctx.tx.update(compensationPayGrade).set({ ...values, version: sql`${compensationPayGrade.version} + 1` }).where(eq(compensationPayGrade.id, id));
    await recordAuditEvent(ctx, { action: 'compensation.pay_grade.changed', subject: { kind: payGradeKind, id }, changes: [{ table: compensationPayGrade, id, fields }] });
  }
  const [view] = await gradeViews(ctx, [await findGrade(ctx, id)], compensationToday(ctx));
  return view!;
});

// ---------------------------------------------------------------------------------------------
// Job Grade Mappings

export interface MappingEvidence {
  readonly method: EvaluationMethod;
  readonly result: string | null;
  readonly evaluatedOn: LocalDate | null;
  readonly note: string | null;
  readonly documentId: Id | null;
}

export interface MappingInput extends Partial<MappingEvidence> {
  readonly jobId: Id;
  /** `null`: the Organization row; a Legal Entity row wins over it for that entity. */
  readonly legalEntityId?: Id | null;
  /**
   * `null` ends the mapping from `validFrom`: an Organization row leaves the Job with no grade, a
   * Legal Entity row gives way to the Organization row.
   */
  readonly gradeId: Id | null;
  readonly validFrom: LocalDate;
  readonly kind?: 'change' | 'correction';
  readonly reason?: string | null;
}

/** A mapping in force on a date. */
export interface MappingReading extends MappingEvidence {
  readonly mappingId: Id;
  readonly jobId: Id;
  readonly legalEntityId: Id | null;
  readonly gradeId: Id | null;
  readonly from: LocalDate;
  readonly to: LocalDate | null;
}

async function allMappings(ctx: OperationContext, jobIds?: readonly Id[]): Promise<MappingRow[]> {
  if (jobIds && jobIds.length === 0) return [];
  return ctx.tx.select().from(compensationJobGradeMapping).where(and(
    eq(compensationJobGradeMapping.organizationId, ctx.organization.id),
    jobIds ? inArray(compensationJobGradeMapping.jobId, [...jobIds]) : undefined,
  ));
}

/** Every mapping in force on a date (Organization and Legal Entity rows alike). */
export async function mappingsOn(ctx: OperationContext, on: LocalDate, jobIds?: readonly Id[]): Promise<MappingReading[]> {
  const rows = await allMappings(ctx, jobIds);
  const readings = await mappingTimeline.atMany(ctx, { subjectIds: rows.map(row => row.id), date: on });
  return rows.flatMap((row) => {
    const reading = readings.get(row.id);
    if (!reading || reading.state !== 'known') return [];
    const value = reading.value;
    return [{
      mappingId: row.id,
      jobId: row.jobId,
      legalEntityId: row.legalEntityId,
      gradeId: value.gradeId,
      method: value.method,
      result: value.result,
      evaluatedOn: value.evaluatedOn,
      note: value.note,
      documentId: value.documentId,
      from: reading.from,
      to: reading.to,
    }];
  });
}

/**
 * The grade of each Job for a Legal Entity on a date: the entity's row wins over the Organization
 * row while it maps to a grade (an entity row ended with no grade gives way to the Organization
 * row again); a Job with neither is absent from the map.
 */
export async function gradesOfJobs(ctx: OperationContext, input: { jobIds: readonly Id[]; legalEntityId: Id; date: LocalDate }): Promise<ReadonlyMap<Id, { gradeId: Id; mapping: MappingReading }>> {
  const readings = await mappingsOn(ctx, input.date, input.jobIds);
  const out = new Map<Id, { gradeId: Id; mapping: MappingReading }>();
  for (const jobId of input.jobIds) {
    const own = readings.find(reading => reading.jobId === jobId && reading.legalEntityId === input.legalEntityId && reading.gradeId !== null);
    const chosen = own ?? readings.find(reading => reading.jobId === jobId && reading.legalEntityId === null);
    if (chosen?.gradeId) out.set(jobId, { gradeId: chosen.gradeId, mapping: chosen });
  }
  return out;
}

async function mappingSubject(ctx: CommandContext, jobId: Id, legalEntityId: Id | null): Promise<MappingRow> {
  const [found] = await ctx.tx.select().from(compensationJobGradeMapping).where(and(
    eq(compensationJobGradeMapping.organizationId, ctx.organization.id),
    eq(compensationJobGradeMapping.jobId, jobId),
    legalEntityId ? eq(compensationJobGradeMapping.legalEntityId, legalEntityId) : isNull(compensationJobGradeMapping.legalEntityId),
  )).for('update');
  if (found) return found;
  const [created] = await ctx.tx.insert(compensationJobGradeMapping)
    .values({ organizationId: ctx.organization.id, jobId, legalEntityId })
    .returning();
  await recordAuditEvent(ctx, {
    action: 'compensation.job_grade_mapping.created',
    subject: { kind: jobGradeMappingKind, id: created!.id, ...(legalEntityId ? { legalEntityId } : {}) },
  });
  return created!;
}

/**
 * Maps a Job (for the Organization, or for one Legal Entity) to a grade from `validFrom`, with the
 * evaluation evidence; a Change by default, a Correction with a reason. `gradeId: null` ends the
 * mapping from that day. The Job, the grade, the Legal Entity and the Document are checked.
 */
export const mapJobToGrade = defineCommand('compensation.mapJobToGrade', async (ctx, input: MappingInput): Promise<MappingReading> => {
  await getJob(ctx, { id: input.jobId });
  const legalEntityId = input.legalEntityId ?? null;
  if (legalEntityId) await getLegalEntity(ctx, { id: legalEntityId });
  if (input.gradeId) {
    const grade = await findGrade(ctx, input.gradeId).catch(() => null);
    if (!grade) throw refuse('invalid_input', 'grade_unknown', ['gradeId']);
    if (!activeOn(grade, input.validFrom)) throw refuse('domain_rule_violated', 'grade_inactive', ['gradeId'], { on: input.validFrom });
  }
  const method = input.method ?? 'none';
  if (!(EVALUATION_METHODS as readonly string[]).includes(method)) throw refuse('invalid_input', 'evaluation_method', ['method']);
  const documentId = input.documentId ?? null;
  if (documentId) await getDocument(ctx, { id: documentId });
  const kind = input.kind ?? 'change';
  const reason = optionalText(input.reason);
  if (kind === 'correction' && !reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  const subject = await mappingSubject(ctx, input.jobId, legalEntityId);
  ctx.expectVersion(subject.version);
  const value = {
    gradeId: input.gradeId,
    method,
    result: optionalText(input.result),
    evaluatedOn: input.evaluatedOn ?? null,
    note: optionalText(input.note),
    documentId,
  };
  if (kind === 'correction') await mappingTimeline.correct(ctx, { subjectId: subject.id, from: input.validFrom, value, reason: reason! });
  else await mappingTimeline.change(ctx, { subjectId: subject.id, from: input.validFrom, value, ...(reason ? { reason } : {}) });
  await ctx.tx.update(compensationJobGradeMapping)
    .set({ version: sql`${compensationJobGradeMapping.version} + 1` })
    .where(eq(compensationJobGradeMapping.id, subject.id));
  await publish(ctx, gradeMappingChanged, {
    subject: { kind: jobGradeMappingKind, id: subject.id },
    data: { jobId: input.jobId, legalEntityId, effectiveDate: input.validFrom },
  });
  const [reading] = (await mappingsOn(ctx, input.validFrom, [input.jobId])).filter(item => item.mappingId === subject.id);
  return reading ?? {
    mappingId: subject.id,
    jobId: input.jobId,
    legalEntityId,
    ...value,
    from: input.validFrom,
    to: null,
  };
});

export interface MappingRowView {
  readonly jobId: Id;
  readonly jobCode: string;
  readonly jobTitle: string;
  readonly levelName: string | null;
  /** The Organization row and each Legal Entity row in force on the date. */
  readonly mappings: readonly (MappingReading & { readonly gradeCode: string | null; readonly version: number })[];
}

/** Every Job offered on a date with its mappings in force, for the grades page. */
export const gradeMappings = defineQuery('compensation.gradeMappings', async (ctx, input: { on?: LocalDate | null }): Promise<{ on: LocalDate; rows: MappingRowView[] }> => {
  const on = input.on ?? compensationToday(ctx);
  const jobs = await listJobs(ctx, { on });
  const architectures = await jobArchitectures(ctx, { jobIds: jobs.map(job => job.id), date: on });
  const grades = new Map((await allGrades(ctx)).map(grade => [grade.id, grade.code]));
  const subjects = new Map((await allMappings(ctx)).map(row => [row.id, row.version]));
  const readings = await mappingsOn(ctx, on);
  return {
    on,
    rows: jobs.map(job => ({
      jobId: job.id,
      jobCode: job.code,
      jobTitle: job.title,
      levelName: architectures.get(job.id)?.level?.name ?? null,
      mappings: readings
        .filter(reading => reading.jobId === job.id)
        .map(reading => ({ ...reading, gradeCode: reading.gradeId ? grades.get(reading.gradeId) ?? null : null, version: subjects.get(reading.mappingId) ?? 1 })),
    })),
  };
});

// ---------------------------------------------------------------------------------------------
// Shortcuts

export type GradeShortcut = 'per_level' | 'per_job';

/**
 * A first-run shortcut: `per_level` creates one grade per active Job Level (ordered by comparable
 * rank, then track and rank) and maps every Job that has a level and no mapping; `per_job` creates
 * one grade per Job and maps it. Existing grades with the same code are reused.
 */
export const applyGradeShortcut = defineCommand('compensation.applyGradeShortcut', async (ctx, input: { shortcut: GradeShortcut; validFrom: LocalDate }): Promise<{ grades: number; mappings: number }> => {
  const on = input.validFrom;
  const existing = await allGrades(ctx);
  const byCode = new Map(existing.map(grade => [grade.code, grade.id]));
  let sort = existing.reduce((max, grade) => Math.max(max, grade.sort), 0);
  let createdGrades = 0;
  const ensureGrade = async (code: string, name: string): Promise<Id> => {
    const found = byCode.get(code);
    if (found) return found;
    sort += 1;
    const created = await saveGrade(ctx, { code, name, sort, activeFrom: on });
    byCode.set(created.code, created.id);
    createdGrades += 1;
    return created.id;
  };
  const jobs = await listJobs(ctx, { on });
  const mapped = new Set((await mappingsOn(ctx, on)).map(reading => reading.jobId));
  let mappings = 0;
  if (input.shortcut === 'per_level') {
    const levels = (await listJobLevels(ctx, { on }))
      .sort((a, b) => (a.comparableRank ?? a.rankInTrack) - (b.comparableRank ?? b.rankInTrack) || a.track.localeCompare(b.track) || a.rankInTrack - b.rankInTrack);
    const gradeOfLevel = new Map<Id, Id>();
    for (const level of levels) gradeOfLevel.set(level.id, await ensureGrade(recordCode(`G-${level.code}`), level.name));
    for (const job of jobs) {
      if (mapped.has(job.id) || !job.levelId) continue;
      const gradeId = gradeOfLevel.get(job.levelId);
      if (!gradeId) continue;
      await mapJobToGrade(ctx, { jobId: job.id, gradeId, validFrom: on, method: 'classification', note: null });
      mappings += 1;
    }
  }
  else {
    for (const job of jobs) {
      if (mapped.has(job.id)) continue;
      const gradeId = await ensureGrade(recordCode(`G-${job.code}`), job.title);
      await mapJobToGrade(ctx, { jobId: job.id, gradeId, validFrom: on, method: 'none', note: null });
      mappings += 1;
    }
  }
  // Each grade and mapping recorded its own audit event; a shortcut that finds nothing to do is refused.
  if (createdGrades === 0 && mappings === 0) throw refuse('domain_rule_violated', 'shortcut_nothing_to_do', null);
  return { grades: createdGrades, mappings };
});
