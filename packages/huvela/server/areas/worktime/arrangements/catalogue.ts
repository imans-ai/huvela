/**
 * The Organization's working-time catalogue: Shift Templates, Work Schedules and Crews. Settings
 * records, not facts about a person: routes check the Host Permission (`huvela.time.configure` to
 * change, `huvela.time.view` or `huvela.self.use` to read) and the access kernel has nothing to
 * decide.
 *
 * - `saveShiftTemplate` and `saveSchedule` create the record with version 1, and on an edit add an
 *   immutable version when the content changed: an Arrangement pins a schedule version, and a
 *   schedule version pins template versions, so an edit never rewrites a past Expected Day.
 * - A schedule's kind never changes; a pattern's cycle is given as template ids and stored as the
 *   templates' current versions.
 * - `saveCrew` checks the Establishment through the structure kernel.
 * - `workingTimeCatalogue` is the settings page's read; `scheduleChoices` the Movement step's.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import { type AuditField, recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { getEstablishment, getLegalEntity } from '../../../kernel/structure';
import { type LocalDate, LocalTime } from '../../../kernel/time';
import { crewKind, refuse, scheduleKind, shiftTemplateKind } from './kinds';
import {
  type ScheduleContent, type ScheduleKind, type ShapeIssue, type ShiftTemplateContent, checkSchedule, checkTemplate, templateSeconds, templatesOf,
  weeklySeconds,
} from './domain/schedules';
import { worktimeCrew, worktimeSchedule, worktimeScheduleVersion, worktimeShiftTemplate, worktimeShiftTemplateVersion } from './schema';

const CODE = /^[a-z0-9][a-z0-9_-]{0,39}$/;

function code(value: string): string {
  const cleaned = value.trim().toLowerCase();
  if (!CODE.test(cleaned)) throw refuse('invalid_input', 'code_format', ['code']);
  return cleaned;
}

function name(value: string): string {
  const cleaned = value.trim();
  if (cleaned.length === 0 || cleaned.length > 120) throw refuse('invalid_input', 'name_required', ['name']);
  return cleaned;
}

function refuseShape(issues: readonly ShapeIssue[], prefix: string): void {
  const [first] = issues;
  if (first) throw refuse('invalid_input', first.rule, [prefix, ...first.field]);
}

/** JSON with sorted keys: a jsonb column gives keys back in its own order. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

const sameJson = (a: unknown, b: unknown) => canonical(a) === canonical(b);

// ---------------------------------------------------------------------------------------------
// Shift Templates

export interface ShiftTemplateInput {
  readonly id?: Id;
  readonly code: string;
  readonly name: string;
  readonly content: ShiftTemplateContent;
  readonly active?: boolean;
}

export interface ShiftTemplateView {
  readonly id: Id;
  readonly code: string;
  readonly name: string;
  readonly active: boolean;
  readonly version: number;
  readonly currentVersionId: Id | null;
  readonly number: number;
  readonly content: ShiftTemplateContent | null;
  readonly contractualSeconds: number;
}

async function findTemplate(ctx: OperationContext, id: Id, lock = false) {
  const query = ctx.tx.select().from(worktimeShiftTemplate)
    .where(and(eq(worktimeShiftTemplate.organizationId, ctx.organization.id), eq(worktimeShiftTemplate.id, id)))
    .limit(1);
  const [row] = lock ? await query.for('update') : await query;
  if (!row) throw refuse('not_found', 'template_not_found', ['id']);
  return row;
}

type CatalogueTable = 'template' | 'schedule' | 'crew';

/** The record of the Organization that already holds a code, if any. */
async function holderOf(ctx: OperationContext, table: CatalogueTable, value: string): Promise<Id | null> {
  const organizationId = ctx.organization.id;
  if (table === 'template') {
    const [row] = await ctx.tx.select({ id: worktimeShiftTemplate.id }).from(worktimeShiftTemplate)
      .where(and(eq(worktimeShiftTemplate.organizationId, organizationId), eq(worktimeShiftTemplate.code, value)));
    return row?.id ?? null;
  }
  if (table === 'schedule') {
    const [row] = await ctx.tx.select({ id: worktimeSchedule.id }).from(worktimeSchedule)
      .where(and(eq(worktimeSchedule.organizationId, organizationId), eq(worktimeSchedule.code, value)));
    return row?.id ?? null;
  }
  const [row] = await ctx.tx.select({ id: worktimeCrew.id }).from(worktimeCrew)
    .where(and(eq(worktimeCrew.organizationId, organizationId), eq(worktimeCrew.code, value)));
  return row?.id ?? null;
}

async function refuseDuplicate(ctx: OperationContext, table: CatalogueTable, value: string, except: Id | null): Promise<void> {
  const taken = await holderOf(ctx, table, value);
  if (taken !== null && taken !== except) throw refuse('domain_rule_violated', 'duplicate_code', ['code'], { code: value });
}

async function addTemplateVersion(ctx: CommandContext, templateId: Id, number: number, content: ShiftTemplateContent): Promise<Id> {
  const id = newId();
  await ctx.tx.insert(worktimeShiftTemplateVersion).values({
    id,
    organizationId: ctx.organization.id,
    templateId,
    number,
    content,
    contractualSeconds: templateSeconds(content),
  });
  return id;
}

async function templateView(ctx: OperationContext, id: Id): Promise<ShiftTemplateView> {
  const row = await findTemplate(ctx, id);
  const [current] = row.currentVersionId
    ? await ctx.tx.select().from(worktimeShiftTemplateVersion)
        .where(and(eq(worktimeShiftTemplateVersion.organizationId, ctx.organization.id), eq(worktimeShiftTemplateVersion.id, row.currentVersionId)))
    : [];
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    active: row.active,
    version: row.version,
    currentVersionId: row.currentVersionId,
    number: current?.number ?? 0,
    content: current?.content ?? null,
    contractualSeconds: current?.contractualSeconds ?? 0,
  };
}

/** Creates a Shift Template, or saves a new version of one (send `If-Match`). */
export const saveShiftTemplate = defineCommand('worktime.saveShiftTemplate', async (ctx, input: ShiftTemplateInput): Promise<ShiftTemplateView> => {
  const value = code(input.code);
  const label = name(input.name);
  refuseShape(checkTemplate(input.content), 'content');
  if (!input.id) return templateView(ctx, await createTemplate(ctx, input));
  const row = await findTemplate(ctx, input.id, true);
  ctx.expectVersion(row.version);
  if (value !== row.code) await refuseDuplicate(ctx, 'template', value, row.id);
  const [current] = row.currentVersionId
    ? await ctx.tx.select().from(worktimeShiftTemplateVersion).where(and(eq(worktimeShiftTemplateVersion.organizationId, ctx.organization.id), eq(worktimeShiftTemplateVersion.id, row.currentVersionId)))
    : [];
  let currentVersionId = row.currentVersionId;
  const fields: AuditField[] = [];
  if (!current || !sameJson(current.content, input.content)) {
    currentVersionId = await addTemplateVersion(ctx, row.id, (current?.number ?? 0) + 1, input.content);
    fields.push({ column: worktimeShiftTemplate.currentVersionId, from: row.currentVersionId, to: currentVersionId });
  }
  if (value !== row.code) fields.push({ column: worktimeShiftTemplate.code, from: row.code, to: value });
  if (label !== row.name) fields.push({ column: worktimeShiftTemplate.name, from: row.name, to: label });
  const active = input.active ?? row.active;
  if (active !== row.active) fields.push({ column: worktimeShiftTemplate.active, from: row.active, to: active });
  if (fields.length > 0) {
    await ctx.tx.update(worktimeShiftTemplate)
      .set({ code: value, name: label, active, currentVersionId, version: row.version + 1 })
      .where(and(eq(worktimeShiftTemplate.organizationId, ctx.organization.id), eq(worktimeShiftTemplate.id, row.id)));
    await recordAuditEvent(ctx, { action: 'worktime.shift_template.changed', subject: { kind: shiftTemplateKind, id: row.id }, changes: [{ table: worktimeShiftTemplate, id: row.id, fields }, ...(currentVersionId !== row.currentVersionId && currentVersionId !== null ? [{ table: worktimeShiftTemplateVersion, id: currentVersionId, fields: [worktimeShiftTemplateVersion.number, worktimeShiftTemplateVersion.content] }] : [])] });
  }
  else {
    await recordAuditEvent(ctx, { action: 'worktime.shift_template.saved_unchanged', subject: { kind: shiftTemplateKind, id: row.id } });
  }
  return templateView(ctx, row.id);
});

// ---------------------------------------------------------------------------------------------
// Work Schedules

/** A schedule's content as a form sends it: a pattern's cycle names templates, not versions. */
export type ScheduleContentInput
  = | { readonly kind: 'pattern'; readonly cycle: readonly (Id | null)[] }
    | { readonly kind: 'flexible'; readonly targets: readonly number[]; readonly coreWindow: { readonly from: LocalTime; readonly to: LocalTime } | null }
    | { readonly kind: 'rostered' }
    | { readonly kind: 'as_worked' };

export interface ScheduleInput {
  readonly id?: Id;
  readonly code: string;
  readonly name: string;
  readonly legalEntityId?: Id | null;
  readonly content: ScheduleContentInput;
  readonly active?: boolean;
}

export interface ScheduleDayView {
  /** The template, `null` for a rest day. */
  readonly templateId: Id | null;
  readonly templateVersionId: Id | null;
  readonly templateName: string | null;
  /** Whether the template has a newer version than the one this schedule version pins. */
  readonly outdated: boolean;
}

export interface ScheduleView {
  readonly id: Id;
  readonly code: string;
  readonly name: string;
  readonly kind: ScheduleKind;
  readonly legalEntityId: Id | null;
  readonly active: boolean;
  readonly builtin: string | null;
  readonly version: number;
  readonly currentVersionId: Id | null;
  readonly number: number;
  readonly content: ScheduleContent | null;
  readonly weeklySeconds: number | null;
  readonly cycle: readonly ScheduleDayView[];
}

async function findSchedule(ctx: OperationContext, id: Id, lock = false) {
  const query = ctx.tx.select().from(worktimeSchedule)
    .where(and(eq(worktimeSchedule.organizationId, ctx.organization.id), eq(worktimeSchedule.id, id)))
    .limit(1);
  const [row] = lock ? await query.for('update') : await query;
  if (!row) throw refuse('not_found', 'schedule_not_found', ['id']);
  return row;
}

/** The current version of each template named, refused when one is unknown or inactive. */
async function currentTemplateVersions(ctx: OperationContext, templateIds: readonly Id[]): Promise<Map<Id, { versionId: Id; content: ShiftTemplateContent }>> {
  const ids = [...new Set(templateIds)];
  if (ids.length === 0) return new Map();
  const rows = await ctx.tx.select({ id: worktimeShiftTemplate.id, active: worktimeShiftTemplate.active, versionId: worktimeShiftTemplateVersion.id, content: worktimeShiftTemplateVersion.content })
    .from(worktimeShiftTemplate)
    .innerJoin(worktimeShiftTemplateVersion, and(
      eq(worktimeShiftTemplateVersion.organizationId, worktimeShiftTemplate.organizationId),
      eq(worktimeShiftTemplateVersion.id, worktimeShiftTemplate.currentVersionId),
    ))
    .where(and(eq(worktimeShiftTemplate.organizationId, ctx.organization.id), inArray(worktimeShiftTemplate.id, ids)));
  const found = new Map(rows.filter(row => row.active).map(row => [row.id, { versionId: row.versionId, content: row.content }]));
  ids.forEach((id) => {
    if (!found.has(id)) throw refuse('domain_rule_violated', 'unknown_template', ['content', 'cycle'], { id });
  });
  return found;
}

/** Turns a form's content into a version's content, with the templates it pins. */
async function versionContent(ctx: OperationContext, input: ScheduleContentInput): Promise<{ content: ScheduleContent; templates: Map<Id, ShiftTemplateContent> }> {
  if (input.kind !== 'pattern') return { content: input, templates: new Map() };
  const current = await currentTemplateVersions(ctx, input.cycle.filter((entry): entry is Id => entry !== null));
  const content: ScheduleContent = { kind: 'pattern', cycle: input.cycle.map(entry => (entry === null ? null : current.get(entry)!.versionId)) };
  const templates = new Map([...current.values()].map(item => [item.versionId, item.content]));
  return { content, templates };
}

async function addScheduleVersion(ctx: CommandContext, scheduleId: Id, number: number, content: ScheduleContent, templates: ReadonlyMap<Id, ShiftTemplateContent>): Promise<Id> {
  refuseShape(checkSchedule(content, new Set(templates.keys())), 'content');
  const id = newId();
  await ctx.tx.insert(worktimeScheduleVersion).values({
    id,
    organizationId: ctx.organization.id,
    scheduleId,
    number,
    content,
    weeklySeconds: weeklySeconds(content, templates),
  });
  return id;
}

/** The schedule records and their current versions, with the templates their cycles name. */
async function scheduleViews(ctx: OperationContext, ids: readonly Id[] | null): Promise<ScheduleView[]> {
  const rows = await ctx.tx.select().from(worktimeSchedule)
    .where(and(eq(worktimeSchedule.organizationId, ctx.organization.id), ...(ids ? [inArray(worktimeSchedule.id, [...ids])] : [])))
    .orderBy(asc(worktimeSchedule.name));
  const versionIds = rows.map(row => row.currentVersionId).filter((id): id is Id => id !== null);
  const versions = versionIds.length === 0
    ? []
    : await ctx.tx.select().from(worktimeScheduleVersion)
        .where(and(eq(worktimeScheduleVersion.organizationId, ctx.organization.id), inArray(worktimeScheduleVersion.id, versionIds)));
  const byId = new Map(versions.map(version => [version.id, version]));
  const pinned = [...new Set(versions.flatMap(version => templatesOf(version.content)))];
  const templateRows = pinned.length === 0
    ? []
    : await ctx.tx.select({ versionId: worktimeShiftTemplateVersion.id, templateId: worktimeShiftTemplate.id, name: worktimeShiftTemplate.name, current: worktimeShiftTemplate.currentVersionId })
        .from(worktimeShiftTemplateVersion)
        .innerJoin(worktimeShiftTemplate, and(eq(worktimeShiftTemplate.organizationId, worktimeShiftTemplateVersion.organizationId), eq(worktimeShiftTemplate.id, worktimeShiftTemplateVersion.templateId)))
        .where(and(eq(worktimeShiftTemplateVersion.organizationId, ctx.organization.id), inArray(worktimeShiftTemplateVersion.id, pinned)));
  const templates = new Map(templateRows.map(row => [row.versionId, row]));
  return rows.map((row) => {
    const version = row.currentVersionId ? byId.get(row.currentVersionId) : undefined;
    const content = version?.content ?? null;
    const cycle: ScheduleDayView[] = content?.kind === 'pattern'
      ? content.cycle.map((entry) => {
          const template = entry === null ? undefined : templates.get(entry);
          return {
            templateId: template?.templateId ?? null,
            templateVersionId: entry,
            templateName: template?.name ?? null,
            outdated: template !== undefined && template.current !== entry,
          };
        })
      : [];
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      kind: row.kind,
      legalEntityId: row.legalEntityId,
      active: row.active,
      builtin: row.builtin,
      version: row.version,
      currentVersionId: row.currentVersionId,
      number: version?.number ?? 0,
      content,
      weeklySeconds: version?.weeklySeconds ?? null,
      cycle,
    };
  });
}

async function scheduleView(ctx: OperationContext, id: Id): Promise<ScheduleView> {
  const [view] = await scheduleViews(ctx, [id]);
  if (!view) throw refuse('not_found', 'schedule_not_found', ['id']);
  return view;
}

/**
 * Creates a Work Schedule, inside a command (the reference default and the demo call it too).
 * `builtin` marks the reference default a hire falls back to.
 */
export async function createSchedule(ctx: CommandContext, input: ScheduleInput & { builtin?: string | null; newId?: Id }): Promise<Id> {
  const value = code(input.code);
  if (input.legalEntityId) await getLegalEntity(ctx, { id: input.legalEntityId });
  await refuseDuplicate(ctx, 'schedule', value, null);
  const { content, templates } = await versionContent(ctx, input.content);
  const id = input.newId ?? newId();
  await ctx.tx.insert(worktimeSchedule).values({
    id,
    organizationId: ctx.organization.id,
    code: value,
    name: name(input.name),
    kind: content.kind,
    legalEntityId: input.legalEntityId ?? null,
    active: input.active ?? true,
    builtin: input.builtin ?? null,
  });
  const versionId = await addScheduleVersion(ctx, id, 1, content, templates);
  await ctx.tx.update(worktimeSchedule).set({ currentVersionId: versionId }).where(and(eq(worktimeSchedule.organizationId, ctx.organization.id), eq(worktimeSchedule.id, id)));
  await recordAuditEvent(ctx, {
    action: 'worktime.schedule.created',
    subject: { kind: scheduleKind, id, ...(input.legalEntityId ? { legalEntityId: input.legalEntityId } : {}) },
    changes: [
      { table: worktimeSchedule, id, fields: [worktimeSchedule.code, worktimeSchedule.name, worktimeSchedule.kind, worktimeSchedule.currentVersionId] },
      { table: worktimeScheduleVersion, id: versionId, fields: [worktimeScheduleVersion.number, worktimeScheduleVersion.content] },
    ],
  });
  return id;
}

/** Creates a Shift Template inside a command (the reference default and the demo call it). */
export async function createTemplate(ctx: CommandContext, input: ShiftTemplateInput & { newId?: Id }): Promise<Id> {
  const value = code(input.code);
  refuseShape(checkTemplate(input.content), 'content');
  await refuseDuplicate(ctx, 'template', value, null);
  const id = input.newId ?? newId();
  await ctx.tx.insert(worktimeShiftTemplate).values({ id, organizationId: ctx.organization.id, code: value, name: name(input.name), active: input.active ?? true });
  const versionId = await addTemplateVersion(ctx, id, 1, input.content);
  await ctx.tx.update(worktimeShiftTemplate).set({ currentVersionId: versionId }).where(and(eq(worktimeShiftTemplate.organizationId, ctx.organization.id), eq(worktimeShiftTemplate.id, id)));
  await recordAuditEvent(ctx, {
    action: 'worktime.shift_template.created',
    subject: { kind: shiftTemplateKind, id },
    changes: [
      { table: worktimeShiftTemplate, id, fields: [worktimeShiftTemplate.code, worktimeShiftTemplate.name, worktimeShiftTemplate.currentVersionId] },
      { table: worktimeShiftTemplateVersion, id: versionId, fields: [worktimeShiftTemplateVersion.number, worktimeShiftTemplateVersion.content] },
    ],
  });
  return id;
}

/** Creates a Work Schedule, or saves a new version of one (send `If-Match`). The kind never changes. */
export const saveSchedule = defineCommand('worktime.saveSchedule', async (ctx, input: ScheduleInput): Promise<ScheduleView> => {
  if (!input.id) return scheduleView(ctx, await createSchedule(ctx, input));
  const row = await findSchedule(ctx, input.id, true);
  ctx.expectVersion(row.version);
  if (input.content.kind !== row.kind) throw refuse('domain_rule_violated', 'kind_fixed', ['content', 'kind']);
  const value = code(input.code);
  const label = name(input.name);
  if (value !== row.code) await refuseDuplicate(ctx, 'schedule', value, row.id);
  const [current] = row.currentVersionId
    ? await ctx.tx.select().from(worktimeScheduleVersion).where(and(eq(worktimeScheduleVersion.organizationId, ctx.organization.id), eq(worktimeScheduleVersion.id, row.currentVersionId)))
    : [];
  const { content, templates } = await versionContent(ctx, input.content);
  let currentVersionId = row.currentVersionId;
  const fields: AuditField[] = [];
  if (!current || !sameJson(current.content, content)) {
    currentVersionId = await addScheduleVersion(ctx, row.id, (current?.number ?? 0) + 1, content, templates);
    fields.push({ column: worktimeSchedule.currentVersionId, from: row.currentVersionId, to: currentVersionId });
  }
  if (value !== row.code) fields.push({ column: worktimeSchedule.code, from: row.code, to: value });
  if (label !== row.name) fields.push({ column: worktimeSchedule.name, from: row.name, to: label });
  const legalEntityId = input.legalEntityId === undefined ? row.legalEntityId : input.legalEntityId;
  if (legalEntityId !== row.legalEntityId && legalEntityId !== null) await getLegalEntity(ctx, { id: legalEntityId });
  if (legalEntityId !== row.legalEntityId) fields.push({ column: worktimeSchedule.legalEntityId, from: row.legalEntityId, to: legalEntityId });
  const active = input.active ?? row.active;
  if (active !== row.active) {
    if (!active && row.builtin !== null) throw refuse('domain_rule_violated', 'builtin_stays_active', ['active']);
    fields.push({ column: worktimeSchedule.active, from: row.active, to: active });
  }
  if (fields.length > 0) {
    await ctx.tx.update(worktimeSchedule)
      .set({ code: value, name: label, legalEntityId, active, currentVersionId, version: row.version + 1 })
      .where(and(eq(worktimeSchedule.organizationId, ctx.organization.id), eq(worktimeSchedule.id, row.id)));
    await recordAuditEvent(ctx, { action: 'worktime.schedule.changed', subject: { kind: scheduleKind, id: row.id }, changes: [{ table: worktimeSchedule, id: row.id, fields }, ...(currentVersionId !== row.currentVersionId && currentVersionId !== null ? [{ table: worktimeScheduleVersion, id: currentVersionId, fields: [worktimeScheduleVersion.number, worktimeScheduleVersion.content] }] : [])] });
  }
  else {
    await recordAuditEvent(ctx, { action: 'worktime.schedule.saved_unchanged', subject: { kind: scheduleKind, id: row.id } });
  }
  return scheduleView(ctx, row.id);
});

// ---------------------------------------------------------------------------------------------
// Crews

export interface CrewInput {
  readonly id?: Id;
  readonly establishmentId: Id;
  readonly code: string;
  readonly name: string;
  readonly anchorDate: LocalDate;
  readonly activeFrom: LocalDate;
  readonly activeUntil?: LocalDate | null;
  readonly rosterVisible?: boolean;
}

export interface CrewView {
  readonly id: Id;
  readonly establishmentId: Id;
  readonly establishmentName: string | null;
  readonly code: string;
  readonly name: string;
  readonly anchorDate: LocalDate;
  readonly activeFrom: LocalDate;
  readonly activeUntil: LocalDate | null;
  readonly rosterVisible: boolean;
  readonly version: number;
}

async function findCrew(ctx: OperationContext, id: Id, lock = false) {
  const query = ctx.tx.select().from(worktimeCrew)
    .where(and(eq(worktimeCrew.organizationId, ctx.organization.id), eq(worktimeCrew.id, id)))
    .limit(1);
  const [row] = lock ? await query.for('update') : await query;
  if (!row) throw refuse('not_found', 'crew_not_found', ['id']);
  return row;
}

function crewViewOf(row: typeof worktimeCrew.$inferSelect, establishmentName: string | null): CrewView {
  return {
    id: row.id,
    establishmentId: row.establishmentId,
    establishmentName,
    code: row.code,
    name: row.name,
    anchorDate: row.anchorDate,
    activeFrom: row.activeFrom,
    activeUntil: row.activeUntil,
    rosterVisible: row.rosterVisible,
    version: row.version,
  };
}

/** Creates a Crew inside a command (the demo calls it too). */
export async function createCrew(ctx: CommandContext, input: CrewInput & { newId?: Id }): Promise<Id> {
  await getEstablishment(ctx, { id: input.establishmentId });
  const value = code(input.code);
  await refuseDuplicate(ctx, 'crew', value, null);
  if (input.activeUntil && input.activeUntil <= input.activeFrom) throw refuse('invalid_input', 'crew_dates', ['activeUntil']);
  const id = input.newId ?? newId();
  await ctx.tx.insert(worktimeCrew).values({
    id,
    organizationId: ctx.organization.id,
    establishmentId: input.establishmentId,
    code: value,
    name: name(input.name),
    anchorDate: input.anchorDate,
    activeFrom: input.activeFrom,
    activeUntil: input.activeUntil ?? null,
    rosterVisible: input.rosterVisible ?? true,
  });
  await recordAuditEvent(ctx, { action: 'worktime.crew.created', subject: { kind: crewKind, id }, changes: [{ table: worktimeCrew, id, fields: [worktimeCrew.code, worktimeCrew.name, worktimeCrew.establishmentId, worktimeCrew.anchorDate] }] });
  return id;
}

/**
 * Creates a Crew, or changes one (send `If-Match`). Changing the anchor moves every member's
 * rotation from now on and in the past: the change is audited with both dates, and the results
 * group dirties the members' open days.
 */
export const saveCrew = defineCommand('worktime.saveCrew', async (ctx, input: CrewInput): Promise<CrewView> => {
  if (!input.id) {
    const id = await createCrew(ctx, input);
    const establishment = await getEstablishment(ctx, { id: input.establishmentId });
    return crewViewOf(await findCrew(ctx, id), establishment.attributes?.name ?? establishment.registrationFormatted);
  }
  const row = await findCrew(ctx, input.id, true);
  ctx.expectVersion(row.version);
  const establishment = await getEstablishment(ctx, { id: input.establishmentId });
  const value = code(input.code);
  if (value !== row.code) await refuseDuplicate(ctx, 'crew', value, row.id);
  const activeUntil = input.activeUntil ?? null;
  if (activeUntil && activeUntil <= input.activeFrom) throw refuse('invalid_input', 'crew_dates', ['activeUntil']);
  const next = {
    establishmentId: input.establishmentId,
    code: value,
    name: name(input.name),
    anchorDate: input.anchorDate,
    activeFrom: input.activeFrom,
    activeUntil,
    rosterVisible: input.rosterVisible ?? row.rosterVisible,
  };
  const fields: AuditField[] = (Object.keys(next) as (keyof typeof next)[])
    .filter(key => next[key] !== row[key])
    .map(key => ({ column: worktimeCrew[key], from: row[key], to: next[key] }));
  if (fields.length > 0) {
    await ctx.tx.update(worktimeCrew).set({ ...next, version: row.version + 1 }).where(and(eq(worktimeCrew.organizationId, ctx.organization.id), eq(worktimeCrew.id, row.id)));
    await recordAuditEvent(ctx, { action: 'worktime.crew.changed', subject: { kind: crewKind, id: row.id }, changes: [{ table: worktimeCrew, id: row.id, fields }] });
  }
  else {
    await recordAuditEvent(ctx, { action: 'worktime.crew.saved_unchanged', subject: { kind: crewKind, id: row.id } });
  }
  return crewViewOf(await findCrew(ctx, row.id), establishment.attributes?.name ?? establishment.registrationFormatted);
});

// ---------------------------------------------------------------------------------------------
// Reads

export interface WorkingTimeCatalogue {
  readonly schedules: readonly ScheduleView[];
  readonly templates: readonly ShiftTemplateView[];
  readonly crews: readonly CrewView[];
}

/** Everything the schedules page shows: schedules, templates and Crews, active or not. */
export const workingTimeCatalogue = defineQuery('worktime.catalogue', async (ctx, _input: Record<string, never>): Promise<WorkingTimeCatalogue> => {
  const schedules = await scheduleViews(ctx, null);
  const templateRows = await ctx.tx.select({ id: worktimeShiftTemplate.id }).from(worktimeShiftTemplate)
    .where(eq(worktimeShiftTemplate.organizationId, ctx.organization.id))
    .orderBy(asc(worktimeShiftTemplate.name));
  const templates: ShiftTemplateView[] = [];
  for (const row of templateRows) templates.push(await templateView(ctx, row.id));
  const crewRows = await ctx.tx.select().from(worktimeCrew).where(eq(worktimeCrew.organizationId, ctx.organization.id)).orderBy(asc(worktimeCrew.name));
  const names = new Map<Id, string | null>();
  for (const id of new Set(crewRows.map(row => row.establishmentId))) {
    try {
      const establishment = await getEstablishment(ctx, { id });
      names.set(id, establishment.attributes?.name ?? establishment.registrationFormatted);
    }
    catch {
      names.set(id, null);
    }
  }
  return { schedules, templates, crews: crewRows.map(row => crewViewOf(row, names.get(row.establishmentId) ?? null)) };
});

export interface ScheduleChoice {
  readonly id: Id;
  readonly name: string;
  readonly kind: ScheduleKind;
  readonly weeklySeconds: number | null;
  readonly builtin: boolean;
}

export interface CrewChoice {
  readonly id: Id;
  readonly name: string;
  readonly establishmentId: Id;
  readonly anchorDate: LocalDate;
}

/** What the Movement step offers: active schedules usable by the Legal Entity, active Crews (of the Establishment when one is given). */
export const scheduleChoices = defineQuery('worktime.scheduleChoices', async (ctx, input: { legalEntityId?: Id | null; establishmentId?: Id | null }): Promise<{ schedules: readonly ScheduleChoice[]; crews: readonly CrewChoice[] }> => {
  const schedules = (await scheduleViews(ctx, null))
    .filter(view => view.active && (view.legalEntityId === null || !input.legalEntityId || view.legalEntityId === input.legalEntityId))
    .map(view => ({ id: view.id, name: view.name, kind: view.kind, weeklySeconds: view.weeklySeconds, builtin: view.builtin !== null }));
  const crewRows = await ctx.tx.select().from(worktimeCrew).where(and(
    eq(worktimeCrew.organizationId, ctx.organization.id),
    ...(input.establishmentId ? [eq(worktimeCrew.establishmentId, input.establishmentId)] : []),
  ));
  return {
    schedules,
    crews: crewRows.filter(row => row.activeUntil === null).map(row => ({ id: row.id, name: row.name, establishmentId: row.establishmentId, anchorDate: row.anchorDate })),
  };
});

// ---------------------------------------------------------------------------------------------
// What the fact group, the Expected Day and the reference default read and make

/** A schedule version with what the fact group checks about its schedule. */
export interface ScheduleVersionFound {
  readonly scheduleId: Id;
  readonly name: string;
  readonly versionId: Id;
  readonly versionNumber: number;
  readonly content: ScheduleContent;
  readonly legalEntityId: Id | null;
  readonly active: boolean;
}

/** A schedule version by its id, the current version of a schedule, or the current version of the built-in one. */
export async function findScheduleVersion(ctx: OperationContext, where: { versionId?: Id; scheduleId?: Id; builtin?: string }): Promise<ScheduleVersionFound | null> {
  const conditions = [eq(worktimeSchedule.organizationId, ctx.organization.id)];
  if (where.scheduleId) conditions.push(eq(worktimeSchedule.id, where.scheduleId));
  if (where.builtin) conditions.push(eq(worktimeSchedule.builtin, where.builtin));
  const join = where.versionId
    ? and(eq(worktimeScheduleVersion.organizationId, worktimeSchedule.organizationId), eq(worktimeScheduleVersion.scheduleId, worktimeSchedule.id), eq(worktimeScheduleVersion.id, where.versionId))
    : and(eq(worktimeScheduleVersion.organizationId, worktimeSchedule.organizationId), eq(worktimeScheduleVersion.id, worktimeSchedule.currentVersionId));
  const [row] = await ctx.tx.select({
    scheduleId: worktimeSchedule.id,
    name: worktimeSchedule.name,
    versionId: worktimeScheduleVersion.id,
    versionNumber: worktimeScheduleVersion.number,
    content: worktimeScheduleVersion.content,
    legalEntityId: worktimeSchedule.legalEntityId,
    active: worktimeSchedule.active,
  })
    .from(worktimeSchedule)
    .innerJoin(worktimeScheduleVersion, join)
    .where(and(...conditions))
    .limit(1);
  return row ?? null;
}

/** The contents of the template versions a schedule version pins, by version id. */
export async function templateContents(ctx: OperationContext, content: ScheduleContent): Promise<Map<Id, ShiftTemplateContent>> {
  const ids = templatesOf(content);
  if (ids.length === 0) return new Map();
  const rows = await ctx.tx.select({ id: worktimeShiftTemplateVersion.id, content: worktimeShiftTemplateVersion.content }).from(worktimeShiftTemplateVersion)
    .where(and(eq(worktimeShiftTemplateVersion.organizationId, ctx.organization.id), inArray(worktimeShiftTemplateVersion.id, ids)));
  return new Map(rows.map(row => [row.id, row.content]));
}

const at = (time: string) => ({ day: 0 as const, time: LocalTime.parse(time) });

/**
 * The standard day of the standard schedule: 08:00 to 17:00 with a one-hour unpaid break that is
 * punched, and a punch window of two hours on either side. Pack-neutral (40 hours a week).
 */
export const STANDARD_DAY: ShiftTemplateContent = {
  segments: [
    { kind: 'work', from: at('08:00'), to: at('12:00') },
    { kind: 'break', from: at('12:00'), to: at('13:00'), durationSeconds: 3600, paid: false, recording: 'punched' },
    { kind: 'work', from: at('13:00'), to: at('17:00') },
  ],
  attribution: 'start_date',
  punchWindow: { leadSeconds: 7200, lagSeconds: 7200 },
  holidayTreatment: 'off',
};

/** A code of the table not taken yet: the base, else the base with a number. */
async function freeCode(ctx: OperationContext, table: CatalogueTable, base: string): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    const candidate = attempt === 1 ? base : `${base}_${attempt}`;
    if (await holderOf(ctx, table, candidate) === null) return candidate;
  }
}

/**
 * The Organization's standard Work Schedule (`builtin: 'standard'`), the one a hire falls back to
 * when its Movement names none: Monday to Friday on the standard day. Made on first use (the
 * reference default, or the first hire that needs it) and left alone once it is there; its name
 * on screens comes from copy, and it cannot be switched off.
 */
export async function ensureStandardSchedule(ctx: CommandContext): Promise<{ scheduleId: Id; versionId: Id }> {
  const found = await findScheduleVersion(ctx, { builtin: 'standard' });
  if (found) return { scheduleId: found.scheduleId, versionId: found.versionId };
  const template = await createTemplate(ctx, { code: await freeCode(ctx, 'template', 'standard_day'), name: 'Standard day', content: STANDARD_DAY });
  const scheduleId = await createSchedule(ctx, {
    code: await freeCode(ctx, 'schedule', 'standard'),
    name: 'Standard week',
    content: { kind: 'pattern', cycle: [template, template, template, template, template, null, null] },
    builtin: 'standard',
  });
  const created = await findScheduleVersion(ctx, { scheduleId });
  return { scheduleId, versionId: created!.versionId };
}
