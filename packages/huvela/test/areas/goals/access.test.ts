/**
 * The access cases of the goal reads about a Person, as data, run by the shared matrix (ADR 0114):
 * a person goal is reached by a Grant over its relationship's Legal Entity and not over another; a
 * second relationship outside the viewer's population is never revealed; a Contributor reaches the
 * goal through the Involvement Rule `goals.participation` while the membership lasts, and a
 * bystander never does.
 */
import { and, eq } from 'drizzle-orm';
import { activateGoal, draftGoal, editGoal, manageAudience, saveCycle } from '../../../server/areas/goals';
import { goalsContributor } from '../../../server/areas/goals/schema';
import type { Id } from '../../../server/kernel/ids';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import goalRoute from '../../../server/api/huvela/ui/goals/goals/[goalId].get';
import personRoute from '../../../server/api/huvela/ui/goals/people/[personId].get';
import { type TestContext, describeAccessCases, testLegalEntities } from '../../support';

const day = (text: string) => LocalDate.parse(text);
let cycles = 0;

async function cycleIn(t: TestContext): Promise<Id> {
  cycles += 1;
  const saved = await saveCycle(t.ctx, {
    code: `matrix-${cycles}`,
    name: `Ciclo ${cycles}`,
    startsOn: day('2027-01-01'),
    endsOn: day('2027-06-30'),
    scope: { kind: 'organization' },
    timeZone: TimeZone.parse('America/Sao_Paulo'),
    planLockOn: day('2027-01-31'),
    closingOpensOn: day('2027-06-01'),
  });
  return saved.id;
}

/** A restricted person goal of a relationship, drafted by the arranging user's Grant. */
async function goalOf(t: TestContext, relationshipId: Id): Promise<{ id: Id; version: number }> {
  const drafted = await draftGoal(t.ctx, {
    cycleId: await cycleIn(t),
    owner: { kind: 'relationship', relationshipId },
    definition: { title: 'Meta da matriz', keyResults: [{ title: 'Entregas', kind: 'binary' }] },
  });
  return { id: drafted.id, version: drafted.version };
}

describeAccessCases({
  name: 'GET /api/huvela/ui/goals/goals/[goalId]',
  route: goalRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const relationship = t.people.addRelationship({ name: 'Ana Teste', legalEntityId: legalEntityId!, start: day('2024-01-02') });
    return { params: { goalId: (await goalOf(t, relationship.relationshipId)).id } };
  },
  population: {
    capability: 'huvela.goals.manage',
    arrange: async (t, subject) => {
      const goal = await goalOf(t, subject.relationshipId);
      const active = await activateGoal(t.ctx, { goalId: goal.id }, { expectedVersion: goal.version });
      const updated = await editGoal(t.ctx, { goalId: goal.id, definition: { title: 'Definição atual da matriz' } }, { expectedVersion: active.version });
      return { request: { params: { goalId: goal.id } }, markers: [updated.goal.id, 'Definição atual da matriz'] };
    },
  },
  involvement: {
    arrange: async (t, subject) => {
      const goal = await goalOf(t, subject.relationshipId);
      const member = (await t.people.relationshipsOf(t.ctx, { personId: subject.member.personId, on: day('2026-11-14') }))[0]!;
      await manageAudience(t.ctx, { goalId: goal.id, contributors: [{ relationshipId: member.relationshipId }] }, { expectedVersion: goal.version });
      await t.db.update(goalsContributor).set({ validFrom: subject.member.from, validTo: subject.member.until })
        .where(and(eq(goalsContributor.organizationId, t.organization.id), eq(goalsContributor.goalId, goal.id)));
      return { request: { params: { goalId: goal.id } }, markers: [goal.id] };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/goals/people/[personId]',
  route: personRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const relationship = t.people.addRelationship({ name: 'Ana Teste', legalEntityId: legalEntityId!, start: day('2024-01-02') });
    await goalOf(t, relationship.relationshipId);
    return { params: { personId: relationship.personId } };
  },
  anotherOrganization: (response) => {
    // Another Organization's viewer gets an empty list, never the goal.
    if (response.status !== 200) throw new Error(`expected 200, got ${response.status}`);
    if (JSON.stringify(response.body) !== '[]') throw new Error('another Organization was served a goal');
  },
  population: {
    capability: 'huvela.goals.manage',
    expect: 'absent',
    arrange: async (t, subject) => {
      const goal = await goalOf(t, subject.relationshipId);
      return { request: { params: { personId: subject.personId } }, markers: [goal.id] };
    },
  },
  secondRelationship: {
    capability: 'huvela.goals.manage',
    arrange: async (t, subject) => {
      await goalOf(t, subject.inside.relationshipId);
      await goalOf(t, subject.outside.relationshipId);
      return { request: { params: { personId: subject.personId } } };
    },
  },
});
