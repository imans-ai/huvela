import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { accessContext, profileHolders } from '../../../kernel/access';
import { type AuditChange, recordAuditEvent } from '../../../kernel/audit';
import { defineAudience } from '../../../kernel/audience';
import { calendarOfEstablishment } from '../../../kernel/calendar';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import { defineSubjectKind, Id } from '../../../kernel/ids';
import { type DeskRow, deskByKey } from '../desk/desks';
import { onMemberList } from '../desk/domain/desk';
import { Instant, LocalDate, LocalTime, TimeZone } from '../../../kernel/time';
import { registeredAppointmentType } from './ports';
import { servicesAppointmentType as types, servicesAvailabilityBlock as blocks, servicesAvailabilityWindow as windows } from './schema';
import { CONFIGURE, COPY, HANDLE, type TypeInput, normalize, termsInput } from './terms';

export const appointmentKind = defineSubjectKind('services_appointment');
const settingsKind = defineSubjectKind('services_appointment_setting');
export const appointmentKinds = [appointmentKind, settingsKind];
export const denied = () => new HuvelaError('no_permission');
export const missing = () => new HuvelaError('not_found');
export const refuse = (reason: string, code: 'invalid_input' | 'domain_rule_violated' = 'domain_rule_violated') =>
  new HuvelaError(code, { i18nKey: `${COPY}.errors.${reason}`, details: { reason } });

export function audit(ctx: CommandContext, action: string, id: Id, appointment = false, changes: readonly AuditChange[] = []) {
  return recordAuditEvent(ctx, { action: `services.appointment.${action}`, subject: { kind: appointment ? appointmentKind : settingsKind, id }, changes });
}

/** Serialize schedule mutations within an Organization, including writes crossing Desk or type. */
export async function lockSchedule(ctx: CommandContext) {
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`services.appointments:${ctx.organization.id}`}, 0))`);
}

export async function isDeskAgent(ctx: OperationContext, desk: DeskRow, legalEntityId: Id) {
  if (!ctx.can(HANDLE)) return false;
  const access = await accessContext(ctx);
  if (!access.personId || !onMemberList({ members: desk.memberPersonIds }, access.personId)) return false;
  for (const profile of desk.profileKeys) {
    if ((await profileHolders(ctx, { profile, subjects: [{ legalEntityId }] })).some(holder => holder.userId === access.userId)) return true;
  }
  return false;
}

export const saveAppointmentType = defineCommand('services.saveAppointmentType', async (ctx, raw: TypeInput) => {
  if (!ctx.can(CONFIGURE)) throw denied();
  const parsed = termsInput.safeParse(raw);
  if (!parsed.success) throw refuse('invalid_settings', 'invalid_input');
  const input = parsed.data;
  if (registeredAppointmentType(input.key)) throw refuse('invalid_settings', 'invalid_input');
  const terms = normalize(input, 'services');
  if (terms.dataClass !== 'employment' || (terms.modes.includes('video') && !terms.videoLink)) throw refuse('invalid_settings', 'invalid_input');
  await lockSchedule(ctx);
  const desk = await deskByKey(ctx, input.desk);
  if (!desk) throw missing();
  const organizationId = ctx.organization.id;
  const where = and(eq(types.organizationId, organizationId), eq(types.key, input.key));
  const [current] = await ctx.tx.select().from(types).where(where);
  ctx.expectVersion(current?.version ?? 0);
  const audienceVersionId = raw.audience === undefined
    ? current?.audienceVersionId ?? null
    : raw.audience === null
      ? null
      : (await defineAudience(ctx, { owner: 'services', definition: raw.audience })).version;
  const values = { deskId: desk.id, terms, audienceVersionId, version: (current?.version ?? 0) + 1 };
  const [row] = current
    ? await ctx.tx.update(types).set(values).where(where).returning()
    : await ctx.tx.insert(types).values({ organizationId, key: input.key, ...values }).returning();
  await audit(ctx, 'type_saved', row!.id);
  return { id: row!.id, key: input.key, version: values.version };
});

export const availabilityInput = z.object({ id: Id.schema.optional(), desk: z.string().min(1), establishmentId: Id.schema,
  typeKeys: z.array(z.string()).max(30).optional(), weekday: z.number().int().min(1).max(7), start: z.string(), end: z.string(),
  zone: z.string(), validFrom: LocalDate.schema, validUntil: LocalDate.schema.nullable().optional() });

export const saveAvailability = defineCommand('services.saveAvailability', async (ctx, raw: z.output<typeof availabilityInput>) => {
  if (!ctx.can(HANDLE)) throw denied();
  const parsed = availabilityInput.safeParse(raw);
  if (!parsed.success) throw refuse('invalid_settings', 'invalid_input');
  const { id, desk: key, start: from, end: to, zone: timeZone, typeKeys, validUntil = null, ...input } = parsed.data;
  const start = LocalTime.parse(from);
  const end = LocalTime.parse(to);
  const zone = TimeZone.parse(timeZone);
  if (start >= end || (validUntil && validUntil < input.validFrom)) throw refuse('invalid_range', 'invalid_input');
  const desk = await deskByKey(ctx, key);
  if (!desk) throw missing();
  const calendar = await calendarOfEstablishment(ctx, { establishmentId: input.establishmentId, on: input.validFrom });
  if (!await isDeskAgent(ctx, desk, calendar.legalEntity.id)) throw denied();
  const agentId = (await accessContext(ctx)).personId!;
  const organizationId = ctx.organization.id;
  await lockSchedule(ctx);
  const where = id && and(eq(windows.organizationId, organizationId), eq(windows.id, id), eq(windows.deskId, desk.id), eq(windows.agentId, agentId));
  const [current] = where ? await ctx.tx.select().from(windows).where(where) : [];
  if (id && !current) throw missing();
  ctx.expectVersion(current?.version ?? 0);
  const values = { ...input, organizationId, deskId: desk.id, agentId, typeKeys: [...new Set(typeKeys ?? [])], start, end, zone, validUntil, version: (current?.version ?? 0) + 1 };
  const [row] = where ? await ctx.tx.update(windows).set(values).where(where).returning() : await ctx.tx.insert(windows).values(values).returning();
  await audit(ctx, 'availability_saved', row!.id);
  return { id: row!.id, version: values.version };
});

export const blockInput = z.object({ id: Id.schema.optional(), desk: z.string().min(1), start: Instant.schema, end: Instant.schema });
export const saveBlock = defineCommand('services.saveBlock', async (ctx, raw: z.output<typeof blockInput>) => {
  if (!ctx.can(HANDLE)) throw denied();
  const parsed = blockInput.safeParse(raw);
  if (!parsed.success || parsed.data.start >= parsed.data.end) throw refuse('invalid_range', 'invalid_input');
  const { id, desk: key, start, end } = parsed.data;
  const desk = await deskByKey(ctx, key);
  if (!desk) throw missing();
  const organizationId = ctx.organization.id;
  const agentId = (await accessContext(ctx)).personId;
  if (!agentId) throw denied();
  const own = await ctx.tx.select().from(windows).where(and(eq(windows.organizationId, organizationId), eq(windows.deskId, desk.id), eq(windows.agentId, agentId)));
  let allowed = false;
  for (const item of own) {
    const calendar = await calendarOfEstablishment(ctx, { establishmentId: item.establishmentId, on: item.validFrom });
    if (await isDeskAgent(ctx, desk, calendar.legalEntity.id)) {
      allowed = true;
      break;
    }
  }
  if (!allowed) throw denied();
  await lockSchedule(ctx);
  const where = id && and(eq(blocks.organizationId, organizationId), eq(blocks.id, id), eq(blocks.deskId, desk.id), eq(blocks.agentId, agentId));
  const [current] = where ? await ctx.tx.select().from(blocks).where(where) : [];
  if (id && !current) throw missing();
  ctx.expectVersion(current?.version ?? 0);
  const values = { organizationId, deskId: desk.id, agentId, start, end, version: (current?.version ?? 0) + 1 };
  const [row] = where ? await ctx.tx.update(blocks).set(values).where(where).returning() : await ctx.tx.insert(blocks).values(values).returning();
  await audit(ctx, 'block_saved', row!.id);
  return { id: row!.id, version: values.version };
});
