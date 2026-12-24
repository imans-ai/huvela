/**
 * Pay Elements and their classifications.
 *
 * Organization settings, not about a person: the routes check Host Permissions
 * (`huvela.pay.configure` to change elements, `huvela.pay.view` to read, `huvela.pay.classify` to
 * decide a classification through its Approval Case) and the commands record audit events about
 * the element. The pack's `pay.elements` port validates a classification's pack part and supplies
 * the starter set; a country without it records elements without classification.
 *
 * A classification is per Legal Entity and versioned from the first day of a Pay Period. A version
 * is proposed, then approved through the Request Type `pay.classification` by someone other than
 * the proposer (the approvals kernel excludes the requester; the sole-authority exception is
 * recorded). An approved version is never rewritten: a change is a new version from a later period.
 */
import { and, asc, desc, eq, inArray, isNull, lte } from 'drizzle-orm';
import { scopesOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { openCase } from '../../../kernel/approvals';
import { HuvelaError } from '../../../kernel/errors';
import { type DatasetPin, dataset, portFor } from '../../../kernel/country';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId, subjectKinds } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { reportWrite } from '../../../kernel/periods';
import { type LegalEntityView, getLegalEntity } from '../../../kernel/structure';
import { LocalDate, TimeZone, today } from '../../../kernel/time';
import { payPeriods, paySchedules } from '../base';
import {
  type CalculationKind, type ChangeChannel, type ClassificationState, type ElementKind, type ElementShape, type ElementSource, type InputUnit, type Recurrence,
  checkElement,
} from './domain/elements';
import { CORE_STARTER } from './domain/starter';
import { notFound, refuse, refuseIssues } from './errors';
import { classificationDecided, classificationStream, elementSaved } from './events';
import { CLASSIFICATION_REQUEST, payClassificationKind, payElementKind } from './kinds';
import { type ClassificationData, type ClassificationTables, type PayElementsPort, payElementsPort } from './ports';
import { payElement, payElementClassification } from './schema';

type ElementRow = typeof payElement.$inferSelect;
type ClassificationRow = typeof payElementClassification.$inferSelect;

const actorId = (ctx: OperationContext) => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId);
const todayOf = (ctx: OperationContext) => today(ctx.clock, TimeZone.utc);

/** The serving `pay.elements` implementation for a country, or `null` when the country is records only. */
export function elementsPortFor(country: string, date: LocalDate): PayElementsPort | null {
  try {
    return portFor({ country }, payElementsPort, date);
  }
  catch (error) {
    if (HuvelaError.is(error, 'unsupported')) return null;
    throw error;
  }
}

/**
 * The contents of the datasets the pack checks a classification against, on a date, with their
 * pins. Refused when one is stale or missing: a classification is never checked against a guess.
 */
function tablesFor(entity: LegalEntityView, port: PayElementsPort, date: LocalDate): { tables: ClassificationTables; pins: DatasetPin[] } {
  const tables = new Map<string, unknown>();
  const pins: DatasetPin[] = [];
  for (const key of port.datasets) {
    const found = dataset(entity, key, date);
    if (found.status !== 'found') throw refuse('domain_rule_violated', 'dataset_unavailable', ['validFrom'], { dataset: key });
    tables.set(key, found.content);
    pins.push(found.pin);
  }
  return { tables, pins };
}

/** Reports a classification write to the Watched Stream of the Legal Entity, from its first day. */
async function reportClassification(ctx: CommandContext, row: { id: Id; legalEntityId: Id; validFrom: LocalDate }): Promise<void> {
  await reportWrite(ctx, { stream: classificationStream.name, subjectId: row.legalEntityId, from: row.validFrom, to: null, cause: { kind: 'pay_element_classification', id: row.id } });
}

// ---------------------------------------------------------------------------------------------
// Views

/** One classification version as screens and other areas read it. */
export interface ClassificationView {
  readonly id: Id;
  readonly elementId: Id;
  readonly legalEntityId: Id;
  readonly validFrom: LocalDate;
  /** The last day it is in force, inclusive; `null` while it is the latest version. */
  readonly validTo: LocalDate | null;
  readonly active: boolean;
  readonly packCode: string | null;
  readonly packData: ClassificationData;
  readonly needsSpecialist: readonly string[];
  readonly datasetPins: readonly DatasetPin[];
  readonly state: ClassificationState;
  readonly proposedBy: string;
  readonly proposedAt: string;
  readonly evidence: string | null;
  readonly approvalCaseId: Id | null;
  readonly approvedBy: string | null;
  readonly approvedAt: string | null;
  readonly version: number;
}

/** A Pay Element with, when a Legal Entity is asked for, its classification on the date. */
export interface PayElementView {
  readonly id: Id;
  readonly code: string;
  readonly names: Readonly<Record<string, string>>;
  readonly labelKey: string | null;
  readonly kind: ElementKind;
  readonly inputUnit: InputUnit;
  readonly calculationKinds: readonly CalculationKind[];
  readonly recurrence: Recurrence;
  readonly changeChannel: ChangeChannel;
  readonly fixedPay: boolean;
  readonly source: ElementSource;
  readonly packCode: string | null;
  readonly archived: boolean;
  readonly version: number;
  /** `not_applicable` when the Legal Entity's pack requires no classification; `missing` when none is in force. */
  readonly classification: ClassificationView | 'missing' | 'not_applicable' | null;
}

function classificationView(row: ClassificationRow, next: ClassificationRow | undefined): ClassificationView {
  return {
    id: row.id,
    elementId: row.elementId,
    legalEntityId: row.legalEntityId,
    validFrom: row.validFrom,
    validTo: next ? LocalDate.addDays(next.validFrom, -1) : null,
    active: row.active,
    packCode: row.packCode,
    packData: row.packData,
    needsSpecialist: row.needsSpecialist,
    datasetPins: row.datasetPins,
    state: row.state,
    proposedBy: row.proposedBy,
    proposedAt: row.proposedAt,
    evidence: row.evidence,
    approvalCaseId: row.approvalCaseId,
    approvedBy: row.approvedBy,
    approvedAt: row.approvedAt,
    version: row.version,
  };
}

function elementView(row: ElementRow, classification: PayElementView['classification']): PayElementView {
  return {
    id: row.id,
    code: row.code,
    names: row.names,
    labelKey: row.labelKey,
    kind: row.kind,
    inputUnit: row.inputUnit,
    calculationKinds: row.calculationKinds,
    recurrence: row.recurrence,
    changeChannel: row.changeChannel,
    fixedPay: row.fixedPay,
    source: row.source,
    packCode: row.packCode,
    archived: row.archivedAt !== null,
    version: row.version,
    classification,
  };
}

async function findElement(ctx: OperationContext, id: Id): Promise<ElementRow> {
  const [row] = await ctx.tx.select().from(payElement)
    .where(and(eq(payElement.organizationId, ctx.organization.id), eq(payElement.id, id)))
    .limit(1);
  if (!row) throw notFound('pay_element');
  return row;
}

/** The versions believed on a date: approved or proposed, refused ones left out; the latest starting on or before it wins. */
async function versionsOf(ctx: OperationContext, input: { legalEntityId: Id; elementIds: readonly Id[] }): Promise<Map<Id, ClassificationRow[]>> {
  if (input.elementIds.length === 0) return new Map();
  const rows = await ctx.tx.select().from(payElementClassification)
    .where(and(
      eq(payElementClassification.organizationId, ctx.organization.id),
      eq(payElementClassification.legalEntityId, input.legalEntityId),
      inArray(payElementClassification.elementId, [...new Set(input.elementIds)]),
    ))
    .orderBy(asc(payElementClassification.validFrom));
  const out = new Map<Id, ClassificationRow[]>();
  for (const row of rows) {
    if (row.state === 'refused') continue;
    out.set(row.elementId, [...(out.get(row.elementId) ?? []), row]);
  }
  return out;
}

function onDate(rows: readonly ClassificationRow[] | undefined, date: LocalDate): ClassificationView | null {
  if (!rows) return null;
  let found: ClassificationView | null = null;
  rows.forEach((row, index) => {
    if (LocalDate.compare(row.validFrom, date) <= 0) found = classificationView(row, rows[index + 1]);
  });
  return found;
}

// ---------------------------------------------------------------------------------------------
// Queries

/**
 * The Organization's Pay Elements, by code; with a Legal Entity, each with its classification on
 * the date (`not_applicable` where the pack requires none).
 */
export const payElements = defineQuery('pay.payElements', async (ctx, input: { legalEntityId?: Id | null; date?: LocalDate | null; includeArchived?: boolean }): Promise<readonly PayElementView[]> => {
  const rows = await ctx.tx.select().from(payElement)
    .where(and(eq(payElement.organizationId, ctx.organization.id), ...(input.includeArchived ? [] : [isNull(payElement.archivedAt)])))
    .orderBy(asc(payElement.code));
  if (!input.legalEntityId) return rows.map(row => elementView(row, null));
  const date = input.date ? LocalDate.parse(input.date) : todayOf(ctx);
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const port = elementsPortFor(entity.country, date);
  const versions = await versionsOf(ctx, { legalEntityId: entity.id, elementIds: rows.map(row => row.id) });
  return rows.map(row => elementView(row, port ? onDate(versions.get(row.id), date) ?? 'missing' : 'not_applicable'));
});

/** One Pay Element with every classification version of every Legal Entity, newest first. */
export interface PayElementDetail extends PayElementView {
  readonly classifications: readonly ClassificationView[];
}

export const payElementDetail = defineQuery('pay.payElement', async (ctx, input: { id: Id }): Promise<PayElementDetail> => {
  const row = await findElement(ctx, input.id);
  const rows = await ctx.tx.select().from(payElementClassification)
    .where(and(eq(payElementClassification.organizationId, ctx.organization.id), eq(payElementClassification.elementId, row.id)))
    .orderBy(asc(payElementClassification.legalEntityId), asc(payElementClassification.validFrom));
  const views = rows.map((item, index) => {
    const next = rows.slice(index + 1).find(other => other.legalEntityId === item.legalEntityId && other.state !== 'refused');
    return classificationView(item, item.state === 'refused' ? undefined : next);
  });
  return { ...elementView(row, null), classifications: [...views].reverse() };
});

/**
 * Stable read for the `payroll` area: elements by id (archived ones included, since a run may name
 * one) with their classification for a Legal Entity on a date, and whether the Legal Entity's pack
 * requires an approved classification.
 */
export const elementsForPayroll = defineQuery('pay.elementsForPayroll', async (ctx, input: { legalEntityId: Id; elementIds?: readonly Id[] | null; date: LocalDate }): Promise<{
  readonly classificationRequired: boolean;
  readonly elements: ReadonlyMap<Id, PayElementView>;
}> => {
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const port = elementsPortFor(entity.country, input.date);
  if (input.elementIds && input.elementIds.length === 0) return { classificationRequired: port?.classificationRequired(input.date) ?? false, elements: new Map() };
  const rows = await ctx.tx.select().from(payElement)
    .where(and(eq(payElement.organizationId, ctx.organization.id), ...(input.elementIds ? [inArray(payElement.id, [...new Set(input.elementIds)])] : [])));
  const versions = await versionsOf(ctx, { legalEntityId: entity.id, elementIds: rows.map(row => row.id) });
  return {
    classificationRequired: port?.classificationRequired(input.date) ?? false,
    elements: new Map(rows.map(row => [row.id, elementView(row, port ? onDate(versions.get(row.id), input.date) ?? 'missing' : 'not_applicable')])),
  };
});

/** The element of a code, or `null` (for the default Input Mapping and the demo). */
export const elementByCode = defineQuery('pay.elementByCode', async (ctx, code: string): Promise<PayElementView | null> => {
  const [row] = await ctx.tx.select().from(payElement)
    .where(and(eq(payElement.organizationId, ctx.organization.id), eq(payElement.code, code)))
    .limit(1);
  return row ? elementView(row, null) : null;
});

// ---------------------------------------------------------------------------------------------
// Commands: elements

export interface SaveElementInput {
  readonly id?: Id | null;
  readonly code: string;
  readonly names: Readonly<Record<string, string>>;
  readonly kind: ElementKind;
  readonly inputUnit: InputUnit;
  readonly calculationKinds: readonly CalculationKind[];
  readonly recurrence: Recurrence;
  readonly changeChannel: ChangeChannel;
  readonly fixedPay: boolean;
  readonly archived?: boolean | null;
}

/**
 * Creates or changes a Pay Element (send the version last read for a change). The code never
 * changes once created, and neither does the kind: a different economic meaning is a new element.
 */
export const saveElement = defineCommand('pay.saveElement', async (ctx, input: SaveElementInput): Promise<PayElementView> => {
  const names = Object.fromEntries(Object.entries(input.names).flatMap(([locale, name]) => name?.trim() ? [[locale, name.trim()]] : []));
  const shape: ElementShape = {
    code: input.code.trim(),
    names,
    kind: input.kind,
    inputUnit: input.inputUnit,
    calculationKinds: [...new Set(input.calculationKinds)],
    recurrence: input.recurrence,
    changeChannel: input.changeChannel,
    fixedPay: input.fixedPay,
  };
  let row: ElementRow;
  if (input.id) {
    const current = await findElement(ctx, input.id);
    ctx.expectVersion(current.version);
    const issues = checkElement({ ...shape, code: current.code, names: Object.keys(names).length > 0 || !current.labelKey ? names : { 'pt-br': current.code } });
    if (issues.length > 0) throw refuseIssues(issues);
    if (shape.kind !== current.kind) throw refuse('domain_rule_violated', 'kind_fixed', ['kind']);
    const archivedAt = input.archived === undefined || input.archived === null ? current.archivedAt : input.archived ? current.archivedAt ?? ctx.clock.now() : null;
    const [updated] = await ctx.tx.update(payElement)
      .set({
        names,
        inputUnit: shape.inputUnit,
        calculationKinds: shape.calculationKinds,
        recurrence: shape.recurrence,
        changeChannel: shape.changeChannel,
        fixedPay: shape.fixedPay,
        archivedAt,
        version: current.version + 1,
        updatedAt: ctx.clock.now(),
      })
      .where(and(eq(payElement.organizationId, ctx.organization.id), eq(payElement.id, current.id)))
      .returning();
    row = updated!;
  }
  else {
    const issues = checkElement(shape);
    if (issues.length > 0) throw refuseIssues(issues);
    if (await elementByCode(ctx, shape.code)) throw refuse('domain_rule_violated', 'code_taken', ['code']);
    const [created] = await ctx.tx.insert(payElement).values({
      id: newId(),
      organizationId: ctx.organization.id,
      code: shape.code,
      names,
      kind: shape.kind,
      inputUnit: shape.inputUnit,
      calculationKinds: shape.calculationKinds,
      recurrence: shape.recurrence,
      changeChannel: shape.changeChannel,
      fixedPay: shape.fixedPay,
      source: 'organization',
    }).returning();
    row = created!;
  }
  await recordAuditEvent(ctx, {
    action: input.id ? 'pay.pay_element.changed' : 'pay.pay_element.created',
    subject: { kind: payElementKind, id: row.id },
    changes: [{
      table: payElement,
      id: row.id,
      fields: [payElement.code, payElement.names, payElement.kind, payElement.inputUnit, payElement.calculationKinds, payElement.recurrence, payElement.changeChannel, payElement.fixedPay, payElement.archivedAt],
    }],
  });
  await publish(ctx, elementSaved, { subject: { kind: payElementKind, id: row.id }, data: { elementId: row.id } });
  return elementView(row, null);
});

/**
 * Adds the starter set for a Legal Entity in one step: the core starter elements that are missing,
 * the pack's own elements, and the pack's classification of each for the Legal Entity from the
 * first day of the Pay Period that contains `from` (always `proposed`, with the fields left for a
 * specialist named). Elements and versions that exist are kept as they are. Returns the number of
 * elements and classifications added.
 */
export const installStarterElements = defineCommand('pay.installStarterElements', async (ctx, input: { legalEntityId: Id; from?: LocalDate | null }): Promise<{ elements: number; classifications: number }> => {
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const validFrom = await periodStartOf(ctx, entity.id, input.from ? LocalDate.parse(input.from) : todayOf(ctx));
  const port = elementsPortFor(entity.country, validFrom);
  const existing = new Map((await ctx.tx.select().from(payElement).where(eq(payElement.organizationId, ctx.organization.id))).map(row => [row.code, row]));
  let elements = 0;
  let classifications = 0;
  const add = async (code: string, values: Omit<typeof payElement.$inferInsert, 'organizationId' | 'code'>): Promise<ElementRow> => {
    const found = existing.get(code);
    if (found) return found;
    const [created] = await ctx.tx.insert(payElement).values({ ...values, id: newId(), organizationId: ctx.organization.id, code }).returning();
    existing.set(code, created!);
    elements += 1;
    await recordAuditEvent(ctx, {
      action: 'pay.pay_element.created',
      subject: { kind: payElementKind, id: created!.id },
      reason: 'starter set',
      changes: [{ table: payElement, id: created!.id, fields: [payElement.code, payElement.kind, payElement.source] }],
    });
    return created!;
  };
  for (const item of CORE_STARTER) {
    await add(item.code, { labelKey: item.labelKey, kind: item.kind, inputUnit: item.inputUnit, calculationKinds: item.calculationKinds, recurrence: item.recurrence, changeChannel: item.changeChannel, fixedPay: item.fixedPay, source: 'core_starter' });
  }
  if (port) {
    const pack = entity.pack;
    for (const item of port.starterElements(validFrom)) {
      const row = item.element
        ? await add(item.code, { ...item.element, source: 'pack_starter', packCode: pack })
        : existing.get(item.code);
      if (!row) continue;
      const [taken] = await ctx.tx.select({ id: payElementClassification.id }).from(payElementClassification)
        .where(and(
          eq(payElementClassification.organizationId, ctx.organization.id),
          eq(payElementClassification.elementId, row.id),
          eq(payElementClassification.legalEntityId, entity.id),
        ))
        .limit(1);
      if (taken) continue;
      const [created] = await ctx.tx.insert(payElementClassification).values({
        id: newId(),
        organizationId: ctx.organization.id,
        elementId: row.id,
        legalEntityId: entity.id,
        validFrom,
        active: true,
        packCode: pack,
        packData: item.classification,
        needsSpecialist: item.needsSpecialist,
        state: 'proposed',
        proposedBy: actorId(ctx),
        proposedAt: ctx.clock.now(),
        evidence: 'starter set',
      }).returning();
      await reportClassification(ctx, created!);
      classifications += 1;
      await recordAuditEvent(ctx, {
        action: 'pay.pay_element_classification.proposed',
        subject: { kind: payClassificationKind, id: created!.id, legalEntityId: entity.id },
        reason: 'starter set',
        changes: [{ table: payElementClassification, id: created!.id, fields: [payElementClassification.validFrom, payElementClassification.packData, payElementClassification.state] }],
      });
    }
  }
  await recordAuditEvent(ctx, {
    action: 'pay.pay_element.starter_installed',
    subject: { kind: subjectKinds.parse('legal_entity'), id: entity.id, legalEntityId: entity.id },
    reason: `${elements} elements, ${classifications} classifications`,
  });
  return { elements, classifications };
});

/**
 * The first day of the Pay Period that contains `date` in the Legal Entity's default schedule (or
 * any of its schedules); the first day of the month when it has none yet.
 */
async function periodStartOf(ctx: OperationContext, legalEntityId: Id, date: LocalDate): Promise<LocalDate> {
  const schedules = await paySchedules(ctx, { legalEntityId });
  const schedule = schedules.find(item => item.isDefault) ?? schedules[0];
  if (!schedule) return LocalDate.startOfMonth(date);
  const [period] = await payPeriods(ctx, { payScheduleId: schedule.id, from: date, to: date });
  return period?.from ?? LocalDate.startOfMonth(date);
}

/** Whether a date is the first day of a Pay Period of one of the Legal Entity's schedules. */
async function isPeriodStart(ctx: OperationContext, legalEntityId: Id, date: LocalDate): Promise<boolean> {
  const schedules = await paySchedules(ctx, { legalEntityId });
  if (schedules.length === 0) return LocalDate.startOfMonth(date) === date;
  for (const schedule of schedules) {
    const [period] = await payPeriods(ctx, { payScheduleId: schedule.id, from: date, to: date });
    if (period?.from === date) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------------------------
// Commands: classifications

export interface ProposeClassificationInput {
  readonly elementId: Id;
  readonly legalEntityId: Id;
  /** The first day of a Pay Period of the Legal Entity. */
  readonly validFrom: LocalDate;
  readonly active: boolean;
  readonly packData: ClassificationData;
  readonly evidence?: string | null;
}

/**
 * Proposes a classification version for a Legal Entity from the first day of a Pay Period and opens
 * its Approval Case. A proposal for the same start that is still `proposed` is replaced (the case is
 * amended); an approved version is never rewritten. On a records-only country it is refused: there
 * is nothing to classify.
 */
export const proposeClassification = defineCommand('pay.proposeClassification', async (ctx, input: ProposeClassificationInput): Promise<ClassificationView> => {
  const element = await findElement(ctx, input.elementId);
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const validFrom = LocalDate.parse(input.validFrom);
  const port = elementsPortFor(entity.country, validFrom);
  if (!port) throw refuse('domain_rule_violated', 'classification_not_applicable');
  if (!(await isPeriodStart(ctx, entity.id, validFrom))) throw refuse('invalid_input', 'valid_from_period_start', ['validFrom']);
  const { tables, pins } = tablesFor(entity, port, validFrom);
  const issues = port.validateClassification({ ...elementView(element, null), names: element.names }, input.packData, validFrom, tables);
  if (issues.length > 0) throw refuseIssues(issues);
  const evidence = input.evidence?.trim() || null;
  const [same] = await ctx.tx.select().from(payElementClassification)
    .where(and(
      eq(payElementClassification.organizationId, ctx.organization.id),
      eq(payElementClassification.elementId, element.id),
      eq(payElementClassification.legalEntityId, entity.id),
      eq(payElementClassification.validFrom, validFrom),
    ))
    .limit(1);
  if (same?.state === 'approved') throw refuse('domain_rule_violated', 'classification_approved', ['validFrom']);
  const values = {
    active: input.active,
    packCode: entity.pack,
    packData: input.packData,
    needsSpecialist: [],
    datasetPins: pins,
    state: 'proposed' as const,
    proposedBy: actorId(ctx),
    proposedAt: ctx.clock.now(),
    evidence,
    approvedBy: null,
    approvedAt: null,
  };
  let row: ClassificationRow;
  if (same) {
    const [updated] = await ctx.tx.update(payElementClassification)
      .set({ ...values, version: same.version + 1 })
      .where(and(eq(payElementClassification.organizationId, ctx.organization.id), eq(payElementClassification.id, same.id)))
      .returning();
    row = updated!;
  }
  else {
    const [created] = await ctx.tx.insert(payElementClassification).values({
      id: newId(),
      organizationId: ctx.organization.id,
      elementId: element.id,
      legalEntityId: entity.id,
      validFrom,
      ...values,
    }).returning();
    row = created!;
  }
  const opened = await openCase(ctx, {
    requestType: CLASSIFICATION_REQUEST,
    subject: { kind: payClassificationKind, id: row.id, legalEntityId: entity.id },
    revision: String(row.version),
    facts: { legal_entity: entity.id },
  });
  if (opened.status !== 'not_coverable') {
    await ctx.tx.update(payElementClassification)
      .set({ approvalCaseId: opened.caseId })
      .where(and(eq(payElementClassification.organizationId, ctx.organization.id), eq(payElementClassification.id, row.id)));
    row = { ...row, approvalCaseId: opened.caseId };
  }
  await reportClassification(ctx, row);
  await recordAuditEvent(ctx, {
    action: 'pay.pay_element_classification.proposed',
    subject: { kind: payClassificationKind, id: row.id, legalEntityId: entity.id },
    ...(evidence ? { reason: evidence } : {}),
    changes: [{ table: payElementClassification, id: row.id, fields: [payElementClassification.validFrom, payElementClassification.active, payElementClassification.packData, payElementClassification.state] }],
  });
  return classificationView(row, undefined);
});

/**
 * Submits for approval a version that was added as `proposed` without a case (the starter set):
 * opens its Approval Case. The proposer of record becomes the submitter.
 */
export const submitClassification = defineCommand('pay.submitClassification', async (ctx, input: { id: Id }): Promise<ClassificationView> => {
  const [row] = await ctx.tx.select().from(payElementClassification)
    .where(and(eq(payElementClassification.organizationId, ctx.organization.id), eq(payElementClassification.id, input.id)))
    .limit(1);
  if (!row) throw notFound('pay_element_classification');
  if (row.state !== 'proposed') throw refuse('domain_rule_violated', 'classification_not_proposed');
  const element = await findElement(ctx, row.elementId);
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  const port = elementsPortFor(entity.country, row.validFrom);
  if (!port) throw refuse('domain_rule_violated', 'classification_not_applicable');
  const { tables, pins } = tablesFor(entity, port, row.validFrom);
  const issues = port.validateClassification({ ...elementView(element, null), names: element.names }, row.packData, row.validFrom, tables);
  if (issues.length > 0) throw refuseIssues(issues);
  const opened = await openCase(ctx, {
    requestType: CLASSIFICATION_REQUEST,
    subject: { kind: payClassificationKind, id: row.id, legalEntityId: row.legalEntityId },
    revision: String(row.version),
    facts: { legal_entity: row.legalEntityId },
  });
  const caseId = opened.status === 'not_coverable' ? null : opened.caseId;
  const [updated] = await ctx.tx.update(payElementClassification)
    .set({ approvalCaseId: caseId, proposedBy: actorId(ctx), proposedAt: ctx.clock.now(), datasetPins: pins, version: row.version + 1 })
    .where(and(eq(payElementClassification.organizationId, ctx.organization.id), eq(payElementClassification.id, row.id)))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'pay.pay_element_classification.submitted',
    subject: { kind: payClassificationKind, id: row.id, legalEntityId: row.legalEntityId },
    changes: [{ table: payElementClassification, id: row.id, fields: [payElementClassification.approvalCaseId, payElementClassification.proposedBy] }],
  });
  return classificationView(updated!, undefined);
});

/**
 * The approval effect of `pay.classification` (run by the approvals kernel in the deciding
 * transaction): an approved case makes the version approved with who decided it; a rejected one
 * marks it refused; a returned or withdrawn case leaves it proposed. The demo calls it for a
 * classification decided before the story starts. The decision is reported to the Watched Stream
 * `pay.element_classification`, so a payroll run locked over the Legal Entity gets a Period Impact.
 */
export async function decideClassification(ctx: CommandContext, input: { classificationId: Id; caseId: Id; state: 'approved' | 'rejected' | 'returned' | 'withdrawn' | 'expired' | 'cancelled' }): Promise<void> {
  const [row] = await ctx.tx.select().from(payElementClassification)
    .where(and(eq(payElementClassification.organizationId, ctx.organization.id), eq(payElementClassification.id, input.classificationId)))
    .for('update');
  if (!row || row.state !== 'proposed') return;
  if (input.state !== 'approved' && input.state !== 'rejected') return;
  if (row.approvalCaseId !== null && row.approvalCaseId !== input.caseId) return;
  // The effect runs in the deciding transaction, so the actor is whoever decided.
  const decider = actorId(ctx);
  const state = input.state === 'approved' ? 'approved' as const : 'refused' as const;
  await ctx.tx.update(payElementClassification)
    .set({ state, approvalCaseId: input.caseId, approvedBy: state === 'approved' ? decider : null, approvedAt: state === 'approved' ? ctx.clock.now() : null, version: row.version + 1 })
    .where(and(eq(payElementClassification.organizationId, ctx.organization.id), eq(payElementClassification.id, row.id)));
  await reportClassification(ctx, row);
  await recordAuditEvent(ctx, {
    action: `pay.pay_element_classification.${state}`,
    subject: { kind: payClassificationKind, id: row.id, legalEntityId: row.legalEntityId },
    changes: [{ table: payElementClassification, id: row.id, fields: [{ column: payElementClassification.state, from: 'proposed', to: state }, payElementClassification.approvedBy] }],
  });
  await publish(ctx, classificationDecided, {
    subject: { kind: payClassificationKind, id: row.id },
    data: { elementId: row.elementId, classificationId: row.id, legalEntityId: row.legalEntityId, validFrom: row.validFrom, outcome: state === 'approved' ? 'approved' : 'refused' },
  });
}

/** Classifications waiting for a decision, and the latest versions, for the classifications page. */
export const classificationWorklist = defineQuery('pay.classificationWorklist', async (ctx, input: { legalEntityId?: Id }) => {
  const grants = await scopesOf(ctx, { capability: 'huvela.pay.view' });
  const rows = await ctx.tx.select({ classification: payElementClassification, element: payElement })
    .from(payElementClassification)
    .innerJoin(payElement, and(eq(payElement.organizationId, payElementClassification.organizationId), eq(payElement.id, payElementClassification.elementId)))
    .where(and(
      eq(payElementClassification.organizationId, ctx.organization.id),
      grants.where({ legalEntity: payElementClassification.legalEntityId }),
      input.legalEntityId ? eq(payElementClassification.legalEntityId, input.legalEntityId) : undefined,
    ))
    .orderBy(asc(payElementClassification.validFrom), asc(payElementClassification.id));
  const entities = new Map<Id, string>();
  const previous = new Map<string, ClassificationRow>();
  const items = [];
  for (const { classification, element } of rows) {
    const key = `${classification.legalEntityId}:${element.id}`;
    const prior = previous.get(key);
    if (classification.state === 'approved') previous.set(key, classification);
    if (classification.state !== 'proposed' && (classification.state !== 'approved' || !prior)) continue;
    const entityId = classification.legalEntityId;
    if (!entities.has(entityId)) entities.set(entityId, (await getLegalEntity(ctx, { id: entityId })).legalName);
    items.push({
      id: classification.id,
      state: classification.state,
      validFrom: classification.validFrom,
      previousFrom: prior?.validFrom ?? null,
      active: classification.active,
      submitted: classification.approvalCaseId !== null,
      legalEntityName: entities.get(entityId)!,
      elementCode: element.code,
      elementLabelKey: element.labelKey,
      elementNames: element.names,
    });
  }
  return items.reverse();
});

/** The proposed versions the demo and starter workflows operate on. */
export const pendingClassifications = defineQuery('pay.pendingClassifications', async (ctx, input: { legalEntityId?: Id | null }): Promise<readonly (ClassificationView & { readonly elementCode: string; readonly elementLabelKey: string | null; readonly elementNames: Readonly<Record<string, string>> })[]> => {
  const rows = await ctx.tx.select({ classification: payElementClassification, element: payElement })
    .from(payElementClassification)
    .innerJoin(payElement, and(eq(payElement.organizationId, payElementClassification.organizationId), eq(payElement.id, payElementClassification.elementId)))
    .where(and(
      eq(payElementClassification.organizationId, ctx.organization.id),
      eq(payElementClassification.state, 'proposed'),
      ...(input.legalEntityId ? [eq(payElementClassification.legalEntityId, input.legalEntityId)] : []),
      lte(payElementClassification.validFrom, LocalDate.addDays(todayOf(ctx), 400)),
    ))
    .orderBy(asc(payElement.code), desc(payElementClassification.validFrom));
  return rows.map(({ classification, element }) => ({
    ...classificationView(classification, undefined),
    elementCode: element.code,
    elementLabelKey: element.labelKey,
    elementNames: element.names,
  }));
});
