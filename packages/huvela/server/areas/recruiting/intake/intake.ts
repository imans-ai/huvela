import { type SQL, and, asc, eq, gt, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { authorize, linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { exemptFromAudit, recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id, defineSubjectKind } from '../../../kernel/ids';
import { COMMIT_JOB, VALIDATE_JOB } from '../../../kernel/import';
import { people } from '../../../kernel/people-port';
import { Duration } from '../../../kernel/quantities';
import { defineWorkKind, schedule } from '../../../kernel/scheduler';
import { Instant } from '../../../kernel/time';
import { candidateDuplicates, writeCandidacy } from '../candidacies/candidacies';
import { groupErrors, text } from '../configuration/errors';
import { RECRUITING_MANAGE, recruitingToday } from '../configuration/kinds';
import { findOpening } from '../openings/openings';
import { internalPublications } from '../openings/postings';
import { covers, grantScopes } from '../requisitions/scope';
import { recruitingIntake as table } from './schema';

const SELF = 'huvela.self.use';
const { noPermission, notFound, refuse } = groupErrors('intake');
export const intakeKind = defineSubjectKind('recruiting_intake');
export const lapseIntakeWork = defineWorkKind('recruiting.lapseIntake', z.object({ id: Id.schema }));
type Intake = typeof table.$inferSelect;

export interface IntakeContact {
  readonly name: string;
  readonly email?: string | null;
  readonly phone?: string | null;
  readonly note?: string | null;
}

export function checkedContact(input: IntakeContact) {
  const name = text(input.name);
  const email = text(input.email)?.toLowerCase() ?? null;
  const phone = text(input.phone);
  const note = text(input.note);
  if (!name || name.length > 200 || (!email && !phone) || (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))
    || (phone && (phone.length > 40 || !/^[+\d ()-]{5,40}$/.test(phone) || phone.replace(/\D/g, '').length < 5)) || (note?.length ?? 0) > 2000) {
    throw refuse('invalid_input', 'intake_contact_invalid');
  }
  return { name, email, phone, note };
}

async function audit(ctx: CommandContext, row: Intake, action: string) {
  await recordAuditEvent(ctx, {
    action: `recruiting.intake.${action}`,
    subject: { kind: intakeKind, id: row.id, legalEntityId: row.legalEntityId },
    changes: [{ table, id: row.id, fields: [table.state, table.channel, table.name, table.candidacyId] }],
  });
}

async function insert(ctx: CommandContext, values: Omit<typeof table.$inferInsert, 'organizationId'>) {
  const [row] = await ctx.tx.insert(table).values({ ...values, organizationId: ctx.organization.id }).returning();
  await audit(ctx, row!, 'received');
  await schedule(ctx, lapseIntakeWork, { subject: { kind: intakeKind, id: row!.id }, key: `lapse:${row!.id}`,
    due: Instant.plus(ctx.clock.now(), Duration.hours(7 * 24)), payload: { id: row!.id } });
  return { id: row!.id, state: row!.state, version: row!.version };
}

export const submitIntake = defineCommand('recruiting.submitIntake', async (ctx, input: IntakeContact & { channel: 'referral'; postingVersionId?: Id | null; agreed: boolean }) => {
  if (!ctx.can(SELF)) throw noPermission(SELF);
  if (input.channel !== 'referral' || input.agreed !== true) throw refuse('invalid_input', 'referral_agreement_required');
  const referrerId = await linkedPersonOf(ctx);
  if (!referrerId) throw refuse('no_access', 'referrer_not_active');
  const [relationship] = [...await people(ctx).relationshipsOf(ctx, { personId: referrerId, on: recruitingToday(ctx) })]
    .sort((a, b) => a.start.localeCompare(b.start) || a.relationshipId.localeCompare(b.relationshipId));
  if (!relationship) throw refuse('no_access', 'referrer_not_active');
  const posting = input.postingVersionId ? (await internalPublications(ctx, input.postingVersionId))[0] : undefined;
  if (input.postingVersionId && !posting) throw notFound('posting');
  return insert(ctx, {
    ...checkedContact(input), channel: 'referral', referrerId, openingId: posting?.opening.id,
    legalEntityId: posting?.opening.legalEntityId ?? relationship.legalEntityId, unitId: posting?.opening.unitId,
  });
});

export async function canImportOpening(ctx: OperationContext, opening: Awaited<ReturnType<typeof findOpening>>) {
  if (opening.confidential || opening.state !== 'open') return false;
  // The import kernel runs with its own authority. This path can only stage an Intake;
  // creating or matching a Person still requires a scoped recruiter at resolution.
  if (ctx.actor.kind === 'machine' && [`job:${VALIDATE_JOB}`, `job:${COMMIT_JOB}`].includes(ctx.actor.principalId)) return true;
  if (!covers(await grantScopes(ctx, RECRUITING_MANAGE), opening)) return false;
  try {
    await authorize(ctx, { capability: RECRUITING_MANAGE, subject: { personId: null, legalEntityId: opening.legalEntityId, unitId: opening.unitId }, classes: ['recruitment'] });
    return true;
  }
  catch {
    return false;
  }
}

export const importIntake = defineCommand('recruiting.importIntake', async (ctx, input: IntakeContact & { openingId: Id; importRunId: Id }) => {
  if (ctx.actor.kind !== 'machine' || ctx.actor.principalId !== `job:${COMMIT_JOB}`) throw noPermission('huvela.import.commit');
  const opening = await findOpening(ctx, input.openingId, { lock: true });
  if (!(await canImportOpening(ctx, opening))) throw notFound('opening');
  return insert(ctx, { ...checkedContact(input), channel: 'import', openingId: opening.id, legalEntityId: opening.legalEntityId, unitId: opening.unitId, importRunId: input.importRunId });
});

const byId = (ctx: OperationContext, id: Id) => and(eq(table.organizationId, ctx.organization.id), eq(table.id, id));

async function managed(ctx: CommandContext, id: Id) {
  if (!ctx.can(RECRUITING_MANAGE)) throw noPermission(RECRUITING_MANAGE);
  const [row] = await ctx.tx.select().from(table).where(byId(ctx, id)).for('update');
  if (!row || !covers(await grantScopes(ctx, RECRUITING_MANAGE), row)) throw notFound('intake');
  await authorize(ctx, { capability: RECRUITING_MANAGE, subject: { personId: row.personId, legalEntityId: row.legalEntityId, unitId: row.unitId }, classes: ['recruitment'] });
  ctx.expectVersion(row.version);
  if (row.state !== 'received' && row.state !== 'confirmed') throw refuse('domain_rule_violated', 'intake_final');
  return row;
}

async function transition(ctx: CommandContext, row: Intake, to: Intake['state'], values: Partial<typeof table.$inferInsert> = {}) {
  const [saved] = await ctx.tx.update(table).set({ ...values, state: to, version: row.version + 1 }).where(byId(ctx, row.id)).returning();
  await audit(ctx, saved!, to);
  return { id: row.id, state: to, version: saved!.version, candidacyId: saved!.candidacyId };
}

export const confirmIntake = defineCommand('recruiting.confirmIntake', async (ctx, input: { id: Id }) => {
  const row = await managed(ctx, input.id);
  if (row.state !== 'received') throw refuse('domain_rule_violated', 'intake_already_confirmed');
  return transition(ctx, row, 'confirmed');
});

export const resolveIntake = defineCommand('recruiting.resolveIntake', async (ctx, input: { id: Id; personId?: Id | null; openingId?: Id | null; duplicatesReviewed?: boolean }) => {
  const row = await managed(ctx, input.id);
  const openingId = row.openingId ?? input.openingId;
  if (row.state !== 'confirmed' || !openingId || !row.name) throw refuse('domain_rule_violated', 'intake_resolution_required');
  const opening = await findOpening(ctx, openingId, { lock: true });
  if (opening.confidential || opening.legalEntityId !== row.legalEntityId || !covers(await grantScopes(ctx, RECRUITING_MANAGE), opening)) throw notFound('opening');
  const candidate = await writeCandidacy(ctx, {
    openingId, origin: row.channel === 'referral' ? 'referred' : 'imported', personId: input.personId,
    person: { legalName: row.name, email: row.email, phone: row.phone }, duplicatesReviewed: input.duplicatesReviewed,
  });
  return transition(ctx, row, 'accepted', { openingId, unitId: opening.unitId, personId: candidate.personId, candidacyId: candidate.id, name: null, email: null, phone: null, note: null });
});

export const discardIntake = defineCommand('recruiting.discardIntake', async (ctx, input: { id: Id }) =>
  transition(ctx, await managed(ctx, input.id), 'discarded', { name: null, email: null, phone: null, note: null }));

export async function lapseIntake(ctx: CommandContext, id: Id): Promise<void> {
  const [row] = await ctx.tx.select().from(table).where(byId(ctx, id)).for('update');
  if (row?.state === 'received') await transition(ctx, row, 'lapsed', { name: null, email: null, phone: null, note: null });
  else exemptFromAudit(ctx, { reason: 'Recruiting Intake is no longer awaiting confirmation' });
}

async function reached(ctx: OperationContext, filter?: SQL) {
  if (!ctx.can(RECRUITING_MANAGE)) throw noPermission(RECRUITING_MANAGE);
  const grants = await grantScopes(ctx, RECRUITING_MANAGE);
  if (!grants?.scopes.length) return [];
  return readWithAccess(ctx, {
    capability: RECRUITING_MANAGE, subjectKind: intakeKind, tables: table,
    subject: { person: table.id, record: table.id, legalEntity: table.legalEntityId, unit: table.unitId },
    query: async ({ where, select }) => ctx.tx.select({ id: table.id, version: table.version, channel: table.channel, state: table.state,
      openingId: table.openingId, receivedAt: table.createdAt, name: table.name, email: table.email, phone: table.phone, note: table.note, ...select }).from(table).where(and(
      eq(table.organizationId, ctx.organization.id), grants.where({ legalEntity: table.legalEntityId, unit: table.unitId }), where, filter,
    )).orderBy(asc(table.id)).limit(100),
  });
}

export const intakeQueue = defineQuery('recruiting.intakeQueue', async (ctx, input: { after?: Id } = {}) =>
  reached(ctx, and(inArray(table.state, ['received', 'confirmed']), input.after ? gt(table.id, input.after) : undefined)));

export const intake = defineQuery('recruiting.intake', async (ctx, input: { id: Id }) => {
  const [row] = await reached(ctx, eq(table.id, input.id));
  if (!row) throw notFound('intake');
  const duplicates = row.name && row.openingId && (row.state === 'received' || row.state === 'confirmed')
    ? await candidateDuplicates(ctx, { openingId: row.openingId, legalName: row.name, email: row.email, phone: row.phone })
    : null;
  return { ...row, duplicates: duplicates && {
    unreachableMatch: duplicates.unreachableMatch,
    candidates: duplicates.candidates.map(({ personId, everydayName }) => ({ personId, everydayName })),
  } };
});

export const myReferrals = defineQuery('recruiting.myReferrals', async (ctx, _input: Record<string, never>) => {
  if (!ctx.can(SELF)) throw noPermission(SELF);
  const me = await linkedPersonOf(ctx);
  if (!me) return [];
  const rows = await ctx.tx.select({ id: table.id, receivedAt: table.createdAt, state: table.state }).from(table).where(and(
    eq(table.organizationId, ctx.organization.id), eq(table.referrerId, me),
  )).orderBy(asc(table.id)).limit(100);
  return rows.map(({ state, ...row }) => ({ ...row, status: state === 'received' ? 'received' as const : state === 'confirmed' || state === 'accepted' ? 'in_process' as const : 'closed' as const }));
});
