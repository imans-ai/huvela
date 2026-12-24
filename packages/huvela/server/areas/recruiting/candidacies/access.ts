/**
 * Who reaches a Candidacy (ADR 0071, ADR 0174). Every read and write of the candidacies, messages
 * and talent groups goes through here; nothing else builds a predicate.
 *
 * - A Grant for `huvela.recruiting.view` reaches the Candidacies of the Openings inside it (the
 *   Candidacy's own Legal Entity and unit, copied from the Opening); a confidential Opening's only
 *   under a Grant for confidential Openings as well (the openings group's `grantWhere`). A Grant
 *   reads in the recruiter's role.
 * - The hiring team reaches the Candidacies of its Openings through the Involvement Rule
 *   `recruiting.candidacy_team` under `huvela.recruiting.participate`, as of today, in the member's
 *   role, with that role's Data Classes (recruiter: contacts and pay; hiring manager: pay;
 *   interviewer: neither).
 * - A restricted selection record (its operational window ended) is absent everywhere
 *   (`activeOnly`), and a Candidacy a merge folded away is never read. Nobody reads or acts on a
 *   Candidacy of their own linked Person through the recruiter's paths.
 * - A write needs `huvela.recruiting.manage` inside a Grant (`authorize`), or, for a note, a current
 *   team role.
 *
 * Also the SQL the access module composes: the team's memberships over Candidacies and the reach
 * source `recruiting.candidacy` (one row per Candidacy of an ordinary Opening, with its unit).
 */
import { type SQL, and, eq, getTableColumns, inArray, isNull, ne, sql } from 'drizzle-orm';
import { authorize, linkedPersonOf, readWithAccess } from '../../../kernel/access';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { activeOnly, declarations } from '../../../kernel/privacy';
import { groupErrors } from '../configuration/errors';
import { CONFIDENTIAL_VIEW, PARTICIPATE, RECRUITING_MANAGE, RECRUITING_VIEW } from '../configuration/kinds';
import { recruitingOpening, recruitingOpeningMember } from '../openings/schema';
import { grantWhere } from '../openings/visibility';
import { covers, grantScopes } from '../requisitions/scope';
import type { ViewerRole } from './domain/model';
import { CANDIDACY_TEAM_RULE, SELECTION_ACTIVITY, candidacyKind } from './kinds';
import { recruitingCandidacy } from './schema';

const { refuse, notFound, noPermission } = groupErrors('candidacies');

export type CandidacyRow = typeof recruitingCandidacy.$inferSelect;

/** A Candidacy as the viewer reaches it: the row, the role it is read in, and the classes the read kept. */
export interface ReachedCandidacy {
  readonly row: CandidacyRow;
  readonly role: ViewerRole;
  /** Read through a Grant (rather than the team rule). */
  readonly granted: boolean;
  /** The read kept `personal_identity` (contacts). */
  readonly contacts: boolean;
  /** The read kept `candidate_pay`. */
  readonly pay: boolean;
}

const columns = getTableColumns(recruitingCandidacy);

/** Kept by the access module only when the rule the row is read under carries the class. */
const marks = { contactsVisible: sql<boolean>`true`, payVisible: sql<boolean>`true` };
const markClasses = { contactsVisible: ['personal_identity'] as const, payVisible: ['candidate_pay'] as const };

/**
 * In ordinary use: not restricted by its selection record, not folded away by a merge. Without the
 * selection record's declaration (a test that registers none) no record can have been restricted.
 */
export function inOrdinaryUse(ctx: OperationContext): SQL {
  const declared = declarations().some(entry => entry.declaration.activity === SELECTION_ACTIVITY);
  return and(
    isNull(recruitingCandidacy.foldedIntoId),
    declared
      ? activeOnly(ctx, { activity: SELECTION_ACTIVITY, person: recruitingCandidacy.personId, legalEntity: recruitingCandidacy.legalEntityId, instance: { kind: candidacyKind, id: recruitingCandidacy.id } })
      : undefined,
  )!;
}

const isRole = (role: string): role is ViewerRole => role === 'recruiter' || role === 'hiring_manager' || role === 'interviewer';

function complete(row: Partial<CandidacyRow> & { id: Id }): CandidacyRow | null {
  // Every column of the row is `recruitment`, which every role reads; a read without it reaches nothing.
  if (row.personId === undefined || row.openingId === undefined) return null;
  return row as CandidacyRow;
}

/**
 * The Candidacies matching `where` that the viewer reaches, each once: through a Grant when one
 * reaches it (in the recruiter's role), else through the team rule in the viewer's role.
 */
export async function reachedCandidacies(ctx: OperationContext, where?: SQL): Promise<ReachedCandidacy[]> {
  const me = await linkedPersonOf(ctx);
  const base = and(eq(recruitingCandidacy.organizationId, ctx.organization.id), inOrdinaryUse(ctx), me ? ne(recruitingCandidacy.personId, me) : undefined, where);
  const out = new Map<Id, ReachedCandidacy>();
  const scope = ctx.can(RECRUITING_VIEW) ? await grantWhere(ctx) : null;
  if (scope !== null) {
    const openings = ctx.tx.select({ id: recruitingOpening.id }).from(recruitingOpening).where(and(eq(recruitingOpening.organizationId, ctx.organization.id), scope));
    const rows = await readWithAccess(ctx, {
      capability: RECRUITING_VIEW,
      subjectKind: candidacyKind,
      subject: { person: recruitingCandidacy.personId, legalEntity: recruitingCandidacy.legalEntityId, unit: recruitingCandidacy.unitId },
      tables: recruitingCandidacy,
      fields: markClasses,
      query: async ({ where: access, select }) => ctx.tx.select({ ...columns, ...marks, ...select }).from(recruitingCandidacy)
        .where(and(base, inArray(recruitingCandidacy.openingId, openings), access)),
    });
    for (const projected of rows) {
      const row = complete(projected);
      if (row) out.set(row.id, { row, role: 'recruiter', granted: true, contacts: projected.contactsVisible === true, pay: projected.payVisible === true });
    }
  }
  if (ctx.can(PARTICIPATE) && me !== null) {
    const rows = await readWithAccess(ctx, {
      capability: PARTICIPATE,
      subjectKind: candidacyKind,
      subject: { person: recruitingCandidacy.personId, record: recruitingCandidacy.id },
      tables: recruitingCandidacy,
      fields: markClasses,
      query: async ({ where: access, select }) => ctx.tx.select({ ...columns, ...marks, ...select }).from(recruitingCandidacy).where(and(base, access)),
    });
    for (const projected of rows) {
      if (out.has(projected.id) || projected.accessInvolvement?.rule !== CANDIDACY_TEAM_RULE) continue;
      const role = projected.accessInvolvement.role;
      const row = complete(projected);
      if (row && isRole(role)) out.set(row.id, { row, role, granted: false, contacts: projected.contactsVisible === true, pay: projected.payVisible === true });
    }
  }
  return [...out.values()];
}

/** One Candidacy the viewer reaches; `not_found` otherwise, so a confidential one is never revealed. */
export async function reachedCandidacy(ctx: OperationContext, id: Id): Promise<ReachedCandidacy> {
  if (!ctx.can(RECRUITING_VIEW) && !ctx.can(PARTICIPATE)) throw noPermission(PARTICIPATE);
  const [found] = await reachedCandidacies(ctx, eq(recruitingCandidacy.id, id));
  if (!found) throw notFound('candidacy');
  return found;
}

/** The place a write about a candidate happens: the Opening's Legal Entity and unit, and whether it is confidential. */
export interface WritePlace {
  readonly personId: Id | null;
  readonly legalEntityId: Id;
  readonly unitId: Id;
  readonly confidential: boolean;
}

/**
 * The actor runs this selection: `huvela.recruiting.manage` inside a Grant over the place (and, for
 * a confidential Opening, a Grant for confidential Openings), and the write is not about their own
 * Person (`access.no_self_write`). `hideAs` turns a refusal into `not_found` for a record the actor
 * must not learn exists.
 */
export async function requireManager(ctx: OperationContext, place: WritePlace, hideAs?: 'candidacy' | 'opening'): Promise<void> {
  if (!ctx.can(RECRUITING_MANAGE)) throw noPermission(RECRUITING_MANAGE);
  const inside = covers(await grantScopes(ctx, RECRUITING_MANAGE), place)
    && (!place.confidential || covers(await grantScopes(ctx, CONFIDENTIAL_VIEW), place));
  if (!inside) {
    if (hideAs && place.confidential) throw notFound(hideAs);
    throw refuse('no_access', 'outside_your_grants');
  }
  await authorize(ctx, {
    capability: RECRUITING_MANAGE,
    subject: { personId: place.personId, legalEntityId: place.legalEntityId, unitId: place.unitId },
    classes: ['recruitment'],
  });
}

/** Whether the Opening of a Candidacy is confidential. */
async function confidentialOf(ctx: OperationContext, openingId: Id): Promise<boolean> {
  const [opening] = await ctx.tx.select({ confidential: recruitingOpening.confidential }).from(recruitingOpening)
    .where(and(eq(recruitingOpening.organizationId, ctx.organization.id), eq(recruitingOpening.id, openingId)));
  return opening?.confidential ?? false;
}

/** A Candidacy locked for a write by someone who runs its selection; checks the expected version unless told not to. */
export async function managedCandidacy(ctx: CommandContext, id: Id, options: { expectVersion?: boolean } = {}): Promise<CandidacyRow> {
  if (!ctx.can(RECRUITING_MANAGE)) throw noPermission(RECRUITING_MANAGE);
  const [row] = await ctx.tx.select().from(recruitingCandidacy)
    .where(and(eq(recruitingCandidacy.organizationId, ctx.organization.id), eq(recruitingCandidacy.id, id), inOrdinaryUse(ctx))).for('update');
  if (!row) throw notFound('candidacy');
  await requireManager(ctx, { ...row, confidential: await confidentialOf(ctx, row.openingId) }, 'candidacy');
  if (options.expectVersion ?? true) ctx.expectVersion(row.version);
  return row;
}

/**
 * Where the actor may write about a candidate's Person (their Talent Profile, their CV): the place
 * of one of the Person's Candidacies whose selection the actor runs. `not_found` when there is none,
 * so a Person outside the actor's reach is never revealed.
 */
export async function managedPlaceOf(ctx: OperationContext, personId: Id): Promise<WritePlace> {
  if (!ctx.can(RECRUITING_MANAGE)) throw noPermission(RECRUITING_MANAGE);
  const reached = (await reachedCandidacies(ctx, eq(recruitingCandidacy.personId, personId))).filter(item => item.granted);
  for (const item of reached) {
    const place = { personId, legalEntityId: item.row.legalEntityId, unitId: item.row.unitId, confidential: await confidentialOf(ctx, item.row.openingId) };
    const scopes = await grantScopes(ctx, RECRUITING_MANAGE);
    if (!covers(scopes, place)) continue;
    if (place.confidential && !covers(await grantScopes(ctx, CONFIDENTIAL_VIEW), place)) continue;
    await requireManager(ctx, place);
    return place;
  }
  throw notFound('person');
}

/** The actor's memberships over Candidacies, for the Involvement Rule: Candidacy, role, first day, first day after. */
export const candidacyTeamMembers = (ctx: OperationContext, actorPersonId: Id): SQL => sql`select ${recruitingCandidacy.id}, ${recruitingOpeningMember.role}, ${recruitingOpeningMember.validFrom}, ${recruitingOpeningMember.validTo}
  from ${recruitingOpeningMember}
  inner join ${recruitingCandidacy} on ${recruitingCandidacy.organizationId} = ${recruitingOpeningMember.organizationId} and ${recruitingCandidacy.openingId} = ${recruitingOpeningMember.openingId}
  where ${recruitingOpeningMember.organizationId} = ${ctx.organization.id} and ${recruitingOpeningMember.personId} = ${actorPersonId} and ${recruitingCandidacy.personId} <> ${actorPersonId}`;

/**
 * The reach source `recruiting.candidacy` (ADR 0071): one row per Candidacy in ordinary use of an
 * ordinary Opening, with the Opening's Legal Entity and unit and no relationship. A confidential
 * Opening contributes none, so an ordinary Grant never reaches its candidates through it.
 */
export const candidacyReachSource = (ctx: OperationContext): SQL => sql`select ${recruitingCandidacy.personId} as person_id, null::uuid as relationship_id, ${recruitingCandidacy.legalEntityId} as legal_entity_id, ${recruitingCandidacy.unitId} as unit_id
  from ${recruitingCandidacy}
  inner join ${recruitingOpening} on ${recruitingOpening.organizationId} = ${recruitingCandidacy.organizationId} and ${recruitingOpening.id} = ${recruitingCandidacy.openingId}
  where ${recruitingCandidacy.organizationId} = ${ctx.organization.id} and ${recruitingOpening.confidential} = false and ${inOrdinaryUse(ctx)}`;
