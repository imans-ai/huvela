import { eq } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { authorize, linkedPersonOf } from '../../../kernel/access';
import { HuvelaError } from '../../../kernel/errors';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type EmploymentFacts, people } from '../../../kernel/people-port';
import { TimeZone, today } from '../../../kernel/time';

export const careerSelf = 'huvela.career.self';
export const careerTeam = 'huvela.career.team';
export const careerView = 'huvela.career.view';
export const careerManage = 'huvela.career.manage';
export const careerConfigure = 'huvela.career.configure';
const zone = TimeZone.parse('UTC');
export const careerToday = (ctx: OperationContext) => today(ctx.clock, zone);
export const inOrganization = (ctx: OperationContext, table: { organizationId: AnyPgColumn<{ data: string; notNull: true }> }) => eq(table.organizationId, ctx.organization.id);
export const careerMissing = (record: string) => new HuvelaError('not_found', { i18nKey: 'huvela.career_profile.errors.not_found', details: { record } });
export const careerRefused = (rule: string) => new HuvelaError('domain_rule_violated', { i18nKey: 'huvela.career_profile.errors.refused', details: { rule } });
export const careerDenied = () => new HuvelaError('no_access', { i18nKey: 'huvela.career_profile.errors.denied' });
export const actorId = (ctx: OperationContext) => ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId;

export async function activeAnchor(ctx: OperationContext, relationshipId: Id) {
  const row = await people(ctx).employment(ctx, { relationshipId });
  const on = careerToday(ctx);
  if (!row || row.start > on || (row.end && row.end < on)) throw careerMissing('employment_relationship');
  return row;
}

export async function managerFor(ctx: OperationContext, relationshipId: Id) {
  const manager = await people(ctx).managerOf(ctx, { relationshipId, on: careerToday(ctx) });
  return { current: manager.relationshipId, substantive: manager.substantiveRelationshipId ?? manager.relationshipId };
}

export async function careerLens(ctx: OperationContext, personId: Id, relationshipId: Id, requested?: 'manager' | 'hr') {
  const actor = await linkedPersonOf(ctx);
  if (actor === personId) return { audience: 'self', capability: careerSelf, manager: null } as const;
  const manager = await managerFor(ctx, relationshipId);
  if (requested !== 'hr' && actor && manager.current && (await people(ctx).employment(ctx, { relationshipId: manager.current }))?.personId === actor) {
    return { audience: 'manager', capability: careerTeam, manager: manager.substantive } as const;
  }
  return { audience: 'hr', capability: careerView, manager: null } as const;
}

export async function authorizeSelf(ctx: OperationContext, subject: Pick<EmploymentFacts, 'personId' | 'relationshipId' | 'legalEntityId'>) {
  await authorize(ctx, { capability: careerSelf, subject, classes: ['development'], selfOnly: true });
}
