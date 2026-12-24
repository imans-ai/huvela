/**
 * Absence Types (ADR 0032): what a Legal Entity may record on a date, and what one type means. A
 * pack type is answered by the Country Pack serving the Legal Entity (its attributes, legal source
 * and official code, with the dataset pin); an Organization type by its own effective- dated
 * attributes and the Catalog item it references. The Organization may change the manager visibility
 * of a pack type, never its legal attributes, and never below the core floor: the categories
 * `sickness` and `work_accident` are always "dates only".
 *
 * - `resolveAbsenceType(ctx, { code, legalEntityId, on })`: one type as every other part of the area
 *   uses it.
 * - `absenceTypes(ctx, { legalEntityId, on })`: the types offered, for the forms and settings.
 * - `saveAbsenceType(ctx, input)`: an Organization type (new, or a new version from a date), or
 *   the visibility of a pack type. Organization settings: the Host Permission
 *   `huvela.time_off.configure` only, no person is concerned.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CatalogLabels, addCatalogItem, resolveCatalogItem } from '../../../kernel/catalog';
import { type DatasetPin, portFor } from '../../../kernel/country';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate, today } from '../../../kernel/time';
import { effectiveVisibility } from './domain/visibility';
import { absenceTypeKind } from './kinds';
import {
  type AbsenceTypeAttributes, type DeclaredEffects, type PackAbsenceTypeEntry, type TypeSource, absenceTypeCatalog, absenceTypesPort,
} from './ports';
import { timeOffAbsenceType } from './schema';
import { absenceTypeVersions } from './timelines';

/** One Absence Type as the area uses it on a date. */
export interface ResolvedAbsenceType {
  readonly code: string;
  readonly source: TypeSource;
  /** The pack that answered a pack type; `null` for an Organization type. */
  readonly pack: string | null;
  /** The copy key of a pack type's name; `null` for an Organization type. */
  readonly labelKey: string | null;
  /** The names an Organization type was given, by locale. */
  readonly labels: CatalogLabels;
  readonly attributes: AbsenceTypeAttributes;
  readonly effects: DeclaredEffects | null;
  readonly version: number;
  readonly legalSource: string | null;
  readonly officialCode: string | null;
  /** The dataset the pack type came from; `null` for an Organization type or a starter type. */
  readonly pin: DatasetPin | null;
  /** The pack's note that its table is incomplete, when it is. */
  readonly incomplete: string | null;
  readonly active: boolean;
}

const refuse = (code: 'invalid_input' | 'domain_rule_violated' | 'not_found', rule: string, field: string | null = null, params: Record<string, string> = {}) => new HuvelaError(code, {
  i18nKey: `huvela.time_off.types.errors.${rule}`,
  params,
  message: `time-off: ${rule}`,
  details: field ? { rule, issues: [{ path: [field], code: rule, message: `huvela.time_off.types.errors.${rule}` }] } : { rule },
});

function packAttributes(entry: PackAbsenceTypeEntry): AbsenceTypeAttributes {
  return {
    category: entry.category,
    unit: entry.unit,
    requestMode: entry.requestMode,
    evidence: entry.evidence,
    evidenceDocumentType: null,
    evidenceDeliveryDays: null,
    partialDays: entry.partialDays,
    openEnd: entry.openEnd,
    managerVisibility: effectiveVisibility(entry.category, entry.managerVisibility),
    protected: entry.protected,
  };
}

async function typeRow(ctx: OperationContext, code: string) {
  const [row] = await ctx.tx.select().from(timeOffAbsenceType)
    .where(and(eq(timeOffAbsenceType.organizationId, ctx.organization.id), eq(timeOffAbsenceType.code, code)));
  return row ?? null;
}

async function packReading(ctx: OperationContext, legalEntityId: Id, on: LocalDate) {
  const entity = await getLegalEntity(ctx, { id: legalEntityId });
  const reading = portFor(entity, absenceTypesPort, on).packTypes(on);
  return { entity, reading };
}

async function organizationLabels(ctx: OperationContext, code: string, legalEntityId: Id, on: LocalDate): Promise<CatalogLabels> {
  try {
    const item = await resolveCatalogItem(ctx, { kind: absenceTypeCatalog.key, code, on, legalEntityId });
    return item.labels;
  }
  catch (error) {
    // A type whose item was retired, or a pack table past its coverage: the type keeps its code.
    if (error instanceof HuvelaError && (error.code === 'not_found' || error.code === 'stale_dataset')) return {};
    throw error;
  }
}

/** One type for a Legal Entity on a date; `not_found` when neither the pack nor the Organization has it. */
export const resolveAbsenceType = defineQuery('time-off.resolveAbsenceType', async (ctx, input: { code: string; legalEntityId: Id; on: LocalDate }): Promise<ResolvedAbsenceType> => {
  const on = LocalDate.parse(input.on);
  const { reading } = await packReading(ctx, input.legalEntityId, on);
  const row = await typeRow(ctx, input.code);
  const version = row ? await absenceTypeVersions.at(ctx, { subjectId: row.id, date: on }) : null;
  const known = version?.state === 'known' ? version.value : null;
  if (reading.status === 'found') {
    const entry = reading.types.find(item => item.code === input.code);
    if (entry) {
      const attributes = packAttributes(entry);
      return {
        code: entry.code,
        source: 'pack',
        pack: reading.pin?.pack ?? null,
        labelKey: entry.labelKey,
        labels: {},
        attributes: known ? { ...attributes, managerVisibility: effectiveVisibility(entry.category, known.managerVisibility) } : attributes,
        effects: entry.effects,
        version: row?.version ?? 0,
        legalSource: entry.legalSource,
        officialCode: entry.officialCode,
        pin: reading.pin,
        incomplete: reading.incomplete,
        active: known ? known.active : true,
      };
    }
  }
  if (!row || row.source !== 'organization' || !known) throw refuse('not_found', 'type_not_found', 'typeCode', { code: input.code });
  return {
    code: row.code,
    source: 'organization',
    pack: null,
    labelKey: null,
    labels: await organizationLabels(ctx, row.code, input.legalEntityId, on),
    attributes: {
      category: known.category,
      unit: known.unit,
      requestMode: known.requestMode,
      evidence: known.evidence,
      evidenceDocumentType: known.evidenceDocumentType,
      evidenceDeliveryDays: known.evidenceDeliveryDays,
      partialDays: known.partialDays,
      openEnd: known.openEnd,
      managerVisibility: effectiveVisibility(known.category, known.managerVisibility),
      protected: known.isProtected,
    },
    effects: known.effects,
    version: row.version,
    legalSource: null,
    officialCode: null,
    pin: null,
    incomplete: null,
    active: known.active,
  };
});

export interface AbsenceTypesView {
  readonly legalEntityId: Id;
  readonly on: LocalDate;
  /** The pack serving the Legal Entity, and whether its answers are records only (no statutory claim). */
  readonly pack: string;
  readonly recordsOnly: boolean;
  /** The pack's table could not be read on the date (a stale dataset): only Organization types are listed. */
  readonly packTypesUnavailable: boolean;
  readonly types: readonly ResolvedAbsenceType[];
}

/** The types offered for a Legal Entity on a date (default today in its zone), active ones first by source. */
export const absenceTypes = defineQuery('time-off.absenceTypes', async (ctx, input: { legalEntityId: Id; on?: LocalDate | null; includeInactive?: boolean }): Promise<AbsenceTypesView> => {
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const on = input.on ? LocalDate.parse(input.on) : today(ctx.clock, entity.timeZone);
  const { reading } = await packReading(ctx, input.legalEntityId, on);
  const codes = new Set<string>();
  if (reading.status === 'found') for (const entry of reading.types) codes.add(entry.code);
  const own = await ctx.tx.select({ code: timeOffAbsenceType.code }).from(timeOffAbsenceType)
    .where(and(eq(timeOffAbsenceType.organizationId, ctx.organization.id), eq(timeOffAbsenceType.source, 'organization')));
  for (const row of own) codes.add(row.code);
  const types: ResolvedAbsenceType[] = [];
  for (const code of codes) {
    try {
      const type = await resolveAbsenceType(ctx, { code, legalEntityId: input.legalEntityId, on });
      if (type.active || input.includeInactive) types.push(type);
    }
    catch (error) {
      // An Organization type whose first version starts later is not offered yet.
      if (!(error instanceof HuvelaError && error.code === 'not_found')) throw error;
    }
  }
  const recordsOnly = reading.status === 'found' && reading.pin === null;
  return { legalEntityId: entity.id, on, pack: entity.pack, recordsOnly, packTypesUnavailable: reading.status !== 'found', types };
});

export interface SaveAbsenceTypeInput {
  /** The type's code: the pack's code for a pack type, the Organization's own code for its type. */
  readonly code: string;
  /** A Legal Entity whose pack is asked about a pack type and checks the effects. */
  readonly legalEntityId: Id;
  /** The first day the attributes hold. */
  readonly from: LocalDate;
  /** Names by locale, for a new Organization type. */
  readonly labels?: CatalogLabels | null;
  /** Every attribute, for an Organization type; for a pack type only `managerVisibility` is read. */
  readonly attributes: AbsenceTypeAttributes;
  readonly effects?: DeclaredEffects | null;
  readonly active?: boolean;
}

export interface SavedAbsenceType {
  readonly code: string;
  readonly source: TypeSource;
  readonly version: number;
}

function requireConfigure(ctx: OperationContext): void {
  if (!ctx.can('huvela.time_off.configure')) {
    throw new HuvelaError('no_permission', { params: { permission: 'huvela.time_off.configure' }, message: 'time-off: huvela.time_off.configure is required' });
  }
}

/**
 * Saves an Organization type (a new one with its Catalog item, or a new version from `from`) or
 * the manager visibility of a pack type. The effects of an Organization type are checked by the
 * pack serving the Legal Entity named; a health category is always "dates only".
 */
export const saveAbsenceType = defineCommand('time-off.saveAbsenceType', async (ctx, input: SaveAbsenceTypeInput): Promise<SavedAbsenceType> => {
  requireConfigure(ctx);
  const from = LocalDate.parse(input.from);
  const { entity, reading } = await packReading(ctx, input.legalEntityId, from);
  const packEntry = reading.status === 'found' ? reading.types.find(item => item.code === input.code) ?? null : null;
  let row = await typeRow(ctx, input.code) ?? undefined;
  if (row) ctx.expectVersion(row.version);
  const source: TypeSource = packEntry ? 'pack' : 'organization';
  if (row && row.source !== source) throw refuse('invalid_input', 'code_taken', 'code');

  let attributes: AbsenceTypeAttributes;
  let effects: DeclaredEffects | null = null;
  if (packEntry) {
    attributes = { ...packAttributes(packEntry), managerVisibility: effectiveVisibility(packEntry.category, input.attributes.managerVisibility) };
  }
  else {
    attributes = { ...input.attributes, managerVisibility: effectiveVisibility(input.attributes.category, input.attributes.managerVisibility) };
    effects = input.effects ?? null;
    if (!effects) throw refuse('invalid_input', 'effects_required', 'effects');
    const issues = portFor(entity, absenceTypesPort, from).validateEffects(effects, attributes.category);
    const first = issues[0];
    if (first) {
      throw new HuvelaError('invalid_input', {
        i18nKey: first.i18nKey,
        message: 'time-off: effects refused by the pack',
        details: { rule: 'effects_refused', issues: issues.map(issue => ({ path: ['effects', issue.field], code: 'effects_refused', message: issue.i18nKey })) },
      });
    }
    if (attributes.evidenceDeliveryDays !== null && attributes.evidenceDeliveryDays < 0) throw refuse('invalid_input', 'delivery_days_negative', 'attributes');
  }

  if (!row) {
    if (source === 'organization') {
      const labels = input.labels ?? {};
      if (Object.keys(labels).length === 0) throw refuse('invalid_input', 'labels_required', 'labels');
      await addCatalogItem(ctx, { kind: absenceTypeCatalog.key, code: input.code, labels, activeFrom: from });
    }
    [row] = await ctx.tx.insert(timeOffAbsenceType).values({
      organizationId: ctx.organization.id,
      code: input.code,
      source,
      pack: packEntry ? entity.pack : null,
    }).returning();
  }
  else {
    [row] = await ctx.tx.update(timeOffAbsenceType).set({ version: row.version + 1 })
      .where(and(eq(timeOffAbsenceType.organizationId, ctx.organization.id), eq(timeOffAbsenceType.id, row.id)))
      .returning();
  }
  if (!row) throw new Error('time-off: the type row was not written');

  await absenceTypeVersions.change(ctx, {
    subjectId: row.id,
    from,
    value: {
      category: attributes.category,
      unit: attributes.unit,
      requestMode: attributes.requestMode,
      evidence: attributes.evidence,
      evidenceDocumentType: attributes.evidenceDocumentType,
      evidenceDeliveryDays: attributes.evidenceDeliveryDays,
      partialDays: attributes.partialDays,
      openEnd: attributes.openEnd,
      managerVisibility: attributes.managerVisibility,
      isProtected: attributes.protected,
      effects,
      active: input.active ?? true,
    },
  });
  await recordAuditEvent(ctx, {
    action: 'time-off.absence_type.saved',
    subject: { kind: absenceTypeKind, id: row.id },
    changes: [{ table: timeOffAbsenceType, id: row.id, fields: [{ column: timeOffAbsenceType.version, from: row.version - 1, to: row.version }] }],
  });
  return { code: row.code, source: row.source, version: row.version };
});
