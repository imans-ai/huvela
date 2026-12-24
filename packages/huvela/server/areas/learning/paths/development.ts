import { and, eq } from 'drizzle-orm';
import { authorize, linkedPersonOf } from '../../../kernel/access';
import { type CommandContext, type OperationContext, defineQuery } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { relationshipFacts } from '../../../kernel/people-port';
import type { LocalDate } from '../../../kernel/time';
import { absent, learningManage, learningView, refuse } from '../catalogue/access';
import { catalogue } from '../catalogue/items';
import { countsFor, holdingEvidence } from '../certifications/holdings';
import { policiesOn } from '../certifications/policies';
import { assign, assignmentStatus, closeAssignment, dateOf, learningRequestPermission, learningSelf, learningTeam, openAssignment, org, validateTarget } from '../delivery/assignments';
import { learningAssignment as a } from '../delivery/schema';
import { pathVersions } from './catalogue';
import { pathProgress } from './enrolments';
import { canReadLearningSubject, suggestibleItems } from './suggestions';

interface ActionRef { personId: Id; ref: string; actionId: Id }
type State = 'not_started' | 'in_progress' | 'done' | 'cancelled';

function target(ref: string) {
  const [kind, raw, extra] = ref.split(':');
  const id = Id.schema.safeParse(raw);
  if (extra !== undefined || !id.success || (kind !== 'item' && kind !== 'path')) refuse('learning_course_reference', 'invalid_input');
  return { kind, id: id.data } as const;
}

async function activeFacts(ctx: OperationContext, personId: Id) {
  const on = dateOf(ctx);
  return (await relationshipFacts(ctx, { personIds: [personId], on })).filter(row => row.start <= on && (!row.end || row.end >= on));
}

export async function addCourse(ctx: CommandContext, input: ActionRef & { dueOn: LocalDate | null; relationshipId?: Id }) {
  const facts = await activeFacts(ctx, input.personId);
  const anchor = input.relationshipId ? facts.find(row => row.relationshipId === input.relationshipId) : facts.length === 1 ? facts[0] : undefined;
  if (!anchor) return refuse('learning_course_relationship_required', 'invalid_input');
  const self = await linkedPersonOf(ctx) === input.personId;
  const selected = target(input.ref);
  // The plan's write scope and Learning's assignment scope are both required.
  if (ctx.can(learningRequestPermission)) {
    const { personId, relationshipId, legalEntityId } = anchor;
    await authorize(ctx, { capability: learningRequestPermission, subject: { personId, relationshipId, legalEntityId }, classes: ['development'], selfOnly: self });
    await validateTarget(ctx, selected);
    await openAssignment(ctx, { relationshipId: anchor.relationshipId, target: selected, origin: 'development_plan', originRef: input.actionId,
      dueOn: input.dueOn ?? undefined }, anchor, dateOf(ctx), true);
  }
  else await assign(ctx, { relationshipId: anchor.relationshipId, target: selected, origin: 'development_plan', originRef: input.actionId, dueOn: input.dueOn ?? undefined });
}

export async function withdrawCourse(ctx: CommandContext, input: ActionRef) {
  const [row] = await ctx.tx.select().from(a).where(and(org(ctx, a), eq(a.personId, input.personId), eq(a.origin, 'development_plan'),
    eq(a.originRef, input.actionId), eq(a.state, 'open'))).for('update');
  if (row) await closeAssignment(ctx, row, 'withdrawn');
}

function lens(ctx: OperationContext, self: boolean) {
  if (self && ctx.can(learningSelf)) return 'self' as const;
  return ctx.can(learningView) ? undefined : 'team' as const;
}

export async function courseStatus(ctx: OperationContext, input: ActionRef): Promise<{ state: State; label?: string | null } | null> {
  const self = await linkedPersonOf(ctx) === input.personId;
  if (!ctx.can(learningView) && !ctx.can(learningTeam) && !(self && ctx.can(learningSelf))) return null;
  const readAs = lens(ctx, self);
  const [row] = (await assignmentStatus(ctx, { originRef: input.actionId, lens: readAs })).filter(row => row.origin === 'development_plan' && row.personId === input.personId);
  if (!row) return null;
  if (row.state === 'withdrawn' || row.state === 'lapsed') return { state: 'cancelled' };
  if (row.targetKind === 'path') {
    const view = await pathProgress(ctx, { assignmentId: row.id, lens: readAs });
    return { state: view.state === 'completed' ? 'done' : view.state === 'in_progress' ? 'in_progress' : 'not_started', label: view.title };
  }
  return { state: row.state === 'fulfilled' ? 'done' : 'not_started', label: row.title };
}

export async function certificationActionStatus(ctx: OperationContext, { personId, ref }: { personId: Id; ref: string }): Promise<{ state: State; label?: string } | null> {
  const on = dateOf(ctx);
  const policy = (await policiesOn(ctx, on)).get(ref);
  if (!policy) return null;
  const self = await linkedPersonOf(ctx) === personId;
  const capability = self ? learningSelf : ctx.can(learningView) ? learningView : learningTeam;
  if (!ctx.can(capability)) return null;
  const evidence = await holdingEvidence(ctx, [personId], on);
  let reached = false;
  for (const fact of await activeFacts(ctx, personId)) {
    if (!await canReadLearningSubject(ctx, fact, capability, self)) continue;
    reached = true;
    if (evidence.some(row => row.certificationCode === ref && countsFor(row, fact) && row.state === 'active' && (!row.until || row.until >= on))) {
      return { state: 'done', label: policy.policy.title };
    }
  }
  return reached ? { state: 'not_started', label: policy.policy.title } : null;
}

export const developmentLearningOptions = defineQuery('learning.developmentOptions', async (ctx) => {
  if (!ctx.can(learningRequestPermission) && !ctx.can(learningManage)) return absent('learning_catalogue');
  const items = ctx.can(learningView) ? await catalogue(ctx, {}) : await suggestibleItems(ctx);
  const options = items.flatMap(item => item.title && item.state === 'published' ? [{ value: `item:${item.id}`, label: item.title }] : []);
  for (const path of await pathVersions(ctx)) options.push({ value: `path:${path.pathId}`, label: path.definition.title });
  return { courses: options.sort((a, b) => a.label.localeCompare(b.label)),
    certifications: [...(await policiesOn(ctx, dateOf(ctx))).values()].map(({ code, policy }) => ({ value: code, label: policy.title })) };
});
