import { z } from 'zod';
import { activateGoal, briefFor, draftGoal, resultsFor, saveCycle } from '../../../server/areas/goals';
import assessmentRoute from '../../../server/api/huvela/ui/goals/goals/[goalId]/closing.get';
import { defineHuvelaRoute } from '../../../server/kernel/http';
import { Id } from '../../../server/kernel/ids';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import { type TestContext, describeAccessCases, testLegalEntities } from '../../support';
import { day } from './world';

const capability = 'huvela.goals.manage';
let sequence = 0;

async function activeGoal(t: TestContext, relationshipId: Id) {
  const cycle = await saveCycle(t.ctx, {
    code: `closing-matrix-${++sequence}`, name: 'Ciclo de teste', startsOn: day('2026-10-01'), endsOn: day('2026-12-31'),
    planLockOn: day('2026-10-15'), closingOpensOn: day('2026-11-10'),
    scope: { kind: 'organization' }, timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  const goal = await draftGoal(t.ctx, { cycleId: cycle.id, owner: { kind: 'relationship', relationshipId }, definition: { title: 'Meta reservada' } });
  await activateGoal(t.ctx, { goalId: goal.id });
  return { goalId: goal.id, cycleId: cycle.id, relationshipId };
}

async function forForeignOrganization(t: TestContext) {
  const [legalEntityId] = await testLegalEntities(t, 1);
  const { relationshipId } = t.people.addRelationship({ name: 'Ana Teste', legalEntityId: legalEntityId!, start: day('2024-01-01') });
  return activeGoal(t, relationshipId);
}

describeAccessCases({
  name: 'Goal assessment', route: assessmentRoute,
  arrange: async t => ({ params: { goalId: (await forForeignOrganization(t)).goalId } }),
  population: { capability, arrange: async (t, subject) => ({ request: { params: { goalId: (await activeGoal(t, subject.relationshipId)).goalId } }, markers: [] }) },
});

// The consumer queries have no HTTP routes in production. The harness drives their public
// operations through the same access-case matrix, with one test-only transport per query.
const resultsRoute = defineHuvelaRoute({
  permission: 'huvela.goals.use',
  input: z.object({ relationshipId: Id.schema, cycleId: Id.schema }).transform(({ relationshipId, cycleId }) => ({ subject: { relationshipId }, cycleId, allowProvisional: true })),
  operation: resultsFor,
});
const briefRoute = defineHuvelaRoute({
  permission: 'huvela.goals.use', input: z.object({ relationshipId: Id.schema, asOf: LocalDate.schema }), operation: briefFor,
});

for (const [name, route] of [['Goal Results hand-over', resultsRoute], ['Goal conversation brief', briefRoute]] as const) {
  const requestOf = ({ cycleId, relationshipId }: Awaited<ReturnType<typeof activeGoal>>) => ({
    query: name === 'Goal Results hand-over' ? { relationshipId, cycleId } : { relationshipId, asOf: day('2026-11-09') },
  });
  describeAccessCases({
    name, route, arrange: async t => requestOf(await forForeignOrganization(t)),
    anotherOrganization: (response) => {
      if (response.status !== 200 || !Array.isArray(response.body) || response.body.length !== 0) throw new Error('Another Organization received goal data');
    },
    population: { capability, expect: 'absent', arrange: async (t, subject) => {
      const goal = await activeGoal(t, subject.relationshipId);
      return { request: requestOf(goal), markers: [goal.goalId] };
    } },
    dataClasses: { capability, classes: ['performance'], fields: ['goalId'], arrange: async (t, subject) => ({ request: requestOf(await activeGoal(t, subject.relationshipId)) }) },
  });
}
