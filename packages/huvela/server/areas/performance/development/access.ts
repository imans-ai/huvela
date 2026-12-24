/**
 * Who reaches a Development Plan, and in which role. Internal to the group: the group never decides
 * access itself; it asks the access module
 * which plans the actor reaches, then projects by role.
 *
 * - `person`: the self rule under `huvela.performance.participate` (`performance` released to it).
 * - `manager`: the reporting-line rule under the same capability, kept only for the Person's
 *   manager today (a manager higher up reads nothing). A manager reads
 *   the active plan, completed ones and the drafts they wrote; never a cancelled one.
 * - `hr`: a Grant under `huvela.performance.view` carrying `performance`. A break-glass Grant
 *   reaches Result Summaries only, never a plan.
 * - `mentor`: the Involvement Rule `performance.development_mentor` over the actions a named
 *   mentor owns, and the objective each serves; nothing else of the plan.
 *
 * Writes come from the Person or their manager today (`reachForWrite`), authorised by the access
 * module on the self or reporting-line rule; a mentor's progress on their own action is read
 * through the Involvement Rule, which authorises no write, so the role is read from the record.
 */
import type { PermissionCode } from '@imans/app-kit';
import { type SQL, and, eq, inArray, sql } from 'drizzle-orm';
import { authorize, linkedPersonOf, readWithAccess } from '../../../kernel/access';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type EmploymentFacts, people } from '../../../kernel/people-port';
import { PERFORMANCE_PARTICIPATE, PERFORMANCE_VIEW } from '../templates/common';
import { type ActionRow, type ObjectiveRow, type PlanRow, actionKind, developmentToday, notFound, planKind, refuse } from './common';
import { performanceDevelopmentAction, performanceDevelopmentObjective, performanceDevelopmentPlan } from './schema';

const p = performanceDevelopmentPlan;
const a = performanceDevelopmentAction;

export type PlanRole = 'person' | 'manager' | 'hr';

export interface ReachedPlan {
  readonly row: PlanRow;
  readonly role: PlanRole;
}

/** The memberships of the mentor's Involvement Rule: the actions the actor owns as a named mentor. */
export function developmentMentorMembers(ctx: OperationContext, actorPersonId: Id): SQL {
  return sql`select ${a.id}, 'mentor', null::date, null::date
    from ${a}
    where ${a.organizationId} = ${ctx.organization.id} and ${a.ownerKind} = 'mentor' and ${a.ownerPersonId} = ${actorPersonId}`;
}

/** A Person's relationships in force today. */
export async function relationshipsInForce(ctx: OperationContext, personId: Id): Promise<readonly EmploymentFacts[]> {
  return people(ctx).relationshipsOf(ctx, { personId, on: developmentToday(ctx) });
}

/** The Person who manages a relationship today (Acting Managers included), if any. */
export async function managerPersonOf(ctx: OperationContext, relationshipId: Id): Promise<Id | null> {
  const found = await people(ctx).managerOf(ctx, { relationshipId, on: developmentToday(ctx) });
  if (!found.relationshipId) return null;
  return (await people(ctx).employment(ctx, { relationshipId: found.relationshipId }))?.personId ?? null;
}

/** The relationships that report directly to a Person today. */
export async function directReportsOf(ctx: OperationContext, personId: Id): Promise<readonly Id[]> {
  const on = developmentToday(ctx);
  const own = await people(ctx).relationshipsOf(ctx, { personId, on });
  const reports = new Set<Id>();
  for (const relationship of own) {
    for (const id of await people(ctx).reports(ctx, { managerRelationshipId: relationship.relationshipId, on, depth: 1 })) reports.add(id);
  }
  return [...reports];
}

const planSubjectColumns = { person: p.personId, relationship: p.relationshipId, legalEntity: p.legalEntityId };

async function plansUnder(ctx: OperationContext, capability: PermissionCode, condition: SQL) {
  if (!ctx.can(capability)) return [];
  const rows = await readWithAccess(ctx, {
    capability,
    subjectKind: planKind,
    subject: planSubjectColumns,
    tables: [p],
    fields: { row: ['performance'] },
    query: async ({ where, select }) => {
      const found = await ctx.tx.select({ row: p, ...select }).from(p).where(and(eq(p.organizationId, ctx.organization.id), condition, where));
      return found.map(entry => ({ id: entry.row.id, row: entry.row, accessRules: entry.accessRules, accessPersonId: entry.accessPersonId }));
    },
  });
  return rows.flatMap(entry => (entry.row ? [{ row: entry.row, rule: entry.allowedBy.rule }] : []));
}

/** Whether a role reads a plan in its state: a manager reads neither a cancelled plan nor another's draft. */
function readsInState(role: PlanRole, row: PlanRow, viewer: Id | null): boolean {
  if (role !== 'manager') return true;
  if (row.state === 'cancelled') return false;
  return row.state !== 'draft' || (row.draftedBy === 'manager' && row.draftedByPersonId === viewer);
}

/**
 * The plans under a condition the actor reaches, each with the actor's role: the Person, their
 * manager today, then HR through a Grant. A plan reached no other way is left out.
 */
export async function reachPlans(ctx: OperationContext, condition: SQL): Promise<ReachedPlan[]> {
  const viewer = await linkedPersonOf(ctx);
  const reached = new Map<Id, ReachedPlan>();
  const managers = new Map<Id, Id | null>();
  for (const entry of await plansUnder(ctx, PERFORMANCE_PARTICIPATE, condition)) {
    if (entry.rule === 'self') {
      reached.set(entry.row.id, { row: entry.row, role: 'person' });
      continue;
    }
    if (entry.rule !== 'reporting_line' || viewer === null) continue;
    if (!managers.has(entry.row.relationshipId)) managers.set(entry.row.relationshipId, await managerPersonOf(ctx, entry.row.relationshipId));
    if (managers.get(entry.row.relationshipId) === viewer && readsInState('manager', entry.row, viewer)) reached.set(entry.row.id, { row: entry.row, role: 'manager' });
  }
  for (const entry of await plansUnder(ctx, PERFORMANCE_VIEW, condition)) {
    if (entry.rule === 'grant' && !reached.has(entry.row.id)) reached.set(entry.row.id, { row: entry.row, role: 'hr' });
  }
  return [...reached.values()];
}

/** One plan and the actor's role on it; `not_found` for a plan no rule reaches. */
export async function reachPlan(ctx: OperationContext, planId: Id): Promise<ReachedPlan> {
  const [found] = await reachPlans(ctx, eq(p.id, planId));
  if (!found) throw notFound('performance_development_plan');
  return found;
}

/** Who writes about a Person's plan: the Person, or their manager today. */
export type Side = 'person' | 'manager';

/** Authorises a write about the plan's subject on the rule of the actor's side. */
export async function authorizeSide(ctx: CommandContext, subject: { personId: Id; relationshipId: Id; legalEntityId: Id }, side: Side): Promise<void> {
  await authorize(ctx, { capability: PERFORMANCE_PARTICIPATE, subject, classes: ['performance'], ...(side === 'person' ? { selfOnly: true } : {}) });
}

/**
 * The plan the Person or their manager today changes, locked, with the actor's side. HR and a
 * manager higher up are refused (`development.person_or_manager`).
 */
export async function reachForWrite(ctx: CommandContext, planId: Id): Promise<{ row: PlanRow; side: Side; actorPersonId: Id }> {
  const reached = await reachPlan(ctx, planId);
  const actorPersonId = await linkedPersonOf(ctx);
  if (reached.role === 'hr' || actorPersonId === null) throw refuse('no_access', 'person_or_manager');
  const [row] = await ctx.tx.select().from(p).where(and(eq(p.organizationId, ctx.organization.id), eq(p.id, planId))).for('update');
  if (!row) throw notFound('performance_development_plan');
  await authorizeSide(ctx, row, reached.role);
  return { row, side: reached.role, actorPersonId };
}

export interface MentorAction {
  readonly action: ActionRow;
  readonly plan: PlanRow;
  readonly objective: ObjectiveRow | null;
}

/** The actions the actor owns as a named mentor, under a condition, with their plan and objective. */
export async function mentorActions(ctx: OperationContext, condition: SQL | undefined): Promise<MentorAction[]> {
  if (!ctx.can(PERFORMANCE_PARTICIPATE)) return [];
  const o = performanceDevelopmentObjective;
  const rows = await readWithAccess(ctx, {
    capability: PERFORMANCE_PARTICIPATE,
    subjectKind: actionKind,
    subject: { person: a.personId, relationship: p.relationshipId, legalEntity: p.legalEntityId, record: a.id },
    tables: [a, p, o],
    fields: { action: ['performance'], plan: ['performance'], objective: ['performance'] },
    query: async ({ where, select }) => {
      const found = await ctx.tx.select({ action: a, plan: p, objective: o, ...select }).from(a)
        .innerJoin(p, and(eq(p.organizationId, a.organizationId), eq(p.id, a.planId)))
        .leftJoin(o, and(eq(o.organizationId, a.organizationId), eq(o.id, a.objectiveId)))
        .where(and(eq(a.organizationId, ctx.organization.id), inArray(p.state, ['active', 'completed']), condition, where));
      return found.map(entry => ({ id: entry.action.id, action: entry.action, plan: entry.plan, objective: entry.objective, accessRules: entry.accessRules, accessPersonId: entry.accessPersonId }));
    },
  });
  return rows.flatMap(entry => (entry.allowedBy.rule === 'involvement' && entry.action && entry.plan ? [{ action: entry.action, plan: entry.plan, objective: entry.objective ?? null }] : []));
}
