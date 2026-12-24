import { and, eq, gt, isNull, lt, lte, or } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { portFor } from '../../../kernel/country';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { relationshipFacts } from '../../../kernel/people-port';
import { getEstablishment, getLegalEntity } from '../../../kernel/structure';
import type { LocalDate } from '../../../kernel/time';
import { personNames } from '../../people';
import { noPermission, notFound, refuse } from '../publications/errors';
import { intranetToday, spaceKind } from '../publications/kinds';
import { type SpaceRow, matches, subjectOf } from '../publications/visibility';
import { representationPort } from './ports';
import { intranetRepresentativeAppointment as appointments, intranetRepresentativeBoard as boards, intranetSpace } from './schema';
import { cleanText, findSpace, spaceAudience } from './spaces';

export const BOARDS_MANAGE = 'huvela.intranet.boards_manage';
const requireManager = (ctx: OperationContext) => {
  if (!ctx.can(BOARDS_MANAGE)) throw noPermission(BOARDS_MANAGE);
};

const boardKey = (ctx: OperationContext, id: Id) => and(eq(boards.organizationId, ctx.organization.id), eq(boards.spaceId, id));
const appointmentKey = (ctx: OperationContext, id: Id) => and(eq(appointments.organizationId, ctx.organization.id), eq(appointments.id, id));

export async function boardRules(ctx: OperationContext, spaceId: Id) {
  const [board] = await ctx.tx.select().from(boards).where(boardKey(ctx, spaceId));
  if (!board) throw notFound('space');
  const entity = await getLegalEntity(ctx, { id: board.legalEntityId });
  const rules = portFor(entity, representationPort, intranetToday(ctx));
  return { board, body: rules.bodies.find(item => item.kind === board.bodyKind), removalReasons: rules.removalReasons };
}

export const createRepresentativeBoard = defineCommand('intranet.createRepresentativeBoard', async (ctx, input: {
  name: string; bodyKind: string; legalEntityId: Id; establishmentId?: Id | null;
}) => {
  requireManager(ctx);
  const name = cleanText(input.name, 120, 'name', true)!;
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const rule = portFor(entity, representationPort, intranetToday(ctx)).bodies.find(item => item.kind === input.bodyKind);
  if (!rule) throw refuse('invalid_input', 'unknown_representative_body', ['bodyKind']);
  const establishmentId = input.establishmentId ?? null;
  if ((rule.constituency === 'establishment') !== (establishmentId !== null)
    || (establishmentId && (await getEstablishment(ctx, { id: establishmentId })).legalEntityId !== entity.id)) {
    throw refuse('invalid_input', 'invalid_board_constituency', ['establishmentId']);
  }
  const audienceVersionId = await spaceAudience(ctx, { current: null, definition: { groups: [[{
    kind: rule.constituency, values: [establishmentId ?? entity.id],
  }]] } });
  const [space] = await ctx.tx.insert(intranetSpace).values({ organizationId: ctx.organization.id, name, kind: 'representatives_board', audienceVersionId }).returning();
  const [board] = await ctx.tx.insert(boards).values({ organizationId: ctx.organization.id, spaceId: space!.id, legalEntityId: entity.id, establishmentId, bodyKind: rule.kind }).returning();
  await recordAuditEvent(ctx, { action: 'intranet.representative_board.created', subject: { kind: spaceKind, id: space!.id }, changes: [
    { table: intranetSpace, id: space!.id, fields: [intranetSpace.kind, intranetSpace.name, intranetSpace.audienceVersionId] },
    { table: boards, id: board!.id, fields: [boards.bodyKind, boards.legalEntityId, boards.establishmentId] },
  ] });
  return { id: space!.id };
});

async function auditAppointment(ctx: CommandContext, action: string, row: typeof appointments.$inferSelect) {
  await recordAuditEvent(ctx, { action, subject: { kind: spaceKind, id: row.spaceId }, changes: [{ table: appointments, id: row.id, fields: [appointments.startsOn, appointments.endsOn] }] });
}

export const appointRepresentative = defineCommand('intranet.appointRepresentative', async (ctx, input: {
  spaceId: Id; personId: Id; startsOn: LocalDate; endsOn?: LocalDate | null; sourceDocument: string;
}) => {
  requireManager(ctx);
  const space = await findSpace(ctx, input.spaceId, { lock: true });
  if (space.kind !== 'representatives_board' || space.state !== 'active' || !space.audienceVersionId) throw notFound('space');
  const subject = await subjectOf(ctx, input.personId);
  if (subject.viewer.stage !== 'worker' || !await matches(ctx, subject, space.audienceVersionId)) throw refuse('invalid_input', 'representative_not_in_constituency', ['personId']);
  const endsOn = input.endsOn ?? null;
  if (endsOn && endsOn <= input.startsOn) throw refuse('invalid_input', 'invalid_appointment_dates', ['endsOn']);
  const [overlap] = await ctx.tx.select({ id: appointments.id }).from(appointments).where(and(
    eq(appointments.organizationId, ctx.organization.id), eq(appointments.spaceId, space.id), eq(appointments.personId, input.personId),
    or(isNull(appointments.endsOn), gt(appointments.endsOn, input.startsOn)), endsOn ? lt(appointments.startsOn, endsOn) : undefined,
  ));
  if (overlap) throw refuse('domain_rule_violated', 'appointment_overlaps');
  const [row] = await ctx.tx.insert(appointments).values({
    organizationId: ctx.organization.id, spaceId: space.id, personId: input.personId,
    startsOn: input.startsOn, endsOn, sourceDocument: cleanText(input.sourceDocument, 300, 'sourceDocument', true)!,
    recordedBy: ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId,
  }).returning();
  await auditAppointment(ctx, 'intranet.representative.appointed', row!);
  return { id: row!.id, version: row!.version };
});

export const endAppointment = defineCommand('intranet.endAppointment', async (ctx, input: { id: Id; endsOn: LocalDate }) => {
  requireManager(ctx);
  const [row] = await ctx.tx.select().from(appointments).where(appointmentKey(ctx, input.id)).for('update');
  if (!row) throw notFound('space');
  ctx.expectVersion(row.version);
  if (input.endsOn < row.startsOn || (row.endsOn && input.endsOn >= row.endsOn)) throw refuse('invalid_input', 'invalid_appointment_dates', ['endsOn']);
  const [saved] = await ctx.tx.update(appointments).set({ endsOn: input.endsOn, version: row.version + 1 }).where(appointmentKey(ctx, row.id)).returning();
  await auditAppointment(ctx, 'intranet.representative.ended', saved!);
  return { id: saved!.id, version: saved!.version };
});

export async function isRepresentative(ctx: OperationContext, space: SpaceRow, personId: Id | null): Promise<boolean> {
  if (!personId || space.kind !== 'representatives_board' || !space.audienceVersionId || space.state !== 'active') return false;
  const subject = await subjectOf(ctx, personId);
  if (subject.viewer.stage !== 'worker' || !await matches(ctx, subject, space.audienceVersionId)) return false;
  const [row] = await ctx.tx.select({ id: appointments.id }).from(appointments).where(and(
    eq(appointments.organizationId, ctx.organization.id), eq(appointments.spaceId, space.id), eq(appointments.personId, personId),
    lte(appointments.startsOn, subject.on), or(isNull(appointments.endsOn), gt(appointments.endsOn, subject.on)),
  ));
  return !!row;
}

export async function activeRepresentatives(ctx: OperationContext, space: SpaceRow): Promise<Id[]> {
  const rows = await ctx.tx.selectDistinct({ personId: appointments.personId }).from(appointments).where(and(
    eq(appointments.organizationId, ctx.organization.id), eq(appointments.spaceId, space.id),
  ));
  const active = await Promise.all(rows.map(async ({ personId }) => await isRepresentative(ctx, space, personId) ? personId : null));
  return active.filter((personId): personId is Id => personId !== null);
}

export const representativeBoards = defineQuery('intranet.representativeBoards', async (ctx, _input: Record<string, never>) => {
  requireManager(ctx);
  const org = ctx.organization.id;
  const rows = await ctx.tx.select({ id: boards.spaceId, bodyKind: boards.bodyKind, name: intranetSpace.name })
    .from(boards).innerJoin(intranetSpace, and(eq(intranetSpace.organizationId, org), eq(intranetSpace.id, boards.spaceId)))
    .where(eq(boards.organizationId, org)).orderBy(intranetSpace.name);
  const records = await ctx.tx.select({ id: appointments.id, spaceId: appointments.spaceId, personId: appointments.personId, startsOn: appointments.startsOn, endsOn: appointments.endsOn, version: appointments.version })
    .from(appointments).where(eq(appointments.organizationId, org));
  const { names } = await personNames(ctx, { ids: records.map(item => item.personId), purpose: 'everyday' });
  const named = records.map(({ personId, ...item }) => ({ ...item, personName: names[personId] ?? null }));
  return { items: rows.map(row => ({ ...row, appointments: named.filter(item => item.spaceId === row.id) })) };
});

export async function endLeaverAppointments(ctx: CommandContext, input: { personId: Id; effectiveDate: LocalDate }): Promise<void> {
  const on = input.effectiveDate;
  if ((await relationshipFacts(ctx, { on, personIds: [input.personId] })).length) return;
  const rows = await ctx.tx.select().from(appointments).where(and(eq(appointments.organizationId, ctx.organization.id), eq(appointments.personId, input.personId), or(isNull(appointments.endsOn), gt(appointments.endsOn, on)))).for('update');
  for (const row of rows) {
    await ctx.tx.update(appointments).set({ endsOn: on < row.startsOn ? row.startsOn : on, version: row.version + 1 }).where(appointmentKey(ctx, row.id));
    await auditAppointment(ctx, 'intranet.representative.ended_on_departure', row);
  }
}
