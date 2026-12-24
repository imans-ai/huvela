import { and, eq, inArray, isNull, ne, or } from 'drizzle-orm';
import { accessContext, readWithAccess } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { supervisorContacts } from '../desk/contact';
import { requesterState } from '../requests/domain/lifecycle';
import { requestKind } from '../requests/kinds';
import { type RequestRow, servicesRequest } from '../requests/schema';
import { type ServiceView, managerOffers } from './catalog';
import { noPermission } from './errors';
import { servicesToday } from './kinds';

export const TEAM_PERMISSION = 'huvela.team.use';
const request = servicesRequest;

export async function currentTeam(ctx: OperationContext) {
  if (!ctx.can(TEAM_PERMISSION)) throw noPermission(TEAM_PERMISSION);
  const access = await accessContext(ctx);
  const on = servicesToday(ctx);
  const port = people(ctx);
  const mine = access.stage === 'worker' && access.personId
    ? (await port.relationshipsOf(ctx, { personId: access.personId, on })).map(item => item.relationshipId)
    : [];
  const reports = (await Promise.all(mine.map(managerRelationshipId => port.reports(ctx, { managerRelationshipId, on, depth: 1 })))).flat();
  return { personId: access.personId, ids: [...new Set(reports)].filter(id => !mine.includes(id)) };
}

type StatusRow = Pick<RequestRow, 'id' | 'requesterRelationshipId' | 'requesterPersonId' | 'state' | 'answered'>;

/** Both surfaces use the same predicate and the same access-logged employment projection. */
async function visibleStatuses(ctx: OperationContext, scope?: readonly Id[]) {
  const { personId, ids } = await currentTeam(ctx);
  const team = scope ? ids.filter(id => scope.includes(id)) : ids;
  if (personId === null || team.length === 0) return [];
  return readWithAccess<StatusRow>(ctx, {
    capability: TEAM_PERMISSION,
    subjectKind: requestKind,
    subject: { person: request.requesterPersonId, relationship: request.requesterRelationshipId, legalEntity: request.legalEntityId },
    tables: [],
    fields: { state: ['employment'], requesterPersonId: ['employment'], requesterRelationshipId: ['employment'] },
    logAllClasses: true,
    query: ({ where, select }) => ctx.tx.select({
      id: request.id,
      requesterRelationshipId: request.requesterRelationshipId,
      requesterPersonId: request.requesterPersonId,
      state: request.state,
      answered: request.answered,
      ...select,
    }).from(request).where(and(where, eq(request.organizationId, ctx.organization.id), inArray(request.requesterRelationshipId, team),
      isNull(request.subjectPersonId), eq(request.restricted, false), eq(request.managerSees, 'status'), eq(request.dataClass, 'employment'),
      or(isNull(request.openedByPersonId), ne(request.openedByPersonId, personId)),
    )).orderBy(request.id),
  });
}

export interface TeamStatusView {
  readonly contacts: readonly { readonly personId: Id; readonly name: string | null }[];
  readonly canSetAway: boolean;
  readonly services: readonly ServiceView[];
  readonly requests: readonly { readonly relationshipId: Id; readonly name: string | null; readonly state: ReturnType<typeof requesterState> }[];
}

export const teamStatus = defineQuery('services.teamStatus', async (ctx, input: { relationshipId?: Id }): Promise<TeamStatusView> => {
  const rows = (await visibleStatuses(ctx, input.relationshipId ? [input.relationshipId] : undefined)).filter(row => !row.accessHidden.length);
  const personIds = [...new Set(rows.flatMap(row => row.requesterPersonId ? [row.requesterPersonId] : []))];
  const names = personIds.length ? await people(ctx).displayNames(ctx, { personIds, purpose: 'everyday' }) : new Map<Id, string>();
  return {
    contacts: await supervisorContacts(ctx, input.relationshipId),
    canSetAway: ctx.can('huvela.approvals.decide') && ctx.can('huvela.self.use'),
    services: await managerOffers(ctx),
    requests: rows.flatMap(row => row.requesterRelationshipId && row.requesterPersonId && row.state
      ? [{ relationshipId: row.requesterRelationshipId, name: names.get(row.requesterPersonId) ?? null, state: requesterState(row.state, row.answered ?? false) }]
      : []),
  };
});

const teamCount = defineQuery('services.teamStatusCount', async (ctx, input: { relationshipIds: readonly Id[] }) =>
  (await visibleStatuses(ctx, input.relationshipIds)).filter(row => !row.accessHidden.length && row.state && row.requesterRelationshipId && row.requesterPersonId).length);

export const servicesTeamSource = {
  key: 'services.team_status',
  permission: TEAM_PERMISSION,
  async count(ctx: Parameters<typeof teamCount>[0], { relationshipIds }: { relationshipIds: readonly Id[] }) {
    const count = await teamCount(ctx, { relationshipIds });
    return count > 0 ? { labelKey: 'huvela.services.team.count', count, to: '/huvela/team#services-team' } : null;
  },
} as const;
