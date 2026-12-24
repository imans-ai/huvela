/**
 * Who reads a Service Request (ADR 0091), in one place, for the detail, the lists, the counts and
 * the notifications alike (invariants 1 and 3).
 *
 * **The requester lens** (`requesterReach`): the requester, and the subject of an "about" request
 * when its version says the subject sees it. The access module confirms it is the viewer's own
 * (the self rule of `huvela.services.for_me`, which also applies the Actor Stage) and logs the read.
 *
 * **The agent lens** (`agentReach`): a Desk Agent, who holds both keys and has no conflict.
 *
 * - Key 1, the Desk: the viewer holds now a Grant of one of the Desk's Access Profiles (never
 *   break-glass, never an area Grant: the access module's `profileHolders`), and is on its member
 *   list when it has one. A restricted request is read only by named members.
 * - Key 2, the Grant: under `huvela.services.handle`, a Grant covers the data subject for the
 *   request's Data Class. The access module decides it, on the request's subject columns, and logs
 *   it; a row it allows under break-glass does not count, since break-glass makes nobody an agent.
 * - No conflict: the viewer is not the requester, the subject or the data subject, and is not above
 *   any of them in the reporting line today. A conflicted agent reads their own request only through
 *   the requester lens.
 *
 * An administrator is no agent: the administrator profile is never a Desk's, and holding every
 * Host Permission gives no Grant.
 */
import type { PermissionCode } from '@imans/app-kit';
import { sql } from 'drizzle-orm';
import { pgTable, uuid } from 'drizzle-orm/pg-core';
import { accessContext, profileHolders, readWithAccess } from '../../../kernel/access';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import type { LocalDate } from '../../../kernel/time';
import { type DeskRow, desksByIds } from '../desk/desks';
import { onMemberList } from '../desk/domain/desk';
import { SERVICES_HANDLE } from '../desk/kinds';
import { SERVICES_FOR_ME } from '../offer/kinds';
import { requestKind } from './kinds';
import type { RequestRow } from './schema';

/** A one-row stand-in for a request's subject, so the population predicates can be evaluated on it. */
const requestSubject = pgTable('services_request_subject', {
  id: uuid('id'),
  personId: uuid('person_id'),
  relationshipId: uuid('relationship_id'),
  legalEntityId: uuid('legal_entity_id'),
});

interface SubjectRow {
  readonly id: Id;
  readonly content: boolean;
}

export type ReachRow = Pick<RequestRow, 'id' | 'requesterPersonId' | 'requesterRelationshipId' | 'subjectPersonId' | 'subjectRelationshipId' | 'dataSubjectPersonId'
  | 'dataSubjectRelationshipId' | 'legalEntityId' | 'deskId' | 'dataClass' | 'restricted' | 'subjectSees'>;

const rowsOf = (result: unknown) => (Array.isArray(result) ? result : (result as { rows: unknown[] }).rows) as SubjectRow[];

/** The ids among `subjects` the access module allows under a capability, read with the request's subject columns. */
async function allowedIds(
  ctx: OperationContext,
  subjects: readonly { readonly id: Id; readonly personId: Id; readonly relationshipId: Id | null; readonly legalEntityId: Id | null }[],
  options: { readonly capability: PermissionCode; readonly dataClass: RequestRow['dataClass']; readonly selfOnly?: boolean; readonly reason?: string | null },
): Promise<Set<Id>> {
  if (subjects.length === 0) return new Set();
  const values = sql.join(subjects.map(item => sql`(${item.id}::uuid, ${item.personId}::uuid, ${item.relationshipId}::uuid, ${item.legalEntityId}::uuid)`), sql`, `);
  const rows = await readWithAccess<SubjectRow>(ctx, {
    capability: options.capability,
    subjectKind: requestKind,
    subject: { person: requestSubject.personId, relationship: requestSubject.relationshipId, legalEntity: requestSubject.legalEntityId },
    tables: [],
    fields: { content: [options.dataClass] },
    ...(options.selfOnly ? { selfOnly: true } : {}),
    reason: options.reason ?? null,
    query: async ({ where, select }) => rowsOf(await ctx.tx.execute(sql`select "services_request_subject"."id" as "id", true as "content",
      ${select.accessRules} as "accessRules", ${select.accessPersonId} as "accessPersonId"
      from (values ${values}) as "services_request_subject"("id", "person_id", "relationship_id", "legal_entity_id")
      where ${where}`)),
  });
  const allowed = new Set<Id>();
  for (const row of rows) {
    if (row.accessHidden.length > 0) continue;
    if (!options.selfOnly && row.allowedBy.rule !== 'grant') continue;
    allowed.add(row.id);
  }
  return allowed;
}

/** The requests among `rows` the viewer reads as their requester, or as their subject when the version lets them. */
export async function requesterReach(ctx: OperationContext, rows: readonly ReachRow[]): Promise<Set<Id>> {
  if (!ctx.can(SERVICES_FOR_ME) || rows.length === 0) return new Set();
  const access = await accessContext(ctx);
  const me = access.personId;
  if (me === null) return new Set();
  const subjects = rows.flatMap((row) => {
    if (row.requesterPersonId === me) return [{ id: row.id, personId: me, relationshipId: row.requesterRelationshipId, legalEntityId: null }];
    if (row.subjectPersonId === me && row.subjectSees) return [{ id: row.id, personId: me, relationshipId: row.subjectRelationshipId, legalEntityId: null }];
    return [];
  });
  return allowedIds(ctx, subjects, { capability: SERVICES_FOR_ME, dataClass: 'employment', selfOnly: true });
}

/** The ids of the rows whose requester, subject or data subject one of `managerRelationshipIds` manages today, at any depth. */
export async function managedBy(ctx: OperationContext, managerRelationshipIds: readonly Id[], rows: readonly ReachRow[], on: LocalDate): Promise<Set<Id>> {
  const pairs = rows.flatMap(row => [row.requesterRelationshipId, row.subjectRelationshipId, row.dataSubjectRelationshipId]
    .filter((id): id is Id => id !== null)
    .map(relationshipId => ({ id: row.id, relationshipId })));
  if (managerRelationshipIds.length === 0 || pairs.length === 0) return new Set();
  const predicate = await people(ctx).reportingLineWhere(ctx, { managerRelationshipIds, on, column: requestSubject.relationshipId });
  const values = sql.join(pairs.map(pair => sql`(${pair.id}::uuid, ${pair.relationshipId}::uuid)`), sql`, `);
  const result = await ctx.tx.execute(sql`select distinct "services_request_subject"."id" as "id"
    from (values ${values}) as "services_request_subject"("id", "relationship_id")
    where coalesce(${predicate}, false)`);
  return new Set(rowsOf(result).map(row => row.id));
}

/**
 * The requests among `rows` the viewer reads as a Desk Agent: both keys and no conflict. A
 * restricted request's read is logged with a reason, every time.
 */
export async function agentReach(ctx: OperationContext, rows: readonly ReachRow[]): Promise<Set<Id>> {
  if (!ctx.can(SERVICES_HANDLE) || rows.length === 0) return new Set();
  const access = await accessContext(ctx);
  if (access.userId === null) return new Set();
  const me = access.personId;
  const desks = await desksByIds(ctx, rows.map(row => row.deskId));
  const holders = new Map<string, boolean>();
  const holds = async (desk: DeskRow, row: ReachRow): Promise<boolean> => {
    for (const profile of desk.profileKeys) {
      const key = `${profile}|${row.legalEntityId}|${row.dataSubjectRelationshipId ?? ''}`;
      let held = holders.get(key);
      if (held === undefined) {
        const found = await profileHolders(ctx, { profile, subjects: [{ legalEntityId: row.legalEntityId, relationshipId: row.dataSubjectRelationshipId }] });
        held = found.some(holder => holder.userId === access.userId);
        holders.set(key, held);
      }
      if (held) return true;
    }
    return false;
  };
  const onDesk: ReachRow[] = [];
  for (const row of rows) {
    const desk = desks.get(row.deskId);
    if (!desk) continue;
    if (me !== null && (row.requesterPersonId === me || row.subjectPersonId === me || row.dataSubjectPersonId === me)) continue;
    if (row.restricted && desk.memberPersonIds === null) continue;
    if (!onMemberList({ members: desk.memberPersonIds }, me)) continue;
    if (!await holds(desk, row)) continue;
    onDesk.push(row);
  }
  const conflicted = await managedBy(ctx, access.relationshipIds, onDesk, access.today);
  const candidates = onDesk.filter(row => !conflicted.has(row.id));
  const allowed = new Set<Id>();
  const groups = new Map<string, ReachRow[]>();
  for (const row of candidates) groups.set(`${row.dataClass}|${row.restricted}`, [...(groups.get(`${row.dataClass}|${row.restricted}`) ?? []), row]);
  for (const group of groups.values()) {
    const first = group[0]!;
    const ids = await allowedIds(ctx, group.map(row => ({ id: row.id, personId: row.dataSubjectPersonId, relationshipId: row.dataSubjectRelationshipId, legalEntityId: row.legalEntityId })), {
      capability: SERVICES_HANDLE,
      dataClass: first.dataClass,
      reason: first.restricted ? 'services.restricted_request' : null,
    });
    for (const id of ids) allowed.add(id);
  }
  return allowed;
}

/** A Person who could read a request as one of its Desk's agents, with the Host User they act as. */
export interface EligibleAgent {
  readonly personId: Id;
  readonly userId: string;
}

/**
 * The Persons who could read a request as Desk Agents, as far as the module can tell about someone
 * else: they hold now one Grant of one of the Desk's profiles that covers the data subject and
 * carries the request's Data Class (both keys in one Grant), are on its member list when it has one
 * (a restricted request needs one), are linked to a Person, and have no conflict. Whoever acts is
 * still checked by `agentReach` when they open it. Read for the routing gap at submission and for a
 * Desk Lead's assignment.
 */
export async function eligibleAgents(ctx: OperationContext, row: ReachRow, desk: DeskRow): Promise<EligibleAgent[]> {
  if (row.restricted && desk.memberPersonIds === null) return [];
  const subjects = [{ legalEntityId: row.legalEntityId, relationshipId: row.dataSubjectRelationshipId }];
  const parties: readonly (Id | null)[] = [row.requesterPersonId, row.subjectPersonId, row.dataSubjectPersonId];
  const found = new Map<Id, string>();
  for (const profile of desk.profileKeys) {
    for (const holder of await profileHolders(ctx, { profile, subjects, dataClass: row.dataClass })) {
      if (holder.personId === null || found.has(holder.personId) || parties.includes(holder.personId)) continue;
      if (!onMemberList({ members: desk.memberPersonIds }, holder.personId)) continue;
      found.set(holder.personId, holder.userId);
    }
  }
  const today = (await accessContext(ctx)).today;
  const out: EligibleAgent[] = [];
  for (const [personId, userId] of found) {
    const own = (await people(ctx).relationshipsOf(ctx, { personId, on: today })).map(item => item.relationshipId);
    if ((await managedBy(ctx, own, [row], today)).has(row.id)) continue;
    out.push({ personId, userId });
  }
  return out.sort((a, b) => (a.personId < b.personId ? -1 : a.personId > b.personId ? 1 : 0));
}

/**
 * Whether a Desk has an agent for the people of a Legal Entity and a Data Class, at configuration
 * time (`routingGaps`): someone holds now one Grant of one of its profiles over the whole Legal
 * Entity carrying the class, and is on its member list when it has one (a restricted Service needs
 * one). A Grant limited to units does not count here: nothing tells which people it would leave
 * out.
 */
export async function deskCovers(ctx: OperationContext, desk: DeskRow, target: { readonly legalEntityId: Id; readonly dataClass: RequestRow['dataClass']; readonly restricted: boolean }): Promise<boolean> {
  if (target.restricted && desk.memberPersonIds === null) return false;
  const members = desk.memberPersonIds;
  for (const profile of desk.profileKeys) {
    const holders = await profileHolders(ctx, { profile, subjects: [{ legalEntityId: target.legalEntityId }], dataClass: target.dataClass });
    if (holders.some(holder => members === null || (holder.personId !== null && members.includes(holder.personId)))) return true;
  }
  return false;
}

/**
 * Whether the viewer's Grant under `huvela.services.handle` covers a Person for a Data Class (key 2
 * alone, never break-glass), with the read written to the access log: what the requester panel may
 * show of the person beyond the request itself.
 */
export async function agentCovers(ctx: OperationContext, subject: { readonly personId: Id; readonly relationshipId: Id | null; readonly legalEntityId: Id }, dataClass: RequestRow['dataClass']): Promise<boolean> {
  if (!ctx.can(SERVICES_HANDLE)) return false;
  const id = subject.relationshipId ?? subject.personId;
  return (await allowedIds(ctx, [{ id, ...subject }], { capability: SERVICES_HANDLE, dataClass, reason: 'services.requester_panel' })).has(id);
}
