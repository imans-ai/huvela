import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { accessContext, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, defineSubjectKind } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { SERVICES_FOR_ME } from '../offer/kinds';
import { currentTeam } from '../offer/team';
import { agentCovers, agentReach } from '../requests/keys';
import { requestKind } from '../requests/kinds';
import { servicesRequest } from '../requests/schema';
import { noPermission, refuse } from './errors';
import { toTellOf } from './worklist';
import { CONTACT_METHODS, servicesContactPreference } from './schema';

const table = servicesContactPreference;
export const contactPreferenceKind = defineSubjectKind('services_contact_preference');
export interface ContactPreference {
  readonly method: (typeof CONTACT_METHODS)[number];
  readonly note: string | null;
  readonly version: number;
}

export interface SetContactPreferenceInput {
  readonly requestId?: Id;
  readonly method: ContactPreference['method'];
  readonly note?: string | null;
}

export async function readPreference(ctx: OperationContext, personId: Id): Promise<ContactPreference | null> {
  const [row] = await ctx.tx.select({ method: table.method, note: table.note, version: table.version }).from(table)
    .where(and(eq(table.organizationId, ctx.organization.id), eq(table.personId, personId)));
  return row ?? null;
}

export async function writePreference(ctx: CommandContext, personId: Id, input: SetContactPreferenceInput): Promise<ContactPreference> {
  if (!CONTACT_METHODS.includes(input.method)) throw refuse('invalid_input', 'contact_method', ['method']);
  const note = input.note?.trim() || null;
  if (note && [...note].length > 200) throw refuse('invalid_input', 'contact_note', ['note']);
  const org = ctx.organization.id;
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`services.contact:${org}:${personId}`}, 0))`);
  const where = and(eq(table.organizationId, org), eq(table.personId, personId));
  const [previous] = await ctx.tx.select().from(table).where(where);
  ctx.expectVersion(previous?.version ?? 0);
  const values = { method: input.method, note, version: (previous?.version ?? 0) + 1 };
  const [saved] = previous
    ? await ctx.tx.update(table).set(values).where(where).returning()
    : await ctx.tx.insert(table).values({ organizationId: org, personId, ...values }).returning();
  await recordAuditEvent(ctx, { action: 'services.contact_preference.saved', subject: { kind: contactPreferenceKind, id: saved!.id }, changes: [{ table, id: saved!.id, fields: [table.personId, table.method, table.note, table.version] }] });
  return values;
}

async function self(ctx: OperationContext): Promise<Id> {
  if (!ctx.can(SERVICES_FOR_ME)) throw noPermission(SERVICES_FOR_ME);
  const { personId, stage } = await accessContext(ctx);
  if (!personId || (stage !== 'worker' && stage !== 'former')) throw new HuvelaError('not_found');
  return personId;
}

export const myContactPreference = defineQuery('services.myContactPreference', async (ctx, _input: Record<string, never>) =>
  ({ preference: await readPreference(ctx, await self(ctx)) }));

/** Without a request id, change only one's own preference. An agent needs the Desk and the Grant. */
export const setContactPreference = defineCommand('services.setContactPreference', async (ctx, input: SetContactPreferenceInput): Promise<ContactPreference> => {
  if (!input.requestId) return writePreference(ctx, await self(ctx), input);
  const request = servicesRequest;
  const [row] = await ctx.tx.select().from(request).where(and(eq(request.organizationId, ctx.organization.id), eq(request.id, input.requestId)));
  if (!row || !(await agentReach(ctx, [row])).has(row.id)) throw new HuvelaError('not_found');
  const relationshipId = row.requesterRelationshipId;
  const legalEntityId = relationshipId ? (await people(ctx).employment(ctx, { relationshipId }))?.legalEntityId : null;
  if (!legalEntityId || !await agentCovers(ctx, { personId: row.requesterPersonId, relationshipId, legalEntityId }, 'employment')) throw new HuvelaError('not_found');
  return writePreference(ctx, row.requesterPersonId, input);
});

/** Only names to tell; a pending non-restricted Reply is required. Never returns request data. */
export async function supervisorContacts(ctx: OperationContext, scope?: Id): Promise<{ personId: Id; name: string | null }[]> {
  const { ids } = await currentTeam(ctx);
  const team = scope ? ids.filter(id => id === scope) : ids;
  if (!team.length) return [];
  const request = servicesRequest;
  const org = ctx.organization.id;
  const candidates = await ctx.tx.select({ id: request.id }).from(request)
    .innerJoin(table, and(eq(table.organizationId, org), eq(table.personId, request.requesterPersonId), eq(table.method, 'via_supervisor')))
    .where(and(eq(request.organizationId, org), inArray(request.requesterRelationshipId, team), isNull(request.subjectPersonId), eq(request.restricted, false)));
  const waiting = await toTellOf(ctx, candidates.map(row => row.id));
  if (!waiting.size) return [];
  const rows = await readWithAccess<{ id: Id; personId: Id }>(ctx, {
    capability: 'huvela.team.use', subjectKind: requestKind, tables: [], fields: { personId: ['employment'] }, logAllClasses: true,
    subject: { person: request.requesterPersonId, relationship: request.requesterRelationshipId, legalEntity: request.legalEntityId },
    reason: 'services.supervisor_contact',
    query: ({ where, select }) => ctx.tx.select({ id: request.id, personId: request.requesterPersonId, ...select }).from(request)
      .where(and(where, eq(request.organizationId, org), inArray(request.id, [...waiting.keys()]))),
  });
  const personIds = [...new Set(rows.flatMap(row => row.personId ? [row.personId] : []))];
  if (!personIds.length) return [];
  const names = await people(ctx).displayNames(ctx, { personIds, purpose: 'everyday' });
  return personIds.map(personId => ({ personId, name: names.get(personId) ?? null }));
}
