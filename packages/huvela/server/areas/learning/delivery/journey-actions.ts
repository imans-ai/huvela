import { and, eq } from 'drizzle-orm';
import { Id, deterministicId } from '../../../kernel/ids';
import { relationshipFacts } from '../../../kernel/people-port';
import type { JourneyActionDefinition } from '../../../kernel/tasks';
import { LocalDate } from '../../../kernel/time';
import { absent, refuse } from '../catalogue/access';
import { policiesOn } from '../certifications/policies';
import { evaluateCompliance, evidenceInOrder } from '../compliance/reads';
import { closeAssignment, dateOf, openAssignment, org } from './assignments';
import { learningAssignment as a } from './schema';

function journeyAction(statutory: boolean): JourneyActionDefinition {
  const params: Readonly<Record<string, 'text'>> = statutory ? {} : { pathId: 'text' };
  return {
    key: statutory ? 'learning.required_training' : 'learning.assign_path', owner: 'learning', statutory,
    params,
    async start(ctx, input) {
      const on = input.referenceDate ?? dateOf(ctx);
      const originRef = deterministicId(input.journeyId, `learning:${input.itemKey}`);
      const [fact] = await relationshipFacts(ctx, { relationshipIds: [input.relationshipId], on });
      if (!fact) absent('employment_relationship');
      if (statutory) {
        const policies = await policiesOn(ctx, on);
        for (const row of await evaluateCompliance(ctx, [fact], on)) {
          const policy = policies.get(row.certificationCode);
          if (!policy || row.status === 'exempt' || evidenceInOrder(row.status)) continue;
          await openAssignment(ctx, { relationshipId: fact.relationshipId, target: { kind: 'certification', id: policy.id }, origin: 'journey', originRef, dueOn: row.due }, fact, on);
        }
      }
      else {
        const path = Id.schema.safeParse(input.params.pathId);
        if (!path.success) refuse('invalid_learning_path', 'invalid_input');
        await openAssignment(ctx, { relationshipId: fact.relationshipId, target: { kind: 'path', id: path.data }, origin: 'journey', originRef, dueOn: input.referenceDate ?? undefined }, fact, on);
      }
      return `${originRef}:${fact.relationshipId}:${on}`;
    },
    async status(ctx, ref) {
      const [origin, relationship, date] = ref.split(':');
      const id = Id.schema.safeParse(origin);
      const relationshipId = Id.schema.safeParse(relationship);
      const on = LocalDate.schema.safeParse(date);
      if (!id.success || !relationshipId.success || !on.success) return 'blocked';
      if (statutory) {
        const [fact] = await relationshipFacts(ctx, { relationshipIds: [relationshipId.data], on: on.data });
        if (!fact) return 'blocked';
        const rows = await evaluateCompliance(ctx, [fact], on.data);
        if (rows.some(row => row.status === 'unknown' || row.status === 'needs_review')) return 'blocked';
        return rows.every(row => row.status === 'exempt' || evidenceInOrder(row.status)) ? 'done' : 'open';
      }
      const rows = await ctx.tx.select({ state: a.state }).from(a).where(and(org(ctx, a), eq(a.originRef, id.data), eq(a.origin, 'journey')));
      return rows.some(row => row.state === 'fulfilled') ? 'done' : rows.some(row => row.state === 'withdrawn') ? 'cancelled' : 'open';
    },
    async reverse(ctx, ref) {
      const id = Id.schema.safeParse(ref.split(':')[0]);
      if (!id.success) return 'nothing_to_reverse';
      const rows = await ctx.tx.select().from(a).where(and(org(ctx, a), eq(a.originRef, id.data), eq(a.origin, 'journey'), eq(a.state, 'open'))).for('update');
      for (const row of rows) await closeAssignment(ctx, row, 'withdrawn');
      return rows.length ? 'reversed' : 'nothing_to_reverse';
    },
  };
}

export const learningJourneyActions = [journeyAction(true), journeyAction(false)] as const;
