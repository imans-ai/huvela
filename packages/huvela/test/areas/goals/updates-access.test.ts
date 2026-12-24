/**
 * The access cases of the Goal Update reads about a Person, as data, run by the shared matrix (ADR
 * 0114): the updates of a person goal are reached by a Grant over its relationship's Legal Entity
 * and not over another, and by a Contributor through the Involvement Rule `goals.participation`
 * while the membership lasts; My team serves nothing to another Organization.
 */
import { and, eq } from 'drizzle-orm';
import { activateGoal, draftGoal, manageAudience, postUpdate, saveCycle } from '../../../server/areas/goals';
import { goalsContributor } from '../../../server/areas/goals/schema';
import type { Id } from '../../../server/kernel/ids';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import updatesRoute from '../../../server/api/huvela/ui/goals/goals/[goalId]/updates.get';
import teamRoute from '../../../server/api/huvela/ui/goals/team.get';
import { type TestContext, describeAccessCases, testLegalEntities } from '../../support';

const day = (text: string) => LocalDate.parse(text);
let cycles = 0;

/** An active person goal of a relationship with one update, arranged by the arranging user's Grant. */
async function updatedGoalOf(t: TestContext, relationshipId: Id): Promise<{ id: Id; version: number }> {
  cycles += 1;
  const cycle = await saveCycle(t.ctx, {
    code: `updates-matrix-${cycles}`,
    name: `Ciclo ${cycles}`,
    startsOn: day('2026-10-01'),
    endsOn: day('2026-12-31'),
    scope: { kind: 'organization' },
    timeZone: TimeZone.parse('America/Sao_Paulo'),
    planLockOn: day('2026-12-01'),
    closingOpensOn: day('2026-12-15'),
  });
  const drafted = await draftGoal(t.ctx, { cycleId: cycle.id, owner: { kind: 'relationship', relationshipId }, definition: { title: 'Meta da matriz', keyResults: [{ title: 'Entregas', kind: 'binary' }] } });
  const active = await activateGoal(t.ctx, { goalId: drafted.id }, { expectedVersion: drafted.version });
  await postUpdate(t.ctx, { goalId: active.id, asOf: day('2026-11-10'), readings: [{ keyResultId: active.keyResults[0]!.id, done: false }] });
  return { id: active.id, version: active.version };
}

describeAccessCases({
  name: 'GET /api/huvela/ui/goals/goals/[goalId]/updates',
  route: updatesRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const relationship = t.people.addRelationship({ name: 'Ana Teste', legalEntityId: legalEntityId!, start: day('2024-01-02') });
    return { params: { goalId: (await updatedGoalOf(t, relationship.relationshipId)).id } };
  },
  population: {
    capability: 'huvela.goals.manage',
    arrange: async (t, subject) => {
      const goal = await updatedGoalOf(t, subject.relationshipId);
      return { request: { params: { goalId: goal.id } }, markers: [goal.id] };
    },
  },
  involvement: {
    arrange: async (t, subject) => {
      const goal = await updatedGoalOf(t, subject.relationshipId);
      const member = (await t.people.relationshipsOf(t.ctx, { personId: subject.member.personId, on: day('2026-11-14') }))[0]!;
      await manageAudience(t.ctx, { goalId: goal.id, contributors: [{ relationshipId: member.relationshipId }] }, { expectedVersion: goal.version });
      await t.db.update(goalsContributor).set({ validFrom: subject.member.from, validTo: subject.member.until })
        .where(and(eq(goalsContributor.organizationId, t.organization.id), eq(goalsContributor.goalId, goal.id)));
      return { request: { params: { goalId: goal.id } }, markers: [goal.id] };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/goals/team',
  route: teamRoute,
  arrange: async () => ({ query: {} }),
  anotherOrganization: (response) => {
    if (response.status !== 200) throw new Error(`expected 200, got ${response.status}`);
    if ((response.body as { rows: unknown[] }).rows.length !== 0) throw new Error('another Organization was served a report');
  },
});
