/**
 * Overtime Authorisations: planning information asked before the fact, by the worker or their
 * manager, for a relationship, a range of dates and a maximum of overtime a day, and decided by the
 * line manager through the Request Type `worktime.overtime_authorisation`. It never holds back
 * worked time and never blocks a punch: where `worktime.overtime_authorisation_required` resolves
 * true, a day's overtime beyond what an approved authorisation covers raises the warning
 * `unauthorised_overtime`, which the manager acknowledges after the fact (`compute.ts`).
 *
 * - `requestOvertime` under the area's own capability `huvela.overtime.request`: the self rule and
 *   the reporting-line rule both write.
 * - `withdrawOvertime`: the requester withdraws a pending request (its case is withdrawn).
 * - `overtimeAuthorisations`: the three lenses (own, current reports, a Grant's population).
 */
import { and, desc, eq, gte, inArray, lte } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { accessContext, authorize, readWithAccess } from '../../../kernel/access';
import { type Resolution, defineRequestType, openCase, withdrawCase } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, defineSubjectKind } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { type Instant, LocalDate } from '../../../kernel/time';
import { relationshipKind } from '../../people';
import { worktimeToday } from '../arrangements/kinds';
import { markDirty } from './dirty';
import { refuse } from './errors';
import { type AuthorisationState, worktimeOvertimeAuthorisation } from './schema';

export const overtimeKind = defineSubjectKind('worktime_overtime_authorisation');
/** The area's own capability for asking an authorisation: the worker for themself, the manager for a report. */
export const OVERTIME_CAPABILITY: PermissionCode = 'huvela.overtime.request';
export const OVERTIME_REQUEST_TYPE = 'worktime.overtime_authorisation';
/** The parameter that makes overtime outside an authorisation a finding. */
export const AUTHORISATION_PARAMETER = 'worktime.overtime_authorisation_required';
/** The longest range one request covers, and the most overtime a day it may authorise. */
export const MAX_AUTHORISATION_DAYS = 31;
export const MAX_AUTHORISED_SECONDS = 12 * 3600;

type Row = typeof worktimeOvertimeAuthorisation.$inferSelect;

/** Who acted, as the row records it. */
function actorOf(ctx: OperationContext): string {
  if (ctx.actor.kind === 'user') return ctx.actor.userId;
  return ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`;
}

const subjectOf = (row: Pick<Row, 'id' | 'personId' | 'relationshipId' | 'legalEntityId'>) => ({
  kind: overtimeKind,
  id: row.id,
  personId: row.personId,
  relationshipId: row.relationshipId,
  legalEntityId: row.legalEntityId,
});

async function findAuthorisation(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<Row> {
  const query = ctx.tx.select().from(worktimeOvertimeAuthorisation).where(and(eq(worktimeOvertimeAuthorisation.organizationId, ctx.organization.id), eq(worktimeOvertimeAuthorisation.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw refuse('not_found', 'authorisation_not_found', ['authorisationId']);
  return row;
}

async function move(ctx: CommandContext, row: Row, state: AuthorisationState): Promise<Row> {
  const [updated] = await ctx.tx.update(worktimeOvertimeAuthorisation).set({ state, decidedAt: ctx.clock.now(), version: row.version + 1 })
    .where(and(eq(worktimeOvertimeAuthorisation.organizationId, ctx.organization.id), eq(worktimeOvertimeAuthorisation.id, row.id))).returning();
  await recordAuditEvent(ctx, {
    action: `worktime.overtime.${state}`,
    subject: { kind: relationshipKind, id: row.relationshipId },
    changes: [{ table: worktimeOvertimeAuthorisation, id: row.id, fields: [{ column: worktimeOvertimeAuthorisation.state, from: row.state, to: state }] }],
  });
  // An approval changes which overtime is authorised: the days it covers are computed again.
  if (state === 'approved') await markDirty(ctx, { relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, from: row.dateFrom, to: row.dateTo, cause: 'overtime' });
  return updated!;
}

async function onResolved(ctx: CommandContext, resolution: Resolution): Promise<void> {
  const row = await findAuthorisation(ctx, resolution.subject.id, { lock: true }).catch(() => null);
  if (!row || row.state !== 'requested') return;
  if (resolution.state === 'approved') await move(ctx, row, 'approved');
  else if (resolution.state === 'rejected') await move(ctx, row, 'rejected');
  else if (resolution.state !== 'returned') await move(ctx, row, 'withdrawn');
}

export const overtimeRequestType = defineRequestType({
  key: OVERTIME_REQUEST_TYPE,
  labelKey: 'huvela.worktime.results.overtime.request_type',
  subjectKind: overtimeKind,
  facts: { max_seconds: 'number', days: 'number' },
  defaultRoute: {
    stages: [
      {
        key: 'manager',
        label: 'huvela.worktime.results.overtime.stages.manager',
        approvers: [{ kind: 'line_manager', level: 1 }],
        quorum: { kind: 'any' },
      },
    ],
    fallback: { kind: 'profile_holders', profile: 'hr_generalist' },
  },
  link: () => '/huvela/team/time/planning',
  onResolved,
});

export interface RequestOvertimeInput {
  readonly relationshipId: Id;
  readonly from: LocalDate;
  readonly to: LocalDate;
  /** The most overtime a day the request asks to cover, in seconds. */
  readonly maxSeconds: number;
  readonly reason: string;
}

export interface OvertimeView {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly name: string | null;
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly maxSeconds: number;
  readonly reason: string;
  readonly state: AuthorisationState;
  readonly approvalCaseId: Id | null;
  readonly createdAt: Instant;
  readonly decidedAt: Instant | null;
  readonly version: number;
}

type ViewRow = Pick<Row, 'id' | 'relationshipId' | 'personId' | 'dateFrom' | 'dateTo' | 'maxSeconds' | 'reason' | 'state' | 'approvalCaseId' | 'createdAt' | 'decidedAt' | 'version'>;
const viewOf = (row: ViewRow, name: string | null): OvertimeView => ({
  id: row.id,
  relationshipId: row.relationshipId,
  personId: row.personId,
  name,
  from: row.dateFrom,
  to: row.dateTo,
  maxSeconds: row.maxSeconds,
  reason: row.reason,
  state: row.state,
  approvalCaseId: row.approvalCaseId,
  createdAt: row.createdAt,
  decidedAt: row.decidedAt,
  version: row.version,
});

/** Writes a request and routes it; the command and the demo come here. */
export async function writeOvertimeRequest(ctx: CommandContext, input: RequestOvertimeInput & { readonly newId?: Id }): Promise<Row> {
  const days = LocalDate.daysBetween(input.from, input.to);
  if (days < 0) throw refuse('invalid_input', 'range_order', ['to']);
  if (days >= MAX_AUTHORISATION_DAYS) throw refuse('invalid_input', 'authorisation_too_long', ['to'], { max: MAX_AUTHORISATION_DAYS });
  if (!Number.isSafeInteger(input.maxSeconds) || input.maxSeconds <= 0 || input.maxSeconds > MAX_AUTHORISED_SECONDS) throw refuse('invalid_input', 'authorisation_seconds', ['maxSeconds']);
  const reason = input.reason.trim();
  if (reason.length === 0) throw refuse('invalid_input', 'reason_required', ['reason']);
  const facts = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (!facts) throw refuse('not_found', 'relationship_not_found', ['relationshipId']);
  const subject = { personId: facts.personId, relationshipId: input.relationshipId, legalEntityId: facts.legalEntityId };
  await authorize(ctx, { capability: OVERTIME_CAPABILITY, subject, classes: ['time'] });
  const [row] = await ctx.tx.insert(worktimeOvertimeAuthorisation).values({
    organizationId: ctx.organization.id,
    ...(input.newId ? { id: input.newId } : {}),
    ...subject,
    dateFrom: input.from,
    dateTo: input.to,
    maxSeconds: input.maxSeconds,
    reason: reason.slice(0, 1000),
    state: 'requested',
    requestedBy: actorOf(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'worktime.overtime.requested',
    subject: { kind: relationshipKind, id: input.relationshipId },
    changes: [{ table: worktimeOvertimeAuthorisation, id: row!.id, fields: [worktimeOvertimeAuthorisation.dateFrom, worktimeOvertimeAuthorisation.dateTo, worktimeOvertimeAuthorisation.maxSeconds, worktimeOvertimeAuthorisation.reason] }],
  });
  const opened = await openCase(ctx, {
    requestType: OVERTIME_REQUEST_TYPE,
    subject: subjectOf(row!),
    revision: String(row!.version),
    facts: { max_seconds: input.maxSeconds, days: days + 1 },
  });
  if (opened.status === 'not_coverable') throw refuse('domain_rule_violated', 'no_decider');
  const [updated] = await ctx.tx.update(worktimeOvertimeAuthorisation).set({ approvalCaseId: opened.caseId })
    .where(and(eq(worktimeOvertimeAuthorisation.organizationId, ctx.organization.id), eq(worktimeOvertimeAuthorisation.id, row!.id))).returning();
  // A case the sole-authority rule decided at once has already moved the row.
  return findAuthorisation(ctx, updated!.id);
}

/** The worker (about their own relationship) or their manager asks for an Overtime Authorisation. */
export const requestOvertime = defineCommand('worktime.requestOvertime', async (ctx, input: RequestOvertimeInput): Promise<OvertimeView> =>
  viewOf(await writeOvertimeRequest(ctx, input), null));

/** The requester withdraws a pending request (send its version); its Approval Case is withdrawn with it. */
export const withdrawOvertime = defineCommand('worktime.withdrawOvertime', async (ctx, input: { authorisationId: Id }): Promise<OvertimeView> => {
  const row = await findAuthorisation(ctx, input.authorisationId, { lock: true });
  ctx.expectVersion(row.version);
  await authorize(ctx, { capability: OVERTIME_CAPABILITY, subject: { personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId }, classes: ['time'] });
  if (row.state !== 'requested') throw refuse('domain_rule_violated', 'authorisation_closed');
  if (row.approvalCaseId) await withdrawCase(ctx, { caseId: row.approvalCaseId });
  const after = await findAuthorisation(ctx, row.id);
  return viewOf(after.state === 'requested' ? await move(ctx, after, 'withdrawn') : after, null);
});

const rowColumns = {
  id: worktimeOvertimeAuthorisation.id,
  organizationId: worktimeOvertimeAuthorisation.organizationId,
  createdAt: worktimeOvertimeAuthorisation.createdAt,
  relationshipId: worktimeOvertimeAuthorisation.relationshipId,
  personId: worktimeOvertimeAuthorisation.personId,
  legalEntityId: worktimeOvertimeAuthorisation.legalEntityId,
  dateFrom: worktimeOvertimeAuthorisation.dateFrom,
  dateTo: worktimeOvertimeAuthorisation.dateTo,
  state: worktimeOvertimeAuthorisation.state,
  maxSeconds: worktimeOvertimeAuthorisation.maxSeconds,
  reason: worktimeOvertimeAuthorisation.reason,
  requestedBy: worktimeOvertimeAuthorisation.requestedBy,
  approvalCaseId: worktimeOvertimeAuthorisation.approvalCaseId,
  decidedAt: worktimeOvertimeAuthorisation.decidedAt,
  version: worktimeOvertimeAuthorisation.version,
};

const CAPABILITY: Readonly<Record<'me' | 'team' | 'time', PermissionCode>> = { me: 'huvela.self.use', team: 'huvela.team.use', time: 'huvela.time.view' };

/** Overtime Authorisations through a lens: the worker's own, a manager's current reports', a specialist's population. Newest first. */
export const overtimeAuthorisations = defineQuery('worktime.overtimeAuthorisations', async (ctx, input: { lens: 'me' | 'team' | 'time'; from?: LocalDate | null; to?: LocalDate | null }): Promise<readonly OvertimeView[]> => {
  const to = input.to ?? LocalDate.addDays(worktimeToday(ctx), 62);
  const from = input.from ?? LocalDate.addDays(worktimeToday(ctx), -62);
  if (LocalDate.compare(to, from) < 0) throw refuse('invalid_input', 'range_order', ['to']);
  let ids: readonly Id[] | null = null;
  if (input.lens !== 'time') {
    const access = await accessContext(ctx);
    if (input.lens === 'me') ids = access.relationshipIds;
    else {
      const reports = new Set<Id>();
      for (const manager of access.relationshipIds) {
        for (const id of await people(ctx).reports(ctx, { managerRelationshipId: manager, on: access.today, depth: 1 })) reports.add(id);
      }
      ids = [...reports];
    }
    if (ids.length === 0) return [];
  }
  const rows = await readWithAccess<Row>(ctx, {
    capability: CAPABILITY[input.lens],
    subjectKind: relationshipKind,
    subject: { person: worktimeOvertimeAuthorisation.personId, relationship: worktimeOvertimeAuthorisation.relationshipId, legalEntity: worktimeOvertimeAuthorisation.legalEntityId },
    tables: worktimeOvertimeAuthorisation,
    async query({ where, select }) {
      return ctx.tx.select({ ...rowColumns, ...select }).from(worktimeOvertimeAuthorisation).where(and(
        eq(worktimeOvertimeAuthorisation.organizationId, ctx.organization.id),
        lte(worktimeOvertimeAuthorisation.dateFrom, to),
        gte(worktimeOvertimeAuthorisation.dateTo, from),
        ...(ids ? [inArray(worktimeOvertimeAuthorisation.relationshipId, [...ids])] : []),
        where,
      )).orderBy(desc(worktimeOvertimeAuthorisation.dateFrom)).limit(500) as unknown as Promise<Row[]>;
    },
  });
  const visible = rows.flatMap((row): ViewRow[] => {
    const { id, relationshipId, personId, dateFrom, dateTo, maxSeconds, reason, state, approvalCaseId, createdAt, decidedAt, version } = row;
    if (relationshipId === undefined || personId === undefined || dateFrom === undefined || dateTo === undefined || maxSeconds === undefined || reason === undefined || state === undefined || approvalCaseId === undefined || createdAt === undefined || decidedAt === undefined || version === undefined) return [];
    return [{ id, relationshipId, personId, dateFrom, dateTo, maxSeconds, reason, state, approvalCaseId, createdAt, decidedAt, version }];
  });
  const names = input.lens === 'me' ? new Map<Id, string>() : await people(ctx).displayNames(ctx, { personIds: [...new Set(visible.map(row => row.personId))], purpose: 'everyday' });
  return visible.map(row => viewOf(row, names.get(row.personId) ?? null));
});

/** The approved authorisations of relationships over a range, for the calculation. */
export async function approvedAuthorisations(ctx: OperationContext, input: { relationshipIds: readonly Id[]; from: LocalDate; to: LocalDate }): Promise<Map<Id, { id: Id; from: LocalDate; to: LocalDate; maxSeconds: number }[]>> {
  const out = new Map<Id, { id: Id; from: LocalDate; to: LocalDate; maxSeconds: number }[]>();
  if (input.relationshipIds.length === 0) return out;
  const rows = await ctx.tx.select({
    id: worktimeOvertimeAuthorisation.id,
    relationshipId: worktimeOvertimeAuthorisation.relationshipId,
    from: worktimeOvertimeAuthorisation.dateFrom,
    to: worktimeOvertimeAuthorisation.dateTo,
    maxSeconds: worktimeOvertimeAuthorisation.maxSeconds,
  }).from(worktimeOvertimeAuthorisation).where(and(
    eq(worktimeOvertimeAuthorisation.organizationId, ctx.organization.id),
    eq(worktimeOvertimeAuthorisation.state, 'approved'),
    inArray(worktimeOvertimeAuthorisation.relationshipId, [...input.relationshipIds]),
    lte(worktimeOvertimeAuthorisation.dateFrom, input.to),
    gte(worktimeOvertimeAuthorisation.dateTo, input.from),
  ));
  for (const row of rows) out.set(row.relationshipId, [...(out.get(row.relationshipId) ?? []), { id: row.id, from: row.from, to: row.to, maxSeconds: row.maxSeconds }]);
  return out;
}
