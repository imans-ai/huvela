/**
 * What an announcement asks of its readers, and the "Show opened detail" switch (ADR 0142 as
 * amended).
 *
 * - `asksOf` / `writeAsks`: the Read Confirmation (with its deadline in business days and its
 *   enrolment end), the common-area flag and the linked Policy Document of one announcement. The
 *   Publications group calls these from `saveAnnouncement`: a change of what is asked is a change of
 *   content, so it adds a version and restarts a review. Confirmation is chosen before the first
 *   publication and never switched on or off afterwards (that takes a new announcement).
 * - `followUpSettings` / `setFollowUpDetail`: the switch, on by default for the Organization; a
 *   Legal Entity may turn it off; a Country Pack may force it off (`intranet.conduct`). Off hides
 *   the split at once; on reaches only what is published afterwards, because each request carries
 *   the stamp it was created with.
 * - `detailAllowed`: the switch for one person now, over every Legal Entity they are addressed
 *   through.
 */
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { AuditChange } from '../../../kernel/audit';
import { recordAuditEvent } from '../../../kernel/audit';
import { portFor } from '../../../kernel/country';
import { acceptanceStates } from '../../../kernel/documents';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getLegalEntity, listLegalEntities } from '../../../kernel/structure';
import type { LocalDate } from '../../../kernel/time';
import { intranetToday } from '../publications/kinds';
import { DEFAULT_DUE_DAYS, type DetailSwitch, type Enrolment, MAX_DUE_DAYS, switchAllows } from './domain/followup';
import { refuseConfirmation } from './errors';
import { INTRANET_CONFIGURE, followUpSettingKind } from './kinds';
import { conductPort } from './ports';
import { intranetAnnouncement, intranetFollowUpSetting } from './schema';

export type AnnouncementAsksRow = typeof intranetAnnouncement.$inferSelect;

/** What an announcement asks of its readers. */
export interface AnnouncementAsks {
  readonly confirmationRequired: boolean;
  /** Business days to confirm, when confirmation is required. */
  readonly dueDays: number | null;
  readonly enrolment: Enrolment;
  readonly commonArea: boolean;
  readonly policyId: Id | null;
}

export const NO_ASKS: AnnouncementAsks = { confirmationRequired: false, dueDays: null, enrolment: 'due_date', commonArea: false, policyId: null };

/** The Read Confirmation part of an editor's form. */
export interface ReadConfirmationInput {
  readonly required: boolean;
  /** Default five business days. */
  readonly dueDays?: number | null;
  /** Default: late entrants are asked until the due date. */
  readonly enrolment?: Enrolment | null;
}

/** What `saveAnnouncement` passes on, each part absent to keep it. */
export interface AsksInput {
  readonly readConfirmation?: ReadConfirmationInput | null;
  readonly commonArea?: boolean | null;
  readonly policyId?: Id | null;
}

const asksFrom = (row: AnnouncementAsksRow | undefined): AnnouncementAsks => (row
  ? { confirmationRequired: row.confirmationRequired, dueDays: row.dueDays, enrolment: row.enrolment, commonArea: row.commonArea, policyId: row.policyId }
  : NO_ASKS);

export async function asksRow(ctx: OperationContext, publicationId: Id): Promise<AnnouncementAsksRow | null> {
  const [row] = await ctx.tx.select().from(intranetAnnouncement)
    .where(and(eq(intranetAnnouncement.organizationId, ctx.organization.id), eq(intranetAnnouncement.publicationId, publicationId)));
  return row ?? null;
}

/** What one announcement asks. */
export async function asksOf(ctx: OperationContext, publicationId: Id): Promise<AnnouncementAsks> {
  return asksFrom((await asksRow(ctx, publicationId)) ?? undefined);
}

/** What several announcements ask, by publication id. */
export async function asksMany(ctx: OperationContext, publicationIds: readonly Id[]): Promise<Map<Id, AnnouncementAsks>> {
  const found = new Map<Id, AnnouncementAsks>();
  if (publicationIds.length === 0) return found;
  const rows = await ctx.tx.select().from(intranetAnnouncement)
    .where(and(eq(intranetAnnouncement.organizationId, ctx.organization.id), inArray(intranetAnnouncement.publicationId, [...new Set(publicationIds)])));
  for (const id of publicationIds) found.set(id, asksFrom(rows.find(row => row.publicationId === id)));
  return found;
}

/** Whether two sets of asks are the same. */
export const sameAsks = (a: AnnouncementAsks, b: AnnouncementAsks) => a.confirmationRequired === b.confirmationRequired && a.dueDays === b.dueDays
  && a.enrolment === b.enrolment && a.commonArea === b.commonArea && a.policyId === b.policyId;

/** The asks a save would store, checked; the current ones where the input leaves a part out. */
export async function nextAsks(ctx: OperationContext, input: { readonly current: AnnouncementAsks; readonly asks: AsksInput; readonly published: boolean; readonly spaceKind: string }): Promise<AnnouncementAsks> {
  const { current, asks } = input;
  let next: AnnouncementAsks = current;
  if (asks.readConfirmation !== undefined && asks.readConfirmation !== null) {
    const required = asks.readConfirmation.required;
    if (input.published && required !== current.confirmationRequired) {
      throw refuseConfirmation('domain_rule_violated', 'confirmation_fixed', ['readConfirmation', 'required']);
    }
    if (required && input.spaceKind === 'representatives_board') throw refuseConfirmation('domain_rule_violated', 'not_on_board', ['readConfirmation', 'required']);
    const dueDays = required ? asks.readConfirmation.dueDays ?? current.dueDays ?? DEFAULT_DUE_DAYS : null;
    if (dueDays !== null && (!Number.isInteger(dueDays) || dueDays < 1 || dueDays > MAX_DUE_DAYS)) {
      throw refuseConfirmation('invalid_input', 'due_days_out_of_range', ['readConfirmation', 'dueDays'], { max: MAX_DUE_DAYS });
    }
    if (input.published && required && (dueDays !== current.dueDays || (asks.readConfirmation.enrolment ?? current.enrolment) !== current.enrolment)) {
      throw refuseConfirmation('domain_rule_violated', 'deadline_fixed', ['readConfirmation', 'dueDays']);
    }
    next = { ...next, confirmationRequired: required, dueDays, enrolment: required ? asks.readConfirmation.enrolment ?? current.enrolment : 'due_date' };
  }
  if (asks.commonArea !== undefined && asks.commonArea !== null) next = { ...next, commonArea: asks.commonArea };
  if (asks.policyId !== undefined) {
    if (asks.policyId !== null && asks.policyId !== current.policyId) {
      try {
        await acceptanceStates(ctx, { policyId: asks.policyId, personIds: [] });
      }
      catch (error) {
        if (error instanceof HuvelaError && error.code === 'not_found') throw refuseConfirmation('invalid_input', 'unknown_policy', ['policyId']);
        throw error;
      }
    }
    next = { ...next, policyId: asks.policyId };
  }
  return next;
}

/** Stores the asks of an announcement; returns the audit changes naming its row, or none when nothing changed. */
export async function writeAsks(ctx: CommandContext, publicationId: Id, asks: AnnouncementAsks): Promise<AuditChange[]> {
  const row = await asksRow(ctx, publicationId);
  if (row && sameAsks(asksFrom(row), asks)) return [];
  if (!row && sameAsks(NO_ASKS, asks)) return [];
  const values = {
    confirmationRequired: asks.confirmationRequired,
    dueDays: asks.dueDays,
    enrolment: asks.enrolment,
    commonArea: asks.commonArea,
    policyId: asks.policyId,
  };
  const [saved] = row
    ? await ctx.tx.update(intranetAnnouncement).set(values).where(and(eq(intranetAnnouncement.organizationId, ctx.organization.id), eq(intranetAnnouncement.id, row.id))).returning()
    : await ctx.tx.insert(intranetAnnouncement).values({ organizationId: ctx.organization.id, publicationId, ...values }).returning();
  return [{
    table: intranetAnnouncement,
    id: saved!.id,
    fields: [
      { column: intranetAnnouncement.confirmationRequired, from: row?.confirmationRequired ?? false, to: asks.confirmationRequired },
      { column: intranetAnnouncement.dueDays, from: row?.dueDays ?? null, to: asks.dueDays },
      { column: intranetAnnouncement.commonArea, from: row?.commonArea ?? false, to: asks.commonArea },
      { column: intranetAnnouncement.policyId, from: row?.policyId ?? null, to: asks.policyId },
    ],
  }];
}

// ---------------------------------------------------------------------------------------------
// "Show opened detail"

type SettingRow = typeof intranetFollowUpSetting.$inferSelect;

async function settingRows(ctx: OperationContext): Promise<SettingRow[]> {
  return ctx.tx.select().from(intranetFollowUpSetting).where(eq(intranetFollowUpSetting.organizationId, ctx.organization.id));
}

/** Whether a pack forces the split off for a Legal Entity's people. */
async function packForcesOff(ctx: OperationContext, legalEntityId: Id, on: LocalDate): Promise<boolean> {
  const entity = await getLegalEntity(ctx, { id: legalEntityId });
  return portFor(entity, conductPort, on).policy(on).followUpDetail === 'forced_off';
}

/** Whether a Country Pack asks for the working-time line on a Legal Entity's confirmation-required announcements. */
export async function workingTimeLine(ctx: OperationContext, legalEntityId: Id, on: LocalDate): Promise<boolean> {
  const entity = await getLegalEntity(ctx, { id: legalEntityId });
  return portFor(entity, conductPort, on).policy(on).workingTimeLine;
}

/** The switch for a person addressed through these Legal Entities, on a date: every one must allow it. */
export async function detailAllowed(ctx: OperationContext, legalEntityIds: readonly Id[], on: LocalDate, rows?: readonly SettingRow[]): Promise<boolean> {
  const settings = rows ?? await settingRows(ctx);
  const organization = settings.find(row => row.legalEntityId === null)?.shown ?? true;
  const ids = [...new Set(legalEntityIds)];
  let forced = false;
  for (const id of ids) if (await packForcesOff(ctx, id, on)) forced = true;
  const input: DetailSwitch = {
    organization,
    legalEntities: ids.map(id => settings.find(row => row.legalEntityId === id)?.shown ?? true),
    packForcesOff: forced,
  };
  return switchAllows(input);
}

/** A cache of the switch per set of Legal Entities, for one read. */
export function detailCache(ctx: OperationContext, on: LocalDate): (legalEntityIds: readonly Id[]) => Promise<boolean> {
  let rows: SettingRow[] | null = null;
  const known = new Map<string, boolean>();
  return async (legalEntityIds) => {
    rows ??= await settingRows(ctx);
    const key = [...new Set(legalEntityIds)].sort().join(',');
    const cached = known.get(key);
    if (cached !== undefined) return cached;
    const value = await detailAllowed(ctx, legalEntityIds, on, rows);
    known.set(key, value);
    return value;
  };
}

export interface FollowUpSettingsView {
  readonly organization: { readonly shown: boolean; readonly version: number };
  readonly legalEntities: readonly {
    readonly id: Id;
    readonly name: string;
    /** The Legal Entity's own setting: `false` when it turned the detail off. */
    readonly shown: boolean;
    /** Its Country Pack forces the detail off. */
    readonly forcedOff: boolean;
    readonly version: number;
  }[];
}

/** The switch as the settings page shows it. The route checks `huvela.intranet.configure`. */
export const followUpSettings = defineQuery('intranet.followUpSettings', async (ctx, _input: Record<string, never>): Promise<FollowUpSettingsView> => {
  const rows = await settingRows(ctx);
  const on = intranetToday(ctx);
  const organization = rows.find(row => row.legalEntityId === null);
  const entities = await listLegalEntities(ctx, {});
  const legalEntities = [];
  for (const entity of entities) {
    const own = rows.find(row => row.legalEntityId === entity.id);
    legalEntities.push({ id: entity.id, name: entity.displayName, shown: own?.shown ?? true, forcedOff: await packForcesOff(ctx, entity.id, on), version: own?.version ?? 0 });
  }
  return { organization: { shown: organization?.shown ?? true, version: organization?.version ?? 0 }, legalEntities };
});

export interface SetFollowUpDetailInput {
  /** `null`: the Organization's setting. */
  readonly legalEntityId: Id | null;
  readonly shown: boolean;
}

/** Turns "Show opened detail" on or off for the Organization or one Legal Entity (send its version, 0 when never set). */
export const setFollowUpDetail = defineCommand('intranet.setFollowUpDetail', async (ctx, input: SetFollowUpDetailInput): Promise<{ shown: boolean; version: number }> => {
  if (!ctx.can(INTRANET_CONFIGURE)) throw new HuvelaError('no_permission', { params: { permission: INTRANET_CONFIGURE }, message: `intranet: needs ${INTRANET_CONFIGURE}` });
  if (input.legalEntityId) await getLegalEntity(ctx, { id: input.legalEntityId });
  const where = and(
    eq(intranetFollowUpSetting.organizationId, ctx.organization.id),
    input.legalEntityId ? eq(intranetFollowUpSetting.legalEntityId, input.legalEntityId) : isNull(intranetFollowUpSetting.legalEntityId),
  );
  const [row] = await ctx.tx.select().from(intranetFollowUpSetting).where(where).for('update');
  ctx.expectVersion(row?.version ?? 0);
  const [saved] = row
    ? await ctx.tx.update(intranetFollowUpSetting).set({ shown: input.shown, version: row.version + 1 }).where(and(eq(intranetFollowUpSetting.organizationId, ctx.organization.id), eq(intranetFollowUpSetting.id, row.id))).returning()
    : await ctx.tx.insert(intranetFollowUpSetting).values({ organizationId: ctx.organization.id, legalEntityId: input.legalEntityId, shown: input.shown }).returning();
  await recordAuditEvent(ctx, {
    action: 'intranet.follow_up_setting.changed',
    subject: { kind: followUpSettingKind, id: saved!.id, ...(input.legalEntityId ? { legalEntityId: input.legalEntityId } : {}) },
    changes: [{ table: intranetFollowUpSetting, id: saved!.id, fields: [{ column: intranetFollowUpSetting.shown, from: row?.shown ?? true, to: input.shown }] }],
  });
  return { shown: saved!.shown, version: saved!.version };
});
