import { and, desc, eq, getTableColumns, gt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { accessContext, authorize, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { documentFacts, myAcceptances } from '../../../kernel/documents';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { schedule } from '../../../kernel/scheduler';
import { LocalDate, TimeZone } from '../../../kernel/time';
import { journeysToday, noPermission } from '../engine/kinds';
import { ALUMNI_MANAGE, ALUMNI_PARTICIPATE, ALUMNI_TERMS, alumniEnrolled, alumniError, alumniExpiry, alumniKind, alumniWithdrawn } from './kinds';
import { type AlumniInterest, INTERESTS, journeysAlumniMembership as memberships } from './schema';

type Membership = typeof memberships.$inferSelect;
const subjectColumns = { person: memberships.personId, legalEntity: memberships.legalEntityId, relationship: memberships.relationshipId };
const tenant = (ctx: OperationContext) => eq(memberships.organizationId, ctx.organization.id);
const live = (ctx: OperationContext) => and(eq(memberships.state, 'active'), gt(memberships.expiresOn, journeysToday(ctx)));
const auditSubject = (row: Membership) => ({ kind: alumniKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.relationshipId });

async function participant(ctx: OperationContext) {
  if (!ctx.can(ALUMNI_PARTICIPATE)) throw noPermission(ALUMNI_PARTICIPATE);
  const { personId, stage, today } = await accessContext(ctx);
  if (stage !== 'former' || !personId) throw alumniError('no_access', 'former_only');
  const ended = (await people(ctx).relationshipHistory(ctx, { personId })).filter(row => row.end && LocalDate.compare(row.end, today) < 0);
  const relationship = ended.sort((a, b) => LocalDate.compare(b.end!, a.end!))[0];
  if (!relationship) throw alumniError('no_access', 'former_only');
  const accessEndsOn = LocalDate.addDays(relationship.end!, 366);
  return { personId, relationship, accessEndsOn, inWindow: LocalDate.compare(today, accessEndsOn) < 0 };
}

export const contactInput = z.object({
  email: z.email().max(254).nullish(),
  phone: z.string().trim().regex(/^\+?[\d ().-]{5,30}$/).nullish(),
  interests: z.array(z.enum(INTERESTS)).min(1).max(INTERESTS.length),
});

type Contact = Omit<z.infer<typeof contactInput>, 'interests'> & { readonly interests: readonly AlumniInterest[] };

async function confirm(ctx: CommandContext, input: Contact & { requestId: Id }, former: Awaited<ReturnType<typeof participant>>) {
  if (!former.inWindow) throw alumniError('no_access', 'former_expired');
  const contact = contactInput.safeParse(input);
  if (!contact.success || (!contact.data.email && !contact.data.phone)) throw alumniError('invalid_input', 'contact_required');
  const { accepted } = await myAcceptances(ctx, {});
  const request = accepted.find(row => row.id === input.requestId && row.type === ALUMNI_TERMS && row.legalEntityId === former.relationship.legalEntityId);
  if (!request?.acceptance || request.acceptance.authenticationMethod === 'recorded_on_behalf') throw alumniError('domain_rule_violated', 'terms_required');
  return saveMembership(ctx, { ...contact.data, ...former.relationship, acceptanceId: request.acceptance.id, confirmedOn: journeysToday(ctx) });
}

/** Writes consent only after verification (the demo also uses this path with a real Acceptance). */
export async function saveMembership(ctx: CommandContext, input: Contact & {
  personId: Id; relationshipId: Id; legalEntityId: Id; acceptanceId: Id; confirmedOn: LocalDate;
}): Promise<{ id: Id; version: number }> {
  const { personId, relationshipId, legalEntityId, acceptanceId } = input;
  const [previous] = await ctx.tx.select().from(memberships).where(and(tenant(ctx), eq(memberships.personId, personId), eq(memberships.state, 'active'))).for('update');
  if (previous) ctx.expectVersion(previous.version);
  const now = ctx.clock.now();
  const id = newId();
  const expiresOn = LocalDate.addMonths(input.confirmedOn, 24);
  // Each reconfirmation requires a fresh Acceptance. A used one remains spent after disposal.
  if (previous) await dispose(ctx, previous, 'reconfirmed');
  const [row] = await ctx.tx.insert(memberships).values({
    id, organizationId: ctx.organization.id, personId, relationshipId, legalEntityId, acceptanceId,
    email: input.email ?? null, phone: input.phone ?? null, interests: [...new Set(input.interests)],
    state: 'active', expiresOn, enrolledAt: previous?.enrolledAt ?? now, confirmedAt: now,
  }).onConflictDoNothing().returning();
  if (!row) throw alumniError('domain_rule_violated', 'fresh_terms_required');
  await schedule(ctx, alumniExpiry, { subject: { kind: alumniKind, id }, key: `alumni:${id}`, due: { date: expiresOn, timeZone: TimeZone.utc }, payload: { membershipId: id } });
  await recordAuditEvent(ctx, {
    action: 'journeys.alumni.enrolled', subject: auditSubject(row),
    changes: [{ table: memberships, id, fields: [memberships.state, memberships.acceptanceId, memberships.email, memberships.phone, memberships.interests] }],
  });
  await publish(ctx, alumniEnrolled, { subject: auditSubject(row), data: { membershipId: id, personId } });
  return { id, version: row.version };
}

export const enrol = defineCommand('journeys.enrol', async (ctx, input: Contact & { requestId: Id }) => {
  const former = await participant(ctx);
  await authorize(ctx, { capability: ALUMNI_PARTICIPATE, subject: { personId: former.personId }, classes: ['personal_identity'], selfOnly: true });
  return confirm(ctx, input, former);
});

async function dispose(ctx: CommandContext, row: Membership, reason: 'withdrawn' | 'expired' | 'reconfirmed'): Promise<void> {
  await ctx.tx.update(memberships).set({
    email: null, phone: null, interests: null, state: 'withdrawn', disposedAt: ctx.clock.now(), version: row.version + 1,
  }).where(and(tenant(ctx), eq(memberships.id, row.id)));
  await recordAuditEvent(ctx, {
    action: `journeys.alumni.${reason}`, subject: auditSubject(row),
    changes: [{ table: memberships, id: row.id, fields: [memberships.state, memberships.email, memberships.phone, memberships.interests] }],
  });
  if (reason !== 'reconfirmed') await publish(ctx, alumniWithdrawn, { subject: auditSubject(row), data: { membershipId: row.id, personId: row.personId } });
}

export const withdraw = defineCommand('journeys.withdraw', async (ctx, _input: Record<string, never>): Promise<void> => {
  if (!ctx.can(ALUMNI_PARTICIPATE)) throw noPermission(ALUMNI_PARTICIPATE);
  const { personId } = await accessContext(ctx);
  if (!personId) throw alumniError('no_access', 'former_only');
  await authorize(ctx, { capability: ALUMNI_PARTICIPATE, subject: { personId }, classes: ['personal_identity'], selfOnly: true });
  const [row] = await ctx.tx.select().from(memberships).where(and(tenant(ctx), eq(memberships.personId, personId), eq(memberships.state, 'active'))).for('update');
  if (!row) throw alumniError('domain_rule_violated', 'membership_missing');
  ctx.expectVersion(row.version);
  await dispose(ctx, row, 'withdrawn');
});

export async function expireMembership(ctx: CommandContext, input: { membershipId: Id }): Promise<void> {
  const [row] = await ctx.tx.select().from(memberships).where(and(tenant(ctx), eq(memberships.id, input.membershipId))).for('update');
  if (row?.state === 'active' && LocalDate.compare(row.expiresOn, journeysToday(ctx)) <= 0) await dispose(ctx, row, 'expired');
}

interface Filters {
  readonly legalEntityId?: Id;
  readonly interest?: AlumniInterest;
}

export interface AlumniMember {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly email: string | null;
  readonly phone: string | null;
  readonly interests: readonly AlumniInterest[];
  readonly expiresOn: LocalDate;
  readonly version: number;
}

async function members(ctx: OperationContext, filters: Filters, options: { self?: boolean; exportReason?: string } = {}): Promise<AlumniMember[]> {
  const exporting = options.exportReason !== undefined;
  const rows = await readWithAccess(ctx, {
    capability: options.self ? ALUMNI_PARTICIPATE : ALUMNI_MANAGE, selfOnly: options.self ?? false,
    subjectKind: alumniKind, subject: subjectColumns, tables: memberships,
    ...(exporting ? { purpose: 'export', reason: options.exportReason, requireReason: true } as const : {}),
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(memberships), ...select }).from(memberships).where(and(
      tenant(ctx), live(ctx), where,
      filters.legalEntityId ? eq(memberships.legalEntityId, filters.legalEntityId) : undefined,
      filters.interest ? sql`${memberships.interests} @> ${JSON.stringify([filters.interest])}::jsonb` : undefined,
    )).orderBy(desc(memberships.confirmedAt)),
  });
  return rows.filter(row => !row.accessHidden.length).map(row => ({
    id: row.id, personId: row.personId!, legalEntityId: row.legalEntityId!, expiresOn: row.expiresOn!, version: row.version!,
    email: row.email ?? null, phone: row.phone ?? null, interests: row.interests ?? [],
  }));
}

export const alumni = defineQuery('journeys.alumni', async (ctx, filters: Filters) => members(ctx, filters));

export const exportAlumni = defineQuery('journeys.exportAlumni', async (ctx, filters: Filters & { reason: string }) => members(ctx, filters, { exportReason: filters.reason ?? '' }));

/** Former access is a separate capability; the normal Journey and team reads stay worker-only. */
export const formerPortal = defineQuery('journeys.formerPortal', async (ctx, _input: Record<string, never>) => {
  const former = await participant(ctx);
  const [membership] = await members(ctx, {}, { self: true });
  const { pending, accepted } = former.inWindow ? await myAcceptances(ctx, {}) : { pending: [], accepted: [] };
  const terms = [...pending, ...accepted].filter(row => row.type === ALUMNI_TERMS && row.legalEntityId === former.relationship.legalEntityId);
  if (former.inWindow) {
    await authorize(ctx, { capability: ALUMNI_PARTICIPATE, subject: { personId: former.personId }, classes: ['employment'], selfOnly: true });
  }
  const receipts = former.inWindow ? await documentFacts(ctx, { personIds: [former.personId], types: ['assets_return_receipt'] }) : [];
  return {
    membership: membership ?? null, accessEndsOn: former.accessEndsOn,
    terms: terms.map(row => ({ id: row.id, title: row.title, accepted: row.state === 'accepted' })),
    receipts: receipts.filter(row => row.dataClass === 'employment' && row.current).map(row => ({ id: row.id, title: row.title, issuedAt: row.current?.issuedAt ?? null })),
  };
});
