/**
 * The Organization's design settings (`org_setting`, one row per Organization, made on first use):
 * the default reporting mode of new relationships (ADR 0016 item 2), the position-management switch
 * (ADR 0017; stored here, switched) and the organisation-design revision.
 *
 * The revision serialises edits to the organisation design (ADR 0016 item 6): every edit of the unit
 * tree, and later every edit of the reporting graph in `people`, first takes this row's lock with
 * `lockOrganisationDesign` and raises the revision, so two concurrent edits cannot both pass their
 * cycle checks.
 */
import { and, eq, sql } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { defineSubjectKind } from '../../../kernel/ids';
import { refuse } from './kinds';
import { REPORTING_MODES, type ReportingMode, orgSetting } from './schema';

export const orgSettingKind = defineSubjectKind('org_setting');

export interface OrgSettingsView {
  readonly defaultReportingMode: ReportingMode;
  readonly positionManagement: boolean;
  readonly designRevision: number;
  readonly version: number;
}

type SettingRow = typeof orgSetting.$inferSelect;

const view = (row: SettingRow): OrgSettingsView => ({
  defaultReportingMode: row.defaultReportingMode,
  positionManagement: row.positionManagement,
  designRevision: row.designRevision,
  version: row.version,
});

const DEFAULTS: OrgSettingsView = { defaultReportingMode: 'unit_head', positionManagement: false, designRevision: 0, version: 0 };

async function readRow(ctx: OperationContext, lock: boolean): Promise<SettingRow | null> {
  const query = ctx.tx.select().from(orgSetting).where(eq(orgSetting.organizationId, ctx.organization.id));
  const [row] = await (lock ? query.for('update') : query);
  return row ?? null;
}

/** The settings row, made with the defaults on first use, locked for the rest of the transaction. */
async function lockedRow(ctx: CommandContext): Promise<SettingRow> {
  await ctx.tx.insert(orgSetting).values({ organizationId: ctx.organization.id }).onConflictDoNothing({ target: orgSetting.organizationId });
  return (await readRow(ctx, true))!;
}

/**
 * Takes the organisation-design lock for the rest of the command and raises the revision; returns
 * the new revision. Every edit of the unit tree calls it before its checks; the people area calls it
 * before it edits headships or reporting lines.
 */
export async function lockOrganisationDesign(ctx: CommandContext): Promise<number> {
  const row = await lockedRow(ctx);
  const [updated] = await ctx.tx.update(orgSetting)
    .set({ designRevision: sql`${orgSetting.designRevision} + 1` })
    .where(and(eq(orgSetting.organizationId, ctx.organization.id), eq(orgSetting.id, row.id)))
    .returning({ designRevision: orgSetting.designRevision });
  return updated!.designRevision;
}

/** The Organization's design settings; the defaults while none were saved. */
export const orgSettings = defineQuery('org.settings', async (ctx, _input: Record<string, never>): Promise<OrgSettingsView> => {
  const row = await readRow(ctx, false);
  return row ? view(row) : DEFAULTS;
});

/** Changes the default reporting mode of new relationships. Send the version last read (0 before the first save). */
export const saveOrgSettings = defineCommand('org.saveSettings', async (ctx, input: { defaultReportingMode: ReportingMode }): Promise<OrgSettingsView> => {
  if (!(REPORTING_MODES as readonly string[]).includes(input.defaultReportingMode)) {
    throw refuse('invalid_input', 'reporting_mode', ['defaultReportingMode']);
  }
  const existing = await readRow(ctx, true);
  ctx.expectVersion(existing?.version ?? 0);
  const row = existing ?? await lockedRow(ctx);
  const [updated] = await ctx.tx.update(orgSetting)
    .set({ defaultReportingMode: input.defaultReportingMode, version: sql`${orgSetting.version} + 1` })
    .where(eq(orgSetting.id, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'org.settings.changed',
    subject: { kind: orgSettingKind, id: row.id },
    changes: [{ table: orgSetting, id: row.id, fields: [{ column: orgSetting.defaultReportingMode, from: row.defaultReportingMode, to: input.defaultReportingMode }] }],
  });
  return view(updated!);
});

/**
 * Switches position management on or off (ADR 0017). The positions group calls it from the command
 * that runs the backfill; nothing else should.
 */
export const setPositionManagement = defineCommand('org.setPositionManagement', async (ctx, input: { enabled: boolean }): Promise<OrgSettingsView> => {
  const row = await lockedRow(ctx);
  if (row.positionManagement === input.enabled) throw refuse('domain_rule_violated', 'nothing_changed', null);
  const [updated] = await ctx.tx.update(orgSetting)
    .set({ positionManagement: input.enabled, version: sql`${orgSetting.version} + 1` })
    .where(eq(orgSetting.id, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'org.settings.changed',
    subject: { kind: orgSettingKind, id: row.id },
    changes: [{ table: orgSetting, id: row.id, fields: [{ column: orgSetting.positionManagement, from: row.positionManagement, to: input.enabled }] }],
  });
  return view(updated!);
});
