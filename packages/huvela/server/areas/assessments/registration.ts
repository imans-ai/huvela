/**
 * What the `assessments` area registers at boot, called from its composition file (ADR 0133; ADR
 * 0174):
 *
 * - the subject kinds of its records;
 * - `huvela.assessments.use` under the self rule only (a Person reads and writes their own; the
 *   reporting line reaches nothing), releasing `performance` on the self rule so the Person reads
 *   their own scores; `huvela.assessments.apply` under no derived rule;
 * - the memberships of the three Involvement Rules that are a result's only readers besides its
 *   Person, which the composition file registers: the recipient of an active Result Share, and the
 *   professional of a supervised Application (its result and the Application itself, for the
 *   worklist). No Grant opens a result: the area's reads keep only rows reached under these rules
 *   (`results.ts`).
 */
import { type SQL, sql } from 'drizzle-orm';
import { registerCapability } from '../../kernel/access';
import type { OperationContext } from '../../kernel/http';
import { type Id, subjectKinds } from '../../kernel/ids';
import { ASSESSMENTS_APPLY, ASSESSMENTS_USE, applicationKind, campaignKind, instrumentKind, professionalKind, resultKind, shareKind } from './kinds';
import { assessmentsApplication, assessmentsProfessional, assessmentsResult, assessmentsShare } from './schema';

export function registerAssessments(): void {
  for (const kind of [instrumentKind, campaignKind, applicationKind, resultKind, shareKind, professionalKind]) subjectKinds.register(kind, 'assessments');
  registerCapability(ASSESSMENTS_USE, { owner: 'assessments', self: 'write', manager: 'none', stages: ['worker', 'former'], release: { self: ['performance'] } });
  registerCapability(ASSESSMENTS_APPLY, { owner: 'assessments', self: 'none', manager: 'none' });
}

/** The recipients of active Result Shares: the Involvement Rule `assessments.result_share` (composition). */
export const shareMembers = (ctx: OperationContext, actorPersonId: Id): SQL => sql`select ${assessmentsShare.resultId}, 'recipient', ${assessmentsShare.startsOn}, ${assessmentsShare.expiresOn}
  from ${assessmentsShare}
  where ${assessmentsShare.organizationId} = ${ctx.organization.id} and ${assessmentsShare.recipientPersonId} = ${actorPersonId}
    and ${assessmentsShare.endedAt} is null`;

/** The professional of a supervised Application, over its result: `assessments.result_professional` (composition). */
export const professionalResultMembers = (ctx: OperationContext, actorPersonId: Id): SQL => sql`select ${assessmentsResult.id}, 'professional', null::date, null::date
  from ${assessmentsResult}
  join ${assessmentsApplication} on ${assessmentsApplication.organizationId} = ${assessmentsResult.organizationId} and ${assessmentsApplication.id} = ${assessmentsResult.applicationId}
  join ${assessmentsProfessional} on ${assessmentsProfessional.organizationId} = ${assessmentsApplication.organizationId} and ${assessmentsProfessional.id} = ${assessmentsApplication.professionalId}
  where ${assessmentsResult.organizationId} = ${ctx.organization.id} and ${assessmentsProfessional.personId} = ${actorPersonId} and ${assessmentsProfessional.active}`;

/** The professional of a supervised Application, over the Application: `assessments.application_professional` (composition). */
export const professionalApplicationMembers = (ctx: OperationContext, actorPersonId: Id): SQL => sql`select ${assessmentsApplication.id}, 'professional', null::date, null::date
  from ${assessmentsApplication}
  join ${assessmentsProfessional} on ${assessmentsProfessional.organizationId} = ${assessmentsApplication.organizationId} and ${assessmentsProfessional.id} = ${assessmentsApplication.professionalId}
  where ${assessmentsApplication.organizationId} = ${ctx.organization.id} and ${assessmentsProfessional.personId} = ${actorPersonId} and ${assessmentsProfessional.active}`;
