/**
 * The per-Legal-Entity overlay of the Processing Registry and the registry as the processing record
 * shows it. The Legal Entity is the default controller; the overlay records, per activity and over
 * time, a different controller, the privacy officer's contact, the recipients, notes on the legal
 * basis and the retention period the Organization chose, which may extend the legal minimum and
 * never shorten it.
 */
import { and, eq, sql } from 'drizzle-orm';
import type { DataClass } from '../../db/schema/columns';
import { recordAuditEvent } from '../audit';
import { type OperationContext, defineCommand, defineQuery } from '../http';
import type { Id } from '../ids';
import { type LegalEntityView, getLegalEntity, listLegalEntities } from '../structure';
import type { LocalDate } from '../time';
import { defineTimeline } from '../timeline';
import { type ConfirmationRow, type RetentionPeriodView, confirmationsOf, periodView } from './confirmation';
import { checkOrganizationPeriod } from './domain/retention';
import { refuse } from './errors';
import { processingOverlayKind, privacyToday } from './kinds';
import { legalBasisArticle, legalMinimum } from './minima';
import { PRIVACY_MANAGE, requirePermission, requireView } from './permissions';
import { declarationOf, declarations } from './registry';
import { processingOverlay, processingOverlayVersion } from './schema';

async function anchorsOf(ctx: OperationContext, id: Id): Promise<{ legalEntityId?: Id }> {
  const [row] = await ctx.tx.select({ legalEntityId: processingOverlay.legalEntityId }).from(processingOverlay)
    .where(and(eq(processingOverlay.organizationId, ctx.organization.id), eq(processingOverlay.id, id)));
  return row ? { legalEntityId: row.legalEntityId } : {};
}

/** The overlay of one activity at one Legal Entity over time. Audit actions `privacy.overlay.changed` and `.corrected`. */
const overlayTimeline = defineTimeline({
  name: 'privacy.overlay',
  table: processingOverlayVersion,
  subject: processingOverlayKind,
  anchors: anchorsOf,
});

/** What the overlay says about an activity at a Legal Entity on a date. */
export interface OverlayValue {
  /** `null`: the Legal Entity itself is the controller. */
  readonly controller: string | null;
  readonly privacyOfficer: string | null;
  readonly recipients: readonly string[];
  readonly legalBasisNotes: string | null;
  /** The Organization's retention period in months; `null`: the legal minimum. */
  readonly retentionMonths: number | null;
  readonly from: LocalDate;
  readonly to: LocalDate | null;
}

export interface OverlayInput {
  readonly legalEntityId: Id;
  readonly activity: string;
  /** The day the overlay takes effect. */
  readonly from: LocalDate;
  readonly controller?: string | null;
  readonly privacyOfficer?: string | null;
  readonly recipients?: readonly string[];
  readonly legalBasisNotes?: string | null;
  /** Months from the record's anchor; refused below the legal minimum. `null`: the minimum. */
  readonly retentionMonths?: number | null;
  readonly reason?: string | null;
}

export interface OverlayView {
  readonly id: Id;
  readonly legalEntityId: Id;
  readonly activity: string;
  readonly version: number;
  readonly current: OverlayValue | null;
}

const optionalText = (value: string | null | undefined): string | null => value?.trim() || null;

/** The Organization's retention period for an activity at a Legal Entity on a date; `null` when it chose none. */
export async function organizationMonths(ctx: OperationContext, input: { legalEntityId: Id; activity: string; on: LocalDate }): Promise<number | null> {
  const [row] = await ctx.tx.select({ id: processingOverlay.id }).from(processingOverlay)
    .where(and(eq(processingOverlay.organizationId, ctx.organization.id), eq(processingOverlay.legalEntityId, input.legalEntityId), eq(processingOverlay.activity, input.activity)));
  if (!row) return null;
  const reading = await overlayTimeline.at(ctx, { subjectId: row.id, date: input.on });
  return reading.state === 'known' ? reading.value.retentionMonths : null;
}

/**
 * Sets the overlay of a registered activity at a Legal Entity from a date (a Change on its
 * Timeline). A retention period below the legal minimum of the Legal Entity's Country Pack is
 * refused (`invalid_input`, `below_minimum`). Send the overlay's `version` as the expected version
 * (0 for a new one).
 */
export const setProcessingOverlay = defineCommand('privacy.setProcessingOverlay', async (ctx, input: OverlayInput): Promise<OverlayView> => {
  requirePermission(ctx, PRIVACY_MANAGE);
  const registered = declarationOf(input.activity);
  if (!registered) throw refuse('invalid_input', 'unknown_activity', ['activity']);
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const retentionMonths = input.retentionMonths ?? null;
  if (retentionMonths !== null) {
    const check = checkOrganizationPeriod(retentionMonths, legalMinimum(entity, registered.declaration.retention, input.from)?.minimum ?? null);
    if (!check.ok) throw refuse('invalid_input', check.problem, ['retentionMonths'], check.minimumMonths === undefined ? {} : { minimum: String(check.minimumMonths) });
  }

  const [existing] = await ctx.tx.select().from(processingOverlay)
    .where(and(eq(processingOverlay.organizationId, ctx.organization.id), eq(processingOverlay.legalEntityId, entity.id), eq(processingOverlay.activity, input.activity)))
    .for('update');
  ctx.expectVersion(existing?.version ?? 0);
  let row = existing;
  if (!row) {
    [row] = await ctx.tx.insert(processingOverlay).values({ organizationId: ctx.organization.id, legalEntityId: entity.id, activity: input.activity }).returning();
    await recordAuditEvent(ctx, {
      action: 'privacy.overlay.created',
      subject: { kind: processingOverlayKind, id: row!.id, legalEntityId: entity.id },
      changes: [{ table: processingOverlay, id: row!.id, fields: [{ column: processingOverlay.activity, to: input.activity }] }],
    });
  }
  else {
    await ctx.tx.update(processingOverlay).set({ version: sql`${processingOverlay.version} + 1` }).where(eq(processingOverlay.id, row.id));
  }
  await overlayTimeline.change(ctx, {
    subjectId: row!.id,
    from: input.from,
    value: {
      controller: optionalText(input.controller),
      privacyOfficer: optionalText(input.privacyOfficer),
      recipients: (input.recipients ?? []).map(item => item.trim()).filter(item => item !== ''),
      legalBasisNotes: optionalText(input.legalBasisNotes),
      retentionMonths,
    },
    reason: optionalText(input.reason) ?? undefined,
  });
  const reading = await overlayTimeline.at(ctx, { subjectId: row!.id, date: input.from });
  return {
    id: row!.id,
    legalEntityId: entity.id,
    activity: input.activity,
    version: (existing?.version ?? 0) + 1,
    current: reading.state === 'known' ? { ...reading.value, from: reading.from, to: reading.to } : null,
  };
});

// ---------------------------------------------------------------------------------------------
// The processing record

export interface RegistryEntityView {
  readonly legalEntityId: Id;
  readonly legalEntityName: string;
  readonly pack: string;
  /** Where the Legal Entity's law states the legal basis; `null` when its pack does not say. */
  readonly legalBasisArticle: { readonly article: string; readonly sensitiveArticle: string | null; readonly awaitingValidation: boolean } | null;
  /** The legal minimum of the retention rule; `null`: the pack lists none, records are retained. */
  readonly legalMinimum: {
    readonly months: number;
    /** The pack's default period, used while the Organization chose none; `null`: none. */
    readonly defaultMonths: number | null;
    readonly countedFrom: string;
    readonly source: string;
    readonly awaitingValidation: boolean;
    readonly note: string | null;
  } | null;
  readonly overlay: OverlayValue | null;
  /** The overlay's version, to send as `If-Match` when changing it; 0 while it has none. */
  readonly overlayVersion: number;
  /** The period in force and whether someone confirmed it (ADR 0072). */
  readonly period: RetentionPeriodView;
}

export interface RegistryActivityView {
  readonly module: string;
  readonly activity: string;
  readonly purposeKey: string;
  readonly dataClasses: readonly DataClass[];
  readonly legalBasis: string;
  readonly retention: string;
  readonly exportable: boolean;
  readonly erasable: boolean;
  readonly legalEntities: readonly RegistryEntityView[];
}

export interface ProcessingRegistryView {
  readonly on: LocalDate;
  readonly activities: readonly RegistryActivityView[];
}

/** Every overlay in force on a date, keyed `<legalEntityId>:<activity>`. */
export async function overlaysOn(ctx: OperationContext, on: LocalDate): Promise<Map<string, OverlayValue>> {
  const rows = await ctx.tx.select().from(processingOverlay).where(eq(processingOverlay.organizationId, ctx.organization.id));
  const readings = await overlayTimeline.atMany(ctx, { subjectIds: rows.map(row => row.id), date: on });
  const values = new Map<string, OverlayValue>();
  for (const row of rows) {
    const reading = readings.get(row.id);
    if (reading?.state === 'known') values.set(`${row.legalEntityId}:${row.activity}`, { ...reading.value, from: reading.from, to: reading.to });
  }
  return values;
}

interface EntityContext {
  readonly overlay: OverlayValue | null;
  readonly overlayVersion: number;
  readonly confirmation: ConfirmationRow | null;
}

function entityView(entity: LegalEntityView, declaration: { activity: string; legalBasis: string; retention: string }, on: LocalDate, context: EntityContext): RegistryEntityView {
  const minimum = legalMinimum(entity, declaration.retention, on);
  return {
    legalEntityId: entity.id,
    legalEntityName: entity.displayName,
    pack: entity.pack,
    legalBasisArticle: legalBasisArticle(entity, declaration.legalBasis, on),
    legalMinimum: minimum
      ? {
          months: minimum.entry.months,
          defaultMonths: minimum.entry.defaultMonths ?? null,
          countedFrom: minimum.entry.countedFrom,
          source: minimum.entry.source,
          awaitingValidation: minimum.entry.awaitingValidation,
          note: minimum.entry.note,
        }
      : null,
    overlay: context.overlay,
    overlayVersion: context.overlayVersion,
    period: periodView(entity, declaration.activity, on, context.overlay?.retentionMonths ?? null, context.confirmation),
  };
}

/**
 * The record of processing operations on a date (today by default): every declared activity with
 * its purpose, classes, legal basis and retention rule, and per Legal Entity in use the article of
 * the basis, the legal minimum and the overlay. Always what the code declares.
 */
export const processingRegistry = defineQuery('privacy.processingRegistry', async (ctx, input: { on?: LocalDate }): Promise<ProcessingRegistryView> => {
  requireView(ctx);
  const on = input.on ?? privacyToday(ctx);
  const entities = await listLegalEntities(ctx, {});
  const overlays = await overlaysOn(ctx, on);
  const versions = new Map((await ctx.tx.select({ legalEntityId: processingOverlay.legalEntityId, activity: processingOverlay.activity, version: processingOverlay.version })
    .from(processingOverlay).where(eq(processingOverlay.organizationId, ctx.organization.id))).map(row => [`${row.legalEntityId}:${row.activity}`, row.version]));
  const confirmations = await confirmationsOf(ctx);
  const activities = declarations().map(({ module, declaration }) => ({
    module,
    activity: declaration.activity,
    purposeKey: declaration.purposeKey,
    dataClasses: [...declaration.dataClasses],
    legalBasis: declaration.legalBasis,
    retention: declaration.retention,
    exportable: declaration.export !== undefined,
    erasable: declaration.erase !== undefined,
    legalEntities: entities.map((entity) => {
      const key = `${entity.id}:${declaration.activity}`;
      return entityView(entity, declaration, on, { overlay: overlays.get(key) ?? null, overlayVersion: versions.get(key) ?? 0, confirmation: confirmations.get(key) ?? null });
    }),
  }));
  return { on, activities };
});
