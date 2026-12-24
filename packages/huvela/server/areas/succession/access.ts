import { eq } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { type GrantScope, accessContext, scopesOf } from '../../kernel/access';
import { writeAccessLog } from '../../kernel/audit';
import { HuvelaError } from '../../kernel/errors';
import type { OperationContext } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { type EmploymentFacts, people, relationshipFacts } from '../../kernel/people-port';
import { LocalDate } from '../../kernel/time';
import { getJob, getPosition, getUnit, positionManagementOn } from '../org';
import { positionHoldersAnswer } from '../people';
import type { Post } from './model';

export const readCode = 'huvela.succession.read';
export const manageCode = 'huvela.succession.manage';
export const proposeCode = 'huvela.succession.propose';
export const exportCode = 'huvela.succession.export';
const talentRead = 'huvela.talent.read';
const talentManage = 'huvela.talent.manage';
export const scope = (ctx: OperationContext, table: { organizationId: AnyPgColumn<{ data: string; notNull: true }> }) => eq(table.organizationId, ctx.organization.id);
export const denied = () => new HuvelaError('no_access', { i18nKey: 'huvela.succession.errors.denied' });
export const missing = () => new HuvelaError('not_found', { i18nKey: 'huvela.succession.errors.missing' });
export const refused = (rule: string) => new HuvelaError('domain_rule_violated', { i18nKey: 'huvela.succession.errors.refused', details: { rule } });
export const actor = (ctx: OperationContext) => ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId;

type Place = { unitId: Id; legalEntityId: Id | null };

function covered(grant: GrantScope, place: Place): boolean {
  return (grant.unitIds === null || grant.unitIds.includes(place.unitId))
    && (grant.legalEntityIds === null || (place.legalEntityId !== null && grant.legalEntityIds.includes(place.legalEntityId)));
}

/** Intersect by Grant id, never by the union of two scopes. Area Grants and break-glass cannot open a bench. */
export async function lens(ctx: OperationContext, mode: 'read' | 'manage') {
  const area = mode === 'read' ? readCode : manageCode;
  const talent = mode === 'read' ? talentRead : talentManage;
  const access = await accessContext(ctx);
  const grants = ctx.can(area) && ctx.can(talent) ? (await scopesOf(ctx, { capability: area })).scopes : [];
  const talentGrants = grants.length ? new Set((await scopesOf(ctx, { capability: talent })).scopes.map(grant => grant.grantId)) : new Set<Id>();
  const eligible = grants.filter((grant) => {
    const facts = access.grants.find(row => row.id === grant.grantId);
    // Structural scopes cannot express a line exclusion; do not expand such a Grant in this area.
    return talentGrants.has(grant.grantId) && facts?.kind !== 'break_glass' && !facts?.resource
      && !facts?.constraints?.excludeOwnLine && facts?.dataClasses.includes('talent');
  });
  return { ...access, eligible };
}

export type Lens = Awaited<ReturnType<typeof lens>>;

export async function unitPlace(ctx: OperationContext, unitId: Id, on: LocalDate): Promise<Place & { name: string }> {
  const detail = await getUnit(ctx, { id: unitId, on });
  if (!detail.node) throw missing();
  return { unitId, legalEntityId: detail.node.legalEntityId, name: detail.node.name };
}

export async function postAt(ctx: OperationContext, post: Post, on: LocalDate) {
  if (post.kind === 'position') {
    if (!(await positionManagementOn(ctx))) throw missing();
    const { current } = await getPosition(ctx, { id: post.positionId, on });
    if (!current) throw missing();
    const place = await unitPlace(ctx, current.unitId, on);
    const rows = await positionHoldersAnswer.holdings(ctx, { positionIds: [post.positionId], from: on, until: LocalDate.addDays(on, 1) });
    const incumbents = (await Promise.all(rows.map(row => people(ctx).employment(ctx, { relationshipId: row.relationshipId }))))
      .filter((row): row is EmploymentFacts => row !== null);
    return { ...place, title: current.title, incumbents };
  }
  const place = await unitPlace(ctx, post.unitId, on);
  const job = await getJob(ctx, { id: post.jobId, on });
  if (!job.current || (job.legalEntityId && place.legalEntityId && job.legalEntityId !== place.legalEntityId)) throw missing();
  const incumbents = (await relationshipFacts(ctx, { on, predicates: [{ kind: 'unit', values: [post.unitId], descendants: false }, { kind: 'job', values: [post.jobId] }] }))
    .filter(row => row.unitId === post.unitId && row.jobId === post.jobId);
  return { ...place, legalEntityId: place.legalEntityId ?? job.legalEntityId, title: job.current.title, incumbents };
}

type Subject = Pick<EmploymentFacts, 'personId' | 'relationshipId' | 'legalEntityId'>;

export async function covering(ctx: OperationContext, access: Pick<Lens, 'today' | 'personId' | 'eligible'>, places: readonly Place[], subjects: readonly Subject[] = [], grants = access.eligible): Promise<GrantScope[]> {
  if (subjects.some(row => row.personId === access.personId)) return [];
  const candidates = grants.filter(grant => places.every(place => covered(grant, place)));
  if (candidates.length === 0 || subjects.length === 0) return candidates;
  const units = await Promise.all(subjects.map(row => people(ctx).unitsOf(ctx, { relationshipId: row.relationshipId, on: access.today })));
  return candidates.filter(grant => subjects.every((row, i) => (grant.legalEntityIds === null || grant.legalEntityIds.includes(row.legalEntityId))
    && (grant.unitIds === null || units[i]?.some(unit => grant.unitIds?.includes(unit)))));
}

export async function postCover(ctx: OperationContext, access: Lens, post: Post) {
  const found = await postAt(ctx, post, access.today);
  return { ...found, grants: await covering(ctx, access, [found], found.incumbents) };
}

export async function activeSubject(ctx: OperationContext, relationshipId: Id, on: LocalDate) {
  const subject = await people(ctx).employment(ctx, { relationshipId });
  if (!subject || subject.start > on || (subject.end && subject.end < on)) throw missing();
  return subject;
}

export async function mayPropose(ctx: OperationContext, target: { post?: Post; relationshipId?: Id }) {
  if (!ctx.can(proposeCode)) throw denied();
  const access = await accessContext(ctx);
  if (!access.personId || access.stage !== 'worker') throw denied();
  if (target.post) {
    const post = await postAt(ctx, target.post, access.today);
    const head = await people(ctx).unitHead(ctx, { unitId: post.unitId, on: access.today });
    if (!head || !access.relationshipIds.includes(head) || post.incumbents.some(row => row.personId === access.personId)) throw denied();
  }
  if (target.relationshipId) {
    const subject = await activeSubject(ctx, target.relationshipId, access.today);
    const manager = await people(ctx).managerOf(ctx, { relationshipId: subject.relationshipId, on: access.today });
    if (subject.personId === access.personId || !manager.relationshipId || !access.relationshipIds.includes(manager.relationshipId)) throw denied();
  }
  return access.personId;
}

export async function log(ctx: OperationContext, kind: string, id: Id, grant: GrantScope, peopleShown: readonly Id[] = [], disclosure?: { mode: 'export' | 'print'; reason: string }) {
  await writeAccessLog(ctx, { allowedBy: { grantId: grant.grantId }, access: disclosure ? 'export' : 'read', reason: disclosure?.reason,
    subjects: { kind, ids: [id], personIds: peopleShown, ...(disclosure ? { query: { mode: disclosure.mode } } : {}) }, dataClasses: ['talent'] });
}
