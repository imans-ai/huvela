/**
 * The producer of the `people` area's facts, registered from the group's composition file. It reads
 * the `people` entry point only: the events of the relationship core, the Movement engine and
 * personal data, and `relationshipsOf` for the facts as they stand now. Its subject is the
 * Employment Relationship.
 *
 * - **Admission** (`admission:<relationship>`, on the start date): holds while the relationship is
 *   confirmed. Told by `people.relationship.confirmed.v1`, `people.relationship.cancelled.v1` (it
 *   no longer holds) and a Correction of the hire (its start date moved).
 * - **Termination** (`termination:<relationship>`, on the last day): holds while the relationship
 *   has an end. Told by every applied, corrected or cancelled `termination` Movement: a cancelled
 *   future termination leaves the relationship open-ended, so the termination no longer holds.
 * - **Contract change** and **reinstatement** (`contract_change:<Movement>`,
 *   `reinstatement:<Movement>`, on the effective date): an applied `contract_change`, `pay_change`,
 *   `job_change` or `transfer`, or `reinstatement`. A Correction of one moves the same fact (the
 *   corrected Movement's reference) and opens nothing new; a cancelled one no longer holds.
 * - **Personal data change** (`personal_data_change:<change request>:<relationship>`): an applied
 *   change (not a correction) of a statutory field group, for each relationship of the Person at
 *   that Legal Entity in force on its date.
 *
 * A correction of personal data or of a past fact is a Filing Impact, which this producer does not
 * handle.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { type PersonRelationship, movementApplied, movementCancelled, personalDataApplied, relationshipCancelled, relationshipConfirmed, relationshipsOf } from '../../people';
import type { SubjectEvent } from '../definitions/ports';
import { type ProducerDefinition, type ProducerReport, defineTrigger } from './producers';

/** The producer's code, also the producer of every obligation it opens. */
export const PEOPLE_PRODUCER = 'people.relationships';

/** The Movement types that are a contract change for the register. */
const CONTRACT_CHANGES: readonly string[] = ['contract_change', 'pay_change', 'job_change', 'transfer'];

async function relationshipOf(ctx: OperationContext, personId: Id, relationshipId: Id): Promise<PersonRelationship | null> {
  return (await relationshipsOf(ctx, { personId })).find(row => row.id === relationshipId) ?? null;
}

/** A fact of a Person's relationship that holds. */
const holding = (personId: Id, relationship: PersonRelationship, fact: { on: SubjectEvent; reference: string; factDate: LocalDate; params?: Readonly<Record<string, string | number>> }): ProducerReport => ({
  holds: true,
  occurrence: {
    ...fact,
    legalEntityId: relationship.legalEntityId,
    subjectId: relationship.id,
    relationshipId: relationship.id,
    personId,
    relationshipKind: relationship.kind,
    variant: null,
  },
});

/** The admission of a relationship as it stands now. */
async function admission(ctx: OperationContext, personId: Id, relationshipId: Id): Promise<ProducerReport[]> {
  const relationship = await relationshipOf(ctx, personId, relationshipId);
  if (!relationship || relationship.recordState !== 'confirmed') return [{ holds: false, on: 'admission', reference: relationshipId }];
  return [holding(personId, relationship, { on: 'admission', reference: relationship.id, factDate: relationship.start })];
}

/** The termination of a relationship as it stands now: its last day, if it has one. */
async function termination(ctx: OperationContext, personId: Id, relationshipId: Id): Promise<ProducerReport[]> {
  const relationship = await relationshipOf(ctx, personId, relationshipId);
  if (!relationship || relationship.recordState !== 'confirmed' || relationship.end === null) return [{ holds: false, on: 'termination', reference: relationshipId }];
  return [holding(personId, relationship, { on: 'termination', reference: relationship.id, factDate: relationship.end })];
}

/** What a Movement's type is to the register, or `null` when it reports nothing of its own. */
function movementEvent(type: string): SubjectEvent | null {
  if (CONTRACT_CHANGES.includes(type)) return 'contract_change';
  if (type === 'reinstatement') return 'reinstatement';
  if (type === 'termination') return 'termination';
  if (type === 'hire') return 'admission';
  return null;
}

export const peopleProducer: ProducerDefinition = {
  code: PEOPLE_PRODUCER,
  area: 'people',
  subjectKind: 'employment_relationship',
  triggers: [
    defineTrigger(relationshipConfirmed, 'obligations.peopleRelationshipConfirmed', (ctx, event) => admission(ctx, event.data.personId, event.data.relationshipId)),
    defineTrigger(relationshipCancelled, 'obligations.peopleRelationshipCancelled', (ctx, event) => admission(ctx, event.data.personId, event.data.relationshipId)),
    defineTrigger(movementApplied, 'obligations.peopleMovementApplied', async (ctx, event) => {
      const on = movementEvent(event.data.type);
      if (on === 'admission') return event.data.correctsMovementId ? admission(ctx, event.data.personId, event.data.relationshipId) : [];
      if (on === 'termination') return termination(ctx, event.data.personId, event.data.relationshipId);
      if (on === null) return [];
      const relationship = await relationshipOf(ctx, event.data.personId, event.data.relationshipId);
      if (!relationship) return [];
      // A Correction moves the fact it corrects; it is never a new one.
      const reference = event.data.correctsMovementId ?? event.data.movementId;
      return [holding(event.data.personId, relationship, { on, reference, factDate: event.data.effectiveDate })];
    }),
    defineTrigger(movementCancelled, 'obligations.peopleMovementCancelled', async (ctx, event) => {
      const on = movementEvent(event.data.type);
      if (on === 'termination') return termination(ctx, event.data.personId, event.data.relationshipId);
      if (on === 'contract_change' || on === 'reinstatement') return [{ holds: false, on, reference: event.data.movementId }];
      return [];
    }),
    defineTrigger(personalDataApplied, 'obligations.peoplePersonalDataApplied', async (ctx, event) => {
      if (event.data.kind !== 'change') return [];
      const date = event.data.effectiveDate;
      const inForce = (await relationshipsOf(ctx, { personId: event.data.personId })).filter(row => row.legalEntityId === event.data.legalEntityId
        && row.recordState === 'confirmed'
        && LocalDate.compare(row.start, date) <= 0
        && (row.end === null || LocalDate.compare(date, row.end) <= 0));
      return inForce.map(relationship => holding(event.data.personId, relationship, {
        on: 'personal_data_change',
        reference: `${event.data.changeRequestId}:${relationship.id}`,
        factDate: date,
        params: { fieldGroup: event.data.fieldGroup },
      }));
    }),
  ],
};

/** The facts of one relationship as they stand now (admission and termination), for the demo and Journey Actions. */
export async function relationshipFacts(ctx: OperationContext, input: { personId: Id; relationshipId: Id }): Promise<ProducerReport[]> {
  return [...await admission(ctx, input.personId, input.relationshipId), ...await termination(ctx, input.personId, input.relationshipId)];
}
