/**
 * The Job catalogue (ADR 0017): Organization-owned Jobs with a code unique per Organization and an
 * optional Legal Entity restriction; their title, description, whether they are usable as a
 * Function, its Job Family and Job Level, its structured job description and its pack attributes
 * are the Timeline `org.job`, so a Job's history is kept and a change can be dated in the future.
 *
 * Whether a Job is visible internally (O2) is a value of the version too: visible by default, so an
 * Organization hides a sensitive Job rather than having to review every Job before its people see
 * the catalogue.
 *
 * Pack attributes are one opaque part per Country Pack (`{ br: { cbo: '…' } }`), validated by that
 * pack's `org.attributes` implementation on the version's date and stored with the schema version
 * it was checked against. A Job restricted to a Legal Entity carries only that entity's pack's part;
 * an unrestricted Job may carry a part for each pack in use. A pack that implements nothing keeps no
 * attributes (the `generic` behaviour). Deactivating a Job is refused while anything points at it.
 */
import { and, asc, eq, gt, isNull, sql } from 'drizzle-orm';
import { type AuditField, recordAuditEvent } from '../../../kernel/audit';
import { catalogItems } from '../../../kernel/catalog';
import { capability, portFor } from '../../../kernel/country';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { defineTimeline } from '../../../kernel/timeline';
import { type EntityFacts, checkedEntity, entitiesById } from './legal-entities';
import {
  jobEducationLevel, notFound, optionalText, orgJobKind, recordCode, refuse, refuseWhileUsed, requiredText, structureToday, usageOf,
} from './kinds';
import { type AttributeSchema, NO_ATTRIBUTES, orgAttributesPort } from './ports';
import {
  type JobRequirements, type PackAttributes, type PackSchemaVersions, REQUIREMENT_STRENGTHS, orgJob, orgJobFamily, orgJobLevel, orgJobVersion,
} from './schema';
import type { VersionKind } from './units';

export const jobTimeline = defineTimeline({
  name: 'org.job',
  table: orgJobVersion,
  subject: orgJobKind,
});

export interface JobInput {
  readonly code: string;
  readonly title: string;
  readonly description?: string | null;
  readonly usableAsFunction?: boolean;
  /** One part per Country Pack code; each pack validates its own. */
  readonly packData?: PackAttributes | null;
  readonly legalEntityId?: Id | null;
  /**
   * The Job Family and Job Level (ADR 0060), and the structured description. Left out
   * (`undefined`), each keeps the value of the version in force on `validFrom`; `null` clears it.
   */
  readonly familyId?: Id | null;
  readonly levelId?: Id | null;
  readonly summary?: string | null;
  readonly responsibilities?: readonly string[] | null;
  readonly requirements?: JobRequirements | null;
  readonly workingConditions?: string | null;
  /**
   * Whether the Organization shows the Job to its people. Left out, a new Job is visible and a new
   * version keeps the value of the version in force on `validFrom`.
   */
  readonly internallyVisible?: boolean;
  /** The day these values take effect; for a new Job, the day it is first offered. */
  readonly validFrom: LocalDate;
  readonly kind?: VersionKind;
  readonly reason?: string | null;
  /** The Import Run the version comes from (ADR 0018), carried by the Timeline row. */
  readonly origin?: { readonly importRunId: Id } | null;
}

export interface JobValue {
  readonly title: string;
  readonly description: string | null;
  readonly usableAsFunction: boolean;
  readonly familyId: Id | null;
  readonly levelId: Id | null;
  readonly summary: string | null;
  readonly responsibilities: readonly string[];
  readonly requirements: JobRequirements | null;
  readonly workingConditions: string | null;
  readonly packData: PackAttributes;
  readonly packSchema: PackSchemaVersions;
  /** Shown to the Organization's people in career's catalogue and possibilities; hidden Jobs never appear there. */
  readonly internallyVisible: boolean;
}

export interface JobView extends JobValue {
  readonly id: Id;
  readonly code: string;
  readonly legalEntityId: Id | null;
  readonly legalEntityName: string | null;
  readonly deactivatedOn: LocalDate | null;
  /** Offered on the date read: a version is in force and it is not deactivated. */
  readonly active: boolean;
  /** The date read, and the interval the values shown hold over. */
  readonly on: LocalDate;
  readonly from: LocalDate;
  readonly to: LocalDate | null;
  /** The first later date on which a version starts or the Job is deactivated, if any is recorded. */
  readonly nextChangeOn: LocalDate | null;
  readonly version: number;
}

export interface JobHistoryRow extends JobValue {
  readonly from: LocalDate;
  readonly to: LocalDate | null;
  readonly kind: VersionKind;
  readonly reason: string | null;
  readonly recordedAt: string;
  readonly scheduled: boolean;
}

export interface JobDetail {
  readonly id: Id;
  readonly code: string;
  readonly legalEntityId: Id | null;
  readonly legalEntityName: string | null;
  readonly deactivatedOn: LocalDate | null;
  readonly version: number;
  readonly on: LocalDate;
  /** The values on `on`, or `null` before the Job's first version. */
  readonly current: JobView | null;
  /** The first day the Job is known. */
  readonly knownFrom: LocalDate | null;
  readonly history: readonly JobHistoryRow[];
}

type JobRow = typeof orgJob.$inferSelect;

const valueOf = (value: JobValue): JobValue => ({
  title: value.title,
  description: value.description ?? null,
  usableAsFunction: value.usableAsFunction,
  familyId: value.familyId ?? null,
  levelId: value.levelId ?? null,
  summary: value.summary ?? null,
  responsibilities: value.responsibilities ?? [],
  requirements: value.requirements ?? null,
  workingConditions: value.workingConditions ?? null,
  packData: value.packData ?? {},
  packSchema: value.packSchema ?? {},
  internallyVisible: value.internallyVisible ?? true,
});

/** A Job of the Organization, or `not_found`. */
export async function findJob(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<JobRow> {
  const query = ctx.tx.select().from(orgJob).where(and(eq(orgJob.organizationId, ctx.organization.id), eq(orgJob.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound('org_job');
  return row;
}

// ---------------------------------------------------------------------------------------------
// Pack attributes

/** The packs serving the Organization's Legal Entities, each with one entity to ask the country layer with. */
function packsInUse(entities: Map<Id, EntityFacts>): Map<string, EntityFacts> {
  const packs = new Map<string, EntityFacts>();
  for (const entity of entities.values()) if (!packs.has(entity.pack)) packs.set(entity.pack, entity);
  return packs;
}

/** The Job attribute schema of the pack serving an entity on a date; none where the pack implements nothing. */
function schemaFor(holder: EntityFacts, on: LocalDate): AttributeSchema {
  if (capability(holder, orgAttributesPort, on).level === 'unsupported') return NO_ATTRIBUTES;
  return portFor(holder, orgAttributesPort, on).jobSchema(on);
}

interface CheckedAttributes {
  readonly packData: PackAttributes;
  readonly packSchema: PackSchemaVersions;
}

async function checkAttributes(
  ctx: OperationContext,
  job: { code: string; title: string; usableAsFunction: boolean; legalEntity: EntityFacts | null },
  given: PackAttributes,
  previous: PackSchemaVersions,
  on: LocalDate,
): Promise<CheckedAttributes> {
  const inUse = packsInUse(await entitiesById(ctx));
  const allowed = job.legalEntity ? new Map([[job.legalEntity.pack, job.legalEntity]]) : inUse;
  for (const pack of Object.keys(given)) {
    if (!allowed.has(pack)) throw refuse('invalid_input', 'attribute_pack_not_used', ['packData', pack], { pack });
  }
  const packData: Record<string, Readonly<Record<string, unknown>>> = {};
  const packSchema: Record<string, string> = {};
  for (const [pack, holder] of allowed) {
    const part = given[pack] ?? {};
    if (capability(holder, orgAttributesPort, on).level === 'unsupported') {
      const [key] = Object.keys(part);
      if (key !== undefined) throw refuse('invalid_input', 'attribute_unknown', ['packData', pack, key]);
      continue;
    }
    const result = portFor(holder, orgAttributesPort, on).validateJob({
      code: job.code,
      title: job.title,
      usableAsFunction: job.usableAsFunction,
      attributes: part,
      schemaVersion: previous[pack] ?? null,
    }, on);
    if (!result.valid) {
      const issue = result.issues[0];
      throw refuse('invalid_input', issue?.i18nKey ?? 'attribute_invalid', ['packData', pack, ...(issue?.path ?? [])]);
    }
    if (Object.keys(result.value).length > 0) {
      packData[pack] = result.value;
      packSchema[pack] = result.schemaVersion;
    }
  }
  return { packData, packSchema };
}

// ---------------------------------------------------------------------------------------------
// Commands

async function refuseDuplicateCode(ctx: CommandContext, code: string, except: Id | null): Promise<void> {
  const [taken] = await ctx.tx.select({ id: orgJob.id }).from(orgJob).where(and(eq(orgJob.organizationId, ctx.organization.id), eq(orgJob.code, code)));
  if (taken && taken.id !== except) throw refuse('domain_rule_violated', 'duplicate_job_code', ['code'], { code });
}

const activeOn = (row: { activeFrom: LocalDate; activeUntil: LocalDate | null }, on: LocalDate): boolean =>
  row.activeFrom <= on && (row.activeUntil === null || on < row.activeUntil);

/**
 * Checks the family and level a Job version names on its first day: each must exist and be active
 * then. `null` is always allowed (both are optional, ADR 0060 item 4).
 */
async function checkArchitectureRefs(ctx: OperationContext, input: { familyId: Id | null; levelId: Id | null; on: LocalDate }): Promise<void> {
  if (input.familyId !== null) {
    const [family] = await ctx.tx.select().from(orgJobFamily)
      .where(and(eq(orgJobFamily.organizationId, ctx.organization.id), eq(orgJobFamily.id, input.familyId)));
    if (!family) throw refuse('invalid_input', 'job_family_unknown', ['familyId']);
    if (!activeOn(family, input.on)) throw refuse('domain_rule_violated', 'job_family_inactive', ['familyId'], { on: input.on });
  }
  if (input.levelId !== null) {
    const [level] = await ctx.tx.select().from(orgJobLevel)
      .where(and(eq(orgJobLevel.organizationId, ctx.organization.id), eq(orgJobLevel.id, input.levelId)));
    if (!level) throw refuse('invalid_input', 'job_level_unknown', ['levelId']);
    if (!activeOn(level, input.on)) throw refuse('domain_rule_violated', 'job_level_inactive', ['levelId'], { on: input.on });
  }
}

const MAX_LINES = 30;

/** Trims the responsibilities; empty lines are dropped. */
function responsibilitiesOf(lines: readonly string[]): string[] {
  const kept = lines.map(line => line.trim()).filter(line => line.length > 0);
  if (kept.length > MAX_LINES) throw refuse('invalid_input', 'too_many_lines', ['responsibilities']);
  return kept;
}

/** Normalises the structured requirements; an entirely empty set is `null`. */
async function requirementsOf(ctx: OperationContext, given: JobRequirements | null, on: LocalDate): Promise<JobRequirements | null> {
  if (given === null) return null;
  const strength = (value: string, field: string[]) => {
    if (!(REQUIREMENT_STRENGTHS as readonly string[]).includes(value)) throw refuse('invalid_input', 'requirement_strength', field);
    return value as JobRequirements['certifications'][number]['strength'];
  };
  const lines = (key: 'certifications' | 'licences' | 'languages') => {
    const list = (given[key] ?? []).flatMap((line, index) => {
      const name = line.name.trim();
      if (name.length === 0) return [];
      return [{ name, level: optionalText(line.level), strength: strength(line.strength, ['requirements', key, String(index), 'strength']) }];
    });
    if (list.length > MAX_LINES) throw refuse('invalid_input', 'too_many_lines', ['requirements', key]);
    return list;
  };
  const months = given.experienceMonths;
  if (months !== null && (!Number.isSafeInteger(months.months) || months.months < 0 || months.months > 600)) {
    throw refuse('invalid_input', 'experience_months', ['requirements', 'experienceMonths', 'months']);
  }
  const education = given.education && given.education.code.trim().length > 0
    ? { code: given.education.code.trim(), strength: strength(given.education.strength, ['requirements', 'education', 'strength']) }
    : null;
  if (education !== null) {
    const offered = await catalogItems(ctx, { kind: jobEducationLevel.key, on });
    if (!offered.items.some(item => item.code === education.code)) throw refuse('invalid_input', 'education_level_unknown', ['requirements', 'education', 'code']);
  }
  const value: JobRequirements = {
    education,
    experienceMonths: months ? { months: months.months, strength: strength(months.strength, ['requirements', 'experienceMonths', 'strength']) } : null,
    certifications: lines('certifications'),
    licences: lines('licences'),
    languages: lines('languages'),
  };
  const empty = value.education === null && value.experienceMonths === null
    && value.certifications.length === 0 && value.licences.length === 0 && value.languages.length === 0;
  return empty ? null : value;
}

async function versionValue(ctx: CommandContext, input: JobInput, entity: EntityFacts | null, code: string, previous: PackSchemaVersions, current: JobValue | null): Promise<JobValue> {
  const title = requiredText(input.title, 'title');
  const usableAsFunction = input.usableAsFunction ?? false;
  const attributes = await checkAttributes(ctx, { code, title, usableAsFunction, legalEntity: entity }, input.packData ?? {}, previous, input.validFrom);
  const familyId = input.familyId === undefined ? current?.familyId ?? null : input.familyId;
  const levelId = input.levelId === undefined ? current?.levelId ?? null : input.levelId;
  await checkArchitectureRefs(ctx, { familyId, levelId, on: input.validFrom });
  return {
    title,
    description: optionalText(input.description),
    usableAsFunction,
    familyId,
    levelId,
    summary: input.summary === undefined ? current?.summary ?? null : optionalText(input.summary),
    responsibilities: input.responsibilities === undefined ? current?.responsibilities ?? [] : responsibilitiesOf(input.responsibilities ?? []),
    requirements: input.requirements === undefined ? current?.requirements ?? null : await requirementsOf(ctx, input.requirements ?? null, input.validFrom),
    workingConditions: input.workingConditions === undefined ? current?.workingConditions ?? null : optionalText(input.workingConditions),
    internallyVisible: input.internallyVisible ?? current?.internallyVisible ?? true,
    ...attributes,
  };
}

const originOf = (input: JobInput) => (input.origin ? { origin: { importRunId: input.origin.importRunId } } : {});

/**
 * Saves a Job version. Without `id` it creates a Job first offered on `validFrom` (`newId` chooses
 * its id, for the demo and import); with `id` and the version last read it changes the code or the
 * restriction at once and records a Change from `validFrom` or a Correction of its other values.
 */
export const saveJob = defineCommand('org.saveJob', async (ctx, input: JobInput & { id?: Id; newId?: Id }): Promise<JobDetail> => {
  const code = recordCode(input.code);
  const entity = await checkedEntity(ctx, input.legalEntityId);
  if (!input.id) {
    const id = input.newId ?? newId();
    await refuseDuplicateCode(ctx, code, null);
    const value = await versionValue(ctx, input, entity, code, {}, null);
    await ctx.tx.insert(orgJob).values({ id, organizationId: ctx.organization.id, code, legalEntityId: entity?.id ?? null });
    await recordAuditEvent(ctx, { action: 'org.job.created', subject: { kind: orgJobKind, id, ...(entity ? { legalEntityId: entity.id } : {}) } });
    await jobTimeline.change(ctx, { subjectId: id, from: input.validFrom, value, ...originOf(input) });
    return detailOf(ctx, id, input.validFrom);
  }
  const row = await findJob(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  const kind = input.kind ?? 'change';
  const reason = optionalText(input.reason);
  if (kind === 'correction' && !reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  if (row.deactivatedOn !== null && input.validFrom >= row.deactivatedOn) throw refuse('domain_rule_violated', 'job_deactivated', ['validFrom']);
  const history = await jobTimeline.history(ctx, { subjectId: row.id });
  if (history.knownFrom === null || input.validFrom < history.knownFrom) {
    throw refuse('domain_rule_violated', 'before_job_start', ['validFrom'], { from: history.knownFrom ?? '' });
  }
  const current = await jobTimeline.at(ctx, { subjectId: row.id, date: input.validFrom });
  const previous = current.state === 'known' ? current.value.packSchema ?? {} : {};
  if (code !== row.code) await refuseDuplicateCode(ctx, code, row.id);
  const before = current.state === 'known' ? valueOf(current.value) : null;
  const value = await versionValue(ctx, input, entity, code, previous, before);
  // Changing the level of a Job that has holders is a catalogue edit, never a promotion (ADR 0060):
  // it names how many are affected and needs a reason.
  if (before !== null && before.levelId !== value.levelId && !reason) {
    const holders = (await usageOf(ctx, 'job', [row.id], input.validFrom)).reduce((sum, finding) => sum + finding.count, 0);
    if (holders > 0) throw refuse('domain_rule_violated', 'job_level_change_needs_reason', ['reason'], { count: String(holders) });
  }
  const keys: AuditField[] = [];
  if (code !== row.code) keys.push({ column: orgJob.code, from: row.code, to: code });
  if ((entity?.id ?? null) !== row.legalEntityId) keys.push({ column: orgJob.legalEntityId, from: row.legalEntityId, to: entity?.id ?? null });
  if (keys.length > 0) {
    await recordAuditEvent(ctx, {
      action: 'org.job.changed',
      subject: { kind: orgJobKind, id: row.id, ...(entity ? { legalEntityId: entity.id } : {}) },
      changes: [{ table: orgJob, id: row.id, fields: keys }],
    });
  }
  await ctx.tx.update(orgJob)
    .set({ code, legalEntityId: entity?.id ?? null, version: sql`${orgJob.version} + 1` })
    .where(eq(orgJob.id, row.id));
  if (kind === 'correction') await jobTimeline.correct(ctx, { subjectId: row.id, from: input.validFrom, value, reason: reason!, ...originOf(input) });
  else await jobTimeline.change(ctx, { subjectId: row.id, from: input.validFrom, value, ...(reason ? { reason } : {}), ...originOf(input) });
  return detailOf(ctx, row.id, input.validFrom);
});

/** Stops offering a Job from `on`; refused while anything points at it on or after that date. */
export const deactivateJob = defineCommand('org.deactivateJob', async (ctx, input: { id: Id; on: LocalDate; reason?: string | null }): Promise<JobDetail> => {
  const row = await findJob(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  if (row.deactivatedOn !== null) throw refuse('domain_rule_violated', 'job_already_deactivated', null);
  const history = await jobTimeline.history(ctx, { subjectId: row.id });
  if (history.knownFrom !== null && input.on <= history.knownFrom) throw refuse('domain_rule_violated', 'before_job_start', ['on'], { from: history.knownFrom });
  await refuseWhileUsed(ctx, 'job', row.id, input.on);
  await ctx.tx.update(orgJob).set({ deactivatedOn: input.on, version: sql`${orgJob.version} + 1` }).where(eq(orgJob.id, row.id));
  const reason = optionalText(input.reason);
  await recordAuditEvent(ctx, {
    action: 'org.job.deactivated',
    subject: { kind: orgJobKind, id: row.id, ...(row.legalEntityId ? { legalEntityId: row.legalEntityId } : {}) },
    ...(reason ? { reason } : {}),
    changes: [{ table: orgJob, id: row.id, fields: [{ column: orgJob.deactivatedOn, from: null, to: input.on }] }],
  });
  return detailOf(ctx, row.id, LocalDate.addDays(input.on, -1));
});

// ---------------------------------------------------------------------------------------------
// Queries

function viewOf(row: JobRow, entities: Map<Id, EntityFacts>, on: LocalDate, value: JobValue, interval: { from: LocalDate; to: LocalDate | null }, later: LocalDate[]): JobView {
  if (row.deactivatedOn !== null && row.deactivatedOn > on) later.push(row.deactivatedOn);
  return {
    id: row.id,
    code: row.code,
    legalEntityId: row.legalEntityId,
    legalEntityName: row.legalEntityId ? entities.get(row.legalEntityId)?.name ?? null : null,
    deactivatedOn: row.deactivatedOn,
    active: row.deactivatedOn === null || on < row.deactivatedOn,
    on,
    from: interval.from,
    to: interval.to,
    nextChangeOn: later.sort()[0] ?? null,
    version: row.version,
    ...valueOf(value),
  };
}

async function detailOf(ctx: OperationContext, id: Id, on: LocalDate): Promise<JobDetail> {
  const row = await findJob(ctx, id);
  const entities = await entitiesById(ctx);
  const history = await jobTimeline.history(ctx, { subjectId: id });
  const today = structureToday(ctx);
  const reading = history.rows.find(entry => entry.from <= on && (entry.to === null || on < entry.to));
  const later = history.rows.filter(entry => entry.from > on).map(entry => entry.from);
  return {
    id: row.id,
    code: row.code,
    legalEntityId: row.legalEntityId,
    legalEntityName: row.legalEntityId ? entities.get(row.legalEntityId)?.name ?? null : null,
    deactivatedOn: row.deactivatedOn,
    version: row.version,
    on,
    current: reading ? viewOf(row, entities, on, reading.value, reading, later) : null,
    knownFrom: history.knownFrom,
    history: history.rows.map(entry => ({
      ...valueOf(entry.value),
      from: entry.from,
      to: entry.to,
      kind: entry.kind,
      reason: entry.reason,
      recordedAt: entry.recordedAt,
      scheduled: entry.from > today,
    })),
  };
}

/** One Job on a date (today by default), with the whole history of its versions. */
export const getJob = defineQuery('org.job', async (ctx, input: { id: Id; on?: LocalDate | null }): Promise<JobDetail> =>
  detailOf(ctx, input.id, input.on ?? structureToday(ctx)),
);

/**
 * The Job catalogue on a date (today by default), by title: the Jobs offered then unless
 * `includeInactive`; for a Legal Entity, its own and unrestricted Jobs; `usableAsFunction` keeps
 * only the Jobs a Function may reference; `internallyVisible` keeps only the Jobs whose version on
 * that date is visible to the Organization's people (`true`) or hidden from them (`false`).
 */
export const listJobs = defineQuery('org.jobs', async (ctx, input: {
  on?: LocalDate | null;
  legalEntityId?: Id | null;
  usableAsFunction?: boolean;
  includeInactive?: boolean;
  internallyVisible?: boolean | null;
}): Promise<JobView[]> => {
  const on = input.on ?? structureToday(ctx);
  const rows = await ctx.tx.select().from(orgJob).where(eq(orgJob.organizationId, ctx.organization.id)).orderBy(asc(orgJob.code));
  const entities = await entitiesById(ctx);
  const readings = await jobTimeline.atMany(ctx, { subjectIds: rows.map(row => row.id), date: on });
  const later = new Map<Id, LocalDate[]>();
  if (rows.length > 0) {
    const versions = await ctx.tx.select({ subjectId: orgJobVersion.subjectId, from: orgJobVersion.validFrom }).from(orgJobVersion)
      .where(and(eq(orgJobVersion.organizationId, ctx.organization.id), isNull(orgJobVersion.supersededAt), gt(orgJobVersion.validFrom, on)));
    for (const version of versions) later.set(version.subjectId, [...(later.get(version.subjectId) ?? []), version.from]);
  }
  const views: JobView[] = [];
  for (const row of rows) {
    const reading = readings.get(row.id);
    if (!reading || reading.state !== 'known') continue;
    views.push(viewOf(row, entities, on, reading.value, reading, [...(later.get(row.id) ?? [])]));
  }
  return views
    .filter(view => input.includeInactive || view.active)
    .filter(view => !input.legalEntityId || view.legalEntityId === null || view.legalEntityId === input.legalEntityId)
    .filter(view => !input.usableAsFunction || view.usableAsFunction)
    .filter(view => input.internallyVisible === undefined || input.internallyVisible === null || view.internallyVisible === input.internallyVisible)
    .sort((a, b) => a.title.localeCompare(b.title));
});

export interface PackAttributeSchema {
  readonly pack: string;
  /** The Legal Entities the pack serves. */
  readonly legalEntities: readonly { readonly id: Id; readonly name: string }[];
  readonly schema: AttributeSchema;
}

/** The Job attribute schema of every pack in use on a date (today by default), for the Job form. */
export const jobAttributeSchemas = defineQuery('org.jobAttributeSchemas', async (ctx, input: { on?: LocalDate | null }): Promise<{ on: LocalDate; packs: PackAttributeSchema[] }> => {
  const on = input.on ?? structureToday(ctx);
  const entities = [...(await entitiesById(ctx)).values()];
  const packs = packsInUse(new Map(entities.map(entity => [entity.id, entity])));
  return {
    on,
    packs: [...packs].map(([pack, holder]) => ({
      pack,
      legalEntities: entities.filter(entity => entity.pack === pack).map(entity => ({ id: entity.id, name: entity.name })),
      schema: schemaFor(holder, on),
    })),
  };
});
