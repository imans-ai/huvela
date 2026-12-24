/**
 * What operation group `plans` of the `goals` area registers at boot, called from its composition
 * file (ADR 0174):
 *
 * - the subject kinds of plans and goals;
 * - `huvela.goals.use`, reached by the self rule and the reporting-line rule for reads and writes,
 *   releasing `performance` on both, so that a person reads and drafts their own goals and a
 *   manager their current reports' (a former manager keeps nothing); `huvela.goals.manage`, reached
 *   by no derived rule: a Goals Steward's reach is their Grant's;
 * - the members of the Involvement Rule `goals.participation` (registered by the composition file):
 *   Contributors and Reporters read the goal they take part in, and nothing else; named viewers of
 *   a confidential goal likewise. Its roles read `performance` (the definition, progress and
 *   status).
 * - the Person Record tab rule `goals.person_goals`, registered with the `people` area's registry
 *   by the composition file.
 */
import { type SQL, sql } from 'drizzle-orm';
import { type DataClass, registerCapability } from '../../../kernel/access';
import type { OperationContext } from '../../../kernel/http';
import { type Id, subjectKinds } from '../../../kernel/ids';
import { GOALS_MANAGE, GOALS_USE, goalKind, goalPlanKind } from '../cycles/kinds';
import { journeyActionKind } from './journey-work';
import { seesGoalsOf } from './reads';
import { goalsContributor, goalsKeyResult, goalsNamedViewer } from './schema';
import { batchKind, templateKind } from './templates';

/** The Involvement Rule through which a goal is read by the people who take part in it. */
export const PARTICIPATION_RULE = 'goals.participation';

/** The roles of the rule and the classes each reads, fixed in code. */
export const PARTICIPATION_ROLES: Readonly<Record<'contributor' | 'reporter' | 'named_viewer', readonly DataClass[]>> = {
  contributor: ['performance'],
  reporter: ['performance'],
  named_viewer: ['performance'],
};

/**
 * The actor's memberships of goals: Contributor (dated), Reporter of a Key Result (since they were
 * named) and named viewer (dated). Unit Contributors are reached by the visibility rule, not here.
 */
export const participationMembers = (ctx: OperationContext, actorPersonId: Id): SQL => sql`select ${goalsContributor.goalId}, 'contributor', ${goalsContributor.validFrom}, ${goalsContributor.validTo}
  from ${goalsContributor}
  where ${goalsContributor.organizationId} = ${ctx.organization.id} and ${goalsContributor.personId} = ${actorPersonId}
  union all
  select ${goalsKeyResult.goalId}, 'reporter', ${goalsKeyResult.reporterSince}, null::date
  from ${goalsKeyResult}
  where ${goalsKeyResult.organizationId} = ${ctx.organization.id} and ${goalsKeyResult.reporterPersonId} = ${actorPersonId}
  union all
  select ${goalsNamedViewer.goalId}, 'named_viewer', ${goalsNamedViewer.validFrom}, ${goalsNamedViewer.validTo}
  from ${goalsNamedViewer}
  where ${goalsNamedViewer.organizationId} = ${ctx.organization.id} and ${goalsNamedViewer.personId} = ${actorPersonId}`;

/** The id of the Person Record tab, shared with the client contribution. */
export const GOALS_TAB = 'goals.person_goals';

/**
 * The rule that lists the tab on a Person Record: the Person themself, or a viewer who sees at
 * least one of their goals. Its shape is the `people` area's `RecordTabRule`.
 */
export const goalsTab = {
  id: GOALS_TAB,
  visible: async (ctx: OperationContext, viewer: { readonly personId: Id; readonly self: boolean; can(permission: string): boolean }): Promise<boolean> =>
    (viewer.self && viewer.can(GOALS_USE)) || seesGoalsOf(ctx, viewer.personId),
};

export function registerPlans(): void {
  for (const kind of [goalPlanKind, goalKind, templateKind, batchKind, journeyActionKind]) subjectKinds.register(kind, 'goals');
  registerCapability(GOALS_USE, { owner: 'goals', self: 'write', manager: 'write', release: { self: ['performance'], manager: ['performance'] } });
  registerCapability(GOALS_MANAGE, { owner: 'goals', self: 'none', manager: 'none', needs: { read: GOALS_USE, dataClasses: ['performance'] } });
}
