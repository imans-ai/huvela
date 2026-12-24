/**
 * Who files (ADR 0053): a dated setting per Legal Entity and Filing Family, the families its pack
 * declares (`tables`, `non_periodic`, `sst`, `periodic` in Brazil). `processor` by default (the
 * external processor files from its own registration) or `huvela`, which means the Organization's
 * own team files by hand: nothing is transmitted in the first release. A family the pack marks as
 * needing an authoritative engine (`periodic`) may not be `huvela`: no engine exists. A country
 * without a pack has no Filing Families. Organization settings, not about a person:
 * `huvela.obligations.configure` to change, `huvela.obligations.view` to read. The per-event-type
 * override that may name an External Party is not built.
 */
import { and, eq } from 'drizzle-orm';
import { getExternalParty } from '../../people';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { defineTimeline } from '../../../kernel/timeline';
import { OBLIGATIONS_CONFIGURE, OBLIGATIONS_VIEW, filerCellKind, obligationsToday, requirePermission } from '../register/kinds';
import { filingsPortOf } from '../filings/requirements';
import { definitionsPortOf } from './definitions';
import type { Filer } from './domain/definitions';
import { refuse } from './errors';
import { obligationsFilerCell, obligationsFilerSetting } from './schema';

async function anchorsOf(ctx: OperationContext, id: Id): Promise<{ legalEntityId?: Id }> {
  const [row] = await ctx.tx.select({ legalEntityId: obligationsFilerCell.legalEntityId }).from(obligationsFilerCell)
    .where(and(eq(obligationsFilerCell.organizationId, ctx.organization.id), eq(obligationsFilerCell.id, id)));
  return row ? { legalEntityId: row.legalEntityId } : {};
}

/** A cell over time. Audit actions `obligations.filer.changed` and `.corrected`. */
const filerTimeline = defineTimeline({
  name: 'obligations.filer',
  table: obligationsFilerSetting,
  subject: filerCellKind,
  anchors: anchorsOf,
});

/** Who files a Filing Family at a Legal Entity on a date: the setting in force, or `processor`. */
export async function filerOf(ctx: OperationContext, input: { legalEntityId: Id; filingFamily: string; eventType?: string | null; date: LocalDate }): Promise<Filer> {
  return (await filerAssignmentOf(ctx, input)).filer;
}

export async function filerAssignmentOf(ctx: OperationContext, input: { legalEntityId: Id; filingFamily: string; eventType?: string | null; date: LocalDate }): Promise<{ filer: Filer; externalPartyId: Id | null }> {
  for (const key of [...(input.eventType ? [`${input.filingFamily}:${input.eventType}`] : []), input.filingFamily]) {
    const [cell] = await ctx.tx.select().from(obligationsFilerCell)
      .where(and(eq(obligationsFilerCell.organizationId, ctx.organization.id), eq(obligationsFilerCell.legalEntityId, input.legalEntityId), eq(obligationsFilerCell.filingFamily, key)))
      .limit(1);
    if (!cell) continue;
    const reading = await filerTimeline.at(ctx, { subjectId: cell.id, date: input.date });
    if (reading.state === 'known') return { filer: reading.value.filer, externalPartyId: reading.value.externalPartyId };
  }
  return { filer: 'processor', externalPartyId: null };
}

export interface FilerRow {
  readonly filingFamily: string;
  readonly labelKey: string;
  readonly filer: Filer;
  /** No setting is in force on the date: the default. */
  readonly isDefault: boolean;
  readonly from: LocalDate | null;
  /** The next setting already made for a later date. */
  readonly next: { readonly filer: Filer; readonly from: LocalDate } | null;
  /** `huvela` is refused for this family: it needs an authoritative engine. */
  readonly engineOnly: boolean;
  readonly eventType?: string;
  readonly externalPartyId?: Id | null;
  /** The cell's version, to send as `If-Match`; 0 for a family never set. */
  readonly version: number;
}

export interface FilersView {
  readonly legalEntityId: Id;
  readonly on: LocalDate;
  readonly rows: readonly FilerRow[];
}

async function filersOn(ctx: OperationContext, legalEntityId: Id, on: LocalDate): Promise<FilersView> {
  const entity = await getLegalEntity(ctx, { id: legalEntityId });
  const port = definitionsPortOf(entity, on);
  const cells = await ctx.tx.select().from(obligationsFilerCell)
    .where(and(eq(obligationsFilerCell.organizationId, ctx.organization.id), eq(obligationsFilerCell.legalEntityId, entity.id)));
  const rows: FilerRow[] = [];
  for (const family of port?.filingFamilies ?? []) {
    const engineOnly = port?.engineOnlyFamilies.includes(family.code) ?? false;
    const cell = cells.find(item => item.filingFamily === family.code);
    if (!cell) {
      rows.push({ filingFamily: family.code, labelKey: family.labelKey, filer: 'processor', isDefault: true, from: null, next: null, engineOnly, version: 0 });
      continue;
    }
    const history = await filerTimeline.history(ctx, { subjectId: cell.id });
    const current = history.rows.find(row => LocalDate.compare(row.from, on) <= 0 && (row.to === null || LocalDate.compare(on, row.to) < 0)) ?? null;
    const next = history.rows.find(row => LocalDate.compare(row.from, on) > 0) ?? null;
    rows.push({
      filingFamily: family.code,
      labelKey: family.labelKey,
      filer: current?.value.filer ?? 'processor',
      isDefault: current === null,
      from: current?.from ?? null,
      next: next ? { filer: next.value.filer, from: next.from } : null,
      engineOnly,
      version: cell.version,
    });
  }
  for (const event of filingsPortOf(entity.country, on)?.eventTypes.filter(item => item.family === 'sst' || cells.some(row => row.filingFamily === `${item.family}:${item.code}`)) ?? []) {
    const { family: filingFamily, code: eventType } = event;
    const cell = cells.find(row => row.filingFamily === `${filingFamily}:${eventType}`);
    const history = cell ? (await filerTimeline.history(ctx, { subjectId: cell.id })).rows : [];
    const current = history.find(row => LocalDate.compare(row.from, on) <= 0 && (row.to === null || LocalDate.compare(on, row.to) < 0));
    const next = history.find(row => LocalDate.compare(row.from, on) > 0);
    const assignment = current?.value ?? await filerAssignmentOf(ctx, { legalEntityId, filingFamily, date: on });
    rows.push({ filingFamily, eventType, labelKey: event.labelKey, ...assignment, from: current?.from ?? null, isDefault: !current, next: next ? { filer: next.value.filer, from: next.from } : null, engineOnly: port?.engineOnlyFamilies.includes(filingFamily) ?? false, version: cell?.version ?? 0 });
  }
  return { legalEntityId: entity.id, on, rows };
}

/** Who files each Filing Family at a Legal Entity on a date (today by default). */
export const filers = defineQuery('obligations.filers', async (ctx, input: { legalEntityId: Id; on?: LocalDate | null }): Promise<FilersView> => {
  requirePermission(ctx, OBLIGATIONS_VIEW);
  return filersOn(ctx, input.legalEntityId, input.on ? LocalDate.parse(input.on) : obligationsToday(ctx));
});

export interface SetFilerInput {
  readonly legalEntityId: Id;
  readonly filingFamily: string;
  readonly filer: Filer;
  readonly eventType?: string | null;
  readonly externalPartyId?: Id | null;
  /** The day the setting holds from. */
  readonly from: LocalDate;
  readonly reason?: string | null;
}

/**
 * Sets who files a Filing Family at a Legal Entity from a date (a Change on the cell's Timeline).
 * Send the cell's `version` as the expected version (0 for a family never set). Obligations already
 * opened keep their deliverer; the setting applies to those opened from then on.
 */
export const setFiler = defineCommand('obligations.setFiler', async (ctx: CommandContext, input: SetFilerInput): Promise<FilersView> => {
  requirePermission(ctx, OBLIGATIONS_CONFIGURE);
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const from = LocalDate.parse(input.from);
  const port = definitionsPortOf(entity, from);
  if (!port?.filingFamilies.some(family => family.code === input.filingFamily)) throw refuse('invalid_input', 'filing_family', ['filingFamily']);
  if (input.filer === 'huvela' && port.engineOnlyFamilies.includes(input.filingFamily)) throw refuse('domain_rule_violated', 'needs_engine', ['filer']);
  const eventType = input.eventType?.trim().toUpperCase() || null;
  if (eventType && !filingsPortOf(entity.country, from)?.eventTypes.some(event => event.code === eventType && event.family === input.filingFamily)) throw refuse('invalid_input', 'event_type', ['eventType']);
  if (input.externalPartyId) {
    if (!eventType || input.filer !== 'processor') throw refuse('invalid_input', 'external_party_requires_event_override', ['externalPartyId']);
    const party = await getExternalParty(ctx, { partyId: input.externalPartyId });
    if (party.archived) throw refuse('invalid_input', 'party_archived', ['externalPartyId']);
  }
  const key = eventType ? `${input.filingFamily}:${eventType}` : input.filingFamily;
  const [existing] = await ctx.tx.select().from(obligationsFilerCell)
    .where(and(eq(obligationsFilerCell.organizationId, ctx.organization.id), eq(obligationsFilerCell.legalEntityId, entity.id), eq(obligationsFilerCell.filingFamily, key)))
    .for('update');
  ctx.expectVersion(existing?.version ?? 0);
  const cell = existing ?? (await ctx.tx.insert(obligationsFilerCell).values({ organizationId: ctx.organization.id, legalEntityId: entity.id, filingFamily: key }).returning())[0]!;
  await filerTimeline.change(ctx, {
    subjectId: cell.id,
    from,
    value: { filer: input.filer, externalPartyId: input.externalPartyId ?? null },
    ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
  });
  await ctx.tx.update(obligationsFilerCell)
    .set({ version: cell.version + 1 })
    .where(and(eq(obligationsFilerCell.organizationId, ctx.organization.id), eq(obligationsFilerCell.id, cell.id)));
  return filersOn(ctx, entity.id, from);
});
