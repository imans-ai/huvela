/**
 * The Organization's recruiting settings: today only whether a requisition needs approval
 * (`required`, the default) or is authorised directly by a holder of
 * `huvela.recruiting.requisitions_manage`. Read with the defaults while nothing was saved.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import { REQUISITION_APPROVAL, type RequisitionApproval, STAGE_KINDS, type StageKind } from './domain/model';
import { groupErrors } from './errors';
import { RECRUITING_CONFIGURE, settingsKind } from './kinds';
import { INTERNAL_POSTING_SCOPES, PLAN_ENFORCEMENT, recruitingSettings } from './schema';

const { refuse, noPermission } = groupErrors('configuration');

export interface RecruitingSettingsView {
  readonly requisitionApproval: RequisitionApproval;
  readonly internalPostingScope: (typeof INTERNAL_POSTING_SCOPES)[number];
  readonly planEnforcement: (typeof PLAN_ENFORCEMENT)[number];
  readonly confidentialByDefault: boolean;
  readonly identityHiddenUntil: StageKind | null;
  /** 0 while nothing was saved: send it as the expected version of the first save. */
  readonly version: number;
}

export interface SaveSettingsInput {
  readonly requisitionApproval: RequisitionApproval;
  readonly internalPostingScope?: RecruitingSettingsView['internalPostingScope'];
  readonly planEnforcement?: RecruitingSettingsView['planEnforcement'];
  readonly confidentialByDefault?: boolean;
  readonly identityHiddenUntil?: StageKind | null;
}

const viewOf = (row: typeof recruitingSettings.$inferSelect | undefined): RecruitingSettingsView => ({
  requisitionApproval: row?.requisitionApproval ?? 'required', internalPostingScope: row?.internalPostingScope ?? 'legal_entity',
  planEnforcement: row?.planEnforcement ?? 'off', confidentialByDefault: row?.confidentialByDefault ?? false,
  identityHiddenUntil: row?.identityHiddenUntil ?? null, version: row?.version ?? 0,
});

/** The settings in force, or the defaults with version 0. */
export async function settingsOf(ctx: OperationContext): Promise<RecruitingSettingsView> {
  const [row] = await ctx.tx.select().from(recruitingSettings).where(eq(recruitingSettings.organizationId, ctx.organization.id));
  return viewOf(row);
}

/** Saves the settings with their audit event; the command and the demo come here. */
export async function writeSettings(ctx: CommandContext, input: SaveSettingsInput): Promise<RecruitingSettingsView> {
  if (!(REQUISITION_APPROVAL as readonly string[]).includes(input.requisitionApproval)) throw refuse('invalid_input', 'requisition_approval_invalid', ['requisitionApproval']);
  const [row] = await ctx.tx.select().from(recruitingSettings).where(eq(recruitingSettings.organizationId, ctx.organization.id)).for('update');
  ctx.expectVersion(row?.version ?? 0);
  const internalPostingScope = input.internalPostingScope ?? row?.internalPostingScope ?? 'legal_entity';
  if (!INTERNAL_POSTING_SCOPES.includes(internalPostingScope)) throw refuse('invalid_input', 'internal_posting_scope_invalid');
  const planEnforcement = input.planEnforcement ?? row?.planEnforcement ?? 'off';
  if (!PLAN_ENFORCEMENT.includes(planEnforcement)) throw refuse('invalid_input', 'plan_enforcement_invalid');
  const identityHiddenUntil = input.identityHiddenUntil === undefined ? row?.identityHiddenUntil ?? null : input.identityHiddenUntil;
  if (identityHiddenUntil !== null && !STAGE_KINDS.includes(identityHiddenUntil)) throw refuse('invalid_input', 'stage_kind_invalid');
  const values = { requisitionApproval: input.requisitionApproval, internalPostingScope, planEnforcement, identityHiddenUntil, confidentialByDefault: input.confidentialByDefault ?? row?.confidentialByDefault ?? false };
  const [saved] = row
    ? await ctx.tx.update(recruitingSettings).set({ ...values, version: row.version + 1 })
        .where(and(eq(recruitingSettings.organizationId, ctx.organization.id), eq(recruitingSettings.id, row.id))).returning()
    : await ctx.tx.insert(recruitingSettings).values({ ...values, organizationId: ctx.organization.id }).returning();
  await recordAuditEvent(ctx, {
    action: 'recruiting.settings.saved',
    subject: { kind: settingsKind, id: saved!.id },
    changes: [{ table: recruitingSettings, id: saved!.id, fields: [
      { column: recruitingSettings.requisitionApproval, from: row?.requisitionApproval ?? 'required', to: input.requisitionApproval },
      { column: recruitingSettings.internalPostingScope, from: row?.internalPostingScope ?? 'legal_entity', to: internalPostingScope },
      { column: recruitingSettings.planEnforcement, from: row?.planEnforcement ?? 'off', to: planEnforcement },
      { column: recruitingSettings.identityHiddenUntil, from: row?.identityHiddenUntil ?? null, to: identityHiddenUntil },
      { column: recruitingSettings.confidentialByDefault, from: row?.confidentialByDefault ?? false, to: values.confidentialByDefault },
    ] }],
  });
  return viewOf(saved);
}

/** Changes the recruiting settings (`huvela.recruiting.configure`); send the version last read (0 for the first save). */
export const saveSettings = defineCommand('recruiting.saveSettings', async (ctx, input: SaveSettingsInput): Promise<RecruitingSettingsView> => {
  if (!ctx.can(RECRUITING_CONFIGURE)) throw noPermission(RECRUITING_CONFIGURE);
  return writeSettings(ctx, input);
});
