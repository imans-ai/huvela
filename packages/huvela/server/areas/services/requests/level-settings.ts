import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { calendarOfEstablishment, calendarOfLegalEntity } from '../../../kernel/calendar';
import { defineCommand, defineQuery, type OperationContext } from '../../../kernel/http';
import { type Id, defineSubjectKind } from '../../../kernel/ids';
import { deskByKey } from '../desk/desks';
import { SERVICES_CONFIGURE } from '../offer/kinds';
import { noPermission, refuse } from './errors';
import { type RequestRow, servicesDeskLevelSettings, servicesLevelSettings } from './schema';

export const levelsKind = defineSubjectKind('services_level_settings');

const defaults = { enabled: true, reopenDays: 5, version: 0 };
const deskDefaults = { legalEntityId: null, establishmentId: null, escalationPersonId: null, escalationDays: null, version: 0 };

export async function levelSettingsOf(ctx: OperationContext) {
  const [row] = await ctx.tx.select().from(servicesLevelSettings).where(eq(servicesLevelSettings.organizationId, ctx.organization.id));
  return row ?? defaults;
}

async function deskSettingsOf(ctx: OperationContext, deskId: Id) {
  const [row] = await ctx.tx.select().from(servicesDeskLevelSettings)
    .where(and(eq(servicesDeskLevelSettings.organizationId, ctx.organization.id), eq(servicesDeskLevelSettings.deskId, deskId)));
  return row ?? deskDefaults;
}

export async function calendarForRequest(ctx: OperationContext, row: Pick<RequestRow, 'deskId' | 'legalEntityId'>) {
  const settings = await deskSettingsOf(ctx, row.deskId);
  const calendar = settings.establishmentId
    ? await calendarOfEstablishment(ctx, { establishmentId: settings.establishmentId })
    : await calendarOfLegalEntity(ctx, { legalEntityId: settings.legalEntityId ?? row.legalEntityId });
  return { calendar, settings };
}

function configure(ctx: OperationContext): void {
  if (!ctx.can(SERVICES_CONFIGURE)) throw noPermission(SERVICES_CONFIGURE);
}

async function configuredDesk(ctx: OperationContext, key: string) {
  const desk = await deskByKey(ctx, key);
  if (!desk) throw refuse('invalid_input', 'unknown_desk', ['deskKey']);
  return desk;
}

export const serviceLevelSettings = defineQuery('services.levelSettings', async (ctx, input: { deskKey?: string }) => {
  configure(ctx);
  if (input.deskKey) {
    const { legalEntityId, establishmentId, escalationPersonId, escalationDays, version } = await deskSettingsOf(ctx, (await configuredDesk(ctx, input.deskKey)).id);
    return { legalEntityId, establishmentId, escalationPersonId, escalationDays, version };
  }
  const { enabled, reopenDays, version } = await levelSettingsOf(ctx);
  return { enabled, reopenDays, version };
});

export const setServiceLevelSettings = defineCommand('services.setLevelSettings', async (ctx, input: { enabled: boolean; reopenDays: number }) => {
  configure(ctx);
  if (typeof input.enabled !== 'boolean' || !Number.isInteger(input.reopenDays) || input.reopenDays < 1 || input.reopenDays > 20) {
    throw refuse('invalid_input', 'reopen_days', ['reopenDays']);
  }
  const organizationId = ctx.organization.id;
  const [current] = await ctx.tx.select().from(servicesLevelSettings).where(eq(servicesLevelSettings.organizationId, organizationId)).for('update');
  if (current) ctx.expectVersion(current.version);
  const values = { enabled: input.enabled, reopenDays: input.reopenDays, version: (current?.version ?? 0) + 1 };
  const [saved] = current
    ? await ctx.tx.update(servicesLevelSettings).set(values).where(and(eq(servicesLevelSettings.organizationId, organizationId), eq(servicesLevelSettings.id, current.id))).returning()
    : await ctx.tx.insert(servicesLevelSettings).values({ organizationId, ...values }).returning();
  await recordAuditEvent(ctx, { action: 'services.level_settings.saved', subject: { kind: levelsKind, id: saved!.id }, changes: [
    { table: servicesLevelSettings, id: saved!.id, fields: [servicesLevelSettings.enabled, servicesLevelSettings.reopenDays] },
  ] });
  return values;
});

export const setDeskLevelSettings = defineCommand('services.setDeskLevelSettings', async (ctx, input: {
  deskKey: string; legalEntityId?: Id | null; establishmentId?: Id | null; escalationPersonId?: Id | null; escalationDays?: number | null;
}) => {
  configure(ctx);
  const desk = await configuredDesk(ctx, input.deskKey);
  const legalEntityId = input.legalEntityId ?? null;
  const establishmentId = input.establishmentId ?? null;
  const escalationPersonId = input.escalationPersonId ?? null;
  const escalationDays = input.escalationDays ?? null;
  if (legalEntityId && establishmentId) throw refuse('invalid_input', 'one_calendar');
  if (escalationPersonId ? escalationDays === null || !Number.isInteger(escalationDays) || escalationDays < 1 || escalationDays > 60 : escalationDays !== null) {
    throw refuse('invalid_input', 'escalation_days', ['escalationDays']);
  }
  if (establishmentId) await calendarOfEstablishment(ctx, { establishmentId });
  if (legalEntityId) await calendarOfLegalEntity(ctx, { legalEntityId });
  const organizationId = ctx.organization.id;
  const [current] = await ctx.tx.select().from(servicesDeskLevelSettings)
    .where(and(eq(servicesDeskLevelSettings.organizationId, organizationId), eq(servicesDeskLevelSettings.deskId, desk.id))).for('update');
  if (current) ctx.expectVersion(current.version);
  const values = { legalEntityId, establishmentId, escalationPersonId, escalationDays, version: (current?.version ?? 0) + 1 };
  const [saved] = current
    ? await ctx.tx.update(servicesDeskLevelSettings).set(values).where(and(eq(servicesDeskLevelSettings.organizationId, organizationId), eq(servicesDeskLevelSettings.id, current.id))).returning()
    : await ctx.tx.insert(servicesDeskLevelSettings).values({ organizationId, deskId: desk.id, ...values }).returning();
  const table = servicesDeskLevelSettings;
  await recordAuditEvent(ctx, { action: 'services.desk_level_settings.saved', subject: { kind: levelsKind, id: saved!.id }, changes: [
    { table, id: saved!.id, fields: [table.legalEntityId, table.establishmentId, table.escalationPersonId, table.escalationDays] },
  ] });
  return values;
});
