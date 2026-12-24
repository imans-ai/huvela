import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { defineCommand, defineQuery, type OperationContext } from '../../../kernel/http';
import { defineSubjectKind, type Id } from '../../../kernel/ids';
import type { Instant, LocalDate } from '../../../kernel/time';
import { CORE_FINDINGS, DEFAULT_SEVERITY, SEVERITIES, type CoreFinding, type Finding, type Severity } from './domain/types';
import { worktimeResultSetting as setting } from './schema';

export const resultSettingKind = defineSubjectKind('worktime_result_setting');
export const resultSettingsInput = z.object({ graceHours: z.number().int().min(0).max(744), severities: z.partialRecord(z.enum(CORE_FINDINGS), z.enum(SEVERITIES)) });
type Settings = z.infer<typeof resultSettingsInput> & { version: number };
export const DEFAULT_GRACE_HOURS = 48;
type ReviewDeadline = (ctx: OperationContext, relationshipId: Id, date: LocalDate) => Promise<Instant | null>;
let deadline: ReviewDeadline | undefined;
export function registerAcquisitionReviewDeadline(read: ReviewDeadline) {
  deadline = read;
}
export function acquisitionReviewDeadline(ctx: OperationContext, relationshipId: Id, date: LocalDate) {
  return deadline?.(ctx, relationshipId, date) ?? null;
}
const scope = (ctx: OperationContext) => eq(setting.organizationId, ctx.organization.id);
const view = (row?: typeof setting.$inferSelect): Settings => row ? { graceHours: row.graceHours, severities: row.severities, version: row.version } : { graceHours: DEFAULT_GRACE_HOURS, severities: {}, version: 0 };
const permission = 'huvela.time.configure';
function requireConfigure(ctx: OperationContext) {
  if (!ctx.can(permission)) throw new HuvelaError('no_permission', { params: { permission } });
}

export async function readResultSettings(ctx: OperationContext) {
  const [row] = await ctx.tx.select().from(setting).where(scope(ctx));
  return view(row);
}

export const worktimeResultSettings = defineQuery('worktime.resultSettings', async (ctx, _input: Record<string, never>) => {
  requireConfigure(ctx);
  return { ...await readResultSettings(ctx), defaults: DEFAULT_SEVERITY };
});

export const saveWorktimeResultSettings = defineCommand('worktime.saveResultSettings', async (ctx, raw: z.input<typeof resultSettingsInput>) => {
  requireConfigure(ctx);
  const input = resultSettingsInput.parse(raw);
  for (const kind of CORE_FINDINGS) {
    const severity = input.severities[kind];
    if (severity && SEVERITIES.indexOf(severity) > SEVERITIES.indexOf(DEFAULT_SEVERITY[kind])) {
      throw new HuvelaError('invalid_input', { details: { issues: [{ path: ['severities', kind], code: 'severity_floor' }] } });
    }
  }
  const [row] = await ctx.tx.select().from(setting).where(scope(ctx)).for('update');
  ctx.expectVersion(row?.version ?? 0);
  const values = { ...input, version: (row?.version ?? 0) + 1 };
  const [saved] = row
    ? await ctx.tx.update(setting).set(values).where(scope(ctx)).returning()
    : await ctx.tx.insert(setting).values({ ...values, organizationId: ctx.organization.id }).onConflictDoNothing().returning();
  if (!saved) throw new HuvelaError('version_conflict');
  await recordAuditEvent(ctx, { action: 'worktime.result_setting.saved', subject: { kind: resultSettingKind, id: saved.id },
    changes: [{ table: setting, id: saved.id, fields: [setting.graceHours, setting.severities] }] });
  return view(saved);
});

export function raiseSeverity(finding: Finding, severities: Settings['severities'], packSeverity?: Severity | null): Finding {
  const configured = finding.pack ? undefined : severities[finding.kind as CoreFinding];
  const rank = Math.min(SEVERITIES.indexOf(finding.severity), configured ? SEVERITIES.indexOf(configured) : Infinity,
    packSeverity ? SEVERITIES.indexOf(packSeverity) : Infinity);
  const severity = SEVERITIES[rank] ?? finding.severity;
  return severity === finding.severity ? finding : { ...finding, severity, fingerprint: `${finding.fingerprint}@severity:${severity}` };
}
